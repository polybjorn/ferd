"""scripts/publish-apk.py, which attaches the release APK on GitHub and CodeFloe."""

import importlib.util
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("publish_apk", REPO / "scripts" / "publish-apk.py")
publish_apk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publish_apk)


def http_error(code):
    return urllib.error.HTTPError("u", code, "x", {}, None)


class FindOrCreateTest(unittest.TestCase):
    def test_an_existing_release_is_reused(self):
        with mock.patch.object(publish_apk, "request", return_value={"id": 7}) as req:
            self.assertEqual(publish_apk.find_or_create("github", "o/r", "v2.0.0", "t"), {"id": 7})
        self.assertEqual(req.call_count, 1)

    def test_a_beta_tag_makes_a_prerelease(self):
        calls = []

        def fake(url, token, method="GET", body=None, **_):
            calls.append((method, url, body))
            if url.endswith("/releases/tags/v2.1.0-beta.1"):
                raise http_error(404)
            return {"id": 9}

        with mock.patch.object(publish_apk, "request", side_effect=fake):
            publish_apk.find_or_create("github", "o/r", "v2.1.0-beta.1", "t")
        method, url, body = calls[-1]
        self.assertEqual((method, body["prerelease"], body["tag_name"], body["name"]),
                         ("POST", True, "v2.1.0-beta.1", "Ferd 2.1.0-beta.1"))

    def test_a_tag_missing_on_the_host_is_refused_before_any_post(self):
        looked_up = {
            "github": "https://api.github.com/repos/o/r/git/ref/tags/v2.0.0",
            "codefloe": "https://codefloe.com/api/v1/repos/o/r/tags/v2.0.0",
        }
        for host, tag_url in looked_up.items():
            urls = []

            def fake(url, token, method="GET", **_):
                self.assertEqual(method, "GET")
                urls.append(url)
                raise http_error(404)

            with self.subTest(host), mock.patch.object(publish_apk, "request", side_effect=fake):
                with self.assertRaisesRegex(SystemExit, f"{host}-sync"):
                    publish_apk.find_or_create(host, "o/r", "v2.0.0", "t")
                self.assertEqual(urls[-1], tag_url)


class AttachTest(unittest.TestCase):
    def test_an_asset_of_the_same_name_is_replaced(self):
        expected = {
            "github": ("https://api.github.com/repos/o/r/releases/assets/3",
                       "https://uploads.github.com/repos/o/r/releases/7/assets?name=ferd-2.0.0.apk"),
            "codefloe": ("https://codefloe.com/api/v1/repos/o/r/releases/7/assets/3",
                         "https://codefloe.com/api/v1/repos/o/r/releases/7/assets?name=ferd-2.0.0.apk"),
        }
        release = {"id": 7, "tag_name": "v2.0.0",
                   "assets": [{"id": 3, "name": "ferd-2.0.0.apk"},
                              {"id": 4, "name": "other.apk"}]}
        with tempfile.TemporaryDirectory() as d:
            apk = Path(d) / "ferd-2.0.0.apk"
            apk.write_bytes(b"apk")
            for host, (delete_url, upload_url) in expected.items():
                with self.subTest(host), mock.patch.object(publish_apk, "request") as req:
                    publish_apk.attach(host, "o/r", release, apk, "t")
                    calls = [(c.kwargs.get("method"), c.args[0]) for c in req.call_args_list]
                    self.assertEqual(calls, [("DELETE", delete_url), ("POST", upload_url)])


if __name__ == "__main__":
    unittest.main()
