"""Run with python3 -m unittest discover -s scripts/site -p test_review.py."""
import unittest

import numpy as np

from reg_image import ncc_shift
from site_raster import bounded_fill, median_known


class RasterTests(unittest.TestCase):
    def test_missing_neighbour_does_not_shift_peak(self):
        image = np.random.default_rng(19).normal(size=(12, 12))
        mask = np.ones_like(image, dtype=bool)
        moving = mask.copy()
        moving[:, :2] = False
        x, _, peak = ncc_shift(image, image, mask, 2, min_valid=0.95, mov_valid=moving)
        self.assertEqual(x, 0.0)
        self.assertAlmostEqual(peak, 1.0)
        self.assertIsNone(ncc_shift(image, image, mask, 2, mov_valid=~mask))

    def test_no_compounding_and_no_zero_neighbours(self):
        raw = np.full((15, 15), np.nan)
        raw[7, 7] = 6000
        filled = bounded_fill(raw, 2, 2)
        self.assertEqual(np.isfinite(filled).sum(), 13)
        filtered = median_known(filled)
        self.assertTrue(np.isnan(filtered[7, 10]))
        self.assertAlmostEqual(filtered[7, 9], 6000)
        self.assertEqual(filtered[7, 7], 6000)
