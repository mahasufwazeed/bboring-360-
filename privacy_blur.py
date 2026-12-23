"""
Blur faces and vehicle number plates in a finished 360 panorama.

Runs on the CPU after the last step that changes the picture and before any copy of it is written, so
the saved panorama, the viewer copy and shared links all come from the blurred file.

The panorama is looked at through overlapping flat views (detectors are trained on normal photos, not
on stretched 360 ones). Faces: YuNet (MIT). Plates: LPD-YuNet (Apache-2.0), run only on a zoomed-in crop
of each vehicle that the server's YOLO model finds: on a whole scene it also "finds" clocks, wall writing
and entire rooms (19 Dec 2026, 20 of our own scans). Licences: LICENSES/THIRD_PARTY_NOTICES.md.

Detection is never perfect: a face or plate that is tiny, dark, turned away or half hidden can be missed.
"""

from __future__ import annotations

import logging
import os
import threading
from itertools import product
from pathlib import Path
from typing import Any

import cv2
import numpy as np

logger = logging.getLogger(__name__)

FACE_MODEL = "face_detection_yunet_2023mar.onnx"
PLATE_MODEL = "license_plate_detection_lpd_yunet_2023mar.onnx"

VIEW_FOV_DEG = 60.0
VIEW_PX = 960
VIEW_YAWS = range(0, 360, 40)
# Faces and plates sit around the horizon; straight up and down hold neither.
VIEW_PITCHES = (-32.0, 0.0, 32.0)

FACE_MIN_SCORE = float(os.environ.get("BORING360_FACE_MIN_SCORE", "0.7"))
PLATE_MIN_SCORE = float(os.environ.get("BORING360_PLATE_MIN_SCORE", "0.5"))
VEHICLE_MIN_SCORE = float(os.environ.get("BORING360_VEHICLE_MIN_SCORE", "0.25"))
VEHICLE_CLASSES = [2, 3, 5, 7]  # COCO: car, motorcycle, bus, truck
PLATE_CROP_PX = 640
PLATE_MAX_ZOOM = 5.0
# A plate's width as a share of its vehicle's longer side, and its width / height.
PLATE_WIDTH_SHARE = (0.03, 0.55)
PLATE_ASPECT = (0.7, 7.0)
# Larger than this share of a view is a wall poster or a false hit, not a passer-by.
MAX_BOX_SHARE = 0.6

_lock = threading.Lock()
_models: dict[str, Any] = {}


def _weights_dir() -> Path:
    folder = Path(__file__).resolve().parent / "weights" / "privacy"
    if not (folder / FACE_MODEL).is_file():
        raise FileNotFoundError(f"{FACE_MODEL} not found in {folder}")
    return folder


class _PlateDetector:
    """Decoder for LPD-YuNet's raw output (after opencv_zoo's lpd_yunet.py)."""

    MIN_SIZES = ((10, 16, 24), (32, 48), (64, 96), (128, 192, 256))
    STEPS = (8, 16, 32, 64)

    def __init__(self, path: Path, size: int):
        self.net = cv2.dnn.readNet(str(path))
        self.size = size
        half = (size + 1) // 2 // 2
        priors = []
        for sizes, step in zip(self.MIN_SIZES, self.STEPS):
            half //= 2
            for i, j in product(range(half), range(half)):
                priors += [((j + 0.5) * step, (i + 0.5) * step, s) for s in sizes]
        self.priors = np.array(priors, dtype=np.float32)

    def detect(self, view: np.ndarray, min_score: float) -> list[tuple[np.ndarray, float]]:
        self.net.setInput(cv2.dnn.blobFromImage(view))
        loc, conf, iou = self.net.forward(["loc", "conf", "iou"])
        scores = np.sqrt(conf[:, 1] * np.clip(iou[:, 0], 0.0, 1.0))
        keep = np.flatnonzero(scores >= min_score)
        if keep.size == 0:
            return []
        centre, size = self.priors[keep, :2], self.priors[keep, 2:3]
        corners = np.stack([centre + loc[keep, a : a + 2] * 0.1 * size for a in (4, 6, 10, 12)], axis=1)
        low, high = corners.min(axis=1), corners.max(axis=1)
        boxes = np.hstack([low, high - low])
        picked = cv2.dnn.NMSBoxes(boxes.tolist(), scores[keep].tolist(), min_score, 0.3)
        return [(boxes[i], float(scores[keep][i])) for i in np.array(picked).reshape(-1)]


def load_models(vehicle_model: Any = None) -> None:
    """Load the detectors (once per container, before its memory snapshot). `vehicle_model` is the
    already loaded ultralytics YOLO; without it plates are not looked for."""
    with _lock:
        if vehicle_model is not None:
            _models["vehicle"] = vehicle_model
        if "plate" in _models:
            return
        folder = _weights_dir()
        _models["face"] = cv2.FaceDetectorYN.create(
            str(folder / FACE_MODEL), "", (VIEW_PX, VIEW_PX), FACE_MIN_SCORE, 0.3, 500
        )
        _models["plate"] = _PlateDetector(folder / PLATE_MODEL, PLATE_CROP_PX)


def _view_to_world(yaw_deg: float, pitch_deg: float) -> np.ndarray:
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    turn = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    tilt = np.array([[1, 0, 0], [0, np.cos(pitch), np.sin(pitch)], [0, -np.sin(pitch), np.cos(pitch)]])
    return turn @ tilt


def _lon_lat(points: np.ndarray, rotation: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """View pixels (x right, y down) -> longitude and latitude in radians."""
    focal = VIEW_PX / 2 / np.tan(np.radians(VIEW_FOV_DEG) / 2)
    centred = (points - (VIEW_PX - 1) / 2) / focal
    rays = np.stack([centred[..., 0], -centred[..., 1], np.ones(centred.shape[:-1])], axis=-1) @ rotation.T
    return np.arctan2(rays[..., 0], rays[..., 2]), np.arctan2(rays[..., 1], np.hypot(rays[..., 0], rays[..., 2]))


def _render_view(pano: np.ndarray, rotation: np.ndarray, vaov: float) -> np.ndarray:
    h, w = pano.shape[:2]
    grid = np.stack(np.meshgrid(np.arange(VIEW_PX), np.arange(VIEW_PX)), axis=-1).astype(np.float64)
    lon, lat = _lon_lat(grid, rotation)
    x = (lon / (2 * np.pi) + 0.5) * w - 0.5
    y = (0.5 - lat / np.radians(vaov)) * h - 0.5
    view = cv2.remap(pano, x.astype(np.float32), np.clip(y, 0, h - 1).astype(np.float32), cv2.INTER_CUBIC,
                     borderMode=cv2.BORDER_WRAP)
    view[(y < -0.5) | (y > h - 0.5)] = 0
    return view


def _box_on_pano(box: np.ndarray, rotation: np.ndarray, w: int, h: int, vaov: float) -> tuple[float, float, float, float]:
    """A box in a view -> centre x, centre y, width, height in panorama pixels."""
    x, y, bw, bh = (float(v) for v in box)
    t = np.linspace(0, 1, 9)
    edge = np.concatenate([
        np.stack([x + bw * t, np.full(9, y)], 1), np.stack([x + bw * t, np.full(9, y + bh)], 1),
        np.stack([np.full(9, x), y + bh * t], 1), np.stack([np.full(9, x + bw), y + bh * t], 1),
    ])
    lon, lat = _lon_lat(edge, rotation)
    middle, _ = _lon_lat(np.array([[x + bw / 2, y + bh / 2]]), rotation)
    off = (lon - middle + np.pi) % (2 * np.pi) - np.pi  # stays whole across the 180 degree seam
    px = ((middle[0] + off) / (2 * np.pi) + 0.5) * w
    py = (0.5 - lat / np.radians(vaov)) * h
    return (px.min() + px.max()) / 2, (py.min() + py.max()) / 2, float(np.ptp(px)), float(np.ptp(py))


def _plates_on_vehicles(view: np.ndarray) -> list[tuple[np.ndarray, float]]:
    """Vehicles first, then plates on a zoomed-in crop of each."""
    if "vehicle" not in _models:
        return []
    boxes = _models["vehicle"].predict(
        view, imgsz=VIEW_PX, conf=VEHICLE_MIN_SCORE, classes=VEHICLE_CLASSES, device="cpu", verbose=False
    )[0].boxes
    found = []
    for x0, y0, x1, y1 in (boxes.xyxy.cpu().numpy() if boxes is not None else []):
        longer = max(x1 - x0, y1 - y0)
        if longer < 24:
            continue  # its plate would be a pixel or two
        pad = 0.08 * longer
        left, top = int(max(0, x0 - pad)), int(max(0, y0 - pad))
        crop = view[top : int(y1 + pad) + 1, left : int(x1 + pad) + 1]
        zoom = min(PLATE_MAX_ZOOM, PLATE_CROP_PX / max(crop.shape[:2]))
        crop = cv2.resize(crop, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_CUBIC if zoom > 1 else cv2.INTER_AREA)
        crop = crop[:PLATE_CROP_PX, :PLATE_CROP_PX]
        square = np.zeros((PLATE_CROP_PX, PLATE_CROP_PX, 3), np.uint8)
        square[: crop.shape[0], : crop.shape[1]] = crop
        for (bx, by, bw, bh), score in _models["plate"].detect(square, PLATE_MIN_SCORE):
            share, aspect = bw / zoom / longer, bw / max(1.0, bh)
            if PLATE_WIDTH_SHARE[0] <= share <= PLATE_WIDTH_SHARE[1] and PLATE_ASPECT[0] <= aspect <= PLATE_ASPECT[1]:
                found.append((np.array([left + bx / zoom, top + by / zoom, bw / zoom, bh / zoom]), score))
    return found


def find_private_areas(pano: np.ndarray, vaov: float = 180.0) -> list[dict[str, Any]]:
    """Faces and plates of a full 360 panorama as boxes in its pixels (centre x may wrap)."""
    load_models()
    h, w = pano.shape[:2]
    found: list[dict[str, Any]] = []
    with _lock:
        for pitch in VIEW_PITCHES:
            for yaw in VIEW_YAWS:
                rotation = _view_to_world(yaw, pitch)
                view = _render_view(pano, rotation, vaov)
                _, faces = _models["face"].detect(view)
                hits = [("face", f[:4], float(f[14])) for f in (faces if faces is not None else [])]
                if pitch <= 0:  # no vehicles overhead
                    hits += [("plate", b, s) for b, s in _plates_on_vehicles(view)]
                for kind, box, score in hits:
                    if max(box[2], box[3]) > MAX_BOX_SHARE * VIEW_PX or min(box[2], box[3]) < 2:
                        continue
                    cx, cy, bw, bh = _box_on_pano(box, rotation, w, h, vaov)
                    found.append({"kind": kind, "cx": cx % w, "cy": cy, "w": bw, "h": bh, "score": score})
    return found


def _merge_same(found: list[dict[str, Any]], w: int) -> list[dict[str, Any]]:
    """Views overlap, so one face is usually found several times: one area per face or plate.

    Blurring every copy widened the blur well past the face (21 Dec 2026, user's office scan), so
    each group becomes one area: its centre averaged (across the 360 seam too), its size the median.
    """
    groups: list[list[dict[str, Any]]] = []
    for item in sorted(found, key=lambda a: -a["score"]):
        for group in groups:
            first = group[0]
            dx = abs((item["cx"] - first["cx"] + w / 2) % w - w / 2)
            if item["kind"] == first["kind"] and dx < (item["w"] + first["w"]) / 3 and \
                    abs(item["cy"] - first["cy"]) < (item["h"] + first["h"]) / 3:
                group.append(item)
                break
        else:
            groups.append([item])
    merged = []
    for group in groups:
        first = group[0]
        offsets = [(a["cx"] - first["cx"] + w / 2) % w - w / 2 for a in group]
        merged.append({
            "kind": first["kind"],
            "cx": (first["cx"] + float(np.mean(offsets))) % w,
            "cy": float(np.mean([a["cy"] for a in group])),
            "w": float(np.median([a["w"] for a in group])),
            "h": float(np.median([a["h"] for a in group])),
            "score": first["score"],
        })
    return merged


def blur_areas(pano: np.ndarray, areas: list[dict[str, Any]]) -> np.ndarray:
    """Blur each area beyond recognition, with a soft edge. Everything else keeps its exact pixels."""
    out = pano.copy()
    h, w = pano.shape[:2]
    for area in areas:
        face = area["kind"] == "face"
        # the detectors' boxes are tight: a little more for the chin and ears, not the whole head
        # (0.68 / 0.72 with a 1.35 fade smeared up to 1.8 face widths of background, 21 Dec 2026)
        half_w = max(3.0, area["w"] * (0.58 if face else 0.62))
        half_h = max(3.0, area["h"] * (0.64 if face else 0.75))
        pad = 1.15
        xs = np.arange(int(area["cx"] - half_w * pad), int(area["cx"] + half_w * pad) + 2)
        ys = np.arange(max(0, int(area["cy"] - half_h * pad)), min(h, int(area["cy"] + half_h * pad) + 2))
        if ys.size < 2 or xs.size < 2 or xs.size >= w:
            continue
        patch = out[np.ix_(ys, xs % w)]
        # down to a few blocks, then smooth: the detail is gone, not just spread out
        blocks = (min(5, xs.size), min(5, ys.size)) if face else (min(6, xs.size), min(3, ys.size))
        flat = cv2.resize(cv2.resize(patch, blocks, interpolation=cv2.INTER_AREA), (xs.size, ys.size),
                          interpolation=cv2.INTER_CUBIC)
        dx = np.abs(xs - area["cx"]) / half_w
        dy = np.abs(ys - area["cy"]) / half_h
        power = 2.0 if face else 6.0  # an oval for faces, a rounded box for plates
        distance = (dx[None, :] ** power + dy[:, None] ** power) ** (1 / power)
        alpha = np.clip((pad - distance) / (pad - 1.0), 0.0, 1.0)[..., None]
        out[np.ix_(ys, xs % w)] = np.rint(patch * (1 - alpha) + flat * alpha).astype(np.uint8)
    return out


def blur_panorama_file(path: Path, is_full_360: bool, vaov: float, jpeg_quality: int = 95) -> dict[str, Any]:
    """Blur the panorama in place. The file is only rewritten when something was found."""
    if not is_full_360:
        return {"applied": False, "reason": "not a full 360"}
    pano = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if pano is None:
        raise ValueError("could not read the panorama")
    found = find_private_areas(pano, vaov)
    unique = _merge_same(found, pano.shape[1])
    report = {
        "applied": bool(found),
        "faces": sum(a["kind"] == "face" for a in unique),
        "plates": sum(a["kind"] == "plate" for a in unique),
    }
    if found:
        tmp = path.with_name(f"{path.stem}.blur.jpg")
        if not cv2.imwrite(str(tmp), blur_areas(pano, unique), [cv2.IMWRITE_JPEG_QUALITY, jpeg_quality]):
            tmp.unlink(missing_ok=True)
            raise OSError("could not write the blurred panorama")
        os.replace(tmp, path)
    return report
