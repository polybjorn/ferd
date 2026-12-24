# Ferd for Android

A thin WebView wrapper around the Ferd frontend, packaged as an installable
Android app. The web UI (`index.html`, `ui.css`, `ui.js`, `theme-init.js`, `webview-check.js`, `webview-notice.css`, `app/`, `vendor/`, `icons/`, `sw.js` from the
repo root) is bundled into the APK at build time and served from a secure
in-app origin (`https://appassets.androidplatform.net/`).

Because that origin is cross-origin to whichever server you connect to, the app
uses the frontend's built-in **server picker** and **bearer-token auth**: on
first launch you enter your Ferd server's address, sign in, and the app talks to
it over the API. Nothing about the server is baked into the APK, so one build
works for any self-hosted instance.

## Transport / certificates

- **Valid HTTPS** (Let's Encrypt, Caddy, reverse proxy, Tailscale): works with
  no prompts.
- **Self-signed HTTPS**: you're shown the certificate's SHA-256 fingerprint once
  and asked to trust it. The choice is pinned per host, so a later silent
  certificate change re-prompts instead of being accepted blindly.
- **Plain HTTP**: allowed (common on a LAN), but the picker warns that your
  sign-in token is sent unencrypted. Use it only on a network you trust.

## Beta versions

Beta versions install as a separate "Ferd beta" app with its own data, so a beta never touches the stable app. To get them in Obtainium, add the repo a second time with "Include prereleases" on and "Filter release titles by regular expression" set to `beta`.

## Build

Requires JDK 17 and the Android SDK (platform 37). From the repo
root, fetch the Gradle wrapper jar once (it is not tracked, and the script checks
it against a pinned checksum), then from this `android/` directory:

```
bash ../scripts/android-wrapper.sh
./gradlew assembleDebug
```

The debug APK lands at `app/build/outputs/apk/debug/app-debug.apk`. Or open the
`android/` folder in Android Studio and Run. It installs as its own app, Ferd
debug, beside a release. Every build enforces the Content-Security-Policy and
Trusted Types, and what they block shows in `adb logcat` as a console error.

The bundled frontend is copied from the repo root by the `copyWebAssets` Gradle
task on every build, so the app never drifts from the web source.

Export uses a small JS bridge (`window.FerdAndroid`): the frontend hands the
export blob to native, which saves it through the system document picker
(WebView drops blob downloads on its own).
