"""Offline source-boundary checks with tiny synthetic WorldCover tiles."""
import contextlib
import io
import runpy
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import rasterio
from rasterio.transform import from_origin

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
import json

from world_inputs import field_tint, parcel_tint, tile_name

class CoverageTests(unittest.TestCase):
    def test_signed_tile_names(self):
        self.assertEqual(tile_name(43, -.001), 'N42W003')
        self.assertEqual(tile_name(-.001, 6), 'S03E006')

    def test_nine_samples_cross_the_prime_meridian(self):
        with patch.object(sys, 'argv', ['gen-landscape.py']), contextlib.redirect_stdout(io.StringIO()):
            bake = runpy.run_path(str(SCRIPTS / 'gen-landscape.py'))
        with tempfile.TemporaryDirectory() as folder:
            paths = {}
            for name, west, code in [('N42W003', -3, 10), ('N42E000', 0, 50)]:
                path = Path(folder) / (name + '.tif')
                with rasterio.open(path, 'w', driver='GTiff', width=300, height=300,
                                   count=1, dtype='uint8', crs='EPSG:4326',
                                   transform=from_origin(west, 45, .01, .01)) as dst:
                    dst.write(np.full((300, 300), code, dtype='u1'), 1)
                paths[name] = path
            def fetch(url, name):
                return next(path for tile, path in paths.items() if tile in name)
            with patch.dict(bake['cover'].__globals__, fetch=fetch):
                data = bake['cover'](np.array([43.]), np.array([-.00001, .00001]), bake['DEG'])
                codes = bake['STYLE']['coverCodes']
                counts = np.frombuffer(data, 'u1').reshape(len(codes), 1, 2)
                np.testing.assert_array_equal(counts.sum(axis=0), [[9, 9]])
                forest, built = counts[codes.index(10), 0], counts[codes.index(50), 0]
                self.assertGreater(forest[0], forest[1])
                self.assertGreater(built[1], built[0])

class ParcelTests(unittest.TestCase):
    def test_field_tint_matches_the_runtime_fixture(self):
        # tests/world/fields.test.ts checks src/world/fields.ts against the same file.
        fixture = json.loads((SCRIPTS.parent / 'tests/world/field-tints.json').read_text())
        for x, z, *tint in fixture:
            got = field_tint(np.array([[x]], 'f8'), np.array([[z]], 'f8'))[0, 0]
            np.testing.assert_allclose(got, tint, atol=1e-9)

    def test_parcel_tint_matches_the_runtime_fixture(self):
        # tests/world/fields.test.ts checks src/world/fields.ts parcelTint against the same file.
        fixture = json.loads((SCRIPTS.parent / 'tests/world/parcel-tints.json').read_text())
        for kind, osm, heading, x, z, edge, *tint in fixture:
            got = parcel_tint(kind, osm, heading, np.array([[x]], 'f8'), np.array([[z]], 'f8'), np.array([[edge]], 'f8'))[0, 0]
            np.testing.assert_allclose(got, tint, atol=1e-9)

if __name__ == '__main__':
    unittest.main()
