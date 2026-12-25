# The desktop app: builds and releases

How to install the Windows app, and how to test an update, is in [windows-app/README.md](windows-app/README.md).

## What gets built

| Platform | Built on | Packages | How it updates itself |
| --- | --- | --- | --- |
| macOS, Apple Silicon | `macos-26` | signed and notarized DMG, plus a ZIP | from the ZIP (Squirrel.Mac) |
| Windows, x64 | `windows-2025` | NSIS installer for one user, not signed | runs the new installer |
| Linux, x64 | `ubuntu-24.04` | AppImage and `.deb` | AppImage replaces its own file; `.deb` may ask for an administrator password |

Windows may warn about an unknown publisher at the first install. On Linux, suggest the AppImage: it needs no installation and no administrator.

Icons come from one drawing, `build/icon-flat.svg`; `node scripts/make-icons.mjs` draws the Windows, Linux and older-macOS icons from it. macOS 26 uses `build/icon.icon`, which only Xcode 26 on macOS 26 can compile.

## How a build is made

Each platform builds its own copy of the server. **Never package a server built on another platform**: it holds that machine's native modules.

1. `bun install --frozen-lockfile`, then the PDF tests inside Electron's own Node.
2. `bun run build` makes the server in `.next/standalone`.
3. `node scripts/build-server.mjs` adds the static files, removes what the server never reads, and stops if any learner data or key is in there.
4. `node scripts/smoke-server.mjs --electron` starts that server in Electron's Node on an empty profile, opens the main pages, and starts a request to every provider without sending it.
5. `npx electron-builder <platform> --publish never` packages it. Use `--win --x64`, `--linux --x64` or `--mac --arm64`.

Steps 3 and 4 together are `bun run verify:desktop:boot`. On a Mac, `npm run desktop:dist` does everything, signing with the `LANNA_NOTARY` keychain profile.

## Install your own build on this PC (Windows)

`bun run desktop:install` builds the app, checks it, closes Lanna, swaps the files that changed and starts it again. If a swap fails, the old files go back. It uses the full installer when the installed copy came from somewhere else, when Electron, the version, the icon or the packaging changed, or when the last run stopped halfway.

- `-- --full` always uses the installer.
- `-- --skip-build` reuses the installer in `dist/`.
- `-- --no-launch` leaves Lanna closed.

Your data in `%APPDATA%\Lanna` is not touched, and nothing is published.

## Publish a release

On an up-to-date, clean `main`:

```sh
bun run release:publish            # the next patch version
bun run release:publish minor      # or major, or an exact version such as 0.2.0
bun run release:publish --resume   # carry on with a release whose tag is already pushed
bun run release:publish --notes    # show the next release's notes and change nothing
```

It picks the version, runs the checks, opens the release notes in your editor (an empty file cancels; `--yes` skips the editor), commits and tags the version, waits for the **Desktop release** workflow to upload every package to a draft, checks the draft, and publishes it.

Windows and Linux must succeed. If macOS fails, for example because a signing secret is missing, the release goes out without it and Macs stay on their version.

### Release notes

The GitHub Releases page is the changelog. It lists the pull requests merged since the last release:

- **What's new** is each PR's **What changes for the learner** paragraph, under its title. A paragraph that ends with a colon brings the list after it.
- **Under the hood** is one line for each PR whose section is missing or starts with "Nothing".

So write that section for the learner. The notes are kept in the version's git tag, and `--resume` reads them from there.

### Version numbers

An installed copy updates only to a **higher** version, and never goes back.

- `main` carries the version of the latest release, or the next one. Release only from `main`.
- `scripts/before-pack.cjs` stops a build that is older than the published release. To build an old version on purpose, for example to test updating from it, set `LANNA_ALLOW_OLD_VERSION=1`.
- `bun run release:check` fails unless the version is new, `package-lock.json` agrees, and `HEAD` is on `origin/main`. The tag's workflow runs it too.

## The workflows

`.github/workflows/ci.yml` runs on every push and pull request: types, lint and tests on Ubuntu, then steps 1 to 4 above on macOS, Windows and Linux.

`.github/workflows/release.yml` has two uses:

- **Run workflow** by hand makes unsigned installers, kept for 7 days. It needs no secrets and publishes nothing. Use it to try a change to `electron/`, a native module or the packaging on a real machine before a release.
- **Pushing a tag** `v<version>` runs the checks, makes one draft release, and has all three platforms upload to it. It never publishes. Its last job runs `scripts/verify-release.ts`.

### What a complete draft holds

`scripts/verify-release.ts` accepts exactly these 11 files, fully uploaded, and three feeds that name them with the right version, size and checksum:

| File | For |
| --- | --- |
| `Lanna-<v>-arm64.dmg` and its `.blockmap` | installing on macOS |
| `Lanna-<v>-arm64-mac.zip` and its `.blockmap` | updating on macOS; first in its feed |
| `Lanna-<v>-x64-setup.exe` and its `.blockmap` | Windows |
| `Lanna-<v>-x86_64.AppImage` | Linux |
| `Lanna-<v>-amd64.deb` | Linux |
| `latest-mac.yml`, `latest.yml`, `latest-linux.yml` | the update feeds |

If it fails, fix the cause and run the workflow again; the same names are replaced. It also fails when `electron-builder.yml` changes something the names depend on.

Installed copies read the feeds without a token, so the repository has to stay public.

### Secrets for macOS

Set these under **Settings → Secrets and variables → Actions**. Only the packaging step sees them. Never commit a certificate, a password or `.env.local`.

| Secret | What it is |
| --- | --- |
| `MAC_CSC_LINK` | the Developer ID Application certificate with its private key, a `.p12` file in base64 |
| `MAC_CSC_KEY_PASSWORD` | the password of that file |
| `APPLE_ID` | the Apple ID that notarizes |
| `APPLE_APP_SPECIFIC_PASSWORD` | an app-specific password for it |
| `APPLE_TEAM_ID` | the Apple Developer team |

## Before a release that changes the shell

Automatic checks do not see the window. After a change to `electron/`, a native module, the packaging or Electron itself, install the workflow's packages and look at: opening and closing, the window buttons and dragging, the sidebar in a narrow window, zoom, adding a key, a chat that continues after a restart, and a PDF. Then update an installed older version to the new one.
