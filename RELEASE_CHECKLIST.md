# kokincrypto family release checklist

Manual distribution is the supported path for family builds. The app is unsigned by
design, so recipients use the right-click -> Open flow in `GETTING_STARTED.md`.

## 1. Verify the repo

```bash
pnpm verify
```

## 2. Build the DMG

```bash
pnpm app:dist
```

Expected artifacts:

- `dist/kokincrypto-0.1.0-arm64.dmg`
- `dist/kokincrypto-0.1.0-arm64-mac.zip`

## 3. Mount-check the DMG

```bash
hdiutil attach -nobrowse -noautoopen dist/kokincrypto-0.1.0-arm64.dmg
ls "/Volumes/kokincrypto 0.1.0-arm64"
hdiutil detach "/Volumes/kokincrypto 0.1.0-arm64"
```

The mounted volume must contain:

- `kokincrypto.app`
- `Applications`
- `READ FIRST - Getting Started.md`

## 4. Optional secret check

The app should never ship `.env`, SQLite data, or key values. Before sharing a build,
you can grep for any known local key value against `out/`, `dist/mac-arm64/`, and the
mounted DMG. A clean result is no matches.

## 5. Share

Send the `.dmg`. The guide is inside the DMG, so recipients get install and safety
instructions with the app.
