"""
Boring360 v2 STAGING deployment (`boring360-v2-test`).

Kept separate from the production `modal_app.py` (`boring360`): its own app name, volume and job
dict, so staging traffic never touches production data.

Architecture:
  * `web`          - light Flask container: uploads, session frames, status/result polling.
                     It never runs a stitch itself; it spawns one durable `StitchWorker.run` call
                     per job, so a web scale-down or redeploy can't kill an in-flight stitch.
  * `StitchWorker` - CPU container that runs the Hugin/OpenCV pipeline. Memory-snapshotted with
                     LaMa + YOLO already loaded; retried once if the container dies.
  * `GpuWorker`    - T4 container for SuperPoint+LightGlue and FP16 RealESRGAN only, so the GPU is
                     billed for seconds per sphere. Memory-snapshotted with all three models loaded
                     on CPU (moved to CUDA on restore) and a 15s scaledown window.
Job state lives in a shared modal.Dict, frames/outputs on a shared modal.Volume.

Deploy:  modal deploy modal_app_staging.py
"""

import os
import sys
import threading
import time
from pathlib import Path

import modal

APP_NAME = "boring360-v2-test"
GPU_KIND = os.environ.get("BORING360_GPU_KIND", "T4")
LIGHTGLUE_COMMIT = "5a650c444718caffc2669dc0094cde908f42dd73"  # pinned for reproducible builds
ROOT_DIR = Path(__file__).resolve().parent
MODAL_STORAGE_ROOT = "/data/boring360"

STITCH_CPU_CORES = 4.0
STITCH_MEMORY_MB = 8192
GPU_CPU_CORES = 2.0
GPU_MEMORY_MB = 8192
# GPU: 15s keep-alive. A 2s window forced a fresh snapshot restore for every call, and some
# restores stalled ~2 min on staging. 2.5K jobs make only one GPU call (matching) anyway.
# Dec 10 2026 cost trial: 3s. A 4K/8K ai_stitcher job makes ONE GPU call, so a longer window only
# helps when another job arrives within it; a lone scan paid the 15s idle tail (~INR 0.27).
GPU_SCALEDOWN_SEC = 3
# Cost trial (Dec 10 2026): start the GPU worker when a stitch job starts, so its start-up runs
# while the CPU worker does prefilter/load/encode instead of after. warm(hold) keeps that container
# busy (so it can't scale down) until the job's matching call arrives, which lets the idle window
# after the job shrink. Off = previous behaviour. Trial result: only ~INR 0.03 and 2-8 s less GPU
# wait per scan over the 3 s window alone, so it stays off.
GPU_PREWARM = False
PREWARM_HOLD_SEC = 45.0
# Stitch worker: CPU snapshot restores were consistently fast, so release it almost immediately.
STITCH_SCALEDOWN_SEC = 2

# Spend guards. Container caps bound the burn rate: even if flooded, at most 5 stitch workers
# (4 CPU / 8 GiB), 2 T4 workers and 2 web containers run at once: $1.27 + $1.40 + $0.15 = about
# $2.8/hour at Modal's Dec 2026 rates (CPU $0.0473/core/h, memory $0.008/GiB/h, T4 $0.54/h; the web
# container uses up to ~3.6 GiB whatever it reserves). 50 users at once were tested on 2026-12-20 with
# 20 / 8 / 6 (about $11/hour at most): longest wait under 5 min. Jobs beyond the cap wait in Modal's queue rather than fail. Timeouts bound one job: an
# 8K job takes ~100 s and the slowest legit path (AI engine fails, Hugin fallback) a few minutes;
# a matching call takes 15-40 s. A failed stitch is caught in app._run_stitch_job and never
# retried; Modal's single retry only covers a crashed or timed-out container.
STITCH_MAX_CONTAINERS = 5
GPU_MAX_CONTAINERS = 2
WEB_MAX_CONTAINERS = 2
STITCH_TIMEOUT_SEC = 480
GPU_TIMEOUT_SEC = 180

app = modal.App(APP_NAME)

outputs_volume = modal.Volume.from_name("boring360-v2-test-outputs", create_if_missing=True)
jobs_dict = modal.Dict.from_name("boring360-v2-test-jobs", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install(
        "hugin-tools",
        "enblend",
        "libgl1",
        "libglib2.0-0",
        "git",
        "ffmpeg",  # shared-link pan videos (H.264 via libx264)
    )
    .pip_install(
        "Flask>=3.1.0",
        "flask-cors>=6.0.0",
        "numpy>=2.0.0",
        "opencv-python-headless>=4.11.0",
        "Pillow>=11.0.0",
        "Werkzeug>=3.1.0",
        "torch>=2.4.0",
        "torchvision>=0.19.0",
        "ultralytics>=8.3.0",
        "onnxruntime>=1.19.0",
        "google-genai>=1.0.0",
        "kornia>=0.7.0",
        "scipy>=1.14",
    )
    .run_commands(
        "pip install --no-deps simple-lama-inpainting fire",
        f"pip install --no-deps git+https://github.com/cvg/LightGlue.git@{LIGHTGLUE_COMMIT}",
        "mkdir -p /app/weights /app/weights/torch /app/uploads /app/outputs",
        (
            "python -c \"import urllib.request; "
            "urllib.request.urlretrieve("
            "'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth', "
            "'/app/weights/RealESRGAN_x2plus.pth')\""
        ),
        "cd /app/weights && YOLO_CONFIG_DIR=/tmp/Ultralytics python -c \"from ultralytics import YOLO; YOLO('yolov8n-seg.pt')\"",
        "TORCH_HOME=/app/weights/torch python -c \"from simple_lama_inpainting import SimpleLama; SimpleLama()\"",
        # Bake SuperPoint + LightGlue weights into the image so cold starts never download them
        "TORCH_HOME=/app/weights/torch python -c \"from lightglue import SuperPoint, LightGlue; "
        "SuperPoint(max_num_keypoints=2048); LightGlue(features='superpoint')\"",
        # ai_stitcher engine weights: ALIKED (BSD-3) + LightGlue-aliked (Apache-2.0) + LoFTR
        # indoor_new (see LICENSES/THIRD_PARTY_NOTICES.md for the ScanNet caveat)
        "TORCH_HOME=/app/weights/torch python -c \"from lightglue import ALIKED, LightGlue; "
        "ALIKED(max_num_keypoints=2048); LightGlue(features='aliked'); "
        "from kornia.feature import LoFTR; LoFTR(pretrained='indoor_new')\"",
    )
    .env(
        {
            "TORCH_HOME": "/app/weights/torch",
            "YOLO_CONFIG_DIR": "/tmp/Ultralytics",
            "BORING360_LAZY_AI": "1",
            "BORING360_GPU_KIND": GPU_KIND,
            "BORING360_GPU_SCALEDOWN_SEC": str(GPU_SCALEDOWN_SEC),
            "BORING360_STITCH_SCALEDOWN_SEC": str(STITCH_SCALEDOWN_SEC),
            # Cost telemetry describes the container that runs the stitch (StitchWorker)
            "BORING360_WEB_CPU_CORES": str(STITCH_CPU_CORES),
            "BORING360_WEB_MEM_GIB": str(STITCH_MEMORY_MB / 1024),
            "BORING360_GPU_CPU_CORES": str(GPU_CPU_CORES),
            "BORING360_GPU_MEM_GIB": str(GPU_MEMORY_MB / 1024),
            "AI_ENHANCE_TIMEOUT_SEC": "120",
            # Staging only: archive each capture's frames + poses for POST /replay/<job_id>
            "BORING360_KEEP_INPUTS": "1",
            # Staging (Lab app) trial: 2.5K also on ai_stitcher (prod still 2.5K -> Hugin). The
            # 2.5K Hugin output of Lab capture 99cbabf2f68c ghosted sofas/glass/tiles; AI at 2.5K
            # costs the same (~INR 0.9/job).
            "BORING360_STITCH_ENGINE": "ai",
            "BORING360_STITCH_ENGINE_4K": "ai",
            # Lab trial: accept resolution=8k (8192x4096, native ai_stitcher). Not set in prod,
            # where an 8K request is served as 4K.
            "BORING360_ALLOW_8K": "1",
            # Cost trial: LoFTR only where LightGlue left a frame poorly linked (see matching.py)
            "BORING360_LOFTR_POLICY": "weak",
            # Clean-floor trial (2026-12-11): the spot under the camera is filled with LaMa in a
            # top-down view (ai_stitcher/floor_fill.py) instead of the round logo. Not set in prod.
            "BORING360_AI_FLOOR_FILL": "1",
            # Face / number plate blur (privacy_blur.py): OFF since 2026-12-21, as in production.
            "BORING360_PRIVACY_BLUR": "0",
            # queue position / wait estimate shown in the app (one stitch per worker container)
            "BORING360_STITCH_SLOTS": str(STITCH_MAX_CONTAINERS),
            # Sign-in check (app.py): "optional" until the Lab build that sends the Firebase token
            # is installed, then "required". Daily limit 0 = off during testing; 10 after launch.
            "BORING360_AUTH_MODE": "optional",
            "BORING360_FIREBASE_PROJECT_ID": "boring-360",
            "BORING360_DAILY_SCAN_LIMIT": "0",
        }
    )
    .add_local_file(ROOT_DIR / "app.py", "/app/app.py")
    .add_local_file(ROOT_DIR / "ai_enhancer.py", "/app/ai_enhancer.py")
    .add_local_file(ROOT_DIR / "deep_matcher.py", "/app/deep_matcher.py")
    .add_local_file(ROOT_DIR / "share_render.py", "/app/share_render.py")
    .add_local_file(ROOT_DIR / "privacy_blur.py", "/app/privacy_blur.py")
    .add_local_dir(ROOT_DIR / "weights" / "privacy", "/app/weights/privacy")
    .add_local_dir(ROOT_DIR / "ai_stitcher", "/app/ai_stitcher",
                   ignore=["bench_data", "bench_results", "**/__pycache__"])
    .add_local_dir(ROOT_DIR / "templates", "/app/templates")
)


def _use_shared_storage_env() -> None:
    os.environ["BORING360_STORAGE_ROOT"] = MODAL_STORAGE_ROOT
    os.environ["BORING360_OUTPUT_DIR"] = f"{MODAL_STORAGE_ROOT}/outputs"
    os.environ["BORING360_UPLOAD_DIR"] = f"{MODAL_STORAGE_ROOT}/uploads"
    os.environ["BORING360_SESSION_DIR"] = f"{MODAL_STORAGE_ROOT}/sessions"
    if "/app" not in sys.path:
        sys.path.insert(0, "/app")


@app.cls(
    image=image,
    gpu=GPU_KIND,
    cpu=GPU_CPU_CORES,
    memory=GPU_MEMORY_MB,
    scaledown_window=GPU_SCALEDOWN_SEC,
    timeout=GPU_TIMEOUT_SEC,
    max_containers=GPU_MAX_CONTAINERS,
    enable_memory_snapshot=True,
)
# With prewarm, a warm() call holds one input slot while the job's matching call runs beside it;
# the GPU work itself is serialised by self._lock.
@(modal.concurrent(max_inputs=3) if GPU_PREWARM else (lambda c: c))
class GpuWorker:
    @modal.enter(snap=True)
    def load_weights(self) -> None:
        # Snapshot phase: no GPU attached yet, so load every model onto CPU memory once.
        if "/app" not in sys.path:
            sys.path.insert(0, "/app")
        import ai_enhancer
        import deep_matcher
        from ai_stitcher import matching as ai_matching

        deep_matcher.load_models(device="cpu")
        ai_matching.load_models(device="cpu")
        self.enhancer = ai_enhancer.RealESRGANEnhancer(Path("/app"))
        if not self.enhancer.load_cpu():
            raise RuntimeError("RealESRGAN weights failed to load.")

    @modal.enter(snap=False)
    def to_gpu(self) -> None:
        import deep_matcher
        from ai_stitcher import matching as ai_matching

        deep_matcher.move_models("cuda")
        ai_matching.move_models("cuda")
        if not self.enhancer.move_to_cuda():
            raise RuntimeError("RealESRGAN could not be moved to CUDA.")
        self._t_enter = time.time()
        self._lock = threading.Lock()
        self._work_started = threading.Event()

    @modal.method()
    def match_frames(self, images: list[bytes], pairs: list[tuple[int, int]]) -> dict:
        import deep_matcher

        self._work_started.set()
        with self._lock:
            return deep_matcher.match_frames(images, [tuple(p) for p in pairs])

    @modal.method()
    def warm(self, hold_s: float = 0.0) -> str:
        """After every deploy (scripts/warm_gpu.py, hold_s=0) so the snapshot is built then. With
        hold_s, also called when a stitch job starts: returns once GPU work begins, or after hold_s."""
        if hold_s > 0:
            self._work_started.clear()
            self._work_started.wait(timeout=min(hold_s, 60.0))
        return "ok"

    @modal.method()
    def match_frames_ai(self, images: list[bytes], pairs: list[tuple[int, int]], sent_at: float | None = None):
        """ai_stitcher engine: ALIKED+LightGlue with LoFTR fallback (returns a MatchReport)."""
        import cv2

        import numpy as np
        from ai_stitcher import matching as ai_matching

        started = time.time()
        self._work_started.set()
        with self._lock:
            t0 = time.perf_counter()
            decoded = [cv2.imdecode(np.frombuffer(b, dtype=np.uint8), cv2.IMREAD_COLOR) for b in images]
            decode_ms = int((time.perf_counter() - t0) * 1000)
            rep = ai_matching.match_deep(decoded, [tuple(p) for p in pairs], device="cuda")
            rep.decode_ms = decode_ms
            rep.remote_ms = int((time.perf_counter() - t0) * 1000)
        rep.gpu_container_age_ms = int((started - self._t_enter) * 1000)
        if sent_at:
            rep.queue_ms = int((started - sent_at) * 1000)
        return rep

    @modal.method()
    def enhance(self, png_bytes: bytes, is_full_360: bool, target_width: int, quality_mode: str):
        import cv2
        import numpy as np

        bgr = cv2.imdecode(np.frombuffer(png_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError("Could not decode panorama bytes.")
        self._work_started.set()
        with self._lock:
            return self._enhance_locked(bgr, is_full_360, target_width, quality_mode)

    def _enhance_locked(self, bgr, is_full_360: bool, target_width: int, quality_mode: str):
        import cv2

        out, meta = self.enhancer.enhance_bgr(
            bgr,
            is_full_360=is_full_360,
            outscale=2,
            tile_size=512,
            tile_pad=16,
            timeout_sec=120,
            ai_quality=quality_mode,
            target_width=target_width,
        )
        ok, buf = cv2.imencode(".png", out, [int(cv2.IMWRITE_PNG_COMPRESSION), 1])
        if not ok:
            raise RuntimeError("Could not encode enhanced panorama.")
        return buf.tobytes(), meta


@app.cls(
    image=image,
    cpu=STITCH_CPU_CORES,
    memory=STITCH_MEMORY_MB,
    timeout=STITCH_TIMEOUT_SEC,
    max_containers=STITCH_MAX_CONTAINERS,
    scaledown_window=STITCH_SCALEDOWN_SEC,
    retries=modal.Retries(max_retries=1, initial_delay=2.0),
    volumes={MODAL_STORAGE_ROOT: outputs_volume},
    enable_memory_snapshot=True,
)
class StitchWorker:
    @modal.enter(snap=True)
    def preload(self) -> None:
        # Snapshot phase: import the pipeline and load LaMa + YOLO into CPU memory once. Storage
        # paths stay on local disk here; the shared volume is wired up after restore.
        if "/app" not in sys.path:
            sys.path.insert(0, "/app")
        import app as app_module

        app_module._get_lama_model()
        app_module._get_yolo_seg_model()
        if app_module.PRIVACY_BLUR_ENABLED:
            import privacy_blur

            privacy_blur.load_models(app_module._get_yolo_seg_model())
        self.app_module = app_module

    @modal.enter(snap=False)
    def connect(self) -> None:
        _use_shared_storage_env()
        self.app_module.configure_modal_persistence(jobs_dict=jobs_dict, storage_volume=outputs_volume)
        gpu = GpuWorker()
        self.gpu = gpu
        self.app_module.configure_gpu_worker(gpu)
        import ai_stitcher

        ai_stitcher.configure_remote_matcher(
            lambda images, pairs: gpu.match_frames_ai.remote(images, pairs, sent_at=time.time()))

    @modal.method()
    def run(self, job_args: list) -> None:
        if GPU_PREWARM:
            self.gpu.warm.spawn(PREWARM_HOLD_SEC)  # start the GPU now; it waits for this job's call
        self.app_module._reload_modal_storage()  # see frames the web container just committed
        try:
            self.app_module._run_stitch_job(*job_args)
        finally:
            self.app_module._commit_modal_storage()


# Web server size. Cost trial 2026-12-20: it was 2 cores / 4 GiB with a 120 s idle window, and cost more
# per scan than the stitch itself.
WEB_CPU_CORES = 1.0
WEB_MEMORY_MB = 2048
WEB_SCALEDOWN_SEC = 30


@app.function(
    image=image,
    cpu=WEB_CPU_CORES,
    memory=WEB_MEMORY_MB,
    scaledown_window=WEB_SCALEDOWN_SEC,
    timeout=900,
    max_containers=WEB_MAX_CONTAINERS,
    volumes={MODAL_STORAGE_ROOT: outputs_volume},
)
@modal.concurrent(max_inputs=32)
@modal.wsgi_app()
def web():
    _use_shared_storage_env()

    import app as app_module

    app_module.configure_modal_persistence(
        jobs_dict=jobs_dict,
        storage_volume=outputs_volume,
    )
    app_module.configure_gpu_worker(GpuWorker())  # reported by /health; stitches run in StitchWorker
    app_module.configure_job_launcher(lambda *args: StitchWorker().run.spawn(list(args)))
    return app_module.app
