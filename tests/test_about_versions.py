"""The versions About lists are the ones vendor/NOTICES.md records."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUTH_JS = (ROOT / "app" / "auth.js").read_text(encoding="utf-8")
NOTICES = (ROOT / "vendor" / "NOTICES.md").read_text(encoding="utf-8")


class TestAboutVersions(unittest.TestCase):
  def test_about_matches_the_notices(self):
    block = AUTH_JS.split("const BUILT_WITH = [", 1)[1].split("];", 1)[0]
    listed = re.findall(r"\['([^']+)', '([^']+)', 'https:", block)
    self.assertEqual(len(listed), len(block.strip().splitlines()))
    names = [name for name, _ in listed]
    self.assertEqual(names, sorted(names, key=str.lower))
    recorded = re.findall(r"^### (?:@\S+/)?(.+)\n(?:- (?!Version).*\n)*- Version: (\d(?:[\w.-]*\w)?)", NOTICES, flags=re.MULTILINE)
    for name, version in listed:
      with self.subTest(name=name):
        found = [v for title, v in recorded
                 if title.lower() == name.lower() or title.lower().startswith(name.lower() + " ")]
        self.assertEqual(found, [version])


if __name__ == "__main__":
  unittest.main()
