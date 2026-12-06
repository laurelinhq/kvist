---
title: "Cut a release"
description: "Build installers, publish a draft, and keep the workflow locks current."
order: 12
---

Releases build in CI from a version bump on `main`.

## Bump the version

Change `version` in `package.json` to `X.Y.Z` or `X.Y.Z-suffix`, where the
suffix uses letters, digits, dots, and hyphens. Then merge to `main`. Build
metadata such as `+build.1` is not accepted.

```json
"version": "1.0.0"
```

Do not leave it at `0.0.0`. That value is the unreleased placeholder, and the
workflow skips both the build and the release, so nothing is packaged.

The Release workflow then:

1. Builds Linux, macOS, and Windows installers.
2. Opens a draft GitHub release for `v<version>`.

Check the files on the draft, then publish it. Publishing creates the tag. A
version with a suffix, such as `1.0.0-beta.1`, becomes a pre-release. An
existing tag means that version already shipped, and the workflow does not
release it again.

## Test the packaging

Pull requests that change the Release workflow or `tools/package/` run the same
builds without opening a release. Use this to catch a packaging break before it
reaches `main`.

## Install the packages

The macOS app is signed ad hoc, without an Apple Developer ID. On first open,
macOS says it cannot verify the developer. Open **System Settings → Privacy &
Security** and choose **Open Anyway**.

Windows builds are unsigned, so SmartScreen warns about them.

## Keep the workflow locks current

Workflow actions are pinned in `.github/workflows/actions.lock`, not by SHA in
the workflow files.

After you add or change a `uses:` line, run:

```sh
gh actions-lock
```

That command comes from the `github/gh-actions-lock` extension. The Verify
lockfile workflow fails when the workflow files and the lock drift apart.

## Check before you merge

CI runs on every push to `main` and every pull request to `main`:

```sh
vp run check
vp run build
vp run test
```

Run the same three locally. See [Scripts](../reference/scripts.md) for what
each one does.
