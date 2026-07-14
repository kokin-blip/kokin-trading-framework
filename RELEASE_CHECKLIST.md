# kokincrypto family release checklist

Manual distribution is the supported path for family builds. The app is unsigned by
design: macOS recipients use the right-click -> Open flow in `GETTING_STARTED.md`,
and Windows recipients use the SmartScreen "More info" -> "Run anyway" flow in
`GETTING_STARTED_WINDOWS.md`.

## 1. Verify the repo

```bash
pnpm verify
```

`pnpm verify` intentionally rebuilds native modules for terminal Node before tests,
then rebuilds for Electron packaging, then restores the terminal Node build.

## 2. Build local macOS artifacts

```bash
pnpm app:dist
```

Expected artifacts for v0.2.0:

- `dist/kokincrypto-0.2.0-mac-arm64.dmg`
- `dist/kokincrypto-0.2.0-mac-arm64.zip`

## 3. Mount-check the macOS DMG

```bash
hdiutil verify dist/kokincrypto-0.2.0-mac-arm64.dmg
MOUNT=$(hdiutil attach -nobrowse -noautoopen dist/kokincrypto-0.2.0-mac-arm64.dmg | awk '/\/Volumes\// {print substr($0,index($0,"/Volumes/")); exit}')
ls "$MOUNT"
hdiutil detach "$MOUNT"
unzip -t dist/kokincrypto-0.2.0-mac-arm64.zip
```

The mounted volume must contain:

- `kokincrypto.app`
- `Applications`
- `READ FIRST - Getting Started.md`

## 4. Publish the prerelease

Use the manual GitHub Actions workflow, **Release build**, with:

- tag: `v0.2.0`
- version: `0.2.0`
- title: `kokincrypto v0.2.0`
- prerelease: `true`

The workflow builds on native macOS/Windows runners, attaches the real installer
assets to the GitHub Release, publishes `SHA256SUMS.txt` and `INSTALL.md`, then
fresh-downloads the published assets and verifies them.

Expected release assets:

- `kokincrypto-0.2.0-mac-arm64.dmg`
- `kokincrypto-0.2.0-mac-arm64.zip`
- `kokincrypto-0.2.0-win-x64-setup.exe`
- `kokincrypto-0.2.0-win-x64-portable.zip`
- `SHA256SUMS.txt`
- `INSTALL.md`

## 5. Supersede v0.1.0

The release workflow prepends a superseded notice to `v0.1.0` after `v0.2.0`
publishes successfully. If the workflow cannot edit that release, do it manually
before sharing the new links.

## 6. Share

Send users the GitHub Release link and tell them to download only the listed assets,
not GitHub's automatic "Source code" zip/tar.gz downloads.
