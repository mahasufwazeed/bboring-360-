"""
Boring360 PRODUCTION deployment (`boring360`).

Same architecture as the staging app in `modal_app_staging.py` (web + durable StitchWorker + T4
GpuWorker); only the app name, volume and job dict differ. Users' photos are not archived here
(BORING360_KEEP_INPUTS=0) and /replay is off, so a production capture cannot be re-run.
Validate changes on staging first.

Deploy:  python -m modal deploy modal_app.py
"""

import os
import sys
from pathlib import Path

import modal

APP_NAME = "boring360"
GPU_KIND = os.environ.get("BORING360_GPU_KIND", "T4")
LIGHTGLUE_COMMIT = "5a650c444718caffc2669dc0094cde908f42dd73"  # pinned for reproducible builds
ROOT_DIR = Path(__file__).resolve().parent
MODAL_STORAGE_ROOT = "/data/boring360"

STITCH_CPU_CORES = 4.0
STITCH_MEMORY_MB = 8192
GPU_CPU_CORES = 2.0
GPU_MEMORY_MB = 8192
# 3 s since 2026-12-10 (was 15). A 4K/8K ai_stitcher job makes one GPU call, so a lone scan paid the
# whole idle window. Staging trial on c14c9f2571bb: ~INR 0.81 -> 0.66 per lone scan, same output.
GPU_SCALEDOWN_SEC = 3
STITCH_SCALEDOWN_SEC = 2
# Since 2026-12-20 (was 2 cores / 4 GiB / 120 s idle). Staging ran 50 users at once on this size.
WEB_CPU_CORES = 1.0
WEB_MEMORY_MB = 2048
WEB_SCALEDOWN_SEC = 30

# Spend guards (same as staging). Container caps bound the burn rate: even if flooded, at most 5
# stitch workers (4 CPU / 8 GiB), 2 T4 workers and 2 web containers run at once: $1.27 + $1.40 +
# $0.13 = about $2.8/hour at Modal's Dec 2026 rates. Jobs beyond the cap wait in Modal's queue.
# Timeouts bound one job: the slowest production job on record took 282 s (4K, Hugin) and the
# longest GPU call 64 s. A failed stitch is caught in app._run_stitch_job and never retried;
# Modal's single retry only covers a crashed or timed-out container.
STITCH_MAX_CONTAINERS = 5
GPU_MAX_CONTAINERS = 2
WEB_MAX_CONTAINERS = 2
STITCH_TIMEOUT_SEC = 480
GPU_TIMEOUT_SEC = 180

app = modal.App(APP_NAME)

outputs_volume = modal.Volume.from_name("boring360-outputs", create_if_missing=True)
jobs_dict = modal.Dict.from_name("boring360-jobs", create_if_missing=True)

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
    # Exact versions of the live server on 2026-12-18 (pip freeze), so a rebuilt image gives the same scans.
    .pip_install(
        "aiohappyeyeballs==2.7.1",
        "aiohttp==3.14.5",
        "aiosignal==1.4.0",
        "annotated-types==0.8.0",
        "anyio==4.16.0",
        "attrs==26.1.0",
        "blinker==1.9.0",
        "cbor2==5.9.0",
        "certifi==2026.11.20",
        "cffi==2.1.1",
        "charset-normalizer==3.5.3",
        "click==8.5.1",
        "contourpy==1.4.0",
        "cryptography==51.0.1",
        "cuda-bindings==13.5.0",
        "cuda-pathfinder==1.9.1",
        "cuda-toolkit==13.2.2",
        "cycler==0.12.1",
        "distro==1.9.0",
        "filelock==4.3.2",
        "Flask==3.1.3",
        "flask-cors==6.0.5",
        "flatbuffers==25.12.19",
        "fonttools==4.69.1",
        "frozenlist==1.8.0",
        "fsspec==2026.9.0",
        "google-auth==2.63.3",
        "google-genai==3.7.0",
        "grpclib==0.4.9",
        "h11==0.16.0",
        "h2==4.4.1",
        "hpack==4.2.0",
        "httpcore==1.0.9",
        "httpcore2==2.17.1",
        "httpx==0.29.0",
        "httpx2==2.17.1",
        "hyperframe==6.1.0",
        "idna==3.21",
        "itsdangerous==2.2.0",
        "Jinja2==3.1.6",
        "kiwisolver==1.5.1",
        "kornia==0.9.2",
        "kornia_rs==0.2.0",
        "MarkupSafe==3.0.4",
        "matplotlib==3.11.2",
        "mpmath==1.3.0",
        "multidict==7.1.0",
        "networkx==3.7",
        "numpy==2.5.5",
        "nvidia-cublas==13.4.1.3",
        "nvidia-cuda-cccl==13.3.5.0.6",
        "nvidia-cuda-cupti==13.2.86",
        "nvidia-cuda-nvrtc==13.2.86",
        "nvidia-cuda-runtime==13.2.86",
        "nvidia-cudnn-cu13==9.26.0.51",
        "nvidia-cufft==12.2.0.57",
        "nvidia-cufile==1.17.1.22",
        "nvidia-cusolver==12.2.0.11",
        "nvidia-cusparse==12.7.10.12",
        "nvidia-cusparselt-cu13==0.8.1",
        "nvidia-ml-py==13.615.71",
        "nvidia-nccl-cu13==2.30.7",
        "nvidia-nvjitlink==13.5.37",
        "nvidia-nvshmem-cu13==3.7.2",
        "nvidia-nvtx==13.2.86",
        "onnxruntime==1.32.0",
        "opencv-python==5.1.0.95",
        "opencv-python-headless==5.1.0.95",
        "packaging==26.3",
        "pillow==13.0.0",
        "polars==2.2.0",
        "polars-runtime-32==2.2.0",
        "propcache==0.5.4",
        "protobuf==7.36.2",
        "psutil==7.2.2",
        "pyasn1==0.6.5",
        "pyasn1_modules==0.4.2",
        "pycparser==3.12",
        "pydantic==2.14.4",
        "pydantic_core==2.50.5",
        "pyparsing==3.3.3",
        "python-dateutil==4.0.0",
        "requests==2.34.2",
        "scipy==1.18.1",
        "setuptools==84.2.1",
        "sniffio==1.3.1",
        "sympy==1.14.0",
        "tenacity==9.1.4",
        "torch==2.15.0",
        "torchvision==0.29.2",
        "triton==3.9.0",
        "truststore==0.10.5",
        "typing-inspection==0.4.5",
        "typing_extensions==4.16.0",
        "tzdata==2026.6",
        "ultralytics==8.4.226",
        "ultralytics-platform==0.1.132",
        "ultralytics-thop==2.2.5",
        "urllib3==2.8.0",
        "uv==0.13.6",
        "websockets==17.4",
        "Werkzeug==3.1.9",
        "wheel==0.48.0",
        "yarl==1.25.1",
    )
    .run_commands(
        "pip install --no-deps simple-lama-inpainting==0.1.2 fire==0.7.1",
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
            "BORING360_WEB_CPU_CORES": str(STITCH_CPU_CORES),
            "BORING360_WEB_MEM_GIB": str(STITCH_MEMORY_MB / 1024),
            "BORING360_GPU_CPU_CORES": str(GPU_CPU_CORES),
            "BORING360_GPU_MEM_GIB": str(GPU_MEMORY_MB / 1024),
            "AI_ENHANCE_TIMEOUT_SEC": "120",
            # 4K jobs use the in-house engine (native 4096x2048, no RealESRGAN). Re-enabled
            # 2026-12-03 after job 56b8b0ff4994 (4.3% black holes): focal scale is now bounded and
            # any sphere under 99.5% coverage (or any other ai_stitcher failure) falls back to
            # Hugin inside _run_stitch_job. Since 2026-12-06 (Lab promoted to the main app) 2.5K
            # also runs on it, as on staging: Hugin's 2.5K ghosted sofas/glass/tiles.
            "BORING360_STITCH_ENGINE": "ai",
            "BORING360_STITCH_ENGINE_4K": "ai",
            # 8K (8192x4096) is the app default since 2026-12-19; a 4K copy comes from the same stitch.
            "BORING360_ALLOW_8K": "1",
            # Face / number plate blur (privacy_blur.py): OFF since 2026-12-21, the user's decision.
            # The privacy policy makes users responsible for the people in their panoramas instead.
            "BORING360_PRIVACY_BLUR": "0",
            # Clean-floor fill is a staging trial, not approved for production: keep it off.
            "BORING360_AI_FLOOR_FILL": "0",
            # Off since 2026-12-18: the public privacy policy says uploaded photos are deleted after
            # stitching. A production capture can therefore not be re-run; debug on staging.
            "BORING360_KEEP_INPUTS": "0",
            "BORING360_REPLAY": "0",
            # LoFTR only where LightGlue left a frame poorly linked (see matching.py); validated on
            # staging 2026-12-06: 4K under INR 1/job with the same output as policy "all"
            "BORING360_LOFTR_POLICY": "weak",
            # queue position / wait estimate shown in the app (one stitch per worker container)
            "BORING360_STITCH_SLOTS": str(STITCH_MAX_CONTAINERS),
            # Sign-in check (app.py): "optional" until every tester runs the build that sends the
            # Firebase token, then "required". Daily limit 0 = off for employee testing; 10 after launch.
            "BORING360_AUTH_MODE": "optional",
            "BORING360_FIREBASE_PROJECT_ID": "boring360",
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
class GpuWorker:
    @modal.enter(snap=True)
    def load_weights(self) -> None:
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

    @modal.method()
    def match_frames(self, images: list[bytes], pairs: list[tuple[int, int]]) -> dict:
        import deep_matcher

        return deep_matcher.match_frames(images, [tuple(p) for p in pairs])

    @modal.method()
    def warm(self) -> str:
        """Called once right after every deploy (scripts/warm_gpu.py): the first start of a new
        deploy builds the memory snapshot and took 67-110 s, billed to whichever user scanned
        first (prod 85960cbf29bb: 1.92 INR vs 0.7 for a normal cold start)."""
        return "ok"

    @modal.method()
    def match_frames_ai(self, images: list[bytes], pairs: list[tuple[int, int]]):
        """ai_stitcher engine: ALIKED+LightGlue with LoFTR fallback (returns a MatchReport)."""
        import cv2
        import numpy as np
        from ai_stitcher import matching as ai_matching

        decoded = [cv2.imdecode(np.frombuffer(b, dtype=np.uint8), cv2.IMREAD_COLOR) for b in images]
        return ai_matching.match_deep(decoded, [tuple(p) for p in pairs], device="cuda")

    @modal.method()
    def enhance(self, png_bytes: bytes, is_full_360: bool, target_width: int, quality_mode: str):
        import cv2
        import numpy as np

        bgr = cv2.imdecode(np.frombuffer(png_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError("Could not decode panorama bytes.")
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
        self.app_module.configure_gpu_worker(gpu)
        import ai_stitcher

        ai_stitcher.configure_remote_matcher(lambda images, pairs: gpu.match_frames_ai.remote(images, pairs))

    @modal.method()
    def run(self, job_args: list) -> None:
        self.app_module._reload_modal_storage()
        try:
            self.app_module._run_stitch_job(*job_args)
        finally:
            self.app_module._commit_modal_storage()


@app.function(
    image=image,
    cpu=0.5,
    memory=2048,
    timeout=300,
    max_containers=1,
    schedule=modal.Cron("17 */6 * * *"),
    volumes={MODAL_STORAGE_ROOT: outputs_volume},
)
def cleanup() -> dict:
    """Every 6 hours: delete photos of abandoned or cut-off scans, week-old panoramas, expired links."""
    _use_shared_storage_env()

    import app as app_module

    app_module.configure_modal_persistence(jobs_dict=jobs_dict, storage_volume=outputs_volume)
    return app_module.cleanup_storage()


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
    app_module.configure_gpu_worker(GpuWorker())
    app_module.configure_job_launcher(lambda *args: StitchWorker().run.spawn(list(args)))
    return app_module.app
