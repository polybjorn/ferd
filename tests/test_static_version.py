"""How long a request waits for the versions in tools/ferd_api/static.py.

Run with: python3 -m unittest discover -s tests
"""

import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

from ferd_api import static


class TestCachedVersion(unittest.TestCase):
  def setUp(self):
    self.now = 1000.0
    clock = mock.patch.object(static.time, "monotonic", lambda: self.now)
    clock.start()
    self.addCleanup(clock.stop)
    self.disk = threading.Event()
    self.disk.set()
    self.addCleanup(self.disk.set)
    self.on_disk = "one"
    self.reads = 0
    self.cached = static._CachedVersion(self._read)

  def _read(self) -> str:
    self.reads += 1
    value = self.on_disk
    self.disk.wait(10)
    if value == "broken":
      raise ValueError(value)
    return value

  def _settle(self):
    self.disk.set()
    for t in threading.enumerate():
      if t.name == "ferd-version":
        t.join(10)

  def test_stalled_disk_does_not_hold_the_request(self):
    self.assertEqual(self.cached.get(), "one")
    self.on_disk = "two"
    self.now += 30
    self.disk.clear()
    answers = []
    request = threading.Thread(target=lambda: answers.append(self.cached.get()), daemon=True)
    request.start()
    request.join(2)
    self.assertEqual(answers, ["one"])
    self._settle()
    self.assertEqual(self.cached.get(), "two")

  def test_one_refresh_at_a_time(self):
    self.cached.get()
    self.now += 30
    self.disk.clear()
    with mock.patch.object(static.threading, "Thread", wraps=threading.Thread) as started:
      for _ in range(5):
        self.cached.get()
      self.assertEqual(started.call_count, 1)
    self._settle()
    self.assertEqual(self.reads, 2)

  def test_fresh_version_is_not_read_again(self):
    self.cached.get()
    self.now += static._VERSION_FRESH_SEC
    self.cached.get()
    self._settle()
    self.assertEqual(self.reads, 1)

  def test_first_visit_after_a_quiet_spell_gets_the_new_version(self):
    self.cached.get()
    self.on_disk = "two"
    self.now += static._VERSION_STALE_SEC + 1
    self.assertEqual(self.cached.get(), "two")

  def test_failed_refresh_is_tried_again(self):
    self.cached.get()
    self.on_disk = "broken"
    self.now += 30
    with mock.patch.object(threading, "excepthook"):
      self.assertEqual(self.cached.get(), "one")
      self._settle()
    self.on_disk = "two"
    self.assertEqual(self.cached.get(), "one")
    self._settle()
    self.assertEqual(self.cached.get(), "two")

  def test_two_folders_keep_their_own_version(self):
    with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
      Path(a, "sw.js").write_text("a", encoding="utf-8")
      Path(b, "sw.js").write_text("b", encoding="utf-8")
      self.assertNotEqual(static.get_sw_version(Path(a)), static.get_sw_version(Path(b)))


if __name__ == "__main__":
  unittest.main()
