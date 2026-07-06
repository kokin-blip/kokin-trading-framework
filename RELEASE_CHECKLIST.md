# kokincrypto family release checklist

Manual distribution is the supported path for family builds. The app is unsigned by
design: macOS recipients use the right-click -> Open flow in `GETTING_STARTED.md`,
and Windows recipients use the SmartScreen "More info" -> "Run anyway" flow in
`GETTING_STARTED_WINDOWS.md`.

## 1. Verify the repo

```bash
pnpm verify
```

## 2. Build the macOS DMG

```bash
pnpm app:dist
```

Expected artifacts:

- `dist/kokincrypto-0.1.0-arm64.dmg`
- `dist/kokincrypto-0.1.0-arm64-mac.zip`

## 3. Mount-check the macOS DMG

```bash
hdiutil attach -nobrowse -noautoopen dist/kokincrypto-0.1.0-arm64.dmg
ls "/Volumes/kokincrypto 0.1.0-arm64"
hdiutil detach "/Volumes/kokincrypto 0.1.0-arm64"
```

The mounted volume must contain:

- `kokincrypto.app`
- `Applications`
- `READ FIRST - Getting Started.md`

## 4. Build Windows artifacts

Use the manual GitHub Actions workflow, **Release build**, so Windows native modules
are rebuilt on Windows. The Windows job runs:

```bash
pnpm verify
pnpm app:dist:win
```

Expected Windows artifacts:

- `dist/kokincrypto-0.1.0-win-x64.exe`
- `dist/kokincrypto-0.1.0-win-x64.zip`

The installed/extracted app must include `READ FIRST - Getting Started (Windows).md`.

## 5. Optional secret check

The app should never ship `.env`, SQLite data, or key values. Before sharing a build,
you can grep for any known local key value against `out/`, `dist/mac-arm64/`, and the
mounted DMG. For Windows artifacts, inspect the uploaded installer/zip from the GitHub
Actions run. A clean result is no matches.

## 6. Share

Send the `.dmg` to Mac users and the `.exe` installer or `.zip` fallback to Windows
users. Each platform has its guide bundled with the app.
