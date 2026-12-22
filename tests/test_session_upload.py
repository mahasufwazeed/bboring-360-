"""Run: venv\\Scripts\\python.exe -m unittest tests.test_session_upload"""
import io
import json
import shutil
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from PIL import Image

import app


class FakeVolume:
    """Like a modal.Volume: `remote` is what other containers see, `local` is this container's mount."""

    def __init__(self, local: Path, remote: Path):
        self.local, self.remote = local, remote
        self.commits, self.fail_commits = 0, False

    def commit(self):
        self.commits += 1
        if self.fail_commits:
            raise RuntimeError("busy")
        shutil.copytree(self.local, self.remote, dirs_exist_ok=True)
        # The real one swaps the mounted folder for its new version.
        away = self.local.with_name("swapping")
        self.local.rename(away)
        time.sleep(0.02)
        away.rename(self.local)

    def reload(self):
        shutil.copytree(self.remote, self.local, dirs_exist_ok=True)

    def listdir(self, path):
        folder = self.remote / path
        if not folder.is_dir():
            raise FileNotFoundError(path)
        return [SimpleNamespace(path=f"{path}/{p.name}", size=p.stat().st_size) for p in folder.iterdir()]

    def read_file(self, path):
        yield (self.remote / path).read_bytes()


def photo(shade=90):
    buf = io.BytesIO()
    Image.new("RGB", (120, 160), (shade, 120, 60)).save(buf, "JPEG")
    return buf.getvalue()


class SessionUpload(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.local, self.remote = Path(tmp.name) / "mount", Path(tmp.name) / "remote"
        for name in ("uploads", "sessions", "outputs"):
            (self.local / name).mkdir(parents=True)
        self.remote.mkdir()
        self.volume, self.jobs, self.launched = FakeVolume(self.local, self.remote), {}, []
        for name, value in {
            "STORAGE_ROOT": self.local,
            "UPLOAD_ROOT": self.local / "uploads",
            "SESSION_ROOT": self.local / "sessions",
            "OUTPUT_ROOT": self.local / "outputs",
            "_MODAL_STORAGE_VOLUME": self.volume,
            "_MODAL_JOBS_DICT": self.jobs,
            "_JOB_LAUNCHER": lambda *args: self.launched.append(args),
            "_STORAGE_GATE": app._StorageGate(),
            "SESSION_FRAMES_WAIT_SEC": 0.1,
            "AUTH_MODE": "off",
            "_OUTPUT_CACHE_DIR": Path(tmp.name) / "cache",
        }.items():
            patcher = mock.patch.object(app, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.sid = app.app.test_client().post("/session/start", json={"total_frames": 6}).get_json()["session_id"]

    def upload(self, index, shade=90):
        return app.app.test_client().post(
            f"/session/{self.sid}/frame",
            data={"file": (io.BytesIO(photo(shade)), "f.jpg"), "index": str(index), "yaw": str(index * 30),
                  "pitch": "0", "roll": "0", "focal_35mm": "24"})

    def stitch(self, photos):
        poses = [{"filename": f"f{i}.jpg", "yaw": i * 30, "pitch": 0, "roll": 0} for i in range(photos)]
        return app.app.test_client().post(f"/session/{self.sid}/stitch", json={"poses": poses, "resolution": "8k"})

    def forget_locally(self, *indexes):
        """As if another web container had saved these photos."""
        for i in indexes:
            for ext in ("jpg", "json"):
                (self.local / "sessions" / self.sid / f"frame_{i:03d}.{ext}").unlink()

    def test_photos_saved_by_another_container_are_used(self):
        for i in range(6):
            self.assertEqual(self.upload(i).status_code, 200)
        self.forget_locally(1, 4, 5)
        reply = self.stitch(6)
        self.assertEqual((reply.status_code, reply.get_json()["frame_count"]), (202, 6))
        paths, priors = self.launched[0][3], self.launched[0][5]
        self.assertTrue(all(p.is_file() for p in paths))
        self.assertEqual([p[0] for p in priors], [0, 30, 60, 90, 120, 150])

    def test_newer_retake_on_another_container_wins(self):
        for i in range(2):
            self.upload(i)
        name = f"sessions/{self.sid}/frame_001.jpg"
        (self.remote / name).write_bytes(photo(200) + b"newer")
        self.assertEqual(self.stitch(2).status_code, 202)
        self.assertTrue(self.launched[0][3][1].read_bytes().endswith(b"newer"))

    def test_missing_photo_asks_to_retry_and_starts_nothing(self):
        for i in range(5):
            self.upload(i)
        self.assertEqual(self.stitch(6).status_code, 503)
        self.assertEqual(self.launched, [])
        self.upload(5)  # nothing was deleted: the retry works
        self.assertEqual(self.stitch(6).get_json()["frame_count"], 6)

    def test_repeated_request_does_not_start_a_second_scan(self):
        for i in range(3):
            self.upload(i)
        first, second = self.stitch(3), self.stitch(3)
        self.assertEqual((first.status_code, second.status_code), (202, 202))
        self.assertEqual(first.get_json()["job_id"], second.get_json()["job_id"])
        self.assertEqual(len(self.launched), 1)

    def test_parallel_uploads_survive_commits_and_share_them(self):
        before = self.volume.commits
        with ThreadPoolExecutor(16) as pool:
            codes = list(pool.map(lambda i: self.upload(i).status_code, range(60)))
        self.assertEqual(codes, [200] * 60)
        self.assertEqual(len(list((self.remote / "sessions" / self.sid).glob("frame_*.jpg"))), 60)
        self.assertLess(self.volume.commits - before, 60)

    def test_photo_is_not_confirmed_when_it_was_not_stored(self):
        self.volume.fail_commits = True
        self.assertEqual(self.upload(0).status_code, 503)

    def test_finished_scan_downloads_while_the_volume_cannot_be_reloaded(self):
        job_id, data = "abcdef123456", photo()
        (self.remote / "outputs").mkdir(exist_ok=True)
        (self.remote / "outputs" / f"pano_{job_id}.jpg").write_bytes(data)
        self.jobs[job_id] = {"job_id": job_id, "status": "completed", "output_bytes": len(data)}
        with mock.patch.object(self.volume, "reload", side_effect=RuntimeError("there are open files")):
            reply = app.app.test_client().get(f"/outputs/pano_{job_id}.jpg")
            self.assertEqual((reply.status_code, reply.data), (200, data))
            reply.close()
            self.assertEqual(app.app.test_client().get("/outputs/pano_000000000000.jpg").status_code, 404)

    def test_unknown_session(self):
        self.sid = "doesnotexist1234"
        self.assertEqual(self.upload(0).status_code, 404)
        self.assertEqual(self.stitch(3).status_code, 404)

    def test_worker_refuses_a_first_run_with_photos_missing(self):
        for i in range(3):
            self.upload(i)
        job_id = self.stitch(3).get_json()["job_id"]
        args = self.launched[0]
        args[3][1].unlink()
        (self.remote / "uploads" / job_id / "img_001.jpg").unlink()
        with mock.patch.object(app.time, "sleep"):
            app._run_stitch_job(*args)
        self.assertEqual(self.jobs[job_id]["status"], "failed")
        self.assertIn("2 of 3 photos", json.dumps(self.jobs[job_id]))


if __name__ == "__main__":
    unittest.main()
