import importlib.util
import unittest

SPEC = importlib.util.spec_from_file_location("prepare_coco", "image-model/prepare_coco.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class LicenseFilterTests(unittest.TestCase):
    def test_allows_attribution_and_sharealike(self):
        self.assertTrue(MODULE.allowed_license("Attribution 2.0 Generic", "https://creativecommons.org/licenses/by/2.0/"))
        self.assertTrue(MODULE.allowed_license("Attribution-ShareAlike 2.0 Generic", "https://creativecommons.org/licenses/by-sa/2.0/"))
        self.assertTrue(MODULE.allowed_license("CC0 1.0 Universal", "https://creativecommons.org/publicdomain/zero/1.0/"))

    def test_rejects_noncommercial_and_no_derivatives(self):
        self.assertFalse(MODULE.allowed_license("Attribution-NonCommercial 2.0", "https://creativecommons.org/licenses/by-nc/2.0/"))
        self.assertFalse(MODULE.allowed_license("Attribution-NoDerivatives 2.0", "https://creativecommons.org/licenses/by-nd/2.0/"))
        self.assertFalse(MODULE.allowed_license("Attribution-NonCommercial-ShareAlike 2.0", "https://creativecommons.org/licenses/by-nc-sa/2.0/"))


if __name__ == "__main__":
    unittest.main()
