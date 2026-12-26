"""scripts/publish-apk.py, which attaches the release APK on GitHub and CodeFloe."""

import importlib.util
import subprocess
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


class TagNotesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        self.git("init", "-q")
        self.git("commit", "-q", "--allow-empty", "-m", "feat: a commit", "-m", "Commit body.")

    def git(self, *args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com",
                        "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false",
                        "-c", "core.hooksPath=/dev/null", *args], cwd=self.dir, check=True)

    def test_the_notes_are_the_message_below_the_title(self):
        self.git("tag", "-a", "--cleanup=whitespace", "v2.0.0",
                 "-m", "Ferd 2.0.0\n\nFirst.\n\n## Heading\n\n- item")
        self.assertEqual(publish_apk.tag_notes("v2.0.0", self.dir),
                         "First.\n\n## Heading\n\n- item\n")

    def test_a_tag_without_notes_is_refused(self):
        self.git("tag", "-a", "v2.0.0", "-m", "Ferd 2.0.0")
        self.git("tag", "v2.0.1")
        for tag in ("v2.0.0", "v2.0.1"):
            with self.subTest(tag), self.assertRaisesRegex(SystemExit, "no release notes"):
                publish_apk.tag_notes(tag, self.dir)

    def test_a_tag_missing_from_the_clone_is_refused(self):
        with self.assertRaisesRegex(SystemExit, "not in this clone"):
            publish_apk.tag_notes("v2.0.0", self.dir)


class FindOrCreateTest(unittest.TestCase):
    def test_an_existing_release_keeps_its_notes(self):
        release = {"id": 7, "body": "Corrected by hand."}
        with mock.patch.object(publish_apk, "request", return_value=release) as req:
            self.assertEqual(
                publish_apk.find_or_create("github", "o/r", "v2.0.0", "t", "Notes.\n"), release)
        self.assertEqual(req.call_count, 1)

    def test_an_existing_release_without_notes_gets_them(self):
        for host, api in (("github", "https://api.github.com"),
                          ("codefloe", "https://codefloe.com/api/v1")):
            for body in ("", None):
                with self.subTest(host, body=body), mock.patch.object(
                        publish_apk, "request", return_value={"id": 7, "body": body}) as req:
                    publish_apk.find_or_create(host, "o/r", "v2.0.0", "t", "Notes.\n")
                    self.assertEqual(req.call_args, mock.call(
                        f"{api}/repos/o/r/releases/7", "t", method="PATCH",
                        body={"body": "Notes.\n"}))

    def test_a_beta_tag_makes_a_prerelease(self):
        calls = []

        def fake(url, token, method="GET", body=None, **_):
            calls.append((method, url, body))
            if url.endswith("/releases/tags/v2.1.0-beta.1"):
                raise http_error(404)
            return {"id": 9}

        with mock.patch.object(publish_apk, "request", side_effect=fake):
            publish_apk.find_or_create("github", "o/r", "v2.1.0-beta.1", "t", "Notes.\n")
        method, _, body = calls[-1]
        self.assertEqual(
            (method, body["prerelease"], body["tag_name"], body["name"], body["body"]),
            ("POST", True, "v2.1.0-beta.1", "Ferd 2.1.0-beta.1", "Notes.\n"))

    def test_a_tag_missing_on_the_host_is_refused_before_any_post(self):
        looked_up = {
            "github": "https://api.github.com/repos/o/r/git/ref/tags/v2.0.0",
            "codefloe": "https://codefloe.com/api/v1/repos/o/r/tags/v2.0.0",
        }
        for host, tag_url in looked_up.items():
            urls = []

            def fake(url, token, method="GET", *, urls=urls, **_):
                self.assertEqual(method, "GET")
                urls.append(url)
                raise http_error(404)

            with self.subTest(host), mock.patch.object(publish_apk, "request", side_effect=fake):
                with self.assertRaisesRegex(SystemExit, f"{host}-sync"):
                    publish_apk.find_or_create(host, "o/r", "v2.0.0", "t", "Notes.\n")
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
