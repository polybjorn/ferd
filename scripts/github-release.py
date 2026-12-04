#!/usr/bin/env python3
"""Attach a file to the GitHub release for a tag, creating the release if needed.

    python3 scripts/github-release.py v2.1.0 ferd-2.1.0.apk

A beta tag (vX.Y.Z-beta.N) makes a pre-release, which Obtainium skips unless
prereleases are turned on. A rerun reuses the release and replaces an asset of
the same name, so a failed upload can be retried from the forge.

The tag must already be on GitHub: given an unknown tag, GitHub creates it on
the default branch head, and github-sync then refuses to push the real one.

Reads GITHUB_TOKEN (contents: write on the repo) and GITHUB_REPOSITORY.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.github.com"
UPLOADS = "https://uploads.github.com"
TAG = re.compile(r"^v\d+\.\d+\.\d+(-beta\.\d+)?$")
TIMEOUT = 120


def request(url, token, method="GET", body=None, content_type="application/json"):
    data = json.dumps(body).encode() if isinstance(body, dict) else body
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "Content-Type": content_type,
    })
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        raw = resp.read()
    return json.loads(raw) if raw else None


def find_or_create(repo, tag, token):
    try:
        return request(f"{API}/repos/{repo}/releases/tags/{tag}", token)
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
    # Refuse before POST /releases, which would create a missing tag itself.
    try:
        request(f"{API}/repos/{repo}/git/ref/tags/{tag}", token)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise SystemExit(f"{tag} is not on GitHub yet; github-sync pushes it first")
        raise
    print(f"create release {tag}")
    return request(f"{API}/repos/{repo}/releases", token, method="POST", body={
        "tag_name": tag, "name": tag, "prerelease": "-beta." in tag})


def attach(repo, release, path, token):
    name = path.name
    for asset in release.get("assets", []):
        if asset["name"] == name:
            print(f"replace {name}")
            request(f"{API}/repos/{repo}/releases/assets/{asset['id']}", token, method="DELETE")
    url = (f"{UPLOADS}/repos/{repo}/releases/{release['id']}/assets"
           f"?name={urllib.parse.quote(name)}")
    request(url, token, method="POST", body=path.read_bytes(),
            content_type="application/vnd.android.package-archive")
    print(f"attached {name} to {release['tag_name']}")


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__.split("\n\n")[1])
    tag, path = sys.argv[1], Path(sys.argv[2])
    if not TAG.match(tag):
        raise SystemExit(f"{tag} is not a release tag (vX.Y.Z or vX.Y.Z-beta.N)")
    if not path.is_file():
        raise SystemExit(f"{path} does not exist")
    token, repo = os.environ["GITHUB_TOKEN"], os.environ["GITHUB_REPOSITORY"]
    attach(repo, find_or_create(repo, tag, token), path, token)


if __name__ == "__main__":
    sys.exit(main())
