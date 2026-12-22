"""Spherical warp -> BlocksChannelsCompensator -> sharpness-aware GraphCutSeamFinder ->
MultiBandBlender, wrap-aware.

Canvas: cv2.PyRotationWarper("spherical", s) with s = W / (2*pi) maps longitude to
u in [-pi*s, pi*s] and colatitude to v in [0, pi*s], i.e. exactly one W x W/2 equirectangular
frame once shifted by +pi*s. Poles are handled by OpenCV's own ROI detection.

Wrap (0/360) handling: none of the cv2.detail seam finders or blenders know the canvas is
periodic. We work on an extended canvas [-P, W+P): any warped image touching the first or
last P columns gets a copy shifted by +/-W, so seams and blending see the true neighbours across
the wrap. After blending we keep one period [0, W). The world is also pre-rotated so the cut
falls through the middle of a horizon frame (one image owns both sides of the wrap), then the
result is rolled back with np.roll so the anchor frame's yaw sits at the canvas centre.
"""
from __future__ import annotations

import math
import os
from dataclasses import dataclass

import cv2
import numpy as np

from .poses import NO_DISTORTION, Distortion, distort_norm, pixel_rays, rot_y


@dataclass
class Warped:
    src: int            # index of the source frame
    x: int              # top-left on the extended canvas
    y: int
    img: np.ndarray     # uint8 BGR
    mask: np.ndarray    # uint8 0/255
    avoid: np.ndarray | None = None  # uint8 0/255: pixels this frame should give up when another frame covers them


def _yaw_of(R: np.ndarray) -> float:
    z = R[:, 2]
    return math.atan2(z[0], z[2])


def plan_world_rotation(Rs: list[np.ndarray], anchor: int) -> tuple[np.ndarray, float]:
    """Return (R_world, cut_yaw). The cut (u = +/-pi) goes through the centre of the most level
    frame whose yaw is closest to anchor + 180 deg."""
    anchor_yaw = _yaw_of(Rs[anchor])
    target = anchor_yaw + math.pi

    def level(R):  # small = optical axis near the horizon
        return abs(R[1, 2])

    cands = sorted(range(len(Rs)), key=lambda k: (level(Rs[k]) > 0.3, abs(math.remainder(_yaw_of(Rs[k]) - target, 2 * math.pi))))
    cut_yaw = _yaw_of(Rs[cands[0]])
    # world yaw `cut_yaw` -> u = +/-pi  <=>  rotate world by (pi - cut_yaw) about y
    return rot_y(math.pi - cut_yaw), cut_yaw


# --------------------------------------------------------------------------------------------
# Spherical warping.
#
# The projection is exactly cv2.detail.SphericalWarper's (SphericalProjector::mapBackward):
#   u = s * lon,  v = s * (pi - acos(y/r)),  ray_world = R * K^-1 * pixel
# but the destination ROI is computed here. OpenCV's SphericalWarper::detectResultRoi gets full
# spheres wrong: a zenith frame's ROI starts ~17% below the top instead of at the pole, and every
# frame whose border crosses the +/-pi cut gets a full-width ROI (the 0/360 wrap then has no true
# neighbours). We take each frame's longitude span relative to its own centre (so a frame across
# the cut gets an ROI that runs into the wrap padding) and extend pole-containing frames to the
# pole row and the full extended width. Pixel equivalence with cv2.PyRotationWarper on an
# ordinary frame is asserted in tests/test_engine.py.
# --------------------------------------------------------------------------------------------
def _r_max(K: np.ndarray, w: int, h: int) -> float:
    """Normalised radius of the frame corner (bounds the inverse distortion solve)."""
    return math.hypot(w / 2.0, h / 2.0) / K[0, 0]


def _border_rays(K: np.ndarray, w: int, h: int, dist: Distortion = NO_DISTORTION, step: int = 8) -> np.ndarray:
    xs = np.arange(0, w + 1, step, dtype=np.float64)
    ys = np.arange(0, h + 1, step, dtype=np.float64)
    pts = np.concatenate([np.c_[xs, np.zeros_like(xs)], np.c_[xs, np.full_like(xs, h)],
                          np.c_[np.zeros_like(ys), ys], np.c_[np.full_like(ys, w), ys]])
    return pixel_rays(pts, K, dist)


def _project(K: np.ndarray, cam: np.ndarray, dist: Distortion, r_max: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Camera-frame points (..., 3) -> pixel (px, py, ok) through the pinhole + radial model."""
    z = cam[..., 2]
    ok = z > 1e-6
    zs = np.where(ok, z, 1.0)
    xd, yd, ok_d = distort_norm(cam[..., 0] / zs, cam[..., 1] / zs, dist, r_max)
    return K[0, 0] * xd + K[0, 2], K[1, 1] * yd + K[1, 2], ok & ok_d


def _contains_dir(K: np.ndarray, R: np.ndarray, w: int, h: int, world_dir: np.ndarray,
                  dist: Distortion = NO_DISTORTION) -> bool:
    px, py, ok = _project(K, (R.T @ world_dir)[None], dist, _r_max(K, w, h))
    return bool(ok[0]) and 0 <= px[0] <= w and 0 <= py[0] <= h


def frame_roi(K: np.ndarray, R: np.ndarray, w: int, h: int, W: int, pad: int,
              dist: Distortion = NO_DISTORTION) -> tuple[int, int, int, int]:
    """(x0, y0, x1, y1) on the extended canvas, x may run past [0, W+2*pad) (wrap), clipped later."""
    s = W / (2 * math.pi)
    H = W // 2
    wr = _border_rays(K, w, h, dist) @ R.T
    lon = np.arctan2(wr[:, 0], wr[:, 2])
    v = s * (math.pi - np.arccos(np.clip(wr[:, 1] / np.linalg.norm(wr, axis=1), -1, 1)))
    north = _contains_dir(K, R, w, h, np.array([0.0, -1.0, 0.0]), dist)
    south = _contains_dir(K, R, w, h, np.array([0.0, 1.0, 0.0]), dist)
    y0 = 0 if north else max(0, int(math.floor(v.min())) - 1)
    y1 = H if south else min(H, int(math.ceil(v.max())) + 2)
    if north or south:
        return 0, y0, W + 2 * pad, y1
    c = R[:, 2]
    lon_c = math.atan2(c[0], c[2])
    rel = np.remainder(lon - lon_c + math.pi, 2 * math.pi) - math.pi
    x_c = lon_c * s + W / 2 + pad
    return int(math.floor(x_c + s * rel.min())) - 1, y0, int(math.ceil(x_c + s * rel.max())) + 2, y1


def remap_roi(img: np.ndarray, K: np.ndarray, R: np.ndarray, W: int, pad: int,
              roi: tuple[int, int, int, int], dist: Distortion = NO_DISTORTION,
              interp: int = cv2.INTER_LINEAR, extra: np.ndarray | None = None):
    """Returns (warped, inside_mask), plus the warped `extra` source mask when one is given."""
    x0, y0, x1, y1 = roi
    h, w = img.shape[:2]
    s = W / (2 * math.pi)
    xs = (np.arange(x0, x1, dtype=np.float64) - pad - W / 2) / s
    ys = np.arange(y0, y1, dtype=np.float64) / s
    lon, colat = np.meshgrid(xs, ys)  # colat measured from the north pole: v/s
    sin_c = np.sin(colat)
    world = np.stack([sin_c * np.sin(lon), -np.cos(colat), sin_c * np.cos(lon)], -1)
    cam = world @ R  # == (R^T world) per pixel
    px, py, ok = _project(K, cam, dist, _r_max(K, w, h))
    px = np.where(ok, px, -1e6).astype(np.float32)
    py = np.where(ok, py, -1e6).astype(np.float32)
    warped = cv2.remap(img, px, py, interp, borderMode=cv2.BORDER_REPLICATE)
    inside = ok & (px >= 0.5) & (px <= w - 1.5) & (py >= 0.5) & (py <= h - 1.5)
    if extra is None:
        return warped, inside.astype(np.uint8) * 255
    wextra = cv2.remap(extra, px, py, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    return warped, inside.astype(np.uint8) * 255, wextra


def warp_all(images: list[np.ndarray], Ks: list[np.ndarray], Rs: list[np.ndarray], out_w: int,
             pad: int, dist: Distortion = NO_DISTORTION, interp: int = cv2.INTER_LINEAR,
             avoid: list[np.ndarray | None] | None = None) -> tuple[list[Warped], int, int]:
    """Warp every frame onto the extended canvas (width out_w + 2*pad, height out_w/2). A frame
    whose ROI runs past either end is also placed one period (W) away, clipped to the canvas, so
    the padding holds the true wrap-around neighbours. Returns (warped, canvas_w, canvas_h)."""
    W, H = out_w, out_w // 2
    cw = W + 2 * pad
    out: list[Warped] = []
    for k, (img, K, R) in enumerate(zip(images, Ks, Rs)):
        h, w = img.shape[:2]
        x0, y0, x1, y1 = frame_roi(K, R, w, h, W, pad, dist)
        for shift in (0, W, -W):
            a, b = max(0, x0 + shift), min(cw, x1 + shift)
            if b - a < 2 or y1 - y0 < 2:
                continue
            if shift and (x0 == 0 and x1 == cw):  # pole frame already spans everything
                continue
            src_avoid = avoid[k] if avoid is not None else None
            if src_avoid is not None:
                wimg, wmask, wavoid = remap_roi(img, K, R, W, pad, (a, y0, b, y1), dist, interp, extra=src_avoid)
            else:
                (wimg, wmask), wavoid = remap_roi(img, K, R, W, pad, (a, y0, b, y1), dist, interp), None
            if not wmask.any():
                continue
            ys, xs = np.nonzero(wmask)
            ty0, ty1, tx0, tx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1  # tighten
            out.append(Warped(k, a + int(tx0), y0 + int(ty0),
                              np.ascontiguousarray(wimg[ty0:ty1, tx0:tx1]),
                              np.ascontiguousarray(wmask[ty0:ty1, tx0:tx1]),
                              None if wavoid is None or not wavoid.any()
                              else np.ascontiguousarray(wavoid[ty0:ty1, tx0:tx1])))
    return out, cw, H


EXPOSURE_COMPENSATORS = {
    # one gain per block: fixes brightness only
    "gain": ("BlocksGainCompensator", lambda: cv2.detail_BlocksGainCompensator()),
    # one gain per block and per B/G/R channel: also evens out white-balance (warm/cool) patches
    "channels": ("BlocksChannelsCompensator", lambda: cv2.detail_BlocksChannelsCompensator()),
}


def compensate_exposure(items: list[Warped], canvas_w: int, work_width: int = 1024, mode: str = "channels") -> dict:
    """Blocks{Gain,Channels}Compensator over the extended set (so overlaps across the wrap count),
    estimated at `work_width` canvas resolution like OpenCV's stitching_detailed (block count, and
    so cost, grows with the square of resolution); apply() resizes each block-gain map to full size.
    Every copy is corrected with its *source* frame's gain map so copies stay pixel-identical."""
    s = min(1.0, work_width / canvas_w)
    name, make = EXPOSURE_COMPENSATORS[mode]
    comp = make()
    corners, imgs, masks = [], [], []
    for w in items:
        sz = (max(1, int(round(w.img.shape[1] * s))), max(1, int(round(w.img.shape[0] * s))))
        imgs.append(cv2.resize(w.img, sz, interpolation=cv2.INTER_AREA))
        masks.append(cv2.resize(w.mask, sz, interpolation=cv2.INTER_NEAREST))
        corners.append((int(round(w.x * s)), int(round(w.y * s))))
    comp.feed(corners, imgs, masks)
    first_of: dict[int, int] = {}
    for idx, w in enumerate(items):
        first_of.setdefault(w.src, idx)
    for w in items:
        out = comp.apply(first_of[w.src], (w.x, w.y), w.img, w.mask)
        if out is not None:
            w.img = out.get() if hasattr(out, "get") else out
    return {"compensator": name, "exposure_work_scale": round(s, 3)}


def _local_sharpness(w: Warped, s: float, window_frac: float) -> np.ndarray:
    """Mean |Laplacian| of the warped frame over a local window, measured at full canvas
    resolution (a few pixels of motion blur vanish at seam work scale) and returned at work scale.
    Pixels near the frame border are left at 0 so remap edge effects never look 'sharp'."""
    gray = cv2.cvtColor(w.img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    lap = np.abs(cv2.Laplacian(gray, cv2.CV_32F, ksize=3))
    inner = cv2.erode(w.mask, np.ones((5, 5), np.uint8)) > 0
    lap[~inner] = 0
    k = max(3, int(round(window_frac * max(w.img.shape[:2]))) | 1)
    num = cv2.blur(lap, (k, k))
    den = cv2.blur(inner.astype(np.float32), (k, k))
    sharp = np.where(den > 0.25, num / np.maximum(den, 1e-6), 0.0).astype(np.float32)
    sz = (max(1, int(round(w.img.shape[1] * s))), max(1, int(round(w.img.shape[0] * s))))
    return cv2.resize(sharp, sz, interpolation=cv2.INTER_AREA)


def prefer_sharp(items: list[Warped], masks: list[np.ndarray], corners: list[tuple[int, int]],
                 canvas_w: int, canvas_h: int, s: float, ratio: float, abs_min: float,
                 window_frac: float = 0.02, edge_margin: float = 0.12) -> tuple[list[np.ndarray], dict]:
    """Give up overlaps to a neighbour that is sharper *as a frame* before the graph cut.

    Blur from hand shake or focus hunting affects a whole frame, but per-pixel sharpness also
    changes with content: under parallax a vent sits at different spots in two frames, and a
    per-pixel winner duplicates it. So each pair of overlapping frames is compared over their
    whole common area: if frame i's mean |Laplacian| there is below `ratio` x frame j's (and the
    overlap is textured, mean > `abs_min` grey levels), i drops that overlap and the graph cut
    can only give it to j. Pixels every frame dropped are given back, so coverage is unchanged."""
    cw, ch = int(round(canvas_w * s)) + 2, int(round(canvas_h * s)) + 2
    maps = []
    for w, m in zip(items, masks):
        sm = _local_sharpness(w, s, window_frac)[:m.shape[0], :m.shape[1]]
        sm[m[:sm.shape[0], :sm.shape[1]] == 0] = 0
        maps.append(sm)
    out = [m.copy() for m in masks]
    min_overlap = 0.02  # of the smaller frame, so thin border slivers don't decide anything
    # pass 1: per-pair sharpness ratio over each textured overlap
    pair_ratio: dict[tuple[int, int], float] = {}
    pair_box: dict[tuple[int, int], tuple[int, int, int, int]] = {}
    for i in range(len(items)):
        hi, wi = masks[i].shape
        xi, yi = corners[i]
        for j in range(len(items)):
            if items[i].src == items[j].src:
                continue
            hj, wj = masks[j].shape
            xj, yj = corners[j]
            x0, y0 = max(xi, xj), max(yi, yj)
            x1, y1 = min(xi + wi, xj + wj), min(yi + hi, yj + hj)
            if x1 - x0 < 4 or y1 - y0 < 4:
                continue
            si = maps[i][y0 - yi:y1 - yi, x0 - xi:x1 - xi]
            sj = maps[j][y0 - yj:y1 - yj, x0 - xj:x1 - xj]
            both = (si > 0) & (sj > 0)
            if both.sum() < min_overlap * min((masks[i] > 0).sum(), (masks[j] > 0).sum()):
                continue
            mi, mj = float(si[both].mean()), float(sj[both].mean())
            if max(mi, mj) <= abs_min:
                continue  # flat overlap (plain wall/ceiling): says nothing about blur
            pair_ratio[(i, j)] = mi / max(mj, 1e-6) if mj - mi > abs_min or mi >= mj else 1.0
            pair_box[(i, j)] = (x0, y0, x1, y1)
    # pass 2: a frame is blurred only if it is clearly softer than most of its neighbours. Under
    # parallax single pairs disagree for content reasons; a truly shaken frame loses to nearly all.
    per_src: dict[int, list[float]] = {}
    for (i, j), r in pair_ratio.items():
        per_src.setdefault(items[i].src, []).append(r)
    blurred = sorted(src for src, rs in per_src.items()
                     if sum(r < ratio for r in rs) > len(rs) / 2)
    blurred_pairs = []
    for (i, j), r in pair_ratio.items():
        if items[i].src not in blurred or items[j].src in blurred or r >= ratio:
            continue
        x0, y0, x1, y1 = pair_box[(i, j)]
        xi, yi = corners[i]
        xj, yj = corners[j]
        hj, wj = masks[j].shape
        # drop only j's interior: the band along j's edge stays shared, so the graph cut still
        # has room to hide the seam instead of a hard cut on j's straight border
        k = max(3, int(edge_margin * min(hj, wj)) | 1)
        inner_j = cv2.erode(masks[j], np.ones((k, k), np.uint8))
        mj_mask = inner_j[y0 - yj:y1 - yj, x0 - xj:x1 - xj] > 0
        out[i][y0 - yi:y1 - yi, x0 - xi:x1 - xi][mj_mask] = 0
        blurred_pairs.append((items[i].src, items[j].src, round(r, 2)))
    # coverage guard: a pixel no frame kept goes back to every frame that covered it
    orig_u = np.zeros((ch, cw), bool)
    kept_u = np.zeros((ch, cw), bool)
    for m, t, (cx, cy) in zip(masks, out, corners):
        orig_u[cy:cy + m.shape[0], cx:cx + m.shape[1]] |= m[:ch - cy, :cw - cx] > 0
        kept_u[cy:cy + t.shape[0], cx:cx + t.shape[1]] |= t[:ch - cy, :cw - cx] > 0
    lost = orig_u & ~kept_u
    dropped = total = 0
    for m, t, (cx, cy) in zip(masks, out, corners):
        view = lost[cy:cy + m.shape[0], cx:cx + m.shape[1]]
        t[:view.shape[0], :view.shape[1]][view & (m[:view.shape[0], :view.shape[1]] > 0)] = 255
        dropped += int(((m > 0) & (t == 0)).sum())
        total += int((m > 0).sum())
    return out, {"sharp_ratio": ratio, "sharp_abs_min": abs_min, "blurred_frames": blurred,
                 "blurred_pairs": blurred_pairs[:40],
                 "sharp_trimmed_pct": round(100.0 * dropped / max(1, total), 2)}


def yield_unverified(items: list[Warped], masks: list[np.ndarray], corners: list[tuple[int, int]],
                     canvas_w: int, canvas_h: int, s: float, unverified: set[int],
                     edge_margin: float = 0.12) -> tuple[list[np.ndarray], dict]:
    """Frames with no feature links (placed by gyro alone, typically the plain-ceiling/floor
    shots) can be a few degrees off. Prod job c717e4b0f110: zenith frame 33 won the graph cut over
    a ring light and drew its copy of the lamp in the wrong place, leaving half a ring. Such a
    frame gives up the interior of every matched neighbour, so it only fills what no matched frame
    sees (plus the shared band along the neighbour's edge, for a soft seam). Coverage unchanged."""
    out = [m.copy() for m in masks]
    if not unverified:
        return out, {"unverified_frames": []}
    for i, wi in enumerate(items):
        if wi.src not in unverified:
            continue
        hi, wi_w = masks[i].shape
        xi, yi = corners[i]
        for j, wj in enumerate(items):
            if wj.src in unverified:
                continue
            hj, wj_w = masks[j].shape
            xj, yj = corners[j]
            x0, y0 = max(xi, xj), max(yi, yj)
            x1, y1 = min(xi + wi_w, xj + wj_w), min(yi + hi, yj + hj)
            if x1 - x0 < 2 or y1 - y0 < 2:
                continue
            k = max(3, int(edge_margin * min(hj, wj_w)) | 1)
            inner_j = cv2.erode(masks[j], np.ones((k, k), np.uint8))
            out[i][y0 - yi:y1 - yi, x0 - xi:x1 - xi][inner_j[y0 - yj:y1 - yj, x0 - xj:x1 - xj] > 0] = 0
    _restore_lost(masks, out, corners, canvas_w, canvas_h, s)
    kept = {}
    for w, m, t in zip(items, masks, out):
        if w.src in unverified:
            a, b = kept.get(w.src, (0, 0))
            kept[w.src] = (a + int((t > 0).sum()), b + int((m > 0).sum()))
    return out, {"unverified_frames": sorted(unverified),
                 "unverified_kept_pct": {int(k): round(100.0 * a / max(1, b), 1) for k, (a, b) in kept.items()}}


def prefer_centre(items: list[Warped], masks: list[np.ndarray], corners: list[tuple[int, int]],
                  canvas_w: int, canvas_h: int, s: float, band: float,
                  skip: set[int] | None = None) -> tuple[list[np.ndarray], dict]:
    """Under parallax (the phone swung around the body, not the lens) a nearby object sits at
    different places in neighbouring frames. The graph cut only prices the seam line itself, so a
    frame's whole region may carry a copy of the object that another frame placed elsewhere: prod
    ad8d32d7101d drew a chair base once and two of its wheels again beside it. Here each pixel
    stays only with the frames that see it nearly as centrally as the most central one (distance
    to the frame's edge >= (1 - band) x the best), so the seam runs in a band around the midline
    of every overlap and objects come whole from the frame that sees them most directly.
    Pixels every frame dropped are given back, so coverage is unchanged.

    Frames in `skip` (placed by gyro alone) take no part: a zenith frame sees the whole ceiling
    centrally, so it would win it all and then nothing would be left for yield_unverified to take
    back (prod 85960cbf29bb: gyro-only frame 0 kept 76% instead of ~5% and drew a line beside the
    ring light). They keep their masks here and yield_unverified handles them afterwards."""
    skip = skip or set()
    cw, ch = int(round(canvas_w * s)) + 2, int(round(canvas_h * s)) + 2
    dists = []
    best = np.zeros((ch, cw), np.float32)
    for it, m, (cx, cy) in zip(items, masks, corners):
        d = cv2.distanceTransform((m > 0).astype(np.uint8), cv2.DIST_L2, 3)
        dists.append(d)
        if it.src in skip:
            continue
        h, w = min(d.shape[0], ch - cy), min(d.shape[1], cw - cx)
        np.maximum(best[cy:cy + h, cx:cx + w], d[:h, :w], out=best[cy:cy + h, cx:cx + w])
    out = []
    for it, m, d, (cx, cy) in zip(items, masks, dists, corners):
        if it.src in skip:
            out.append(m.copy())
            continue
        h, w = min(d.shape[0], ch - cy), min(d.shape[1], cw - cx)
        t = m.copy()
        keep = d[:h, :w] >= (1.0 - band) * best[cy:cy + h, cx:cx + w]
        t[:h, :w][~keep] = 0
        out.append(t)
    _restore_lost(masks, out, corners, canvas_w, canvas_h, s)
    kept = sum(int((t > 0).sum()) for t in out)
    total = sum(int((m > 0).sum()) for m in masks)
    return out, {"centre_band": band, "centre_kept_pct": round(100.0 * kept / max(1, total), 1)}


def yield_avoid(items: list[Warped], masks: list[np.ndarray], corners: list[tuple[int, int]],
                canvas_w: int, canvas_h: int, s: float) -> tuple[list[np.ndarray], dict]:
    """Floor shots taken looking down show the photographer's legs, feet and chair near the bottom
    of the frame (prod job b7a0b78c1c87: blue jeans patches at lat -64). Each item's `avoid` pixels
    are dropped from its seam mask; any pixel no other frame covers is given back, so coverage never
    changes and the nadir logo still hides what only the floor shots see."""
    out = [m.copy() for m in masks]
    for i, w in enumerate(items):
        if w.avoid is None:
            continue
        a = cv2.resize(w.avoid, (out[i].shape[1], out[i].shape[0]), interpolation=cv2.INTER_NEAREST)
        out[i][a > 0] = 0
    _restore_lost(masks, out, corners, canvas_w, canvas_h, s)
    given: dict[int, list[int]] = {}
    for w, m, t in zip(items, masks, out):
        if w.avoid is not None:
            g = given.setdefault(w.src, [0, 0])
            g[0] += int(((m > 0) & (t == 0)).sum())
            g[1] += int((m > 0).sum())
    return out, {"operator_masked_frames": sorted(given),
                 "operator_given_up_pct": {int(k): round(100.0 * a / max(1, b), 1) for k, (a, b) in given.items()}}


def _restore_lost(masks: list[np.ndarray], out: list[np.ndarray], corners: list[tuple[int, int]],
                  canvas_w: int, canvas_h: int, s: float) -> None:
    """A pixel no frame kept goes back to every frame that covered it (in place on `out`)."""
    cw, ch = int(round(canvas_w * s)) + 2, int(round(canvas_h * s)) + 2
    orig_u = np.zeros((ch, cw), bool)
    kept_u = np.zeros((ch, cw), bool)
    for m, t, (cx, cy) in zip(masks, out, corners):
        orig_u[cy:cy + m.shape[0], cx:cx + m.shape[1]] |= m[:ch - cy, :cw - cx] > 0
        kept_u[cy:cy + t.shape[0], cx:cx + t.shape[1]] |= t[:ch - cy, :cw - cx] > 0
    lost = orig_u & ~kept_u
    for m, t, (cx, cy) in zip(masks, out, corners):
        view = lost[cy:cy + m.shape[0], cx:cx + m.shape[1]]
        t[:view.shape[0], :view.shape[1]][view & (m[:view.shape[0], :view.shape[1]] > 0)] = 255


def find_seams(items: list[Warped], canvas_w: int, work_width: int, cost: str = "COST_COLOR_GRAD",
               canvas_h: int | None = None, sharp_ratio: float = 0.0, sharp_abs_min: float = 0.0,
               unverified: set[int] | None = None, centre_band: float = 0.0) -> dict:
    """GraphCutSeamFinder at `work_width` canvas resolution; masks are upsampled, dilated and
    re-intersected with the full-res valid masks (same recipe as OpenCV's stitching_detailed).
    With sharp_ratio > 0, overlap pixels where a neighbour is clearly sharper are taken away
    first (prefer_sharp), so a blurred frame can't win the seam on low-detail floor or walls."""
    s = min(1.0, work_width / canvas_w)
    imgs, masks, corners = [], [], []
    for w in items:
        sz = (max(1, int(round(w.img.shape[1] * s))), max(1, int(round(w.img.shape[0] * s))))
        imgs.append(cv2.resize(w.img, sz, interpolation=cv2.INTER_AREA).astype(np.float32))
        masks.append(cv2.resize(w.mask, sz, interpolation=cv2.INTER_NEAREST))
        corners.append((int(round(w.x * s)), int(round(w.y * s))))
    info: dict = {}
    if sharp_ratio > 0:
        masks, info = prefer_sharp(items, masks, corners, canvas_w, canvas_h or canvas_w // 2,
                                   s, sharp_ratio, sharp_abs_min)
    # gyro-only frames give way first, judged against the matched frames' full masks; only then
    # are the matched frames' overlaps narrowed (narrowed masks would leave the gyro-only frame
    # strips along every new boundary)
    if unverified:
        masks, uinfo = yield_unverified(items, masks, corners, canvas_w, canvas_h or canvas_w // 2, s, unverified)
        info.update(uinfo)
    if centre_band > 0:
        masks, cinfo = prefer_centre(items, masks, corners, canvas_w, canvas_h or canvas_w // 2, s, centre_band,
                                     skip=unverified)
        info.update(cinfo)
    if any(w.avoid is not None for w in items):
        masks, ainfo = yield_avoid(items, masks, corners, canvas_w, canvas_h or canvas_w // 2, s)
        info.update(ainfo)
    finder = cv2.detail_GraphCutSeamFinder(cost)
    seam_masks = finder.find(imgs, corners, masks)
    kernel = np.ones((3, 3), np.uint8)
    for w, sm in zip(items, seam_masks):
        sm = sm.get() if hasattr(sm, "get") else sm
        up = cv2.resize(cv2.dilate(sm, kernel), (w.img.shape[1], w.img.shape[0]), interpolation=cv2.INTER_LINEAR)
        w.mask = cv2.bitwise_and(up, w.mask)
    return {"seam_finder": f"GraphCutSeamFinder({cost})", "seam_work_scale": round(s, 3), **info}


def blend_bands(canvas_w: int, canvas_h: int, n_frames: int, blend_strength: float,
                low_band_frac: float = 0.0) -> int:
    """MultiBandBlender band count. `blend_strength` (OpenCV's recipe, % of a frame's size) sets
    the minimum; `low_band_frac` raises it until the coarsest band spans that fraction of the
    canvas width, so exposure steps between frames fade out instead of showing as patches."""
    area = canvas_w * canvas_h / max(1, n_frames)
    blend_width = math.sqrt(area) * blend_strength / 100.0
    bands = max(1, int(math.ceil(math.log2(max(2.0, blend_width)) - 1)))
    if low_band_frac > 0:
        bands = max(bands, int(math.ceil(math.log2(max(2.0, low_band_frac * canvas_w)))))
    return min(bands, 10)


def _multiband(items: list[Warped], canvas_w: int, canvas_h: int, bands: int) -> tuple[np.ndarray, np.ndarray]:
    blender = cv2.detail_MultiBandBlender(0, bands)
    blender.prepare((0, 0, canvas_w, canvas_h))
    for w in items:
        blender.feed(w.img.astype(np.int16), w.mask, (w.x, w.y))
    result, result_mask = blender.blend(None, None)
    return np.clip(result, 0, 255).astype(np.uint8), result_mask


def _small(items: list[Warped], masks: list[np.ndarray], s: float):
    grays, fms, corners = [], [], []
    for w, fm in zip(items, masks):
        sz = (max(1, int(round(w.img.shape[1] * s))), max(1, int(round(w.img.shape[0] * s))))
        g = cv2.cvtColor(cv2.resize(w.img, sz, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY).astype(np.float32)
        grays.append(cv2.GaussianBlur(g, (0, 0), 1.2))
        fms.append(cv2.resize(fm, sz, interpolation=cv2.INTER_NEAREST) > 0)
        corners.append((int(round(w.x * s)), int(round(w.y * s))))
    return grays, fms, corners


GHOST_THRESH = float(os.environ.get("BORING360_AI_GHOST_THRESH", "40"))
GHOST_MIN_BLOB = int(os.environ.get("BORING360_AI_GHOST_MIN_BLOB", "120"))
GHOST_TEX_MIN = float(os.environ.get("BORING360_AI_GHOST_TEX_MIN", "4"))


GHOST_TOP_ROWS = float(os.environ.get("BORING360_AI_GHOST_TOP_ROWS", "0.25"))  # pitch > ~45 deg: ceiling, far
# Optional floor cut-off (rows below this fraction are ignored). Off by default: a 0.77 cut-off did
# not catch the photographer's moving shadow (its blobs reach higher); the texture-register test
# (SHADOW_NCC) handles that instead.
GHOST_BOTTOM_ROWS = float(os.environ.get("BORING360_AI_GHOST_BOTTOM_ROWS", "1.0"))


def _pair_disagreement(items, grays, fms, corners, cw, ch, thresh=GHOST_THRESH, tol_px=2,
                       min_blob=GHOST_MIN_BLOB, tex_min=GHOST_TEX_MIN, skip_src=frozenset(), top_rows=GHOST_TOP_ROWS):
    """Yields (i, j, (x0, y0, x1, y1), overlap, blobs) for each overlapping pair of different
    frames at work scale. A pixel disagrees where one frame's value is outside the other's local
    min/max envelope (tol_px) by more than `thresh` grey levels, inside the eroded overlap; blobs
    are its connected regions of at least `min_blob` px whose mean gradient is >= `tex_min`
    (bx, by, bw, bh, mask-in-box), in overlap-box coordinates.

    Not parallax, so left out: pairs with a frame in `skip_src` (placed by gyro alone: they
    disagree because they are a few degrees off, and the wide blend is what hides that), and
    blobs whose centre lies in the top `top_rows` of the canvas (the ceiling is far away; staging
    22283c931426 got dark blocks on a ring light when it was narrowed)."""
    ch_full = ch - 2  # canvas height at work scale
    k = np.ones((2 * tol_px + 1, 2 * tol_px + 1), np.uint8)
    edge_k = np.ones((7, 7), np.uint8)
    for i in range(len(items)):
        hi, wi = grays[i].shape
        xi, yi = corners[i]
        if items[i].src in skip_src:
            continue
        for j in range(i + 1, len(items)):
            if items[i].src == items[j].src or items[j].src in skip_src:
                continue
            hj, wj = grays[j].shape
            xj, yj = corners[j]
            x0, y0 = max(xi, xj, 0), max(yi, yj, 0)
            x1, y1 = min(xi + wi, xj + wj, cw), min(yi + hi, yj + hj, ch)
            if x1 - x0 < 8 or y1 - y0 < 8 or y1 <= top_rows * ch_full:
                continue
            si = (slice(y0 - yi, y1 - yi), slice(x0 - xi, x1 - xi))
            sj = (slice(y0 - yj, y1 - yj), slice(x0 - xj, x1 - xj))
            ov = fms[i][si] & fms[j][sj]
            if ov.sum() < 64:
                continue
            ov = cv2.erode(ov.astype(np.uint8), edge_k) > 0  # remap/vignetting edges are not content
            a, b = grays[i][si], grays[j][sj]
            d = np.maximum.reduce([a - cv2.dilate(b, k), cv2.erode(b, k) - a,
                                   b - cv2.dilate(a, k), cv2.erode(a, k) - b, np.zeros_like(a)])
            dm = ((d > thresh) & ov).astype(np.uint8)
            n, lab, st, _ = cv2.connectedComponentsWithStats(dm, connectivity=8)
            if n <= 1:
                continue
            grad = np.maximum(_grad(a), _grad(b))
            hpa, hpb = a - cv2.GaussianBlur(a, (0, 0), 3), b - cv2.GaussianBlur(b, (0, 0), 3)
            blobs = []
            for c in range(1, n):
                if st[c, cv2.CC_STAT_AREA] < min_blob:
                    continue
                bx, by, bw, bh = st[c, 0], st[c, 1], st[c, 2], st[c, 3]
                cy_ = y0 + by + bh / 2
                m = lab[by:by + bh, bx:bx + bw] == c
                gmean = float(grad[by:by + bh, bx:bx + bw][m].mean())
                ncc = _detail_ncc(hpa[by:by + bh, bx:bx + bw], hpb[by:by + bh, bx:bx + bw], m) if m.sum() >= 30 else 0.0
                if cy_ < top_rows * ch_full or cy_ > GHOST_BOTTOM_ROWS * ch_full:
                    why = "rows"
                elif gmean < tex_min:  # an object has edges; a smooth glare or exposure step does not
                    why = "flat"
                elif ncc > SHADOW_NCC:
                    # a moving shadow (the photographer's) or a lighting change darkens the floor but
                    # its texture stays in register; parallax shifts the texture
                    why = "shadow"
                else:
                    why = ""
                if DEBUG_BLOBS is not None:
                    da, db = a[by:by + bh, bx:bx + bw][m], b[by:by + bh, bx:bx + bw][m]
                    DEBUG_BLOBS.append({"src_i": int(items[i].src), "src_j": int(items[j].src),
                                        "work_box": [int(x0 + bx), int(y0 + by), int(bw), int(bh)],
                                        "area": int(m.sum()), "grad": round(gmean, 2), "ncc": round(ncc, 3),
                                        "mean_i": round(float(da.mean()), 1), "mean_j": round(float(db.mean()), 1),
                                        "rejected": why})
                if why:
                    continue
                blobs.append((bx, by, bw, bh, m))
            if blobs:
                yield i, j, (x0, y0, x1, y1), ov, blobs


SHADOW_NCC = float(os.environ.get("BORING360_AI_GHOST_SHADOW_NCC", "0.5"))
DEBUG_BLOBS: list | None = None  # set to [] to record every candidate blob (diagnosis only)
DEBUG_MOVES: list | None = None  # set to [] to record keep_objects_whole reassignments


def _detail_ncc(a: np.ndarray, b: np.ndarray, m: np.ndarray) -> float:
    """Normalised correlation of two high-pass patches over mask m (scale-invariant, so a shadow
    that halves the brightness still scores ~1 when the texture is in register)."""
    x, y = a[m].astype(np.float64), b[m].astype(np.float64)
    x -= x.mean()
    y -= y.mean()
    den = np.sqrt((x * x).sum() * (y * y).sum())
    return float((x * y).sum() / den) if den > 1e-6 else 0.0


def _grad(g: np.ndarray) -> np.ndarray:
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    return cv2.magnitude(gx, gy) / 8.0  # grey levels per pixel


def keep_objects_whole(items: list[Warped], full_masks: list[np.ndarray], canvas_w: int, canvas_h: int,
                       work_width: int = 2048, thresh: float = GHOST_THRESH, tol_px: int = 2,
                       min_blob: int = GHOST_MIN_BLOB, grow_px: int = 3, min_share: float = 0.1,
                       skip_src: frozenset = frozenset()) -> dict:
    """Near-object parallax: a desk leg sits at x in frame A and x+d in frame B. If the seam between
    A and B runs between the two copies, A keeps its leg and B keeps its own: the leg is drawn
    twice (c14c9f2571bb, Dec 10 2026). The pair's disagreement region holds both copies, so each
    such region (a connected blob, grown by `grow_px`) that the seam splits between A and B is given
    whole to whichever of the two already owns more of it. The new seam runs round the blob, where
    the frames agree. Only A/B pixels inside the blob change hands, never a frame's avoid pixels and
    never beyond the winner's own coverage, so coverage is unchanged. Edits w.mask in place."""
    s = min(1.0, work_width / canvas_w)
    cw, ch = int(round(canvas_w * s)) + 2, int(round(canvas_h * s)) + 2
    grays, fms, corners = _small(items, full_masks, s)
    _, sms, _ = _small(items, [w.mask for w in items], s)
    gk = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow_px + 1, 2 * grow_px + 1))
    moved = blobs = 0
    ring_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (4 * grow_px + 1, 4 * grow_px + 1))
    margin = 2 * grow_px + 1
    skipped_edge = 0
    for i, j, (x0, y0, x1, y1), ov, found in _pair_disagreement(items, grays, fms, corners, cw, ch, thresh, tol_px,
                                                                 min_blob, skip_src=skip_src):
        xi, yi = corners[i]
        xj, yj = corners[j]
        H_, W_ = ov.shape
        for bx, by, bw, bh, m in found:
            # padded box in overlap coordinates
            px0, py0 = max(0, bx - margin), max(0, by - margin)
            px1, py1 = min(W_, bx + bw + margin), min(H_, by + bh + margin)
            core = np.zeros((py1 - py0, px1 - px0), np.uint8)
            core[by - py0:by - py0 + bh, bx - px0:bx - px0 + bw] = m
            ovb = ov[py0:py1, px0:px1]
            # an object running off the overlap continues where only one frame (or a third) draws
            # it; giving away just the overlap part leaves fragments (c14c chair base), so skip it
            ring = (cv2.dilate(core, ring_k) > 0) & (core == 0)
            if ring.sum() and (ring & ~ovb).sum() > 0.15 * ring.sum():
                skipped_edge += 1
                continue
            blob = (cv2.dilate(core, gk) > 0)
            fi = fms[i][y0 - yi + py0:y0 - yi + py1, x0 - xi + px0:x0 - xi + px1]
            fj = fms[j][y0 - yj + py0:y0 - yj + py1, x0 - xj + px0:x0 - xj + px1]
            blob &= fi & fj
            oi = int((sms[i][y0 - yi + py0:y0 - yi + py1, x0 - xi + px0:x0 - xi + px1] & blob).sum())
            oj = int((sms[j][y0 - yj + py0:y0 - yj + py1, x0 - xj + px0:x0 - xj + px1] & blob).sum())
            tot = oi + oj
            if tot == 0 or min(oi, oj) < min_share * tot:
                continue  # not split: one frame already draws the whole object
            win, lose = (i, j) if oi >= oj else (j, i)
            blobs += 1
            # full-res canvas box of the blob
            X0, Y0 = int(round((x0 + px0) / s)), int(round((y0 + py0) / s))
            box = cv2.resize(blob.astype(np.uint8), (max(1, int(round(blob.shape[1] / s))),
                                                     max(1, int(round(blob.shape[0] / s)))),
                             interpolation=cv2.INTER_NEAREST) > 0
            Wl, Ww = items[lose], items[win]
            lose_owned = _box_get(Wl.mask, Wl.x, Wl.y, X0, Y0, box.shape) > 0
            win_can = _box_get(full_masks[win], Ww.x, Ww.y, X0, Y0, box.shape) > 0
            if Ww.avoid is not None:
                win_can &= _box_get(Ww.avoid, Ww.x, Ww.y, X0, Y0, box.shape) == 0
            take = box & lose_owned & win_can
            if not take.any():
                continue
            moved += int(take.sum())
            if DEBUG_MOVES is not None:
                DEBUG_MOVES.append({"winner": int(Ww.src), "loser": int(Wl.src), "canvas_box": [X0, Y0, box.shape[1], box.shape[0]],
                                    "px": int(take.sum()), "share_i": oi, "share_j": oj})
            _box_set(Ww.mask, Ww.x, Ww.y, X0, Y0, take, 255)
            _box_set(Wl.mask, Wl.x, Wl.y, X0, Y0, take, 0)
    return {"whole_objects_blobs": blobs, "whole_objects_px_moved": moved, "whole_objects_skipped_edge": skipped_edge}


ALIGN_MAX_SHIFT = float(os.environ.get("BORING360_AI_ALIGN_MAX_SHIFT", "80"))   # full-res px
ALIGN_FB_TOL = float(os.environ.get("BORING360_AI_ALIGN_FB_TOL", "1.0"))        # work px
ALIGN_SMOOTH = float(os.environ.get("BORING360_AI_ALIGN_SMOOTH", "12"))         # work px (sigma)
ALIGN_SEAM_NEAR = float(os.environ.get("BORING360_AI_ALIGN_SEAM_NEAR", "0.35"))  # x reach: mismatch must touch this
ALIGN_GATE_SIGMA = float(os.environ.get("BORING360_AI_ALIGN_GATE_SIGMA", "0.5"))  # x reach: gate edge softness
ALIGN_FADE_MULT = float(os.environ.get("BORING360_AI_ALIGN_FADE_MULT", "2.0"))   # x reach: shift fades to 0 here
ALIGN_MIN_TEX = float(os.environ.get("BORING360_AI_ALIGN_MIN_TEX", "3"))        # mean |grad| to trust a flow
ALIGN_NEED = float(os.environ.get("BORING360_AI_ALIGN_NEED", "18"))             # grey-level mismatch worth fixing
ALIGN_GAIN = float(os.environ.get("BORING360_AI_ALIGN_GAIN", "0.6"))            # the move must cut it to this


ALIGN_MESH = os.environ.get("BORING360_AI_ALIGN_MESH", "1") == "1"
ALIGN_CELL = int(os.environ.get("BORING360_AI_ALIGN_CELL", "12"))              # work px per grid cell
ALIGN_W_SMOOTH = float(os.environ.get("BORING360_AI_ALIGN_W_SMOOTH", "2.0"))
ALIGN_W_LINE = float(os.environ.get("BORING360_AI_ALIGN_W_LINE", "25.0"))
ALIGN_W_ZERO = float(os.environ.get("BORING360_AI_ALIGN_W_ZERO", "0.3"))
ALIGN_LINE_MIN = float(os.environ.get("BORING360_AI_ALIGN_LINE_MIN", "18"))     # work px


def _bilinear_rows(px: np.ndarray, py: np.ndarray, cell: int, gw: int):
    """Vertex indices (N, 4) and weights (N, 4) of points on a grid with `cell` spacing."""
    cx, cy = px / cell, py / cell
    i0, j0 = np.floor(cx).astype(np.int64), np.floor(cy).astype(np.int64)
    fx, fy = (cx - i0).astype(np.float64), (cy - j0).astype(np.float64)
    idx = np.stack([j0 * gw + i0, j0 * gw + i0 + 1, (j0 + 1) * gw + i0, (j0 + 1) * gw + i0 + 1], axis=1)
    wts = np.stack([(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], axis=1)
    return idx, wts


def _mesh_fit(D: np.ndarray, Wt: np.ndarray, gray: np.ndarray, valid: np.ndarray, cell: int = ALIGN_CELL):
    """Fit a coarse grid warp to the wanted per-pixel shift D (H, W, 2) with confidence Wt, so
    that straight lines in the frame stay straight. Least squares over the grid vertices' shifts:
    - data: the bilinear grid shift matches D where Wt > 0, weighted by Wt;
    - smooth: second differences between neighbouring vertices are small;
    - lines: along each straight segment (LSD) the shift varies linearly across the line's
      normal, so the segment can move or lean but never kink (the per-pixel field bent
      table legs where a ring seam crossed them, align round 5);
    - zero: vertices with no data nearby are pulled to no shift, so the move stays local.
    Returns the dense (H, W, 2) shift."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve
    H, W = D.shape[:2]
    gw, gh = W // cell + 2, H // cell + 2
    nv = gw * gh
    rows, cols, vals, rhs = [], [], [], []
    r = 0

    def add(idx, wts, weight, bx, by, nx=None, ny=None):
        """Rows for sum(wts * u[idx]) = bx and the same for y; with a normal (nx, ny), one row
        for nx * sum(wts * ux) + ny * sum(wts * uy) = 0 instead."""
        nonlocal r
        n = idx.shape[0]
        if nx is None:
            rr = (r + np.arange(n))[:, None].repeat(idx.shape[1], 1)
            for off, b in ((0, bx), (nv, by)):
                rows.append(rr.ravel() + (0 if off == 0 else n))
                cols.append((idx + off).ravel())
                vals.append((wts * weight[:, None]).ravel())
                rhs.append(b * weight)
            r += 2 * n
        else:
            rr = (r + np.arange(n))[:, None].repeat(idx.shape[1], 1)
            rows.extend([rr.ravel(), rr.ravel()])
            cols.extend([idx.ravel(), (idx + nv).ravel()])
            vals.extend([(wts * (nx * weight)[:, None]).ravel(), (wts * (ny * weight)[:, None]).ravel()])
            rhs.append(np.zeros(n))
            r += n

    # data
    ys, xs = np.nonzero(Wt[::3, ::3] > 0.02)
    ys, xs = ys * 3, xs * 3
    if len(xs) == 0:
        return np.zeros_like(D)
    idx, wts = _bilinear_rows(xs.astype(np.float64), ys.astype(np.float64), cell, gw)
    add(idx, wts, np.sqrt(Wt[ys, xs]).astype(np.float64), D[ys, xs, 0].astype(np.float64), D[ys, xs, 1].astype(np.float64))
    # smooth: second differences along grid rows and columns
    jj, ii = np.mgrid[0:gh, 0:gw]
    for (di, dj) in ((1, 0), (0, 1)):
        ok = (ii - di >= 0) & (ii + di < gw) & (jj - dj >= 0) & (jj + dj < gh)
        c = (jj * gw + ii)[ok]
        a, b = c - (dj * gw + di), c + (dj * gw + di)
        idx3 = np.stack([a, c, b], 1)
        w3 = np.tile(np.array([1.0, -2.0, 1.0]), (len(c), 1))
        z = np.zeros(len(c))
        add(idx3, w3, np.full(len(c), ALIGN_W_SMOOTH), z, z)
    # zero: vertices with no data within two cells
    has = cv2.dilate((cv2.resize(Wt, (gw, gh), interpolation=cv2.INTER_AREA) > 0.01).astype(np.uint8), np.ones((5, 5), np.uint8))
    vz = np.nonzero(has.ravel() == 0)[0]
    if len(vz):
        z = np.zeros(len(vz))
        add(vz[:, None], np.ones((len(vz), 1)), np.full(len(vz), ALIGN_W_ZERO), z, z)
    add(np.arange(nv)[:, None], np.ones((nv, 1)), np.full(nv, 0.02), np.zeros(nv), np.zeros(nv))
    # lines
    lines = cv2.createLineSegmentDetector().detect(gray)[0]
    nlines = 0
    if lines is not None:
        touched = cv2.dilate((Wt > 0.02).astype(np.uint8), np.ones((2 * cell + 1, 2 * cell + 1), np.uint8)) > 0
        for x1, y1, x2, y2 in lines.reshape(-1, 4):
            L = math.hypot(x2 - x1, y2 - y1)
            if L < ALIGN_LINE_MIN:
                continue
            m = max(3, int(L / (cell / 2)) + 1)
            t = np.linspace(0, 1, m)
            qx, qy = x1 + t * (x2 - x1), y1 + t * (y2 - y1)
            qx, qy = np.clip(qx, 0, W - 1.001), np.clip(qy, 0, H - 1.001)
            if not touched[qy.astype(int), qx.astype(int)].any():
                continue
            if not valid[qy.astype(int), qx.astype(int)].all():
                continue
            nlines += 1
            nx_, ny_ = -(y2 - y1) / L, (x2 - x1) / L
            idx, wts = _bilinear_rows(qx, qy, cell, gw)
            # second difference along the line, projected on its normal
            i3 = np.concatenate([idx[:-2], idx[1:-1], idx[2:]], 1)
            w3 = np.concatenate([wts[:-2], -2 * wts[1:-1], wts[2:]], 1)
            k = len(i3)
            add(i3, w3, np.full(k, ALIGN_W_LINE), None, None, np.full(k, nx_), np.full(k, ny_))
    A = coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(r, 2 * nv)).tocsr()
    b = np.concatenate(rhs)
    # normal equations: a few thousand unknowns, so a direct sparse solve is far faster than lsqr;
    # the small diagonal "zero" rows above keep A^T A positive definite
    u = spsolve((A.T @ A).tocsc(), A.T @ b)
    Vx, Vy = u[:nv].reshape(gh, gw).astype(np.float32), u[nv:].reshape(gh, gw).astype(np.float32)
    gx, gy = np.meshgrid(np.arange(W, dtype=np.float32) / cell, np.arange(H, dtype=np.float32) / cell)
    out = np.stack([cv2.remap(Vx, gx, gy, cv2.INTER_LINEAR), cv2.remap(Vy, gx, gy, cv2.INTER_LINEAR)], axis=2)
    _mesh_fit.last_lines = nlines
    return out


ALIGN_SAFETY = os.environ.get("BORING360_AI_ALIGN_SAFETY", "1") == "1"
ALIGN_DEBUG = os.environ.get("BORING360_AI_ALIGN_DEBUG", "0") == "1"   # A/B tooling only
ALIGN_DEBUG_OUT: dict = {}
ALIGN_SAFE_RATIO = float(os.environ.get("BORING360_AI_ALIGN_SAFE_RATIO", "1.1"))   # worse = after > ratio x before
ALIGN_SAFE_MARGIN = float(os.environ.get("BORING360_AI_ALIGN_SAFE_MARGIN", "3"))   # ... + this many grey levels
ALIGN_SAFE_ROUNDS = int(os.environ.get("BORING360_AI_ALIGN_SAFE_ROUNDS", "3"))
ALIGN_SAFE_BEND = float(os.environ.get("BORING360_AI_ALIGN_SAFE_BEND", "0.6"))     # work px off straight


ALIGN_FLOW = os.environ.get("BORING360_AI_ALIGN_FLOW", "dis")   # "dis" (OpenCV) or "raft" (torchvision, GPU)
ALIGN_RAFT_ITERS = int(os.environ.get("BORING360_AI_ALIGN_RAFT_ITERS", "12"))
_RAFT: dict = {}


def _raft_flow(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Dense flow a -> b (H, W, 2) with RAFT (torchvision raft_large). DIS finds large moves on
    shrunk copies, where a thin table leg 40-70 px away disappears (c14c, 808093); RAFT compares
    every pixel with every other at 1/8 size and keeps thin structures. Grey crops in, padded to
    a multiple of 8. Weights come from TORCH_HOME (download.pytorch.org on first use)."""
    import torch
    import torch.nn.functional as tf
    if "model" not in _RAFT:
        from torchvision.models.optical_flow import Raft_Large_Weights, raft_large
        w = Raft_Large_Weights.DEFAULT
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        _RAFT.update(model=raft_large(weights=w).eval().to(dev), tf=w.transforms(), dev=dev)
    h, w_ = a.shape
    # multiple of 8, and at least 128: RAFT's correlation pyramid needs 16 cells at 1/8 size
    ph, pw = max(128, h + (-h) % 8) - h, max(128, w_ + (-w_) % 8) - w_

    def t(g):
        x = torch.from_numpy(np.ascontiguousarray(g)).to(_RAFT["dev"])[None, None].expand(1, 3, h, w_)
        return tf.pad(x.float(), (0, pw, 0, ph), mode="replicate").to(torch.uint8)

    with torch.inference_mode():
        x1, x2 = _RAFT["tf"](t(a), t(b))
        out = _RAFT["model"](x1, x2, num_flow_updates=ALIGN_RAFT_ITERS)[-1]
    return out[0, :, :h, :w_].permute(1, 2, 0).float().cpu().numpy()


ALIGN_JOINT = os.environ.get("BORING360_AI_ALIGN_JOINT", "0") == "1"
ALIGN_JOINT_ITERS = int(os.environ.get("BORING360_AI_ALIGN_JOINT_ITERS", "30"))
ALIGN_OWN_W = float(os.environ.get("BORING360_AI_ALIGN_OWN_W", "4.0"))   # pull on the frame that draws it


def _joint_solve(jp: list, num: list, den: list) -> list:
    """Solve every frame's shift field together instead of adding up pairs. Where three or more
    frames overlap, each pair's own answer moves a frame onto one neighbour and off another
    (808093 chair, c14c desk legs: the safety check then undid it). Least squares, per pixel:
    for each pair, u_b - u_a = F (the flow), weighted by the pair's seam fade and gate; plus a
    pull to no shift on the frame that already draws the object (weight ALIGN_OWN_W x its share),
    so the drawn copy stays put as in the pairwise rule. Jacobi iterations from the pairwise
    answer; the denominator is floored at 1 like the pairwise sum, so the seam fade is kept."""
    n = len(num)
    lam = [np.zeros_like(d) for d in den]
    for a, b, sa, sb, F, w, al in jp:
        lam[a][sa] += ALIGN_OWN_W * w * (1.0 - al)   # A owns where its share of the move is small
        lam[b][sb] += ALIGN_OWN_W * w * al
    u = [num[k] / np.maximum(den[k], 1.0)[..., None] for k in range(n)]
    for _ in range(max(1, ALIGN_JOINT_ITERS)):
        N = [np.zeros_like(x) for x in u]
        D = [np.zeros_like(d) for d in den]
        for a, b, sa, sb, F, w, al in jp:
            ww = w[..., None]
            N[a][sa] += ww * (u[b][sb] - F)
            D[a][sa] += w
            N[b][sb] += ww * (u[a][sa] + F)
            D[b][sb] += w
        u = [N[k] / np.maximum(D[k] + lam[k], 1.0)[..., None] for k in range(n)]
    return u


_NW_DBG: dict = {}


def _nw_mark(k: int, why: str, shape) -> np.ndarray:
    """Debug: per-frame mask of where the safety check undid the warp, by reason."""
    key = (k, why)
    if key not in _NW_DBG:
        _NW_DBG[key] = np.zeros(shape, np.uint8)
    return _NW_DBG[key]


def _never_worse(disps: list, grays: list, fms: list, used: list) -> int:
    """Safety check for fix 3: never leave a seam area matching worse than it did before the warp.
    Warp each frame's work-size grey by its field, compare every pair that asked for a move
    against the unwarped pair, and where the warped pair disagrees more (blurred abs difference,
    near the seam), fade that frame's field to zero there. A couple of rounds, since undoing one
    spot can change its neighbour. Edits `disps` in place; returns work pixels reverted."""
    k9 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    total = 0
    lines_cache: dict = {}
    for _ in range(max(1, ALIGN_SAFE_ROUNDS)):
        warped = []
        for k, g in enumerate(grays):
            D = disps[k]
            if D is None:
                warped.append(g)
                continue
            hh, ww = g.shape
            gx, gy = np.meshgrid(np.arange(ww, dtype=np.float32), np.arange(hh, dtype=np.float32))
            mx, my = gx + D[..., 0], gy + D[..., 1]
            mv = cv2.remap(g, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            ok = cv2.remap(fms[k].astype(np.uint8), mx, my, cv2.INTER_NEAREST, borderValue=0) > 0
            warped.append(np.where(ok, mv, g))
        bad = [None] * len(grays)
        for a, b, sa, sb, ov, near in used:
            if disps[a] is None and disps[b] is None:
                continue
            e0 = cv2.blur(cv2.absdiff(grays[a][sa], grays[b][sb]).astype(np.float32), (15, 15))
            e1 = cv2.blur(cv2.absdiff(warped[a][sa], warped[b][sb]).astype(np.float32), (15, 15))
            worse = ov & near & (e1 > ALIGN_SAFE_RATIO * e0 + ALIGN_SAFE_MARGIN)
            if not worse.any():
                continue
            for k, sl in ((a, sa), (b, sb)):
                if disps[k] is None:
                    continue
                if bad[k] is None:
                    bad[k] = np.zeros(grays[k].shape, np.uint8)
                bad[k][sl] |= worse.astype(np.uint8)
                if ALIGN_DEBUG:
                    _nw_mark(k, "match", grays[k].shape)[sl] |= worse.astype(np.uint8)
        # straight edges must stay straight: a leg can match its neighbour well and still be bent
        # (e139b9ff2ccb, mesh round 3), so measure each long segment's sideways shift along its
        # length and undo the warp round any segment that no longer runs in a straight line
        for k, D in enumerate(disps):
            if D is None:
                continue
            hh, ww = grays[k].shape
            if k not in lines_cache:
                ls = cv2.createLineSegmentDetector().detect(grays[k])[0]
                lines_cache[k] = [] if ls is None else [
                    l for l in ls.reshape(-1, 4) if math.hypot(l[2] - l[0], l[3] - l[1]) >= ALIGN_LINE_MIN]
            moving = np.linalg.norm(D, axis=2) > 0.25
            for x1, y1, x2, y2 in lines_cache[k]:
                L = math.hypot(x2 - x1, y2 - y1)
                t = np.linspace(0.0, 1.0, max(5, int(L / 3)))
                qx = np.clip(x1 + t * (x2 - x1), 0, ww - 1).astype(int)
                qy = np.clip(y1 + t * (y2 - y1), 0, hh - 1).astype(int)
                if not moving[qy, qx].any():
                    continue
                nx_, ny_ = -(y2 - y1) / L, (x2 - x1) / L
                side = D[qy, qx, 0] * nx_ + D[qy, qx, 1] * ny_
                fit = np.polyval(np.polyfit(t, side, 1), t)
                if float(np.abs(side - fit).max()) > ALIGN_SAFE_BEND:
                    if bad[k] is None:
                        bad[k] = np.zeros((hh, ww), np.uint8)
                    cv2.line(bad[k], (int(x1), int(y1)), (int(x2), int(y2)), 1, 5)
                    if ALIGN_DEBUG:
                        cv2.line(_nw_mark(k, "bend", (hh, ww)), (int(x1), int(y1)), (int(x2), int(y2)), 1, 5)
        if not any(m is not None for m in bad):
            break
        for k, m in enumerate(bad):
            if m is None:
                continue
            m = cv2.dilate(m, k9)
            total += int(m.sum())
            keep = 1.0 - np.clip(cv2.GaussianBlur(m.astype(np.float32), (0, 0), ALIGN_SMOOTH) * 2.0, 0.0, 1.0)
            disps[k] = disps[k] * keep[..., None]
    return total


def align_seams(items: list[Warped], full_masks: list[np.ndarray], canvas_w: int, canvas_h: int,
                reach_px: float, work_width: int = 2048, skip_src: frozenset = frozenset()) -> dict:
    """Near-object parallax, fix 3: the phone turns round the hand, not the lens, so a near desk
    edge lands a few to tens of pixels apart in two neighbouring frames and the wide blend mixes
    both copies into a ghost. Where two frames share a seam, measure the dense shift between them
    (DIS optical flow, both ways), keep it only where forward and backward agree and there is
    texture to trust, smooth it, and move each frame half-way towards the other. The move is full
    at the seam and fades to zero `reach_px` away (the blend's reach), so the rest of the panorama
    keeps its geometry. Frames in `skip_src` (gyro-only, operator floor shots) are not moved.
    Runs after find_seams (w.mask = seam mask); `full_masks` are the pre-seam masks. Edits w.img."""
    s = min(1.0, work_width / canvas_w)
    n = len(items)
    grays, fms, corners = [], [], []
    for w, fm in zip(items, full_masks):
        sz = (max(1, int(round(w.img.shape[1] * s))), max(1, int(round(w.img.shape[0] * s))))
        grays.append(cv2.cvtColor(cv2.resize(w.img, sz, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY))
        fms.append(cv2.resize(fm, sz, interpolation=cv2.INTER_NEAREST) > 0)
        corners.append((int(round(w.x * s)), int(round(w.y * s))))
    sms = [cv2.resize(w.mask, (g.shape[1], g.shape[0]), interpolation=cv2.INTER_NEAREST) > 0
           for w, g in zip(items, grays)]
    num = [np.zeros(g.shape + (2,), np.float32) for g in grays]
    den = [np.zeros(g.shape, np.float32) for g in grays]
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    R = max(4.0, reach_px * s)
    cap = ALIGN_MAX_SHIFT * s
    k3 = np.ones((3, 3), np.uint8)
    pairs = moved_px = 0
    shifts = []
    used = []  # (a, b, sa, sb, overlap, near-seam) of every pair that asked for a move
    jp = []    # (a, b, sa, sb, flow, weight, A's share) for the joint solve
    if ALIGN_DEBUG:
        cwk, chk = int(round(canvas_w * s)) + 1, int(round(canvas_h * s)) + 1
        dbg = {"mis": np.zeros((chk, cwk), np.float32), "fixable": np.zeros((chk, cwk), np.uint8),
               "seam": np.zeros((chk, cwk), np.uint8)}
    for a in range(n):
        for b in range(a + 1, n):
            A, B = items[a], items[b]
            if A.src == B.src or A.src in skip_src or B.src in skip_src:
                continue
            (xa, ya), (xb, yb) = corners[a], corners[b]
            ha, wa = grays[a].shape
            hb, wb = grays[b].shape
            x0, y0 = max(xa, xb), max(ya, yb)
            x1, y1 = min(xa + wa, xb + wb), min(ya + ha, yb + hb)
            if x1 - x0 < 16 or y1 - y0 < 16:
                continue
            sa = (slice(y0 - ya, y1 - ya), slice(x0 - xa, x1 - xa))
            sb = (slice(y0 - yb, y1 - yb), slice(x0 - xb, x1 - xb))
            ov = fms[a][sa] & fms[b][sb]
            if ov.sum() < 256:
                continue
            oa, ob = sms[a][sa] & ov, sms[b][sb] & ov
            seam = (cv2.dilate(oa.astype(np.uint8), k3) > 0) & ob
            if not seam.any():
                continue  # no seam between these two here: one of them is not drawn
            # where only one frame is valid, show it in both crops: the flow there is zero by
            # construction, which anchors the field instead of chasing the black border
            ga, gb = grays[a][sa].copy(), grays[b][sb].copy()
            only_a, only_b = fms[a][sa] & ~ov, fms[b][sb] & ~ov
            gb[only_a] = ga[only_a]
            ga[only_b] = gb[only_b]
            if ALIGN_FLOW == "raft":
                F, G = _raft_flow(ga, gb), _raft_flow(gb, ga)
            else:
                F = dis.calc(ga, gb, None)
                G = dis.calc(gb, ga, None)
            hh, ww = ov.shape
            gx, gy = np.meshgrid(np.arange(ww, dtype=np.float32), np.arange(hh, dtype=np.float32))
            Gw = cv2.remap(G, gx + F[..., 0], gy + F[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            fb = np.linalg.norm(F + Gw, axis=2)
            mag = np.linalg.norm(F, axis=2)
            tex = cv2.blur(np.abs(cv2.Sobel(ga.astype(np.float32), cv2.CV_32F, 1, 0)) +
                           np.abs(cv2.Sobel(ga.astype(np.float32), cv2.CV_32F, 0, 1)), (9, 9)) / 8.0
            ov_in = cv2.erode(ov.astype(np.uint8), k3, iterations=2) > 0
            conf = (ov_in & (fb < ALIGN_FB_TOL) & (mag < cap) & (tex >= ALIGN_MIN_TEX)).astype(np.float32)
            if conf.sum() < 32:
                continue
            cs = cv2.GaussianBlur(conf, (0, 0), ALIGN_SMOOTH)
            Fs = cv2.GaussianBlur(F * conf[..., None], (0, 0), ALIGN_SMOOTH) / np.maximum(cs, 1e-3)[..., None]
            # Only move where the two frames really show two copies, and only where the move makes
            # them match: frames that already agree are left exactly as they are (moving them
            # anyway bent straight table legs in 22283c931426, align round 1)
            Aw = cv2.remap(ga, gx - 0.5 * Fs[..., 0], gy - 0.5 * Fs[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            Bw = cv2.remap(gb, gx + 0.5 * Fs[..., 0], gy + 0.5 * Fs[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            e0 = cv2.blur(cv2.absdiff(ga, gb).astype(np.float32), (7, 7))
            e1 = cv2.blur(cv2.absdiff(Aw, Bw).astype(np.float32), (7, 7))
            need = ((e0 > ALIGN_NEED) & (e1 < ALIGN_GAIN * e0) & ov_in).astype(np.uint8)
            if ALIGN_DEBUG:
                cv_ = (slice(y0, y1), slice(x0, x1))
                dbg["mis"][cv_] = np.maximum(dbg["mis"][cv_], e0 * ov_in)       # mismatch seen
                dbg["fixable"][cv_] = np.maximum(dbg["fixable"][cv_], need)     # flow would fix it
                dbg["seam"][cv_] = np.maximum(dbg["seam"][cv_], seam.astype(np.uint8))
            # ...and only mismatches the seam actually runs through or near: a copy the graph cut
            # already keeps away from the seam is drawn once and must not be touched
            d = cv2.distanceTransform((~seam).astype(np.uint8), cv2.DIST_L2, 5)
            nl, lab = cv2.connectedComponents(need, connectivity=8)
            if nl <= 1:
                continue
            near = np.unique(lab[(d < ALIGN_SEAM_NEAR * R) & (lab > 0)])
            need = np.isin(lab, near).astype(np.uint8)
            if not need.any():
                continue
            # Who moves: the frame that already draws the object keeps it as is and the other
            # frame's copy is moved onto it (moving the drawn copy half-way bent a table leg
            # that was clean before, 22283 align round 4); a copy the seam splits meets half-way.
            # alpha = share of the move made by A: A'(x) = A(x - alpha F), B'(x) = B(x + (1-alpha) F)
            alpha_c = np.full(nl, 0.5, np.float32)
            for c in near:
                if c == 0:
                    continue
                comp = lab == c
                na_, nb_ = int((oa & comp).sum()), int((ob & comp).sum())
                if na_ + nb_:
                    alpha_c[c] = nb_ / (na_ + nb_)
            alpha_px = (alpha_c[lab] * need).astype(np.float32)
            # the gate's edge is where the shift goes from full to nothing: a sharp edge kinks any
            # straight object standing half inside it (table leg in 22283, align round 3), so it
            # is spread over a good part of the blend's reach and the object leans instead
            gs = max(ALIGN_SMOOTH, ALIGN_GATE_SIGMA * R)
            gate = cv2.GaussianBlur(cv2.dilate(need, np.ones((5, 5), np.uint8)).astype(np.float32), (0, 0), gs)
            gn = cv2.GaussianBlur(need.astype(np.float32), (0, 0), gs)
            alpha = np.where(gn > 1e-4, cv2.GaussianBlur(alpha_px, (0, 0), gs) / np.maximum(gn, 1e-4), 0.5)
            gate /= max(float(gate.max()), 1e-3)
            cs = cs * gate
            # fade from the seam outwards, linearly and over more than the blend's reach, so an
            # object crossing the seam leans slightly instead of kinking (cosine over 1x reach bent
            # table legs into S-shapes)
            Rf = R * ALIGN_FADE_MULT
            fade = np.clip(1.0 - d / Rf, 0.0, 1.0).astype(np.float32)
            wgt = fade * np.clip(cs * 3.0, 0.0, 1.0) * ov
            if wgt.max() < 1e-3:
                continue
            al = alpha.astype(np.float32)[..., None]
            num[a][sa] += -al * Fs * wgt[..., None]
            den[a][sa] += wgt
            num[b][sb] += (1.0 - al) * Fs * wgt[..., None]
            den[b][sb] += wgt
            pairs += 1
            used.append((a, b, sa, sb, ov_in, d < Rf))
            if ALIGN_JOINT:
                jp.append((a, b, sa, sb, Fs.astype(np.float32), wgt.astype(np.float32), al[..., 0]))
            m = (wgt > 0.5)
            if m.any():
                shifts.append(float(np.percentile(np.linalg.norm(Fs[m], axis=1), 95)) / s)
    mesh_lines = 0
    disps: list = [None] * n
    fields = _joint_solve(jp, num, den) if (ALIGN_JOINT and jp) else None
    for k in range(n):
        if not den[k].any():
            continue
        disp = fields[k] if fields is not None else num[k] / np.maximum(den[k], 1.0)[..., None]
        if np.abs(disp).max() < 0.25:
            continue
        if ALIGN_MESH:
            # the per-pixel shift is the target; a grid warp that keeps straight lines straight
            # is what is applied
            # target keeps the seam fade (disp); trust is high wherever any pair asked for a move
            wt = np.clip(den[k] * 3.0, 0.0, 1.0)
            disp = _mesh_fit(disp, wt, grays[k], fms[k])
            mesh_lines += getattr(_mesh_fit, "last_lines", 0)
        disps[k] = disp.astype(np.float32)
    fitted = [None if D is None else D.copy() for D in disps] if ALIGN_DEBUG else None
    _NW_DBG.clear()
    reverted = _never_worse(disps, grays, fms, used) if ALIGN_SAFETY else 0
    if ALIGN_DEBUG:
        # canvas-size (work scale) maps for diagnosis: wanted shift (pairwise target), fitted grid
        # shift, and what is left after the safety checks; max over frames
        cwk, chk = int(round(canvas_w * s)) + 1, int(round(canvas_h * s)) + 1
        maps = {name: np.zeros((chk, cwk), np.float32) for name in ("want", "fit", "kept", "pair", "rev_match", "rev_bend")}
        for (k, why), m in _NW_DBG.items():
            x0, y0 = corners[k]
            sl = (slice(y0, y0 + m.shape[0]), slice(x0, x0 + m.shape[1]))
            maps["rev_" + why][sl] = np.maximum(maps["rev_" + why][sl], m)
        for k in range(n):
            x0, y0 = corners[k]
            h_, w_ = grays[k].shape
            sl = (slice(y0, y0 + h_), slice(x0, x0 + w_))
            if den[k].any():
                raw = num[k] / np.maximum(den[k], 1.0)[..., None]
                maps["want"][sl] = np.maximum(maps["want"][sl], np.linalg.norm(raw, axis=2) / s)
                maps["pair"][sl] = np.maximum(maps["pair"][sl], np.clip(den[k], 0, 1))
            for name, src in (("fit", fitted), ("kept", disps)):
                if src[k] is not None:
                    maps[name][sl] = np.maximum(maps[name][sl], np.linalg.norm(src[k], axis=2) / s)
        ALIGN_DEBUG_OUT.clear()
        ALIGN_DEBUG_OUT.update(maps, **dbg, scale=s, canvas_w=canvas_w, canvas_h=canvas_h)
    for k, w in enumerate(items):
        disp = disps[k]
        if disp is None or np.abs(disp).max() < 0.25:
            continue
        H_, W_ = w.img.shape[:2]
        D = cv2.resize(disp, (W_, H_), interpolation=cv2.INTER_LINEAR) / s
        gx, gy = np.meshgrid(np.arange(W_, dtype=np.float32), np.arange(H_, dtype=np.float32))
        mx, my = gx + D[..., 0], gy + D[..., 1]
        moved = cv2.remap(w.img, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        # a pixel that would be read from outside the frame keeps its original value: no holes
        ok = cv2.remap(full_masks[k], mx, my, cv2.INTER_NEAREST, borderValue=0) > 0
        w.img = np.where(ok[..., None], moved, w.img)
        moved_px += int(((np.abs(D) > 0.5).any(axis=2) & ok).sum())
    return {"align_pairs": pairs, "align_px_moved": moved_px,
            "align_p95_shift_px": round(float(np.median(shifts)), 1) if shifts else 0.0,
            "align_max_p95_shift_px": round(float(max(shifts)), 1) if shifts else 0.0,
            "align_work_scale": round(s, 3), "align_mesh": ALIGN_MESH, "align_mesh_lines": mesh_lines,
            "align_safety_reverted_work_px": reverted}


def _box_slices(shape, fx, fy, X0, Y0, bshape):
    """Overlap of a canvas box (X0, Y0, bshape) with a frame at (fx, fy) of `shape`: returns
    (frame slices, box slices) or None."""
    ys0, xs0 = max(0, Y0 - fy), max(0, X0 - fx)
    ys1, xs1 = min(shape[0], Y0 - fy + bshape[0]), min(shape[1], X0 - fx + bshape[1])
    if ys1 <= ys0 or xs1 <= xs0:
        return None
    by0, bx0 = ys0 - (Y0 - fy), xs0 - (X0 - fx)
    return ((slice(ys0, ys1), slice(xs0, xs1)),
            (slice(by0, by0 + ys1 - ys0), slice(bx0, bx0 + xs1 - xs0)))


def _box_get(arr, fx, fy, X0, Y0, bshape):
    out = np.zeros(bshape, arr.dtype)
    sl = _box_slices(arr.shape, fx, fy, X0, Y0, bshape)
    if sl:
        out[sl[1]] = arr[sl[0]]
    return out


def _box_set(arr, fx, fy, X0, Y0, sel, value):
    sl = _box_slices(arr.shape, fx, fy, X0, Y0, sel.shape)
    if sl:
        arr[sl[0]][sel[sl[1]]] = value


def ghost_map(items: list[Warped], full_masks: list[np.ndarray], canvas_w: int, canvas_h: int, reach_px: float,
              work_width: int = 2048, thresh: float = GHOST_THRESH, tol_px: int = 2,
              min_blob: int = GHOST_MIN_BLOB, skip_src: frozenset = frozenset()) -> tuple[np.ndarray, dict]:
    """Where would the wide blend draw a ghost? Under parallax (phone swung round the hand, not the
    lens) a near object sits at different places in two neighbouring frames. Multi-band blending
    mixes their low frequencies over `reach_px` either side of the seam, so the second copy shows
    through as a translucent chair back or a faded extra desk leg (c14c9f2571bb, Dec 10 2026).

    For each pair of overlapping frames (exposure-compensated, pre-seam masks) a pixel "disagrees"
    when one frame's value lies outside the other's local min/max envelope (`tol_px`, so 1-2 px of
    registration noise doesn't count) by more than `thresh` grey levels. Disagreement only matters
    within `reach_px` of a seam, so the map is cut to that band. Returns a 0..1 float map at canvas
    resolution (1 = blend narrowly here) and stats."""
    s = min(1.0, work_width / canvas_w)
    cw, ch = int(round(canvas_w * s)) + 2, int(round(canvas_h * s)) + 2
    grays, fms, corners = _small(items, full_masks, s)
    _, sms, _ = _small(items, [w.mask for w in items], s)
    disagree = np.zeros((ch, cw), np.uint8)
    owner = np.full((ch, cw), -1, np.int32)
    for idx, (sm, (cx, cy)) in enumerate(zip(sms, corners)):
        h, w_ = min(sm.shape[0], ch - cy), min(sm.shape[1], cw - cx)
        view = owner[cy:cy + h, cx:cx + w_]
        view[sm[:h, :w_] & (view < 0)] = items[idx].src
    pairs = 0
    for i, j, (x0, y0, x1, y1), _, found in _pair_disagreement(items, grays, fms, corners, cw, ch, thresh, tol_px,
                                                                min_blob, skip_src=skip_src):
        pairs += 1
        for bx, by, bw, bh, m in found:  # specks, smooth glare and exposure steps already dropped
            disagree[y0 + by:y0 + by + bh, x0 + bx:x0 + bx + bw] |= m.astype(np.uint8)
    disagree = disagree > 0
    # seam lines: owner label changes between neighbours
    seam = np.zeros((ch, cw), bool)
    o = owner
    seam[:, 1:] |= (o[:, 1:] != o[:, :-1]) & (o[:, 1:] >= 0) & (o[:, :-1] >= 0)
    seam[1:, :] |= (o[1:, :] != o[:-1, :]) & (o[1:, :] >= 0) & (o[:-1, :] >= 0)
    r = max(2.0, reach_px * s)
    near_seam = cv2.distanceTransform((~seam).astype(np.uint8), cv2.DIST_L2, 3) <= r
    g = (disagree & near_seam).astype(np.float32)
    # small grow so the object's edge is covered, then feather the switch between the two blends
    grow = max(3, int(r / 8)) | 1
    g = cv2.dilate(g, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (grow, grow)))
    g = np.clip(cv2.GaussianBlur(g, (0, 0), max(1.0, r / 12)) * 1.5, 0, 1)
    dbg = os.environ.get("BORING360_AI_GHOST_DEBUG")
    if dbg:
        vis = np.zeros((ch, cw, 3), np.uint8)
        vis[seam] = (0, 255, 0)
        vis[disagree] = (0, 0, 255)
        vis[..., 0] = (g * 255).astype(np.uint8)
        cv2.imwrite(dbg, vis)
    full = cv2.resize(g, (canvas_w, canvas_h), interpolation=cv2.INTER_LINEAR)
    return full, {"ghost_pairs": pairs, "ghost_seam_px": int(seam.sum()),
                  "ghost_flagged_pct_of_seam": round(100.0 * float((disagree & seam).sum()) / max(1, int(seam.sum())), 1),
                  "ghost_area_pct": round(100.0 * float((g > 0.5).mean()), 3)}


def wrap_join(ext: np.ndarray, ext_mask: np.ndarray, W: int, pad: int, half: int | None = None,
              work_scale: int = 4, feather_px: int = 8) -> tuple[np.ndarray, np.ndarray, dict]:
    """Cut one period [0, W) out of the blended extended canvas without a straight seam at the wrap.

    The extended canvas holds every column near the cut twice: at its own place (canvas x + pad)
    and one period away (canvas x + pad + W). Seams and blending treat the two copies separately,
    so below the horizon row a different frame can win each copy, and the plain crop
    ext[:, pad:pad + W] then joins them along a ruler-straight vertical line: a near chair shows
    its base on one side and stray legs on the other (1d7d19daef87, 6e94c48613ed, 554ad306e091).

    Here, inside a band of +/-half columns round the cut, each row switches from the far copy to
    the near copy along the cheapest connected path through |near - far| (dynamic programming at
    1/work_scale size), so the join runs through floor or wall where both copies agree, with a
    short feather. Outside the band the result is exactly the old crop."""
    H = ext.shape[0]
    if half is None:
        half = pad // 2
    half = int(min(half, pad, W // 4))
    if half < 4 * work_scale:
        return ext[:, pad:pad + W], ext_mask[:, pad:pad + W], {"wrap_join": "skipped"}
    near = ext[:, pad - half:pad + half]            # pano columns [-half, half) at their own place
    far = ext[:, W + pad - half:W + pad + half]      # the same columns one period away
    nm = ext_mask[:, pad - half:pad + half] > 0
    fm = ext_mask[:, W + pad - half:W + pad + half] > 0
    # where only one copy has pixels, use it for both (no cost to switch there)
    near = np.where((~nm & fm)[..., None], far, near)
    far = np.where((~fm & nm)[..., None], near, far)
    both = nm | fm

    s = work_scale
    hs, ws = max(1, H // s), max(1, (2 * half) // s)
    a = cv2.resize(near, (ws, hs), interpolation=cv2.INTER_AREA).astype(np.float32)
    b = cv2.resize(far, (ws, hs), interpolation=cv2.INTER_AREA).astype(np.float32)
    cost = np.abs(a - b).sum(axis=2)
    # edges count double: a path along an object outline is as bad as one through it
    ga = cv2.Laplacian(cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_BGR2GRAY), cv2.CV_32F)
    gb = cv2.Laplacian(cv2.cvtColor(b.astype(np.uint8), cv2.COLOR_BGR2GRAY), cv2.CV_32F)
    cost += np.abs(ga - gb)
    cost = cv2.GaussianBlur(cost, (0, 0), 1.0)
    # tie-break toward the planned cut (the centre of a horizon frame, where both copies match)
    cost += 0.02 * np.abs(np.arange(ws, dtype=np.float32) - ws / 2)[None, :]

    acc = cost.copy()
    back = np.zeros((hs, ws), np.int8)
    for y in range(1, hs):
        prev = acc[y - 1]
        left = np.r_[np.inf, prev[:-1]]
        right = np.r_[prev[1:], np.inf]
        stack = np.stack([left, prev, right])
        k = stack.argmin(axis=0)
        acc[y] += stack[k, np.arange(ws)]
        back[y] = k.astype(np.int8) - 1
    path = np.empty(hs, np.int64)
    path[-1] = int(acc[-1].argmin())
    for y in range(hs - 1, 0, -1):
        path[y - 1] = min(ws - 1, max(0, path[y] + back[y, path[y]]))

    # full-size switch column per row (band coordinates), then a short feather far -> near
    yy = np.minimum(np.arange(H) // s, hs - 1)
    c = (path[yy].astype(np.float32) + 0.5) * s
    c = cv2.GaussianBlur(c.reshape(-1, 1), (1, 0), sigmaX=0.1, sigmaY=float(s)).ravel()
    xs = np.arange(2 * half, dtype=np.float32)[None, :]
    alpha = np.clip((xs - c[:, None] + feather_px) / (2.0 * feather_px), 0.0, 1.0)[..., None]
    band = np.clip(far.astype(np.float32) * (1 - alpha) + near.astype(np.float32) * alpha + 0.5, 0, 255).astype(np.uint8)

    pano = ext[:, pad:pad + W].copy()
    valid = ext_mask[:, pad:pad + W].copy()
    pano[:, :half] = band[:, half:]
    pano[:, W - half:] = band[:, :half]
    vb = (both.astype(np.uint8) * 255)
    valid[:, :half] = vb[:, half:]
    valid[:, W - half:] = vb[:, :half]

    on_path = cost[np.arange(hs), path]
    straight = cost[:, ws // 2]
    info = {"wrap_join": "path", "wrap_band_px": 2 * half,
            "wrap_path_cost": round(float(on_path.mean()), 2),
            "wrap_straight_cost": round(float(straight.mean()), 2),
            "wrap_path_max_offset_px": int(np.abs((path + 0.5) * s - half).max())}
    return pano, valid, info


def blend(items: list[Warped], canvas_w: int, canvas_h: int, blend_strength: float = 5.0,
          low_band_frac: float = 0.0, full_masks: list[np.ndarray] | None = None,
          ghost_guard: bool = False, skip_src: frozenset = frozenset()) -> tuple[np.ndarray, np.ndarray, dict]:
    """Multi-band blend. With ghost_guard (and the pre-seam masks), places where neighbouring
    frames disagree near a seam get a second, narrower blend (BORING360_AI_GHOST_BANDS bands, or
    the blend_strength count without the low_band_frac widening) instead of the wide one, so a
    misplaced near object is cut cleanly rather than mixed in as a translucent ghost. Elsewhere
    the wide blend is kept unchanged. Frames in `skip_src` (gyro-only) take no part."""
    bands = blend_bands(canvas_w, canvas_h, len({w.src for w in items}), blend_strength, low_band_frac)
    result, result_mask = _multiband(items, canvas_w, canvas_h, bands)
    info = {"blender": "MultiBandBlender", "bands": bands, "blend_strength": blend_strength,
            "low_band_frac": low_band_frac}
    if ghost_guard and full_masks is not None:
        narrow = int(os.environ.get("BORING360_AI_GHOST_BANDS", "0")) or \
            blend_bands(canvas_w, canvas_h, len({w.src for w in items}), blend_strength, 0.0)
        if narrow < bands:
            alpha, ginfo = ghost_map(items, full_masks, canvas_w, canvas_h, reach_px=float(2 ** bands),
                                     skip_src=skip_src)
            info.update(ginfo)
            info["ghost_narrow_bands"] = narrow
            if ginfo["ghost_area_pct"] > 0:
                sharp, _ = _multiband(items, canvas_w, canvas_h, narrow)
                a = alpha[..., None]
                result = np.clip(result * (1 - a) + sharp * a + 0.5, 0, 255).astype(np.uint8)
    return result, result_mask, info
