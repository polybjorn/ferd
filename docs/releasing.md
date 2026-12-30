# Releasing

Ferd follows SemVer. Data on disk and the public HTTP API stay compatible across patch and minor releases; what that covers in practice is in [CONTRIBUTING.md](../CONTRIBUTING.md#what-must-keep-working).

- **Patch** (1.0.X): fixes, docs, internal changes.
- **Minor** (1.X.0): new features and fields, additive only.
- **Major** (X.0.0): renames or removes anything in the HTTP API, changes the type or meaning of a stored field, needs a manual data migration, or forces a re-login, re-publish or re-import.

Deprecate before removing where reasonable.

## Stable release

1. Bump `VERSION`, then run `python3 scripts/changelog-release.py`. It folds the files in `changelog.d/` and the entries under `[Unreleased]` into a dated section of `CHANGELOG.md` and removes the files. Check the section, then commit `VERSION`, `CHANGELOG.md` and the removed files on a branch, open a pull request and merge it once CI passes. `--dry-run` prints the result without writing.
2. Write the release notes to a file: "Ferd X.Y.Z" on the first line, a blank line, then the notes in Markdown. One line per paragraph, since both hosts show a line break as one.
3. Tag the merged commit on `main` with that file as the message, and push the tag:

   ```sh
   git switch main && git pull --ff-only
   git tag -s --cleanup=whitespace -F <notes> vX.Y.Z
   git push origin vX.Y.Z
   ```

   `--cleanup=whitespace` keeps lines that start with `#`, which git otherwise drops as comments.

The `apk` job creates the release on GitHub and CodeFloe, titled "Ferd X.Y.Z", with the notes from the tag. A pushed tag cannot be changed, so correct a mistake in the notes on the release page of each host. A rerun leaves notes that are already there alone.

The tag runs the forge CI (`.forgejo/workflows/ci.yml`). After the tests and the release check pass, `github-sync` and `codefloe-sync` push the tag to both hosts. Then the `image` job pushes the images `:X`, `:X.Y`, `:X.Y.Z` and `:latest` to ghcr, signs them and copies them to CodeFloe with the same digests and signatures, and the `apk` job attaches one signed Android APK to the release on each host. ghcr stays the address in the docs, since CodeFloe's monthly download quota is shared by the whole account.

A host that refuses the tag, the APK or an image turns the run red. If a sync fails, no image or APK is published on either host. Rerun the failed jobs once the host answers. `apk` then builds a new APK and replaces it on both hosts, so they keep the same file.

The forge holds the publishing secrets:

| Secret | What it is |
| --- | --- |
| `PUBLISH_DEPLOY_KEY`, `CODEFLOE_DEPLOY_KEY` | deploy keys that push `main` and the tags to GitHub and CodeFloe |
| `GHCR_TOKEN` | GitHub classic token with `write:packages` and `delete:packages` |
| `GH_RELEASE_TOKEN` | GitHub fine-grained token with contents write on `polybjorn/ferd` |
| `CODEFLOE_PACKAGE_TOKEN` | CodeFloe token that writes packages |
| `CODEFLOE_RELEASE_TOKEN` | CodeFloe token that writes releases |
| `ANDROID_*` (four) | the APK signing keystore and its passwords |
| `IMAGE_SIGNING_KEY`, `IMAGE_SIGNING_PASSPHRASE` | the key that signs the images, and its passphrase |

Only the maintainer can read or change these secrets. They are stored as CI secrets on the forge and never in the repository, and a secret scan runs on every push. They are replaced every December, and at once if one may have leaked. The two signing keys are the exception, and both have a backup outside the forge. Android refuses an update signed with another key, so the keystore is kept for the life of the app. The image key is replaced only if it may have leaked, since users check images against the public half in `docs/image-signing.pub`. To replace it, change that file and both secrets together: the `image` job stops before it builds when they do not match. The key that signs the tags is not on the forge.

After the release, both jobs prune what it superseded with `scripts/prune-releases.py`. `apk` deletes the release pages of older betas on both hosts and their tags on the forge, GitHub and CodeFloe, keeping the newest beta, since beta testers' Obtainium filters on "beta" in the title and reports an error when no release matches. `image` deletes superseded beta images, the untagged platform images no kept tag references, and the signatures of images that are gone. Tags already fetched into a clone stay there, so push a release tag by name and never with `--tags`. A beta line that never shipped as its own stable, such as `1.6.0-beta.*` that became 2.0.0, counts as superseded by the stable that absorbed it. `--dry-run` lists what a run would delete.

A tag reaches CodeFloe and GitHub, and the publish jobs start, only when:

- the tag commit is on `main`,
- the tests pass on that commit,
- a stable tag equals `v` plus the contents of `VERSION`. Beta tags skip this check, since `VERSION` names the last stable release until the next one is cut,
- the tag message holds release notes below its title.

A refused tag exists only on the forge. Delete it there and locally, fix the cause and tag again with the same version.

Tags up to v1.4.0 are lightweight and unsigned, and stay that way.

## Beta

Tag `main` without bumping `VERSION` or cutting the changelog:

```sh
git tag -s --cleanup=whitespace -F <notes> vX.Y.Z-beta.N
git push origin vX.Y.Z-beta.N
```

`apk` builds the beta app (`io.github.polybjorn.ferd.beta`, shown as "Ferd beta") as a pre-release, and `image` pushes only `:X.Y.Z-beta.N` and `:beta`, to ghcr alone. The notes come from the tag as for a stable release. CI titles the release "Ferd X.Y.Z-beta.N", and the title must keep "beta" in it: the README tells Obtainium beta testers to filter release titles on it.
