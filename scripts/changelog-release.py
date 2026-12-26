#!/usr/bin/env python3
"""Fold changelog.d/ entries into a dated section of CHANGELOG.md.

    python3 scripts/changelog-release.py [--version X.Y.Z] [--date YYYY-MM-DD] [--dry-run]

Each file in changelog.d/ is named <issue>.<category>.md, where the category is
a Keep a Changelog one in lower case, and holds the entry text. A file that
starts with "- " is a list, one entry per unindented bullet. Entries already
under [Unreleased] are kept and listed first. The result is one section, each
category heading once, and [Unreleased] is left empty. The folded files are
removed. An unknown category or an empty file is an error and nothing changes.
The version defaults to the contents of VERSION.
"""
import argparse
import re
import sys
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
CATEGORIES = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"]
NAME = re.compile(r"^([^.]+)\.([a-z]+)\.md$")


def natural(name):
    return [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", name)]


def read_fragments(directory):
    """Return ({category: [entry, ...]}, [paths]); raise ValueError on a bad file."""
    entries = {}
    paths = []
    for path in sorted(directory.glob("*"), key=lambda p: natural(p.name)):
        if path.name == "README.md" or not path.is_file():
            continue
        m = NAME.match(path.name)
        if not m:
            raise ValueError(f"{path.name}: expected <issue>.<category>.md")
        cat = m.group(2).capitalize()
        if cat not in CATEGORIES:
            raise ValueError(f"{path.name}: unknown category '{m.group(2)}', use one of "
                             + ", ".join(c.lower() for c in CATEGORIES))
        text = path.read_text(encoding="utf-8").strip()
        if not text:
            raise ValueError(f"{path.name}: empty")
        lines = text.split("\n")
        items = entries.setdefault(cat, [])
        is_list = lines[0].startswith("- ")
        for i, line in enumerate(lines):
            if is_list and line.startswith("- "):
                items.append("- " + line[2:].strip())
            elif i == 0:
                items.append("- " + line.strip())
            elif line.strip():
                items[-1] += "\n  " + line.strip()
        paths.append(path)
    return entries, paths


def split_unreleased(changelog):
    """Return (head, unreleased body, rest) around the [Unreleased] section."""
    m = re.search(r"^## \[Unreleased\][^\n]*\n", changelog, re.MULTILINE)
    if not m:
        raise ValueError("CHANGELOG.md has no [Unreleased] section")
    nxt = re.search(r"^## ", changelog[m.end():], re.MULTILINE)
    end = m.end() + nxt.start() if nxt else len(changelog)
    return changelog[:m.end()], changelog[m.end():end], changelog[end:]


def parse_unreleased(body):
    """Return {category: [entry, ...]} from the headings and bullets of the body."""
    entries = {}
    cat = None
    for line in body.split("\n"):
        h = re.match(r"^### (.+?)\s*$", line)
        if h:
            cat = h.group(1)
            if cat not in CATEGORIES:
                raise ValueError(f"[Unreleased] has an unknown heading '### {cat}'")
            continue
        if not line.strip():
            continue
        if cat is None:
            raise ValueError(f"[Unreleased] has text outside a category: {line!r}")
        if line.startswith("- "):
            entries.setdefault(cat, []).append(line)
        elif entries.get(cat) and line.startswith(" "):
            entries[cat][-1] += "\n" + line
        else:
            raise ValueError(f"[Unreleased] has a line that is not an entry: {line!r}")
    return entries


def render(version, when, existing, fragments):
    out = [f"## [{version}] - {when}\n"]
    for cat in CATEGORIES:
        items = existing.get(cat, []) + fragments.get(cat, [])
        if items:
            out.append(f"### {cat}\n" + "\n".join(items) + "\n")
    return "\n".join(out)


def release(changelog, fragments, version, when):
    head, body, rest = split_unreleased(changelog)
    existing = parse_unreleased(body)
    if not existing and not fragments:
        raise ValueError("nothing to release: [Unreleased] and changelog.d/ are empty")
    section = render(version, when, existing, fragments)
    return head + "\n" + section + ("\n" + rest if rest else "")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--version")
    ap.add_argument("--date", default=date.today().isoformat())
    ap.add_argument("--dry-run", action="store_true", help="print the new CHANGELOG.md, change nothing")
    ap.add_argument("--root", default=str(REPO), help=argparse.SUPPRESS)
    args = ap.parse_args(argv)
    root = Path(args.root)
    version = args.version or (root / "VERSION").read_text().strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?", version):
        print(f"error: bad version {version!r}", file=sys.stderr)
        return 1
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.date):
        print(f"error: bad date {args.date!r}", file=sys.stderr)
        return 1
    try:
        fragments, paths = read_fragments(root / "changelog.d")
        text = release((root / "CHANGELOG.md").read_text(encoding="utf-8"), fragments, version, args.date)
    except ValueError as err:
        print(f"error: {err}", file=sys.stderr)
        return 1
    if args.dry_run:
        print(text, end="")
        return 0
    (root / "CHANGELOG.md").write_text(text, encoding="utf-8")
    for p in paths:
        p.unlink()
    print(f"CHANGELOG.md: [{version}] - {args.date}, {len(paths)} files folded")
    return 0


if __name__ == "__main__":
    sys.exit(main())
