# 0086 — A new Android build downloads and installs from inside the app

**Date:** 2026-12-27 · **Status:** accepted · **Builds on:** 0085

## Context
"if possible see if we can install and download the native build from within the app itself" (the user). Swole is given out as an APK, not through Play, so
Play's in-app updates don't apply. Android lets an app hand it a package when the app declares `REQUEST_INSTALL_PACKAGES`; without it, neither a file intent nor
the phone's own download manager may do it for the app. That permission and the code behind it are native, so this comes with a new build.

## Decision
- **Android's `PackageInstaller`**, which Android's docs name for this, in a small module of our own (`modules/app-installer`, framework classes only). The npm packages for it
  open a file intent (deprecated since Android 10, says nothing about how it ended) or are unmaintained wrappers around one.
- **The app downloads, checks and hands over; Android asks.** The file goes to the app's own cache with `expo-file-system`. Its SHA-256 is checked against the
  release while it is copied into the installer's session, so nothing can change it in between. Android itself refuses a package that isn't signed with this app's key, and asks the user
  every time. `UPDATE_PACKAGES_WITHOUT_USER_ACTION` would skip that question later on; it is left out, since an app that closes by itself reads as a crash.
- **A No is not an error**, and the downloaded file is kept for the next try. A damaged file is thrown away.
- **An app that can't install the build isn't held for it**: after a failed try the hold (ADR 0085) lets go, and the app runs on without syncing.
- **Android is asked only with the app in front**, since it drops a question from the background; a download that ends while the app is away waits for it.
- **Nothing starts during a workout**; one begun while the file came down holds the install back.
- Android ends the app when it replaces it and opens nothing, so a notification says "Swole is updated" and leads back in.
- The link in a browser is gone: every app that runs this code has the module.
