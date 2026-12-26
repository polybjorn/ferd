"""scripts/changelog-release.py, which folds changelog.d/ into CHANGELOG.md."""

import contextlib
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("cl", REPO / "scripts" / "changelog-release.py")
cl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cl)

BASE = """# Changelog

Intro.

## [Unreleased]

### Fixed
- Old fix.

### Added
- Old feature.

## [1.0.0] - 2026-01-01

### Added
- First.
"""


class Tree:
    def __init__(self, files, changelog=BASE):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "changelog.d").mkdir()
        (self.root / "CHANGELOG.md").write_text(changelog)
        (self.root / "VERSION").write_text("1.1.0\n")
        for name, text in files.items():
            (self.root / "changelog.d" / name).write_text(text)

    def run(self, *extra):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return cl.main(["--root", str(self.root), "--date", "2026-02-02", *extra])

    def __del__(self):
        self.tmp.cleanup()

    def text(self):
        return (self.root / "CHANGELOG.md").read_text()


class FoldTest(unittest.TestCase):
    def test_files_and_existing_entries_become_one_section(self):
        t = Tree({"12.fixed.md": "New fix.\n", "9.added.md": "- New feature.\n",
                  "10.fixed.md": "Second fix.\n", "README.md": "# notes\n"})
        self.assertEqual(t.run(), 0)
        want = """## [Unreleased]

## [1.1.0] - 2026-02-02

### Added
- Old feature.
- New feature.

### Fixed
- Old fix.
- Second fix.
- New fix.

## [1.0.0]"""
        self.assertIn(want, t.text())
        self.assertEqual(t.text().count("### Fixed"), 1)
        self.assertEqual(sorted(p.name for p in (t.root / "changelog.d").iterdir()), ["README.md"])

    def test_dry_run_changes_nothing(self):
        t = Tree({"1.fixed.md": "x\n"})
        self.assertEqual(t.run("--dry-run"), 0)
        self.assertEqual(t.text(), BASE)
        self.assertTrue((t.root / "changelog.d" / "1.fixed.md").exists())

    def test_unknown_category_is_an_error_and_changes_nothing(self):
        t = Tree({"1.bugfix.md": "x\n"})
        self.assertEqual(t.run(), 1)
        self.assertEqual(t.text(), BASE)

    def test_empty_file_is_an_error(self):
        t = Tree({"1.fixed.md": " \n"})
        self.assertEqual(t.run(), 1)
        self.assertEqual(t.text(), BASE)

    def test_badly_named_file_is_an_error(self):
        self.assertEqual(Tree({"notes.md": "x\n"}).run(), 1)

    def test_nothing_to_release_is_an_error(self):
        t = Tree({}, changelog=BASE.replace("### Fixed\n- Old fix.\n\n### Added\n- Old feature.\n\n", ""))
        self.assertEqual(t.run(), 1)

    def test_multiline_entry_is_indented(self):
        t = Tree({"1.changed.md": "First line\nsecond line\n"})
        t.run()
        self.assertIn("### Changed\n- First line\n  second line\n", t.text())

    def test_each_top_level_bullet_is_its_own_entry(self):
        t = Tree({"1.changed.md": "- First.\n  more\n  - nested\n\n- Second.\n"})
        t.run()
        self.assertIn("### Changed\n- First.\n  more\n  - nested\n- Second.\n", t.text())

    def test_bullets_under_a_lead_line_stay_in_its_entry(self):
        t = Tree({"1.changed.md": "Lead:\n- one\n- two\n"})
        t.run()
        self.assertIn("### Changed\n- Lead:\n  - one\n  - two\n", t.text())

    def test_the_real_entry_files_parse(self):
        cl.read_fragments(REPO / "changelog.d")

    def test_the_real_changelog_parses(self):
        text = (REPO / "CHANGELOG.md").read_text()
        _, body, _ = cl.split_unreleased(text)
        cl.parse_unreleased(body)


if __name__ == "__main__":
    unittest.main()
