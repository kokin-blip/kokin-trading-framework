# Install kokincrypto

Download only the installer assets from the GitHub Release. Do not use GitHub's
automatic "Source code" downloads; those are source snapshots, not the app.

## macOS Apple Silicon

Use `kokincrypto-0.2.2-mac-arm64.dmg`.

1. Open the DMG.
2. Drag `kokincrypto.app` to Applications.
3. In Applications, right-click `kokincrypto` and choose Open.
4. Click Open again on the macOS warning.

If macOS still says the app is damaged, run this once:

```bash
xattr -dr com.apple.quarantine /Applications/kokincrypto.app
```

The zip file is only a fallback if the DMG download does not work.

## Windows x64

Use `kokincrypto-0.2.2-win-x64-setup.exe`.

1. Run the installer.
2. If SmartScreen appears, click More info.
3. Click Run anyway only if you trust this family test build.

The portable zip is only a fallback if the installer download does not work.
Unzip it first, then open `kokincrypto.exe`.

## Verify downloads

The release includes `SHA256SUMS.txt`. A matching checksum means your downloaded
file is byte-for-byte the same asset that was published by the release workflow.

## Safety

kokincrypto is local-only and paper-first. LIVE trading is disabled. Use read-only
Coinbase keys only, and never enter a seed phrase or private wallet key.
