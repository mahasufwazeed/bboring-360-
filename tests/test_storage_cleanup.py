"""Run: venv\\Scripts\\python.exe -m unittest tests.test_storage_cleanup"""
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import app

HOUR = 3600


class StorageCleanup(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ("uploads", "sessions", "outputs", "shares"):
            (self.root / name).mkdir()
        patches = [
            mock.patch.object(app, "STORAGE_ROOT", self.root),
            mock.patch.object(app, "UPLOAD_ROOT", self.root / "uploads"),
            mock.patch.object(app, "SESSION_ROOT", self.root / "sessions"),
            mock.patch.object(app, "OUTPUT_ROOT", self.root / "outputs"),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def folder(self, where, name, file_age_h, dir_age_h=None):
        d = self.root / where / name
        d.mkdir()
        f = d / "img_000.jpg"
        f.write_bytes(b"x")
        now = time.time()
        os.utime(f, (now - file_age_h * HOUR,) * 2)
        os.utime(d, (now - (file_age_h if dir_age_h is None else dir_age_h) * HOUR,) * 2)
        return d

    def test_cut_off_job_photos_are_deleted(self):
        old = self.folder("uploads", "old", 7)
        self.assertEqual(app.cleanup_storage()["uploads"], 1)
        self.assertFalse(old.exists())

    def test_running_or_queued_job_is_kept(self):
        running = self.folder("uploads", "running", 1)
        copied_just_now = self.folder("uploads", "copied", 8, dir_age_h=0)
        still_writing = self.folder("uploads", "writing", 0, dir_age_h=8)
        self.assertEqual(app.cleanup_storage()["uploads"], 0)
        self.assertTrue(running.exists() and copied_just_now.exists() and still_writing.exists())

    def test_abandoned_session_goes_and_active_one_stays(self):
        old, active = self.folder("sessions", "old", 2), self.folder("sessions", "active", 0.5)
        self.assertEqual(app.cleanup_storage()["sessions"], 1)
        self.assertTrue(active.exists() and not old.exists())

    def test_finished_panoramas_go_before_seven_days_are_over(self):
        ages = {"pano_new.jpg": 1, "pano_6days.jpg": 144, "pano_old.jpg": 163, "pano4k_old.jpg": 163, "view_old.jpg": 163}
        for name, hours in ages.items():
            f = self.root / "outputs" / name
            f.write_bytes(b"x")
            os.utime(f, (time.time() - hours * HOUR,) * 2)
        self.assertEqual(app.cleanup_storage()["outputs"], 3)
        self.assertEqual({p.name for p in (self.root / "outputs").iterdir()}, {"pano_new.jpg", "pano_6days.jpg"})

    def test_share_link_keeps_its_own_copy(self):
        share = self.root / "shares" / "abc"
        share.mkdir()
        (share / "share.json").write_text(json.dumps({"expires_at": time.time() + 20 * 24 * HOUR}))
        pano = share / "pano.jpg"
        pano.write_bytes(b"x")
        os.utime(pano, (time.time() - 10 * 24 * HOUR,) * 2)
        app.cleanup_storage()
        self.assertTrue(pano.exists())


if __name__ == "__main__":
    unittest.main()
