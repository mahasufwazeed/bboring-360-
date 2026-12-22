"""Check both matching paths without requiring model weights or a remote worker."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np

from ai_stitcher import engine, matching


class StopAfterMatching(Exception):
    pass


class InvertedFrameTest(unittest.TestCase):
    def test_restore_pixel_coordinates(self):
        with tempfile.TemporaryDirectory() as folder:
            paths = [Path(folder) / f"{i}.png" for i in range(2)]
            upright = np.zeros((48, 32, 3), np.uint8)
            upright[:12] = 255
            for path, image in zip(paths, (upright, upright[::-1])):
                self.assertTrue(cv2.imwrite(str(path), image))

            for remote in (False, True):
                with self.subTest(remote=remote):
                    def match(images, pairs, **kwargs):
                        if remote:
                            images = [cv2.imdecode(np.frombuffer(b, np.uint8), 1) for b in images]
                        for image in images:
                            self.assertGreater(image[2].mean(), 250)
                        pts = np.tile([[2.5, 4.0]], (20, 1))
                        pair = matching.PairMatch(0, 1, pts.copy(), pts.copy(), "sift", 20, 20, 20)
                        return matching.MatchReport(pairs=[pair])

                    def inspect(priors, intrinsics, matches):
                        a, b = matches[0, 1]
                        np.testing.assert_allclose(a[0], [2.5, 4.0])
                        np.testing.assert_allclose(b[0], [28.5, 43.0])
                        raise StopAfterMatching

                    with patch.object(engine, "_REMOTE_MATCHER", match if remote else None), \
                            patch.dict(matching.MATCHERS, {"deep": match}), \
                            patch.object(engine.poses, "pick_convention", inspect), \
                            self.assertRaises(StopAfterMatching):
                        engine.stitch(paths, [60, 60], [(0, 0, 0), (0, 35, 180)], Path(folder) / "out.jpg")
