# Releasing

How work reaches `main`, how a test build and a release are cut, and what
the release workflows do. This page is the one place for the branch,
pull request and commit rules; other documents link here.

The desktop app ships from a `vX.Y.Z` tag through
`.github/workflows/release.yml`; the iOS app ships from an `ios-vX.Y.Z` tag
through the `ios` job of `.github/workflows/release.yml` (see [ios-release.md](ios-release.md)).
The browser playground isn't released: it is deployed after each newest
stable release ([infrastructure.md](infrastructure.md#playground)).

## Branches

There is one branch, `main`, where all work lands. Every version is a tag
on it:

- **Test builds** are `vX.Y.Z-rc.N`, published as GitHub pre-releases and
  offered on the Beta update channel ([Pre-releases](#pre-releases)).
- **Releases** are `vX.Y.Z` on the merged commit that sets the version
  ([Desktop release](#desktop-release)).
- There are no patch releases from an older tag: a fix the released version
  needs lands on `main` and ships in the next version.
- Never push to `main` directly. Branch protection requires
  the `check`, `e2e` and `native` CI jobs (and `ci-config`, which only a
  fork's pull request runs). It doesn't require the branch to be up to
  date: a pull request that passed is merged as it is, and the CI run after
  the merge catches the rare case where two changes only break together.
- Older versions are kept as tags (`v1.2.8`, `v1.1.2`; `v0.9.8` for Levis),
  not branches. The `stable` branch that carried releases until 1.4.2 is
  kept as the tag `archive/stable`.
- Only owners push `v*` and `ios-v*` tags.

## Pull requests and commits

- **One pull request per repository per release.** Maintainers batch the
  work for a release into one branch and one pull request to `main`; its
  steps are commits in it. Don't open a pull request per change, and don't
  stack pull requests. A contributor's pull request goes to `main` as it
  is: we take it from there.
- **Pull requests are squash-merged.** The pull request's title and
  description become the one commit on `main`, so write them as a commit
  message. Merged branches are deleted automatically.
- **Commit messages are plain English sentences** that say what changed,
  not Conventional Commits:

  ```
  Preview tabs: a single click in the file tree opens a file to look at
  Source mode edits as plain text with colours; Enter still continues a list
  ```

  The body, when there is one, says why the old behaviour was wrong: the
  failure it prevents, not a restatement of the diff. No "generated with"
  trailers, and no `Co-authored-by` except to credit an outside contributor
  whose work the commit carries.

- Name a branch after what it does: `fix/pdf-margins`, `feat/sidebar-width`,
  `docs/dev-1310`. Branch from `origin/main`; if `main` moves on while you
  work, merge it into your branch.
- Each pull request adds its release note as a fragment in
  `docs/releases/next/` ([its README](../releases/next/README.md)), never
  into `docs/releases/X.Y.Z.md`.

Both kinds of tag can be published in the same week. A stable tag becomes
GitHub's "Latest" release - the one the updater, the website's downloads,
Homebrew, the mirror and the Arch repository follow - only when it is the
highest stable version (release.yml's "Is this the newest stable tag?"),
and a pre-release never does. The beta channel's manifest only moves
forward (`scripts/updater-manifest.mjs beta`).

## Desktop release

A test build and a release run the same workflow; they differ in the
version and the notes. Both are tagged on `main`, and one command cuts
either:

```sh
npm run release -- X.Y.Z-rc.N        # a test build
npm run release -- X.Y.Z             # a release
npm run release -- X.Y.Z --ios       # a release, and the iOS app from the same commit
npm run release -- X.Y.Z --dry-run   # print what it would change, change nothing
```

Before either, on `main`:

- **Plugins.** If the official plugins changed, merge their pull request
  first, then point CI at it: `node scripts/pin-plugins.mjs` (textus-plugins'
  `main`; `--check` prints the pin). The e2e flows test the plugins at that
  commit.
- **What CI doesn't block on.** Look at the latest `main` run's WebKit job
  and at any test reported flaky (testing.md › Flaky tests); fix or file
  each.
- **Speed.** When the release touches the editor, large documents or plugin
  loading, run the benchmarks on the same machine as last time and compare.

### What `npm run release` does

`scripts/release.mjs` starts from a clean checkout of `origin/main` and
takes each step in turn, printing every command that changes something:

1. **Bump.** On a new branch `release/X.Y.Z`, it sets the version in
   `package.json`, `package-lock.json` (both fields), `src-tauri/Cargo.toml`,
   `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json`, the five files
   `scripts/check-versions.mjs` compares. Only the version lines change; the full
   suite on every platform runs on the tagged commit (step 1 of the
   workflow below).
2. **Notes (a release only).** It runs
   `node scripts/release-notes.mjs build X.Y.Z`, which adds every fragment in
   `docs/releases/next/` to `docs/releases/X.Y.Z.md` (creating it in the
   outline of [TEMPLATE.md](../releases/TEMPLATE.md)) and deletes the
   fragments, then **stops** and prints the file's path. Edit it: write the
   summary sentence, merge bullets that describe one change, order each
   section. The notes are the GitHub release's text and the updater's. Then
   carry on with `npm run release -- X.Y.Z --resume`; it refuses while
   fragments are left or the summary is unwritten, and while anything
   besides the version files and `docs/releases/` has changed. A test build
   needs no notes: its fragments wait for the release.
3. **Pull request.** It commits `Textus X.Y.Z`, pushes the branch and opens
   the pull request `Textus X.Y.Z`.
4. **CI.** It waits for the pull request's CI run and stops unless the run
   passed. Fix a real failure on the branch; rerun a flaky job alone
   (`gh run rerun <run> --failed`); then `--resume`. A pull request runs `check` and the
   flows; the full suite on every platform runs once, on the tagged commit.
5. **Merge.** It squash-merges the pull request (only if its head is still
   the commit CI passed), and waits for `main`'s own CI run on the merged
   commit.
6. **Tag.** It checks the version files at the merged commit
   (`check-versions.mjs --tag`, as the workflow's preflight does), tags
   that commit `vX.Y.Z` (annotated) and pushes the tag. With `--ios` it
   also tags and pushes `ios-vX.Y.Z` on the same commit
   ([ios-release.md](ios-release.md)); iOS ships stable versions only.

Where a release stands comes from git and GitHub (the branch, the pull
request, the tags), not from a file, so after any stop - the notes, a
failed CI, a closed terminal - `npm run release -- X.Y.Z --resume` (with
`--ios` if wanted) carries on from the step it reached. Without `--resume`
it refuses to touch a release already under way. If `main` moved on while
the pull request was open, the script says so: the merge then holds a tree
CI didn't test, and the tag's run tests it.

By hand, the same steps are: the bump and notes in a pull request to
`main`, squash-merged once its CI passed, then on that merged commit
`node scripts/check-versions.mjs --tag vX.Y.Z`,
`git tag -a vX.Y.Z <commit> -m "Textus X.Y.Z"` and
`git push origin vX.Y.Z`. Tag only after the merge has landed: a tag
pushed before it points at the old commit, and the workflow's preflight
stops it.

### The workflows

Four files in `.github/workflows/`, each one thing that sets work off
([infrastructure.md](infrastructure.md#automation) has the table):

- `ci.yml`: a change. `npm run check`, the same command as on a developer's
  machine, and the flows; the full suite nightly, by hand and from a tag.
- `release.yml`: a tag. Everything a `vX.Y.Z` or `ios-vX.Y.Z` tag sets off,
  each part a job; `only` runs one part again by hand.
- `weekly.yml`: the calendar. Model lists, advisories, the Android cache.
- `community.yml`: a person. The welcome and `/take`.

A job that belongs to a release goes into `release.yml`, not a file of its
own: one run then shows the whole release, and what follows what is its
`needs`.

### What the workflow does

1. `release.yml` checks that the tag matches the version files and, for a
   release, that its notes are written. Then it runs the full CI suite on the
   tagged commit (`ci.yml`, every job on every platform) and the builds
   wait for it. A flaky job there is rerun alone (`gh run rerun <run> --failed`); a
   real failure is fixed on `main` and the unpublished tag moved to the new
   commit. Run `npm run test:perf` once and compare its numbers with the
   last release's: a reference, not a gate. Then it builds,
   signs and notarizes for macOS (Apple silicon and Intel), Windows and Linux
   (x64 and ARM64 each; see [Installers](#installers)), builds and signs the
   Android APK (its `android` job),
   writes the updater manifest onto the draft, publishes the GitHub release,
   points the beta channel's manifest at it, mirrors the
   installers to the website's download bucket, and sends the tested
   `textus-bin` package to the `[catvinci]` pacman repository in
   `CatVinci-Studio/arch-repo` (see `packaging/arch/README.md`).

   The Homebrew cask is not ours to update: it is the official
   [`textus` cask](https://github.com/Homebrew/homebrew-cask/blob/main/Casks/t/textus.rb)
   (`Casks/t/textus.rb` in `Homebrew/homebrew-cask`), and Homebrew's bot
   bumps it after each stable release, usually within a few hours.

2. Verify the release:
   - the GitHub release is public and has every file in
     [Installers](#installers), and a `.sig` beside each one with updater
     keys;
   - `latest.json` is still Levis 0.9.8's and `textus-latest.json` has the new
     version with the keys listed there (`jq '.platforms | keys'`):
     `darwin-aarch64`, `darwin-x86_64`, `linux-x86_64`, `linux-aarch64`,
     `windows-x86_64` and `windows-aarch64`, each also with its installer
     suffix;
   - <https://textus.md/download/manifest.json> names the new
     files under all eleven keys, `windows-arm64`, `linux-arm64`, `deb-arm64`,
     `rpm-arm64` and `android` included;
   - <https://textus.md/download/textus-beta.json> has the new
     version;
   - the Arch repository has `textus-bin-X.Y.Z-1`;
   - later that day, `brew info --cask textus` shows the new version. If
     Homebrew's bot hasn't bumped it after a day, open the bump pull
     request by hand with `brew bump-cask-pr textus --version X.Y.Z`.

A failed run can be rebuilt with
`gh workflow run release.yml --ref vX.Y.Z -f tag=vX.Y.Z`: the workflows, the
preflight checks and the Arch package's scripts (`packaging/arch/`) come from
the ref; the app, its installers and tarball, and the updater manifest are
built from the tag. The ref is the tag because the **release** environment
admits only tags ([Secrets](#secrets)). One part can be run again alone with
`only`: `gh workflow run release.yml --ref vX.Y.Z -f tag=vX.Y.Z -f only=mirror`,
and the same for `beta-manifest`, `arch-repo`, `playground`, `arch-package`
and `android`.

## Installers

Each release carries these, named by tauri-bundler (`X.Y.Z` is the
version). The files with updater keys have a `.sig` beside them, and the
updater manifest (`textus-latest.json`) points those keys at them; the
download mirror's `manifest.json` gives the website one file per mirror
key. A pre-release has no `.rpm`, and so no `…-rpm` keys.

| Platform          | File                                    | Built on           | Updater keys                  | Mirror key      |
| ----------------- | --------------------------------------- | ------------------ | ----------------------------- | --------------- |
| macOS, Apple      | `Textus_X.Y.Z_aarch64.dmg`              | `macos-26`         | -                             | `mac`           |
| macOS, Apple      | `Textus_X.Y.Z_aarch64.app.tar.gz`       | `macos-26`         | `darwin-aarch64`, `…-app`     | -               |
| macOS, Intel      | `Textus_X.Y.Z_x64.dmg`                  | `macos-26` (cross) | -                             | `mac-intel`     |
| macOS, Intel      | `Textus_X.Y.Z_x64.app.tar.gz`           | `macos-26` (cross) | `darwin-x86_64`, `…-app`      | -               |
| Windows x64       | `Textus_X.Y.Z_x64-setup.exe`            | `windows-latest`   | `windows-x86_64`, `…-nsis`    | `windows`       |
| Windows ARM64     | `Textus_X.Y.Z_arm64-setup.exe`          | `windows-11-arm`   | `windows-aarch64`, `…-nsis`   | `windows-arm64` |
| Windows x64       | `Textus_X.Y.Z_x64-portable.zip`         | `windows-2025`     | -                             | -               |
| Windows ARM64     | `Textus_X.Y.Z_arm64-portable.zip`       | `windows-11-arm`   | -                             | -               |
| Linux x64         | `Textus_X.Y.Z_amd64.AppImage`           | `ubuntu-22.04`     | `linux-x86_64`, `…-appimage`  | `linux`         |
| Linux x64         | `Textus_X.Y.Z_amd64.deb`                | `ubuntu-22.04`     | `linux-x86_64-deb`            | `deb`           |
| Linux x64         | `Textus-X.Y.Z-1.x86_64.rpm`             | `ubuntu-22.04`     | `linux-x86_64-rpm`            | `rpm`           |
| Linux ARM64       | `Textus_X.Y.Z_aarch64.AppImage`         | `ubuntu-22.04-arm` | `linux-aarch64`, `…-appimage` | `linux-arm64`   |
| Linux ARM64       | `Textus_X.Y.Z_arm64.deb`                | `ubuntu-22.04-arm` | `linux-aarch64-deb`           | `deb-arm64`     |
| Linux ARM64       | `Textus-X.Y.Z-1.aarch64.rpm`            | `ubuntu-22.04-arm` | `linux-aarch64-rpm`           | `rpm-arm64`     |
| Arch Linux x86_64 | `Textus_X.Y.Z_linux_x86_64.tar.gz`      | `ubuntu-22.04`     | -                             | -               |
| Arch Linux x86_64 | `textus-bin-X.Y.Z-1-x86_64.pkg.tar.zst` | Arch container     | -                             | -               |
| Android ARM64     | `Textus_X.Y.Z_android_arm64.apk`        | `ubuntu-24.04`     | -                             | `android`       |

Each AppImage has its `.AppImage.zsync` beside it, and holds the update
information that names it (`gh-releases-zsync|CatVinci-Studio|Textus|latest|Textus_*_amd64.AppImage.zsync`,
`_aarch64` on ARM64, `latest-all` in a pre-release): AppImageUpdate and
AppImage managers read them, Textus's own updater doesn't. linuxdeploy's
AppImage plugin embeds the one and writes the other as Tauri makes the
AppImage, before Tauri signs it; `release.yml` sets the environment it
reads and uploads the `.zsync`. Renaming the AppImage breaks both.

ARM64 Windows and Linux ship from 1.1.0 on, built on GitHub's native arm64
runners. The Arch package stays x86_64: it is built and tested in the
x86_64-only `archlinux` container, and `[catvinci]` has no aarch64
repository. `scripts/updater-manifest.mjs` (`platformKeys`) and
`scripts/mirror-keys.mjs` map the file names to the keys; their tests
list every name above.

## Pre-releases

A tag with a semver pre-release suffix (`v1.3.10-rc.1`; the 1.3.0 test
builds were `v1.3.0-beta.N`) is published as a GitHub pre-release. The
version files carry the same suffix (`1.3.10-rc.1`):
the tag check compares the whole version, and release notes are only
required for stable tags. Linux (x64 and ARM64) gets the `.deb` and AppImage but no `.rpm`
(RPM versions can't contain `-`).

A pre-release reaches only the users who chose **Settings › Advanced ›
About › Update channel › Beta**. It skips the download mirror and
the `[catvinci]` pacman repository, and the stable channel never sees it: that channel reads
`releases/latest/download/textus-latest.json`, and `releases/latest`
excludes pre-releases. To check a pre-release before tagging the
stable release, switch a test install to Beta and use **Check for Updates**.

## Update channels

The app has two (`src-tauri/src/commands/update.rs`):

- **Stable** reads the newest stable GitHub release's `textus-latest.json`,
  the endpoint in `tauri.conf.json`.
- **Beta** reads `textus-beta.json` from the website's download bucket
  (<https://textus.md/download/textus-beta.json>), and falls back
  to the stable endpoint when that fails. GitHub has no fixed URL for the
  newest pre-release, so the beta manifest lives on our own bucket.

After every published tag, pre-releases included, the
`update-beta-manifest` job (in `release.yml`,
`scripts/update-beta-manifest.sh`) copies that release's
`textus-latest.json` to `textus-beta.json` in the `textus-downloads` R2
bucket - unless the bucket already holds a newer version, so rebuilding an
old tag never moves beta backwards. Beta therefore always offers the newest
of the latest pre-release and the latest stable release: on
`1.1.0-rc.2`, the stable `1.1.0` arrives as an update. Its download URLs are
the GitHub release's assets; pre-releases are not mirrored. It needs
the `CLOUDFLARE_API_TOKEN` secret that the download mirror uses.

The app never installs an older version than it runs, so a user who goes
back from Beta to Stable keeps the pre-release until a newer stable
version is out. An install from the `.rpm` skips pre-releases, which
have no `.rpm`, and waits for the stable release. Builds that don't install
their own updates (the Arch package, iOS) have no channel setting and check
the stable channel.

## Updater manifest

Textus's manifest is `textus-latest.json`, never `latest.json`. Levis 0.9.x
installs read `latest.json` from this repository (the old
`CatVinci-Studio/Levis` URL redirects here) and trust the same signing key, so
a `latest.json` on a Textus release would install Textus over Levis.
tauri-action runs with `uploadUpdaterJson: false` (`includeUpdaterJson`
before tauri-action 1.0); before publishing, the publish job writes
`textus-latest.json` from the draft's `.sig` files
(`scripts/updater-manifest.mjs build`) and refuses to publish a draft that
has a `latest.json` at all (`… guard`).

Releases up to 1.1.0 carried a copy of Levis 0.9.8's own `latest.json`, so
Levis installs updated to that last Levis, which told its user about Textus.
Levis support ended after 1.1.0: later releases carry no copy, and once one
of them is "Latest" a Levis install finds no manifest and stays as it is. The
name stays forbidden for the reason above. A rebuild of a 1.1.0-or-older tag
stops at the guard until that copy is deleted from its release.

`npm run check` runs `… check`, which
fails if the updater endpoint, the beta channel's endpoint or the workflow
drifts back. The beta manifest is `textus-beta.json` and lives only on the
download bucket, never on a GitHub release.

## Secrets

The signing, notarizing, upload and deploy secrets live in the repository's
**release** environment (Settings › Environments › release), not in the
repository's own secrets: `APPLE_*`, `TAURI_SIGNING_PRIVATE_KEY`,
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_PLAYGROUND_TOKEN`,
`ARCH_REPO_DEPLOY_KEY` and `ANDROID_*` (the APK's signing key). The jobs
that use them (in `release.yml`: `build`, `android`, `ios`,
`mirror-downloads`, `update-beta-manifest`, `update-arch-repo`,
`deploy-playground`) name the environment, and it
admits only `v*` and `ios-v*` tags. So a job run by hand - a retried mirror,
a rebuilt Arch package - is started from the release's tag, not from main:

```sh
gh workflow run release.yml --ref v1.3.2 -f tag=v1.3.2 -f only=mirror
```

A copy of each secret is kept off GitHub by the maintainer.

## Rebuilds

Running the Release workflow by hand on an existing tag rebuilds and
republishes that release. The download mirror and the pacman repository
only move when the tag is the newest stable one, and the
beta manifest only when the tag is not older than the one it names, so
rebuilding an old tag never downgrades anyone.

## Windows installer

Windows ships only the NSIS installer (`-setup.exe`), for stable and
pre-release tags alike - the target list lives in
`src-tauri/tauri.windows.conf.json`. See
[windows-installer.md](windows-installer.md) for why MSI is not built.
