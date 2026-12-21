"""Clean floor under the camera: AI fill in a top-down view instead of a logo sticker.

The floor straight below the phone is seen only by the floor-down shots, which also see the
photographer (feet, chair) and the phone's own shadow; production covers that spot with a round
logo (nadir.py) and repaints the rest of the operator zone in the equirect image (engine
fill_operator_zone). Near the nadir the equirect image is stretched sideways by 1/cos(lat), so a
fill done there is either low resolution or streaky.

Here the floor round the nadir is projected to a flat top-down (gnomonic) view, where the floor
looks like a floor at its true scale and straight edges stay straight; the inpainter (LaMa in
production) fills the disc under the camera plus every operator-only pixel in that view at about
the panorama's own resolution, and the fill is projected back with a feathered edge. LaMa extends
the surrounding floor texture; it does not add objects.
"""
from __future__ import annotations

import math
import os
from typing import Callable

import cv2
import numpy as np

FLOOR_FILL = os.environ.get("BORING360_AI_FLOOR_FILL", "0") == "1"
# Disc under the camera that is always repainted (degrees from straight down): the same spot the
# logo used to cover.
FLOOR_DISC_DEG = float(os.environ.get("BORING360_AI_FLOOR_DISC_DEG", "14"))
# Context round the fill: the view reaches this far past the outermost filled pixel.
FLOOR_CONTEXT_DEG = float(os.environ.get("BORING360_AI_FLOOR_CONTEXT_DEG", "12"))
FLOOR_MAX_VIEW_DEG = float(os.environ.get("BORING360_AI_FLOOR_MAX_VIEW_DEG", "68"))
# Longest side of the top-down view fed to the inpainter (LaMa time and memory grow with area).
FLOOR_MAX_PX = int(os.environ.get("BORING360_AI_FLOOR_MAX_PX", "2048"))
FLOOR_FEATHER_PX = float(os.environ.get("BORING360_AI_FLOOR_FEATHER_PX", "6"))
# Size LaMa works at (it is trained on ~512 px crops); the result is upscaled and given grain.
FLOOR_LAMA_PX = int(os.environ.get("BORING360_AI_FLOOR_LAMA_PX", "576"))
FLOOR_GRAIN_SIGMA = float(os.environ.get("BORING360_AI_FLOOR_GRAIN_SIGMA", "2.5"))


def _borrow_grain(filled: np.ndarray, view: np.ndarray, hole: np.ndarray) -> tuple[np.ndarray, int]:
    """Add the floor's fine detail (high-pass below FLOOR_GRAIN_SIGMA) to the upscaled fill.
    The grain is built from many small overlapping patches picked at random from clean, textured
    floor in the view (no hole, no strong edges such as legs, cables or tile joints), blended with
    a smooth window, so no object is copied in and no patch edge shows."""
    S = view.shape[0]
    f = view.astype(np.float32)
    hp = f - cv2.GaussianBlur(f, (0, 0), FLOOR_GRAIN_SIGMA)
    # objects are edges at a coarser scale than the grain: a speckled floor is all fine high-pass,
    # so judging by the fine scale left no grain to copy (9db229d9f815)
    g8 = cv2.GaussianBlur(cv2.cvtColor(view, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 3.0)
    edge = cv2.magnitude(cv2.Sobel(g8, cv2.CV_32F, 1, 0), cv2.Sobel(g8, cv2.CV_32F, 0, 1))
    if hole.all() or not hole.any():
        return filled, 0
    lim = 4.0 * float(np.median(edge[~hole])) + 1.0
    strong = cv2.dilate((edge > lim).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    P = max(16, int(round(S / 24.0)) // 2 * 2)
    ok = (~(strong | hole)).astype(np.float32)
    # a source patch must be wholly clean and well inside the view
    full = cv2.boxFilter(ok, -1, (P, P), normalize=True) > 0.999
    m = P // 2 + 1
    full[:m], full[-m:], full[:, :m], full[:, -m:] = False, False, False, False
    energy = cv2.boxFilter(np.abs(hp).mean(axis=2), -1, (P, P))
    cy, cx = np.nonzero(full)
    if len(cx) < 8:
        return filled, 0
    # textured patches only: blurred floor (older fills, motion blur) would give weak grain
    e = energy[cy, cx]
    keep = e >= np.median(e)
    cy, cx = cy[keep], cx[keep]
    rng = np.random.default_rng(12345)
    win = np.outer(np.hanning(P + 2)[1:-1], np.hanning(P + 2)[1:-1]).astype(np.float32)[..., None]
    acc = np.zeros_like(hp)
    wsq = np.zeros(hp.shape[:2] + (1,), np.float32)
    ys, xs = np.nonzero(hole)
    y0, y1 = max(0, ys.min() - P), min(S - P, ys.max() + 1)
    x0, x1 = max(0, xs.min() - P), min(S - P, xs.max() + 1)
    n = 0
    for ty in range(y0, y1 + 1, P // 2):
        for tx in range(x0, x1 + 1, P // 2):
            if not hole[ty:ty + P, tx:tx + P].any():
                continue
            k = rng.integers(len(cx))
            sy, sx = cy[k] - P // 2, cx[k] - P // 2
            acc[ty:ty + P, tx:tx + P] += win * hp[sy:sy + P, sx:sx + P]
            wsq[ty:ty + P, tx:tx + P] += win * win
            n += 1
    # independent zero-mean patches: dividing by sqrt(sum w^2) keeps the grain's strength
    g = acc / np.sqrt(np.maximum(wsq, 1e-6))
    out = filled.astype(np.float32)
    out[hole] += g[hole]
    return out.clip(0, 255).astype(np.uint8), n


def _view_maps(W: int, H: int, S: int, f: float):
    """For a top-down view S x S with focal f (px), the panorama coordinates of each view pixel.
    View axes: u right, v down; direction = (u, 1, v) with +y pointing at the ground."""
    c = (S - 1) / 2.0
    u = (np.arange(S, dtype=np.float32) - c) / f
    uu, vv = np.meshgrid(u, u)
    r = np.sqrt(1.0 + uu * uu + vv * vv)
    lat = -np.arcsin(1.0 / r)                  # below the horizon
    lon = np.arctan2(uu, vv)
    mx = ((lon / (2 * math.pi) + 0.5) * W - 0.5).astype(np.float32)
    my = ((0.5 - lat / math.pi) * H - 0.5).astype(np.float32)
    return mx % W, my


def _pano_to_view(H: int, W: int, y0: int, S: int, f: float):
    """For panorama rows y0..H, the view coordinates of each pixel (rows above the horizon are
    never reached because y0 is below it)."""
    ys = (np.arange(y0, H, dtype=np.float32) + 0.5) / H
    xs = (np.arange(W, dtype=np.float32) + 0.5) / W
    lat = (0.5 - ys) * math.pi
    lon = (xs - 0.5) * 2 * math.pi
    LON, LAT = np.meshgrid(lon, lat)
    down = -np.sin(LAT)
    cl = np.cos(LAT)
    u = cl * np.sin(LON) / np.maximum(down, 1e-6)
    v = cl * np.cos(LON) / np.maximum(down, 1e-6)
    c = (S - 1) / 2.0
    return (c + f * u).astype(np.float32), (c + f * v).astype(np.float32)


def fill_floor(pano: np.ndarray, operator_only: np.ndarray | None,
               inpainter: Callable[[np.ndarray, np.ndarray], np.ndarray] | None) -> tuple[np.ndarray, dict]:
    """Repaint the disc under the camera and the operator-only pixels in a top-down view.
    `operator_only`: bool (H, W) map in panorama coordinates, or None. `inpainter(bgr, mask)`:
    LaMa in production; OpenCV Telea when None (tests). Never raises: on any failure the panorama
    comes back unchanged with the error in the info."""
    H, W = pano.shape[:2]
    info: dict = {"disc_deg": FLOOR_DISC_DEG}
    try:
        rows = np.arange(H, dtype=np.float32)
        nadir_deg = 180.0 * (H - (rows + 0.5)) / H        # degrees from straight down, per row
        zone = np.zeros((H, W), bool)
        zone[nadir_deg <= FLOOR_DISC_DEG] = True
        if operator_only is not None:
            zone |= operator_only & (nadir_deg < 89.0)[:, None]
        zone = cv2.dilate(zone.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        reach = float(nadir_deg[zone.any(axis=1)].max())
        view_deg = min(FLOOR_MAX_VIEW_DEG, reach + FLOOR_CONTEXT_DEG)
        info["fill_reach_deg"] = round(reach, 1)
        if reach > FLOOR_MAX_VIEW_DEG - 4:
            # an operator zone this close to the horizon would be stretched past use in a top-down
            # view: fill only what lies inside it, the rest keeps the production fill
            zone &= (nadir_deg <= FLOOR_MAX_VIEW_DEG - 4)[:, None]
            info["clipped_at_deg"] = FLOOR_MAX_VIEW_DEG - 4
        # focal: one view pixel = one panorama pixel at the nadir; shrink if the view is too big
        f = W / (2 * math.pi)
        # a multiple of 8: LaMa pads to 8 and the app's wrapper resizes its output back, which
        # would shift the fill by a pixel otherwise
        S = int(math.ceil(2 * f * math.tan(math.radians(view_deg)) / 8.0)) * 8
        if S > FLOOR_MAX_PX:
            f *= FLOOR_MAX_PX / S
            S = FLOOR_MAX_PX // 8 * 8
        mx, my = _view_maps(W, H, S, f)
        wide = np.concatenate([pano, pano[:, :1]], axis=1)   # wrap for the lon = 180 column
        view = cv2.remap(wide, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        zw = np.concatenate([zone, zone[:, :1]], axis=1).astype(np.uint8) * 255
        vmask = cv2.remap(zw, mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_REPLICATE)
        vmask = cv2.dilate(vmask, np.ones((3, 3), np.uint8))
        info.update(view_px=S, view_deg=round(view_deg, 1), fill_pct_of_view=round(100.0 * float((vmask > 0).mean()), 2))
        # LaMa is trained on ~512 px images: on the full 1.1K view it filled a big hole with a flat,
        # blurry patch (22283c931426, VM round 1). Run it near its own scale, then put back the
        # floor's fine grain (_borrow_grain): in the top-down view grain looks alike everywhere.
        k = min(1.0, FLOOR_LAMA_PX / S)
        ls = max(64, int(round(S * k / 8.0)) * 8)
        small = cv2.resize(view, (ls, ls), interpolation=cv2.INTER_AREA)
        msmall = (cv2.resize(vmask, (ls, ls), interpolation=cv2.INTER_AREA) > 0).astype(np.uint8) * 255
        filled = None
        if inpainter is not None:
            try:
                filled = inpainter(small, msmall)
                info["learned"] = True
            except Exception as exc:  # never lose the sphere over the inpainter
                info["learned_fill_error"] = str(exc)[:200]
        if filled is None:
            filled = cv2.inpaint(small, msmall, 5, cv2.INPAINT_TELEA)
        filled = cv2.resize(filled, (S, S), interpolation=cv2.INTER_CUBIC)
        filled, info["grain_patches"] = _borrow_grain(filled, view, vmask > 0)
        info["lama_px"] = ls
        # back to the panorama: only rows that can hold filled pixels
        y0 = int(np.nonzero(zone.any(axis=1))[0].min())
        px, py = _pano_to_view(H, W, y0, S, f)
        a = cv2.GaussianBlur((vmask > 0).astype(np.float32), (0, 0), FLOOR_FEATHER_PX)
        a = np.maximum(a, (vmask > 0).astype(np.float32))
        back = cv2.remap(filled, px, py, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        ab = cv2.remap(a, px, py, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)[..., None]
        out = pano.copy()
        band = out[y0:].astype(np.float32)
        out[y0:] = (band * (1 - ab) + back.astype(np.float32) * ab).clip(0, 255).astype(np.uint8)
        info["replaced_pct"] = round(100.0 * float((ab[..., 0] > 0.5).sum()) / (H * W), 3)
        return out, info
    except Exception as exc:  # pragma: no cover - defensive
        info["error"] = str(exc)[:200]
        return pano, info
