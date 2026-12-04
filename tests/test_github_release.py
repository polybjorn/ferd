"""scripts/github-release.py, which attaches the release APK on GitHub."""

import importlib.util
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("ghrel", REPO / "scripts" / "github-release.py")
ghrel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ghrel)


def http_error(code):
    return urllib.error.HTTPError("u", code, "x", {}, None)


class FindOrCreateTest(unittest.TestCase):
    def test_an_existing_release_is_reused(self):
        with mock.patch.object(ghrel, "request", return_value={"id": 7}) as req:
            self.assertEqual(ghrel.find_or_create("o/r", "v2.0.0", "t"), {"id": 7})
        self.assertEqual(req.call_count, 1)

    def test_a_beta_tag_makes_a_prerelease(self):
        calls = []

        def fake(url, token, method="GET", body=None, **_):
            calls.append((method, url, body))
            if url.endswith("/releases/tags/v2.1.0-beta.1"):
                raise http_error(404)
            return {"id": 9}

        with mock.patch.object(ghrel, "request", side_effect=fake):
            ghrel.find_or_create("o/r", "v2.1.0-beta.1", "t")
        method, url, body = calls[-1]
        self.assertEqual((method, body["prerelease"], body["tag_name"]),
                         ("POST", True, "v2.1.0-beta.1"))

    def test_a_tag_missing_on_github_is_refused_before_any_post(self):
        def fake(url, token, method="GET", **_):
            self.assertEqual(method, "GET")
            raise http_error(404)

        with mock.patch.object(ghrel, "request", side_effect=fake):
            with self.assertRaises(SystemExit):
                ghrel.find_or_create("o/r", "v2.0.0", "t")


class AttachTest(unittest.TestCase):
    def test_an_asset_of_the_same_name_is_replaced(self):
        with tempfile.TemporaryDirectory() as d:
            apk = Path(d) / "ferd-2.0.0.apk"
            apk.write_bytes(b"apk")
            release = {"id": 7, "tag_name": "v2.0.0",
                       "assets": [{"id": 3, "name": "ferd-2.0.0.apk"},
                                  {"id": 4, "name": "other.apk"}]}
            with mock.patch.object(ghrel, "request") as req:
                ghrel.attach("o/r", release, apk, "t")
        methods = [(c.kwargs.get("method"), c.args[0]) for c in req.call_args_list]
        self.assertEqual(methods[0], ("DELETE", f"{ghrel.API}/repos/o/r/releases/assets/3"))
        self.assertEqual(len(methods), 2)
        self.assertTrue(methods[1][1].startswith(f"{ghrel.UPLOADS}/repos/o/r/releases/7/assets?name="))


if __name__ == "__main__":
    unittest.main()
