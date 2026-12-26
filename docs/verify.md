# Verifying a release

How to check that a release comes from the maintainer and was not changed on the way. Each check gives a command and the result to expect.

## The release key

Release tags are signed with the OpenPGP key of Bjørn A. Andersen, with this fingerprint:

```
FFC7 DB2D BE71 31EC 6FFD BC5E 40C0 A4E3 17AC 8354
```

Compare the copies from two places that are run separately, the maintainer's website and the Varde project on CodeFloe:

```sh
curl -fsSL https://polybjorn.com/pubkey.asc | gpg --show-keys
curl -fsSL https://codefloe.com/varde/varde/raw/branch/main/system/release-key.asc | gpg --show-keys
```

Both print the fingerprint above, without the spaces. Someone who takes over one of the two sites can change only one of them.

## The source

Import the key, clone the repo and check the tag of the version you want:

```sh
curl -fsSL https://polybjorn.com/pubkey.asc | gpg --import
git clone https://codefloe.com/polybjorn/ferd.git
cd ferd
git tag -v v2.1.2
```

The output has `Good signature from "Bjørn A. Andersen <post@polybjorn.com>"` and the fingerprint above. A second fingerprint, `FF40FEFCB27BDAA6777831C265C283674E44A62C`, is the subkey that made the signature.

GnuPG also warns that the key is not certified with a trusted signature. That means you have not marked the key as trusted on your machine, and comparing the fingerprint is what settles it. `BAD signature`, or another fingerprint, means the tag should not be used.

Tags up to v1.4.0 are unsigned. Every later tag is signed.

## The Android app

Every APK is signed with Ferd's own certificate. `apksigner` comes with the Android SDK build tools:

```sh
curl -fLO https://codefloe.com/polybjorn/ferd/releases/download/v2.1.2/ferd-2.1.2.apk
apksigner verify --print-certs ferd-2.1.2.apk
```

It prints `CN=Ferd` and this SHA-256 certificate digest, for stable and beta releases alike:

```
38b9fc083b4319d97f3ffce0049e101e2f0f893f7a7ba436932f8290844e6fa3
```

Android makes the same check on every update: it refuses an APK signed with another certificate than the installed one. So the first install is the one to check by hand.

## The Docker image

The images are not signed. What you can check is that both registries serve the same image for a stable release:

```sh
docker buildx imagetools inspect ghcr.io/polybjorn/ferd:2.1.2
docker buildx imagetools inspect codefloe.com/polybjorn/ferd:2.1.2
```

The `Digest:` line near the top is the same in both. Beta images are on ghcr only. To run only what the signed tag covers, build the image from the source you checked above:

```sh
docker build -t ferd:local .
```

If a check fails, do not install the release, and email security@polybjorn.com.
