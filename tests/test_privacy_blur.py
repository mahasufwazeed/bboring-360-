"""Run: venv\\Scripts\\python.exe -m unittest tests.test_privacy_blur"""
import unittest

import numpy as np

import privacy_blur as pb

W, H = 2048, 1024


def noise() -> np.ndarray:
    return np.random.default_rng(1).integers(0, 256, (H, W, 3), dtype=np.uint8)


class BlurAreas(unittest.TestCase):
    def area(self, cx: float, kind: str = "face") -> dict:
        return {"kind": kind, "cx": cx, "cy": 500.0, "w": 40.0, "h": 50.0, "score": 0.9}

    def test_only_the_area_changes(self):
        pano = noise()
        out = pb.blur_areas(pano, [self.area(1000)])
        ys, xs = np.nonzero(np.any(out != pano, axis=2))
        self.assertTrue(940 < xs.min() and xs.max() < 1060)
        self.assertTrue(430 < ys.min() and ys.max() < 570)
        self.assertLess(out[490:510, 990:1010].std(), 0.35 * pano[490:510, 990:1010].std())

    def test_face_on_the_seam_is_blurred_on_both_edges(self):
        pano = noise()
        out = pb.blur_areas(pano, [self.area(2)])
        changed = np.any(out != pano, axis=2)
        self.assertTrue(changed[500, :10].all())
        self.assertTrue(changed[500, -10:].all())
        self.assertFalse(changed[:, 200:-200].any())

    def test_nothing_found_changes_nothing(self):
        pano = noise()
        self.assertTrue(np.array_equal(pb.blur_areas(pano, []), pano))


class ViewGeometry(unittest.TestCase):
    def test_a_box_lands_where_the_view_looks(self):
        middle = pb.VIEW_PX / 2
        box = np.array([middle - 20, middle - 20, 40, 40])
        for yaw, pitch, x, y in ((0, 0, 1024, 512), (90, 0, 1536, 512), (0, 32, 1024, 330), (180, 0, 0, 512)):
            cx, cy, _, _ = pb._box_on_pano(box, pb._view_to_world(yaw, pitch), W, H, 180.0)
            off = (cx - x + W / 2) % W - W / 2
            self.assertLess(abs(off), 3, (yaw, pitch))
            self.assertLess(abs(cy - y), 4, (yaw, pitch))


if __name__ == "__main__":
    unittest.main()
