"""Quick look at the sphere while the full-resolution panorama is still being made.

As soon as the frames are aligned, the sphere's layout is known; the rest of a scan (8K warp, seams,
multi-band blend, floor fill: about 55 of ~100 s) only makes it look good. This draws the aligned
frames at viewer size with a plain feathered blend, so the app can show the scene ~45 s earlier.
It never changes the final panorama: the engine calls it on copies, and any error is only logged.

Same canvas orientation as engine.stitch (world rotation, wrap padding, anchor yaw at the centre),
so the preview and the final panorama line up.
"""
from __future__ import annotations

import math
import os

import cv2
import numpy as np

from . import compose, poses

PREVIEW_WIDTH = int(os.environ.get("BORING360_QUICK_PREVIEW_WIDTH", "2048"))
_OVERSAMPLE = 1.0       # source pixels per canvas pixel (a preview needs no more)
_FEATHER_MAX_PX = 48.0  # cap on the distance-to-edge weight, so overlaps blend over ~this width
_OPERATOR_WEIGHT = 0.02  # photographer pixels only show where no other frame covers the spot


def render(images: list[np.ndarray], f_full: list[float], sizes: list[tuple[int, int]],
           Rs: list[np.ndarray], fscale: float, dist: poses.Distortion, anchor: int,
           avoid_fn=None, out_w: int = PREVIEW_WIDTH) -> np.ndarray:
    """BGR uint8 equirectangular panorama, out_w x out_w/2, holes filled."""
    W = out_w - out_w % 2
    H = W // 2
    canvas_scale = W / (2 * math.pi)
    pad = int(W * 0.125)
    R_world, _ = compose.plan_world_rotation(Rs, anchor)

    small, Ks = [], []
    for im, f, (w, h) in zip(images, f_full, sizes):
        s = min(1.0, _OVERSAMPLE * canvas_scale / (f * fscale))
        sw, sh = max(8, int(round(w * s))), max(8, int(round(h * s)))
        small.append(cv2.resize(im, (sw, sh), interpolation=cv2.INTER_AREA) if s < 1 else im.copy())
        Ks.append(poses.K_matrix(f * fscale * sw / w, sw, sh))
    R_canvas = [R_world @ R for R in Rs]
    avoid = avoid_fn([(im.shape[1], im.shape[0]) for im in small], Ks, R_canvas) if avoid_fn else None
    items, cw, ch = compose.warp_all(small, Ks, R_canvas, W, pad, dist, cv2.INTER_LINEAR, avoid=avoid)
    del small
    try:
        compose.compensate_exposure(items, cw, work_width=512, mode="gain")
    except Exception:
        pass  # brightness steps are acceptable in a preview

    acc = np.zeros((ch, cw, 3), np.float32)
    wsum = np.zeros((ch, cw), np.float32)
    for it in items:
        wgt = cv2.distanceTransform((it.mask > 0).astype(np.uint8), cv2.DIST_L2, 3)
        np.minimum(wgt, _FEATHER_MAX_PX, out=wgt)
        if it.avoid is not None:
            wgt[it.avoid > 0] *= _OPERATOR_WEIGHT
        h, w = it.mask.shape
        acc[it.y:it.y + h, it.x:it.x + w] += it.img.astype(np.float32) * wgt[..., None]
        wsum[it.y:it.y + h, it.x:it.x + w] += wgt

    pano = (acc[:, pad:pad + W] / np.maximum(wsum[:, pad:pad + W], 1e-6)[..., None]).clip(0, 255).astype(np.uint8)
    valid = wsum[:, pad:pad + W] > 0
    anchor_u = compose._yaw_of(R_world @ Rs[anchor])
    shift = int(round(W / 2 - (anchor_u * canvas_scale + W / 2)))
    pano = np.roll(pano, shift, axis=1)
    valid = np.roll(valid, shift, axis=1)

    if not valid.all():
        sw, sh = W // 4, H // 4
        sm = cv2.resize(pano, (sw, sh), interpolation=cv2.INTER_AREA)
        hole = cv2.resize((~valid).astype(np.uint8) * 255, (sw, sh), interpolation=cv2.INTER_NEAREST)
        up = cv2.resize(cv2.inpaint(sm, hole, 3, cv2.INPAINT_TELEA), (W, H), interpolation=cv2.INTER_LINEAR)
        pano[~valid] = up[~valid]
    return pano
