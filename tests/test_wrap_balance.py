"""Regression tests for the periodic brightness join after yaw restoration."""
import unittest

import numpy as np

from ai_stitcher import compose


class WrapBalanceTest(unittest.TestCase):
    def test_corrects_wrap_and_rolled_join_without_moving_texture(self):
        for cut in (0, 5, 187):
            with self.subTest(cut=cut):
                grid = np.indices((256, 512))[0] % 3
                image = np.repeat((100 + 15 * grid[:, :, None]).astype(np.uint8), 3, axis=2)
                image[:, :256] += 16
                image = np.roll(image, cut, axis=1)
                before = image.copy()
                result = compose.balance_wrap(image, cut)
                self.assertEqual(result["rows"], 256)
                strip = np.roll(image, -cut, axis=1).astype(float)
                self.assertLessEqual(np.abs(strip[:, 0] - strip[:, -1]).max(), 2)
                # The old step must not simply be displaced onto a neighbouring column.
                self.assertLessEqual(np.abs(np.diff(np.roll(strip, 12, axis=1)[:, :24], axis=1)).max(), 3)
                np.testing.assert_array_equal(strip[:, 10:-10], np.roll(before, -cut, axis=1)[:, 10:-10])
                np.testing.assert_array_equal(np.diff(strip[:, 0], axis=0), np.diff(strip[:, 20], axis=0))

    def test_preserves_smooth_ramp_and_high_contrast_edges(self):
        for delta in (0, 150):
            image = np.full((128, 256, 3), 55, np.uint8)
            image[:, :128] += delta
            image[:, -5:] -= np.arange(5, 0, -1, dtype=np.uint8)[None, :, None]
            image[:, :5] += np.arange(5, dtype=np.uint8)[None, :, None]
            before = image.copy()
            compose.balance_wrap(image)
            np.testing.assert_array_equal(image, before)

    def test_keeps_a_clean_seam_intact(self):
        image = np.full((96, 256, 3), 60, np.uint8)
        image[::2, :10] += 15
        image[1::2, -10:] += 15
        before = image.copy()
        self.assertEqual(compose.balance_wrap(image)["rows"], 0)
        np.testing.assert_array_equal(image, before)
