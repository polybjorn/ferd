#!/usr/bin/env python3
"""Attach a file to a tag's release on GitHub or CodeFloe, creating it if needed.

    python3 scripts/publish-apk.py github v2.1.0 ferd-2.1.0.apk
    python3 scripts/publish-apk.py check-notes v2.1.0

The release notes are the tag's message below its first line, read from the
local clone. check-notes fails on a tag without any. Notes already on a release
page stay, so a correction made there survives a rerun.

A beta tag (vX.Y.Z-beta.N) makes a pre-release, which Obtainium skips unless
prereleases are turned on. A rerun reuses the release and replaces an asset of
the same name, so a failed upload can be retried from the forge.

The tag must already be on the host: given an unknown tag, both hosts create it
on the default branch head, and the sync job then refuses to push the real one.

Reads TOKEN (may write releases on the repo) and REPO (owner/name).
"""
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# CodeFloe runs Forgejo, whose release API matches GitHub's except for these.
HOSTS = {
    "github": {
        "api": "https://api.github.com",
        "uploads": "https://uploads.github.com",
        "tag": "git/ref/tags/{tag}",
        "asset": "releases/assets/{asset}",
    },
    "codefloe": {
        "api": "https://codefloe.com/api/v1",
        "uploads": "https://codefloe.com/api/v1",
        "tag": "tags/{tag}",
        "asset": "releases/{release}/assets/{asset}",
    },
}
TAG = re.compile(r"^v\d+\.\d+\.\d+(-beta\.\d+)?$")
TIMEOUT = 120


def request(url, token, method="GET", body=None, content_type="application/json"):
    data = json.dumps(body).encode() if isinstance(body, dict) else body
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "Content-Type": content_type,
    })
    # Every URL starts with an https address from HOSTS.
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:  # nosemgrep: dynamic-urllib-use-detected
        raw = resp.read()
    return json.loads(raw) if raw else None


def tag_notes(tag, repo_dir="."):
    """The tag's message without its title and signature; SystemExit if there is none."""
    out = subprocess.run(
        ["git", "for-each-ref", "--format=%(objecttype)%0a%(contents:body)", f"refs/tags/{tag}"],
        cwd=repo_dir, capture_output=True, text=True, check=True).stdout
    kind, _, body = out.partition("\n")
    if not kind:
        raise SystemExit(f"{tag} is not in this clone")
    # A lightweight tag has no message, and git answers with the commit's.
    if kind != "tag" or not body.strip():
        raise SystemExit(f"{tag} has no release notes: put them in the tag message, "
                         "below the title and a blank line (docs/releasing.md)")
    return body.strip() + "\n"


def find_or_create(host, repo, tag, token, notes):
    base = f"{HOSTS[host]['api']}/repos/{repo}"
    try:
        release = request(f"{base}/releases/tags/{tag}", token)
        if not (release.get("body") or "").strip():
            print(f"add the notes to {tag} on {host}")
            request(f"{base}/releases/{release['id']}", token, method="PATCH", body={"body": notes})
        return release
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
    # Refuse before POST /releases, which would create a missing tag itself.
    try:
        request(f"{base}/{HOSTS[host]['tag'].format(tag=tag)}", token)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise SystemExit(f"{tag} is not on {host} yet; the {host}-sync job pushes it first")
        raise
    print(f"create release {tag} on {host}")
    return request(f"{base}/releases", token, method="POST", body={
        "tag_name": tag, "name": f"Ferd {tag[1:]}", "prerelease": "-beta." in tag,
        "body": notes})


def attach(host, repo, release, path, token):
    name = path.name
    urls = HOSTS[host]
    for asset in release.get("assets", []):
        if asset["name"] == name:
            print(f"replace {name}")
            asset_path = urls["asset"].format(release=release["id"], asset=asset["id"])
            request(f"{urls['api']}/repos/{repo}/{asset_path}", token, method="DELETE")
    url = (f"{urls['uploads']}/repos/{repo}/releases/{release['id']}/assets"
           f"?name={urllib.parse.quote(name)}")
    request(url, token, method="POST", body=path.read_bytes(),
            content_type="application/vnd.android.package-archive")
    print(f"attached {name} to {release['tag_name']} on {host}")


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "check-notes":
        print(tag_notes(sys.argv[2]), end="")
        return
    if len(sys.argv) != 4 or sys.argv[1] not in HOSTS:
        raise SystemExit(__doc__.split("\n\n")[1])
    host, tag, path = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    if not TAG.match(tag):
        raise SystemExit(f"{tag} is not a release tag (vX.Y.Z or vX.Y.Z-beta.N)")
    if not path.is_file():
        raise SystemExit(f"{path} does not exist")
    token, repo = os.environ["TOKEN"], os.environ["REPO"]
    release = find_or_create(host, repo, tag, token, tag_notes(tag))
    attach(host, repo, release, path, token)


if __name__ == "__main__":
    sys.exit(main())
