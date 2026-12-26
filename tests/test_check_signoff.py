"""scripts/check-signoff.sh: every commit after the base needs its author's sign-off."""
import os
import subprocess
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "scripts", "check-signoff.sh")
ANN = ("Ann", "ann@example.com")
BOB = ("Bob", "bob@example.com")


class CheckSignoff(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = tmp.name
        self.git("init", "-q", "-b", "main")
        self.base = self.commit("chore: unsigned, before the rule")

    def git(self, *args, who=ANN):
        env = {
            **os.environ,
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": who[0],
            "GIT_AUTHOR_EMAIL": who[1],
            "GIT_COMMITTER_NAME": who[0],
            "GIT_COMMITTER_EMAIL": who[1],
        }
        run = subprocess.run(["git", *args], cwd=self.repo, env=env, check=True, capture_output=True, text=True)
        return run.stdout.strip()

    def commit(self, message, *args, who=ANN):
        self.git("commit", "-q", "--allow-empty", "-m", message, *args, who=who)
        return self.git("rev-parse", "HEAD")

    def check(self, base=None):
        cmd = ["bash", SCRIPT, base or self.base]
        return subprocess.run(cmd, cwd=self.repo, check=False, capture_output=True, text=True)

    def test_signed_commits_pass(self):
        self.commit("fix: one", "-s")
        self.commit("fix: two", "-s", who=BOB)
        self.assertEqual(self.check().returncode, 0)

    def test_an_unsigned_commit_under_a_signed_one_fails(self):
        self.commit("fix: forgotten")
        self.commit("fix: signed", "-s")
        run = self.check()
        self.assertEqual(run.returncode, 1)
        self.assertIn("fix: forgotten: no Signed-off-by: Ann <ann@example.com>", run.stderr)
        self.assertNotIn("fix: signed", run.stderr)

    def test_someone_elses_sign_off_fails(self):
        self.commit("fix: not mine\n\nSigned-off-by: Bob <bob@example.com>")
        self.assertEqual(self.check().returncode, 1)

    def test_a_merge_commit_is_not_asked(self):
        self.git("checkout", "-q", "-b", "side")
        self.commit("fix: side", "-s")
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "merge side", "side")
        self.assertEqual(self.check().returncode, 0)

    def test_an_unknown_base_fails(self):
        self.assertNotEqual(self.check("0" * 40).returncode, 0)


if __name__ == "__main__":
    unittest.main()
