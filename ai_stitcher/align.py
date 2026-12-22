"""Rotation-only bundle adjustment with gyro priors.

Same model as cv2.detail.BundleAdjusterRay (minimise the angle between matched world rays of
a purely rotating camera, shared focal scale), plus what that class cannot take: soft gyro priors.

Priors are split by what a phone actually measures well:
  * forward axis (yaw + pitch): cross(R[:,2], Rp[:,2]) / SIGMA_AXIS  -> always used
  * roll (right axis):          cross(R[:,0], Rp[:,0]) / SIGMA_ROLL  -> only when the capture
    reports roll (older app builds send roll == 0 for every frame, which is not a measurement)
No camera is held fixed. The gauge (global yaw + gravity direction) comes from the consensus of
all priors, so one frame with a bad prior cannot tilt the whole sphere, and the horizon is levelled
by the pitch priors of every frame instead of a separate wave-correction step. Robust soft_l1 loss
on all residuals downweights both outlier matches and outlier priors.

Reported error = median angle (deg) between matched world rays; RMS is dominated by the outliers
the robust loss deliberately ignores, so it is reported but not used as the quality figure.
"""
from __future__ import annotations

import math
import os

import numpy as np
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix
from scipy.spatial.transform import Rotation

from . import poses

SIGMA_MATCH_RAD = 0.0025
SIGMA_AXIS_RAD = math.radians(3.0)
SIGMA_ROLL_RAD = math.radians(5.0)
MAX_PTS_PER_PAIR = 150
IRLS_ROUNDS = 4
HUBER_C = 2.0  # in units of SIGMA_MATCH_RAD
PRIOR_GATE_DEG = 10.0        # pair median error under gyro priors (roll measured)
PRIOR_GATE_NOROLL_DEG = 60.0  # ... roll not measured: two frames hand-rolled +/-25 deg differ by up to 50
PAIR_REJECT_DEG = 1.0        # pair median error against the current solution
# Shared radial distortion (k1, k2), solved jointly with rotations + focal. A weak zero-mean
# prior keeps it bounded when overlaps are thin. OFF by default: on the 2026-12-03 Modal re-check
# both real captures came out near-rectified (k ~ 0 on 357f) or unchanged in error (7e10 stays at
# 0.86 deg: hand-held parallax, not lens), while costing ~10 s of BA + per-pixel inverse in the warp.
# Recovers synthetic distortion exactly (tests case C), so enable it for wide/ultrawide lenses.
REFINE_DISTORTION = os.environ.get("BORING360_AI_REFINE_DISTORTION", "0") == "1"
SIGMA_K = 0.25
# Hard bounds on the shared focal scale (solved focal / focal from the app's HFOV). With the old
# angle-only cost, noisy captures drifted upward (7e10: 1.22; prod 56b8b0ff4994: 1.47, which shrank
# every frame and left 4.3% holes); the cost is now pixel-scaled (see residuals), the bounds stay
# as a backstop. Max 1.4 (~49 deg for the app's 65 deg default): with the unbiased cost, prod
# captures 25fff5b6629b and 80b28a212aa3 still pinned the old 1.25 bound, i.e. the current phone's
# lens is narrower than 65 deg (the app's capture guide assumes 50 deg). Coverage guard + gap fill
# still refuse/repair undersized frames.
# Since the app sends the lens's own HFOV (EXIF, 56.8 deg on the test phone), good captures solve
# to 1.02-1.06. Blurred frames (smudged lens, prod df7f42b47a56) let it drift to 1.13, which put
# the ring light twice on the ceiling; capped at 1.08 the same capture stitched cleanly and 6
# replays kept their error and coverage (2026-12-07). The floor stays low for lenses wider than
# their reported HFOV (tests case C: 0.91).
FOCAL_SCALE_MIN = float(os.environ.get("BORING360_AI_FOCAL_SCALE_MIN", "0.8"))
FOCAL_SCALE_MAX = float(os.environ.get("BORING360_AI_FOCAL_SCALE_MAX", "1.08"))
# Phones that don't report a 35 mm focal length get a guessed 65 deg HFOV, while real main lenses
# are ~50-60 deg. That hits the 1.08 cap (prod 4d58a62839f1, c46df39103f4, 4bf9d54602ac), and
# raising the cap alone is not enough: the first prior gate throws away good pairs before the focal
# is solved. So for a guessed lens the focal is first read off the matches + gyro
# (estimate_focal_scale), then refined by at most this much. 2026-12-18, 5 archived captures with
# their lens value hidden: error back to the known-lens result (0.23-0.44 deg on the 4 normal ones,
# against 0.68-5.3 without this); 1.04 held the blurred one (df7f42b47a56) best of 1.02-1.08.
FOCAL_SCALE_MAX_ESTIMATED = float(os.environ.get("BORING360_AI_FOCAL_SCALE_MAX_ESTIMATED", "1.04"))
FOCAL_SEARCH_GRID = np.exp(np.linspace(math.log(0.85), math.log(1.45), 41))  # 65.3 deg -> 74..48 deg
FOCAL_SEARCH_MIN_PAIRS = 10


def estimate_focal_scale(R_prior: list[np.ndarray | None], f: list[float], sizes: list[tuple[int, int]],
                         matches: list[tuple[int, int, np.ndarray, np.ndarray]]) -> float | None:
    """Focal scale at which the matches agree best with the gyro priors (median over pairs of the
    pair's median ray error, times the scale so it is measured in pixels like the BA cost).
    None when too few pairs have a prior on both frames."""
    usable = [m for m in matches if len(m[2]) >= 8 and R_prior[m[0]] is not None and R_prior[m[1]] is not None]
    if len(usable) < FOCAL_SEARCH_MIN_PAIRS:
        return None

    def world(pts, k, g):
        w, h = sizes[k]
        v = np.stack([(pts[:, 0] - w / 2) / (f[k] * g), (pts[:, 1] - h / 2) / (f[k] * g), np.ones(len(pts))], 1)
        return (v / np.linalg.norm(v, axis=1, keepdims=True)) @ R_prior[k].T

    def cost(g):
        return g * float(np.median([
            np.median(np.arccos(np.clip((world(pi, i, g) * world(pj, j, g)).sum(1), -1, 1)))
            for i, j, pi, pj in usable]))

    return float(min(FOCAL_SEARCH_GRID, key=cost))


# Independent neighbours that must agree on the correction. 3, not 2: on df7f42b47a56 two lower-ring
# neighbours seeing near desks (~1 m, parallax) agreed on a 12 deg turn of frame 31 that left the
# result neither better nor worse; b412d48fa6ca's real drift had 4.
RESEED_MIN_PAIRS = 3
RESEED_AGREE_DEG = 2.5        # max spread between the corrections they imply
RESEED_MIN_INLIERS = 15
RESEED_MAX_TILT_DEG = 4.0     # the correction must be (almost) a turn about the vertical axis


def _pair_correction(ri: np.ndarray, rj: np.ndarray, Ri: np.ndarray, Rj: np.ndarray) -> tuple[np.ndarray, float]:
    """Rotation C (world frame) with C @ Ri @ ri ~ Rj @ rj (Kabsch on unit rays), and its fit
    residual (median deg). Holding j at its prior, C @ Ri is where frame i really points."""
    wi, wj = ri @ Ri.T, rj @ Rj.T
    U, _, Vt = np.linalg.svd(wi.T @ wj)
    D = np.diag([1.0, 1.0, float(np.sign(np.linalg.det(Vt.T @ U.T)))])
    C = Vt.T @ D @ U.T
    res = np.degrees(np.arccos(np.clip(((wi @ C.T) * wj).sum(1), -1, 1)))
    return C, float(np.median(res))


def reseed_drifted(R_prior: list[np.ndarray | None], f: list[float], sizes: list[tuple[int, int]],
                   matches: list[tuple[int, int, np.ndarray, np.ndarray]], gate_deg: float = PRIOR_GATE_DEG
                   ) -> tuple[list[np.ndarray | None], dict]:
    """Gyro yaw is integrated and drifts; pitch/roll come from gravity and don't. When a frame's
    heading is off by more than the prior gate, every true match it has fails the gate and
    bundle_adjust throws them all away, leaving the frame at its wrong prior (prod b412d48fa6ca:
    frame 12, the anchor, ~16 deg off; all 7 of its pairs gated, each implying the same 12-17 deg
    turn about the vertical with a 0.05-0.16 deg fit). A false match from repeating texture is
    self-consistent within its pair but not *across* neighbours, so a frame is re-seeded only when:
      - most of its usable pairs fail the gate,
      - >= RESEED_MIN_PAIRS of those, with different neighbours that themselves pass the gate with
        someone else, imply corrections within RESEED_AGREE_DEG of each other,
      - the consensus is a turn about the vertical (tilt <= RESEED_MAX_TILT_DEG).
    Returns priors with those frames replaced by the corrected rotation (the BA then starts there
    and its gyro prior no longer drags them back), plus stats."""
    from scipy.spatial.transform import Rotation

    n = len(R_prior)

    def rays(pts, k):
        w, h = sizes[k]
        v = np.stack([(pts[:, 0] - w / 2) / f[k], (pts[:, 1] - h / 2) / f[k], np.ones(len(pts))], 1)
        return v / np.linalg.norm(v, axis=1, keepdims=True)

    # median error of every usable pair under the priors
    info = []  # (i, j, med, ri, rj)
    for i, j, pi, pj in matches:
        if len(pi) < RESEED_MIN_INLIERS or R_prior[i] is None or R_prior[j] is None:
            continue
        ri, rj = rays(pi, i), rays(pj, j)
        wi, wj = ri @ R_prior[i].T, rj @ R_prior[j].T
        med = float(np.median(np.degrees(np.arccos(np.clip((wi * wj).sum(1), -1, 1)))))
        info.append((i, j, med, ri, rj))
    passes = {k: 0 for k in range(n)}
    fails: dict[int, list] = {k: [] for k in range(n)}
    for i, j, med, ri, rj in info:
        if med <= gate_deg:
            passes[i] += 1; passes[j] += 1
        else:
            fails[i].append((j, ri, rj, False)); fails[j].append((i, rj, ri, True))
    out = list(R_prior)
    done: dict[int, dict] = {}
    # most-failed frames first; once one is fixed its pairs no longer count against neighbours
    for k in sorted(range(n), key=lambda k: -len(fails[k])):
        cands = [(j, rk, rj) for j, rk, rj, _ in fails[k] if passes[j] > 0 and j not in done]
        if len(cands) < RESEED_MIN_PAIRS or len(fails[k]) <= passes[k]:
            continue
        Cs = []
        for j, rk, rj in cands:
            C, res = _pair_correction(rk, rj, out[k], out[j])
            if res < 1.0:
                Cs.append((j, C))
        if len(Cs) < RESEED_MIN_PAIRS:
            continue
        # consensus: the correction most others agree with (within RESEED_AGREE_DEG)
        best, best_agree = None, []
        for j, C in Cs:
            agree = [(jj, CC) for jj, CC in Cs
                     if math.degrees(np.linalg.norm(Rotation.from_matrix(CC @ C.T).as_rotvec())) <= RESEED_AGREE_DEG]
            if len(agree) > len(best_agree):
                best, best_agree = C, agree
        if len(best_agree) < RESEED_MIN_PAIRS:
            continue
        mean = Rotation.from_matrix(np.array([C for _, C in best_agree])).mean().as_matrix()
        rv = Rotation.from_matrix(mean).as_rotvec()
        ang = math.degrees(np.linalg.norm(rv))
        axis = rv / max(np.linalg.norm(rv), 1e-12)
        tilt_deg = ang * math.hypot(axis[0], axis[2])  # rotation not about world-vertical (y)
        if tilt_deg > RESEED_MAX_TILT_DEG:
            continue
        out[k] = mean @ out[k]
        done[k] = {"deg": round(ang, 2), "tilt_deg": round(tilt_deg, 2),
                   "neighbours": sorted(int(j) for j, _ in best_agree), "gated_pairs": len(fails[k]),
                   "passing_pairs": passes[k]}
        # its pairs with the agreeing neighbours now count as passing for those neighbours
        for j, _ in best_agree:
            passes[j] += 1
    return out, {"reseeded_frames": {int(k): v for k, v in done.items()}}


# Closing the ring. The gyro heading can drift by 13-29 deg over the ten columns, which all lands between
# the last column and the first. Every pair across that join then misses the prior gate and is dropped for
# good, and the same object is drawn twice there (prod b7f9f7ca47ca, df7f42b47a56, b3215d502e73).
# reseed_drifted cannot help: it moves one frame at a time, and here the error is spread over the ring.
RING_VOTE_MAX_YAW_DEG = 45.0    # repeated wall patterns vote 55-63 deg
RING_VOTE_MAX_TILT_DEG = 6.0    # heading drift is a turn about the vertical
RING_VOTE_MAX_FIT_DEG = 1.0
RING_STRONG_MIN_INLIERS = 40    # a "strong" pair: many matches that fit a near-vertical turn closely
RING_STRONG_MAX_TILT_DEG = 4.0
RING_STRONG_MAX_FIT_DEG = 0.5
RING_BROKEN_DEG = 3.0           # strong pair left this far apart by the solution = broken
# 18 archived captures: 0-3 broken strong pairs on sound ones, 5-7 on the four that are visibly off.
RING_MIN_BROKEN = 4
RING_MIN_GAIN = 3               # the new solution must repair this many and agree with this many more pairs
RING_MAX_PITCH_DEG = 50.0       # floor and ceiling shots are not part of the ring
RING_AGREE_DEG = 3.0            # a vote counts for a ring when it is closer than this
# The turns between columns add up to a full circle only at the right focal length. At the phone's reported
# one they can miss it by 20 deg (5e13fcecf24b), and a robust solve then dumps all of that on the weakest
# step: closed at the join, newly broken somewhere else. So the focal scale is searched together with the turns.
RING_FOCAL_GRID = np.arange(0.94, 1.0801, 0.01)


def _unit_rays(pts: np.ndarray, size: tuple[int, int], f: float, dist: tuple[float, float] = (0.0, 0.0)) -> np.ndarray:
    return poses.pixel_rays(pts, poses.K_matrix(f, *size), dist)


def _ring_votes(R_prior, f, sizes, matches) -> list[tuple[int, int, float, float, bool]]:
    """(i, j, turn in deg that i's heading needs relative to j's, weight, strong) for each usable pair."""
    votes = []
    for i, j, pi, pj in matches:
        if len(pi) < RESEED_MIN_INLIERS or R_prior[i] is None or R_prior[j] is None:
            continue
        C, fit = _pair_correction(_unit_rays(pi, sizes[i], f[i]), _unit_rays(pj, sizes[j], f[j]),
                                  R_prior[i], R_prior[j])
        rv = np.degrees(Rotation.from_matrix(C).as_rotvec())
        tilt = math.hypot(rv[0], rv[2])
        if fit < RING_VOTE_MAX_FIT_DEG and tilt < RING_VOTE_MAX_TILT_DEG and abs(rv[1]) < RING_VOTE_MAX_YAW_DEG:
            strong = (len(pi) >= RING_STRONG_MIN_INLIERS and fit < RING_STRONG_MAX_FIT_DEG
                      and tilt < RING_STRONG_MAX_TILT_DEG)
            votes.append((i, j, float(rv[1]), min(len(pi), MAX_PTS_PER_PAIR) / MAX_PTS_PER_PAIR, strong))
    return votes


def _ring_offsets(n: int, votes: list) -> tuple[np.ndarray, float]:
    """Heading correction per frame (deg) that satisfies all pairs together, the ones across the join
    included, and how much agreement it found. Robust least squares, tightened in steps so false pairs
    lose their say."""
    I, J = np.array([v[0] for v in votes]), np.array([v[1] for v in votes])
    turn, w0 = np.array([v[2] for v in votes]), np.sqrt([v[3] for v in votes])
    A = np.zeros((len(votes), n))
    A[np.arange(len(votes)), I] = 1.0
    A[np.arange(len(votes)), J] = -1.0
    w, off = w0, np.zeros(n)
    for tol, power in ((8.0, 1), (4.0, 2), (2.0, 2)):
        for _ in range(15):
            Aw = A * w[:, None]
            off = np.linalg.solve(Aw.T @ A + 1e-3 * np.eye(n), Aw.T @ turn)
            w = w0 / np.maximum(1.0, np.abs(A @ off - turn) / tol) ** power
    miss = np.abs(A @ off - turn) / RING_AGREE_DEG
    agreement = float((w0 ** 2 * np.maximum(0.0, 1.0 - miss ** 2)).sum())
    return off - np.median(off), agreement


def _pair_errors(Rs, f, sizes, matches, fs: float, dist) -> dict[tuple[int, int], float]:
    """Median angle (deg) between each pair's matched world rays under a solution."""
    out = {}
    for i, j, pi, pj in matches:
        if len(pi) < 8:
            continue
        wi = _unit_rays(pi, sizes[i], f[i] * fs, dist) @ Rs[i].T
        wj = _unit_rays(pj, sizes[j], f[j] * fs, dist) @ Rs[j].T
        out[(i, j)] = float(np.median(np.degrees(np.arccos(np.clip((wi * wj).sum(1), -1, 1)))))
    return out


def close_ring(solution, R_prior: list[np.ndarray | None], f: list[float], sizes: list[tuple[int, int]],
               matches: list[tuple[int, int, np.ndarray, np.ndarray]], **ba_args):
    """Check a bundle_adjust solution and, when it left several strong pairs broken, solve again from
    headings corrected round the whole ring. Returns (solution, stats). The first solution is returned
    untouched unless the second repairs at least RING_MIN_GAIN strong pairs, agrees with at least
    RING_MIN_GAIN more pairs overall AND loses no more pairs round the ring than it repairs (a few pairs
    always change sides: near objects, or pairs that only fitted the open ring).
    2026-12-20, 15 sound captures x 6 kinds of added drift: 3 or more pairs misplaced in 60 of 90 cases
    without this, 13 with it, none made worse. R_prior: the gyro priors before reseed_drifted."""
    strong = [(i, j) for i, j, _, _, s in _ring_votes(R_prior, f, sizes, matches) if s]

    def judge(sol):
        err = _pair_errors(sol[0], f, sizes, matches, sol[1], sol[2])
        return sum(err[k] > RING_BROKEN_DEG for k in strong), sum(e < PAIR_REJECT_DEG for e in err.values()), err

    broken, agree, err = judge(solution)
    info = {"strong_pairs": len(strong), "broken": broken, "pairs_agreeing": agree, "applied": False}
    if broken < RING_MIN_BROKEN:
        return solution, {"ring_closure": info}
    best = None
    for g in RING_FOCAL_GRID:
        votes = _ring_votes(R_prior, [x * g for x in f], sizes, matches)
        if votes:
            off, agreement = _ring_offsets(len(R_prior), votes)
            if best is None or agreement > best[0]:
                best = (agreement, off, float(g))
    if best is None:
        return solution, {"ring_closure": info}
    _, off, g = best
    turned = [None if R is None else poses.rot_y(math.radians(a)) @ R for a, R in zip(off, R_prior)]
    turned, _ = reseed_drifted(turned, f, sizes, matches)
    second = bundle_adjust([R if R is not None else np.eye(3) for R in turned], f, sizes, matches, turned, **ba_args)
    broken2, agree2, err2 = judge(second)
    level = [R is not None and abs(R[1, 2]) < math.sin(math.radians(RING_MAX_PITCH_DEG)) for R in R_prior]
    newly = [(i, j) for (i, j), e in err.items()
             if e < PAIR_REJECT_DEG and err2[(i, j)] > RING_BROKEN_DEG and level[i] and level[j]]
    info.update(broken_after=broken2, pairs_agreeing_after=agree2, newly_broken=len(newly),
                max_turn_deg=round(float(np.abs(off).max()), 1), ring_focal_scale=round(g, 2))
    if broken - broken2 >= max(RING_MIN_GAIN, len(newly)) and agree2 - agree >= RING_MIN_GAIN:
        info["applied"] = True
        return second, {"ring_closure": info}
    return solution, {"ring_closure": info}


def priors_have_roll(priors: list) -> bool:
    rolls = [abs(p[2]) for p in priors if p is not None]
    return bool(rolls) and max(rolls) > 1e-6


def bundle_adjust(R0: list[np.ndarray], f0: list[float], sizes: list[tuple[int, int]],
                  matches: list[tuple[int, int, np.ndarray, np.ndarray]],
                  R_prior: list[np.ndarray | None], use_roll_prior: bool = True,
                  refine_focal: bool = True, refine_distortion: bool = REFINE_DISTORTION,
                  focal_max: float | None = None
                  ) -> tuple[list[np.ndarray], float, tuple[float, float], dict]:
    """Returns (rotations, focal_scale, (k1, k2), stats); per-frame focal = f0[k] * focal_scale,
    radial distortion (k1, k2) shared by all frames (see poses.undistort_norm).

    When roll is not measured, solve twice: first with a very weak roll prior (sigma 30 deg, wide
    enough for hand-held roll of +/-25 deg) so no frame can wander into a wrong basin, then
    without it, starting from that solution."""
    focal_max = FOCAL_SCALE_MAX if focal_max is None else focal_max
    if use_roll_prior:
        return _bundle_adjust(R0, f0, sizes, matches, R_prior, SIGMA_ROLL_RAD, refine_focal, refine_distortion,
                              focal_max=focal_max)
    R1, fs1, k1, s1 = _bundle_adjust(R0, f0, sizes, matches, R_prior, math.radians(30.0), refine_focal,
                                     refine_distortion, gauge=False, focal_max=focal_max)
    R2, fs, k, s2 = _bundle_adjust(R1, f0, sizes, matches, R_prior, None, refine_focal, refine_distortion,
                                   fs0=fs1, dist0=k1, focal_max=focal_max)
    s2["median_err_before_deg"] = s1["median_err_before_deg"]
    s2["nfev"] = s1["nfev"] + s2["nfev"]
    return R2, fs, k, s2


def _bundle_adjust(R0, f0, sizes, matches, R_prior, sigma_roll: float | None, refine_focal: bool,
                   refine_dist: bool, gauge: bool = True, fs0: float = 1.0,
                   dist0: tuple[float, float] = (0.0, 0.0), focal_max: float = FOCAL_SCALE_MAX):
    use_roll_prior = sigma_roll is not None
    n = len(R0)
    rng = np.random.default_rng(0)
    I, J, PID, UI, VI, UJ, VJ = [], [], [], [], [], [], []
    for pid, (i, j, pi, pj) in enumerate(matches):
        if len(pi) < 8:
            continue
        if len(pi) > MAX_PTS_PER_PAIR:
            sel = rng.choice(len(pi), MAX_PTS_PER_PAIR, replace=False)
            pi, pj = pi[sel], pj[sel]
        I.append(np.full(len(pi), i)); J.append(np.full(len(pi), j)); PID.append(np.full(len(pi), pid))
        UI.append(pi[:, 0] - sizes[i][0] / 2); VI.append(pi[:, 1] - sizes[i][1] / 2)
        UJ.append(pj[:, 0] - sizes[j][0] / 2); VJ.append(pj[:, 1] - sizes[j][1] / 2)
    if not I:
        return list(R0), fs0, tuple(dist0), {"observations": 0}
    I, J, PID = np.concatenate(I), np.concatenate(J), np.concatenate(PID)
    UI, VI, UJ, VJ = map(np.concatenate, (UI, VI, UJ, VJ))
    F = np.asarray(f0, dtype=np.float64)
    m = len(I)

    pk = [k for k in range(n) if R_prior[k] is not None]
    P_fwd = np.array([R_prior[k][:, 2] for k in pk])
    P_right = np.array([R_prior[k][:, 0] for k in pk])
    n_prior_res = 3 * len(pk) * (2 if use_roll_prior else 1)
    i_fs = 3 * n if refine_focal else None
    i_k = 3 * n + (1 if refine_focal else 0) if refine_dist else None
    n_par = 3 * n + (1 if refine_focal else 0) + (2 if refine_dist else 0)
    n_k_res = 2 if refine_dist else 0
    x0 = np.concatenate([Rotation.from_matrix(np.array(R0)).as_rotvec().ravel()]
                        + ([np.array([math.log(fs0)])] if refine_focal else [])
                        + ([np.asarray(dist0, dtype=np.float64)] if refine_dist else []))

    def unpack(x):
        Rs = Rotation.from_rotvec(x[:3 * n].reshape(n, 3)).as_matrix()
        fs = math.exp(x[i_fs]) if refine_focal else fs0
        k = (float(x[i_k]), float(x[i_k + 1])) if refine_dist else tuple(dist0)
        return Rs, fs, k

    def cam_rays(U, V, f, k):
        xd, yd = U / f, V / f
        r2 = xd * xd + yd * yd
        fac = 1.0 + k[0] * r2 + k[1] * r2 * r2
        r = np.stack([xd * fac, yd * fac, np.ones(m)], 1)
        return r / np.linalg.norm(r, axis=1, keepdims=True)

    def world_rays(Rs, fs, k):
        ri = cam_rays(UI, VI, F[I] * fs, k)
        rj = cam_rays(UJ, VJ, F[J] * fs, k)
        return np.einsum("nab,nb->na", Rs[I], ri), np.einsum("nab,nb->na", Rs[J], rj)

    sqrt_w = np.ones(3 * m)  # IRLS weights on match residuals only; priors stay quadratic

    def residuals(x):
        Rs, fs, k = unpack(x)
        wi, wj = world_rays(Rs, fs, k)
        # Scale the angular residual by fs so it is measured in (source) pixels: a pure ray-angle
        # cost shrinks for every match as focal grows, so noisy/parallax captures dragged the shared
        # focal upward (7e10: 1.22, prod 25fff5b6629b: 1.25 at the bound, 56b8b0ff4994: 1.47)
        # and shrank the frames until the sphere had gaps. Identical to the old cost at fs = 1.
        parts = [sqrt_w * np.cross(wi, wj).ravel() * (fs / SIGMA_MATCH_RAD),
                 np.cross(Rs[pk][:, :, 2], P_fwd).ravel() / SIGMA_AXIS_RAD]
        if use_roll_prior:
            parts.append(np.cross(Rs[pk][:, :, 0], P_right).ravel() / sigma_roll)
        if refine_dist:
            parts.append(np.asarray(k) / SIGMA_K)
        return np.concatenate(parts)

    sp = lil_matrix((3 * m + n_prior_res + n_k_res, n_par), dtype=np.int8)
    rows = np.arange(3 * m)
    for c in range(3):
        sp[rows, 3 * np.repeat(I, 3) + c] = 1
        sp[rows, 3 * np.repeat(J, 3) + c] = 1
    if refine_focal:
        sp[rows, i_fs] = 1
    if refine_dist:
        sp[rows, i_k] = 1
        sp[rows, i_k + 1] = 1
    base = 3 * m
    for block in range(2 if use_roll_prior else 1):
        for t, k in enumerate(pk):
            r0 = base + 3 * (t + block * len(pk))
            sp[r0:r0 + 3, 3 * k:3 * k + 3] = 1
    if refine_dist:
        sp[base + n_prior_res, i_k] = 1
        sp[base + n_prior_res + 1, i_k + 1] = 1

    def angle_stats(x):
        wi, wj = world_rays(*unpack(x))
        ang = np.degrees(np.arccos(np.clip(np.sum(wi * wj, axis=1), -1, 1)))
        return float(np.median(ang)), float(np.sqrt(np.mean(ang ** 2))), float(np.mean(ang < 0.25))

    lb, ub = np.full(n_par, -np.inf), np.full(n_par, np.inf)
    if refine_focal:
        lb[i_fs], ub[i_fs] = math.log(FOCAL_SCALE_MIN), math.log(focal_max)
        x0[i_fs] = min(max(x0[i_fs], lb[i_fs] + 1e-9), ub[i_fs] - 1e-9)  # start strictly inside
    med0, rms0, _ = angle_stats(x0)
    # IRLS with a Huber weight on match residuals (scipy's `loss` would also robustify the gyro
    # priors, letting bad matches outvote the gyro and rotate the rig or flip a frame).
    x, nfev = x0, 0
    pair_ok = np.ones(PID.max() + 1, bool)
    for it in range(IRLS_ROUNDS):
        Rs_it, fs_it, k_it = unpack(x)
        wi, wj = world_rays(Rs_it, fs_it, k_it)
        ang = np.degrees(np.arccos(np.clip(np.sum(wi * wj, axis=1), -1, 1)))
        if it >= 1 and refine_dist:
            # re-judge every pair against the current solution: border-heavy pairs that only
            # disagreed because distortion was not solved yet come back in
            pair_ok[:] = True
        # whole-pair rejection: a confident false match (repeating texture) is self-consistent,
        # so per-point weights cannot remove it; its median disagreement with the rig can.
        gate = (PRIOR_GATE_DEG if use_roll_prior else PRIOR_GATE_NOROLL_DEG) if it == 0 else PAIR_REJECT_DEG
        for pid in np.unique(PID):
            sel = PID == pid
            if np.median(ang[sel]) > gate:
                pair_ok[pid] = False
        r = np.linalg.norm(np.cross(wi, wj), axis=1) * (fs_it / SIGMA_MATCH_RAD)
        c = HUBER_C if it else HUBER_C * 20  # first round: only drop gross outliers
        w = np.where(r <= c, 1.0, c / np.maximum(r, 1e-12)) * pair_ok[PID]
        sqrt_w[:] = np.repeat(np.sqrt(w), 3)
        sol = least_squares(residuals, x, jac_sparsity=sp, loss="linear", x_scale="jac",
                            max_nfev=60, method="trf", bounds=(lb, ub))
        x, nfev = sol.x, nfev + sol.nfev
    sol.x = x
    sol.nfev = nfev
    Rs, fs, kd = unpack(sol.x)
    med1, rms1, frac = angle_stats(sol.x)
    gstats: dict = {}
    if gauge:
        G, gstats = gauge_from_priors([Rs[k] for k in pk], [R_prior[k] for k in pk], use_roll_prior)
        Rs = np.einsum("ab,nbc->nac", G, Rs)
    return [R for R in Rs], fs, kd, {
        "distortion_k1": round(kd[0], 5),
        "distortion_k2": round(kd[1], 5),
        **gstats,
        "observations": int(m),
        "roll_prior_used": bool(use_roll_prior),
        "median_err_before_deg": round(med0, 4),
        "median_err_after_deg": round(med1, 4),
        "rms_err_after_deg": round(rms1, 3),
        "inlier_frac_below_0p25deg": round(frac, 3),
        "pairs_rejected": int((~pair_ok[np.unique(PID)]).sum()),
        "focal_scale": round(fs, 4),
        "focal_scale_at_bound": bool(refine_focal and (fs <= FOCAL_SCALE_MIN * 1.001 or fs >= focal_max * 0.999)),
        "nfev": int(sol.nfev),
    }


def _kabsch(A: np.ndarray, B: np.ndarray) -> np.ndarray:
    """Rotation G minimising sum |G a_k - b_k|^2 (rows of A, B are unit vectors)."""
    U, _, Vt = np.linalg.svd(B.T @ A)
    D = np.diag([1.0, 1.0, np.sign(np.linalg.det(U @ Vt))])
    return U @ D @ Vt


def gauge_from_priors(R_est: list[np.ndarray], R_pri: list[np.ndarray], use_roll: bool,
                      iters: int = 3) -> tuple[np.ndarray, dict]:
    """Fix the global rotation (yaw + gravity) of the solved rig to the gyro priors' consensus.

    The robust BA loss treats a large prior residual as an outlier, so the solved rig can rotate
    as a whole; the gyro is the only absolute reference we have. Fit G with Kabsch on forward
    axes (and right axes when roll is measured), dropping frames > 3x the median misfit."""
    A = [R[:, 2] for R in R_est] + ([R[:, 0] for R in R_est] if use_roll else [])
    B = [R[:, 2] for R in R_pri] + ([R[:, 0] for R in R_pri] if use_roll else [])
    A, B = np.array(A), np.array(B)
    keep = np.ones(len(A), bool)
    G = np.eye(3)
    for _ in range(iters):
        G = _kabsch(A[keep], B[keep])
        err = np.degrees(np.arccos(np.clip(np.sum((A @ G.T) * B, axis=1), -1, 1)))
        keep = err <= max(3 * np.median(err), 2.0)
    ang = float(np.degrees(np.linalg.norm(Rotation.from_matrix(G).as_rotvec())))
    return G, {"gauge_correction_deg": round(ang, 3), "prior_axis_misfit_median_deg": round(float(np.median(err)), 3),
               "prior_axis_outliers": int((~keep).sum())}


def connected_to(n: int, links: list[tuple[int, int]], start: int) -> set[int]:
    adj = {k: set() for k in range(n)}
    for i, j in links:
        adj[i].add(j)
        adj[j].add(i)
    seen, stack = {start}, [start]
    while stack:
        for nb in adj[stack.pop()]:
            if nb not in seen:
                seen.add(nb)
                stack.append(nb)
    return seen
