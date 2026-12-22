"""Heading drift round the ring must not leave the last column apart from the first (doubled objects)."""
import math
import unittest

import numpy as np

from ai_stitcher import align, poses

W, H, HFOV = 3000, 4000, 56.8


def shot_plan():
    shots = []
    for col in range(10):
        for pitch in ((0, 35, -35) if col % 2 == 0 else (-35, 0, 35)):
            shots.append((col * 36.0, float(pitch)))
    return shots


def capture(drift_deg: float):
    """Photos of points far away; the phone's heading is off by an error that grows to drift_deg."""
    rng = np.random.default_rng(3)
    f = poses.focal_from_hfov(W, HFOV)
    shots = shot_plan()
    true, gyro = [], []
    for k, (yaw, pitch) in enumerate(shots):
        roll = float(rng.normal(0, 1.5))
        true.append(poses.prior_to_R((yaw, pitch, roll)))
        gyro.append((yaw + drift_deg * k / (len(shots) - 1), pitch, roll))
    rays = rng.normal(size=(9000, 3))
    rays /= np.linalg.norm(rays, axis=1, keepdims=True)
    seen, pix = [], []
    for R in true:
        cam = rays @ R
        z = np.where(cam[:, 2] > 0.1, cam[:, 2], 1.0)
        uv = np.stack([cam[:, 0] / z * f + W / 2, cam[:, 1] / z * f + H / 2], 1)
        seen.append((cam[:, 2] > 0.1) & (uv[:, 0] > 0) & (uv[:, 0] < W) & (uv[:, 1] > 0) & (uv[:, 1] < H))
        pix.append(uv + rng.normal(0, 1.0, uv.shape))
    matches = []
    for i, j in poses.neighbour_pairs(gyro):
        both = np.flatnonzero(seen[i] & seen[j])
        if len(both) >= 15:
            matches.append((i, j, pix[i][both], pix[j][both]))
    return true, [poses.prior_to_R(p) for p in gyro], [f] * len(shots), [(W, H)] * len(shots), matches


def solve(gyro, f, sizes, matches):
    start, _ = align.reseed_drifted(gyro, f, sizes, matches)
    return align.bundle_adjust(list(start), f, sizes, matches, start, use_roll_prior=True)


def step_error(Rs, true, i, j) -> float:
    d = (Rs[i].T @ Rs[j]).T @ (true[i].T @ true[j])
    return math.degrees(np.linalg.norm(align.Rotation.from_matrix(d).as_rotvec()))


class RingClosureTest(unittest.TestCase):
    def test_drifted_ring_is_closed(self):
        true, gyro, f, sizes, matches = capture(25.0)
        # The state the failed scans were left in: every photo at its drifted heading, the join open.
        left_open = (gyro, 1.0, (0.0, 0.0), {})
        self.assertGreater(step_error(left_open[0], true, 0, 28), 15)
        solution, stats = align.close_ring(left_open, gyro, f, sizes, matches, use_roll_prior=True)
        self.assertTrue(stats["ring_closure"]["applied"])
        worst = max(step_error(solution[0], true, i, j) for i, j, *_ in matches)
        self.assertLess(worst, 0.5)

    def test_sound_scan_is_returned_untouched(self):
        _, gyro, f, sizes, matches = capture(0.0)
        first = solve(gyro, f, sizes, matches)
        solution, stats = align.close_ring(first, gyro, f, sizes, matches, use_roll_prior=True)
        self.assertIs(solution, first)
        self.assertEqual(stats["ring_closure"]["broken"], 0)

    def test_false_pairs_do_not_move_the_ring(self):
        """Repeated wall patterns: a few confident pairs that are simply wrong."""
        true, gyro, f, sizes, matches = capture(0.0)
        fake = []
        for i, j, pi, pj in matches:
            if (i, j) in {(0, 4), (4, 6), (10, 12), (16, 18)}:
                # what photo j would see if it pointed 20 deg further round
                cam = (align._unit_rays(pi, (W, H), f[i]) @ true[i].T) @ (poses.rot_y(math.radians(20)) @ true[j])
                pj = np.stack([cam[:, 0] / cam[:, 2] * f[j] + W / 2, cam[:, 1] / cam[:, 2] * f[j] + H / 2], 1)
            fake.append((i, j, pi, pj))
        first = solve(gyro, f, sizes, fake)
        solution, stats = align.close_ring(first, gyro, f, sizes, fake, use_roll_prior=True)
        self.assertEqual(stats["ring_closure"]["broken"], 4)
        self.assertIs(solution, first)

    def test_no_usable_pairs(self):
        _, gyro, f, sizes, _ = capture(0.0)
        first = (gyro, 1.0, (0.0, 0.0), {})
        solution, _ = align.close_ring(first, gyro, f, sizes, [], use_roll_prior=True)
        self.assertIs(solution, first)


if __name__ == "__main__":
    unittest.main()
