# Kokin Trading Framework

Shared TypeScript framework for crypto/market apps, with **kokincrypto** (a.k.a.
kokintrader) as the current desktop app: a long-term, **Coinbase-centric portfolio,
allocation, tax, and paper-trading tool** — USD-denominated, free-data-only,
paper-first. Future apps can reuse the same core for other markets; the retired
Solana/pump.fun memecoin app is preserved on the **`kokinmemecoin`** branch.

The edge here is **defensive and informational**: preserve capital, size sanely,
understand cost basis and risk, and test strategies before trusting them. See
[`CLAUDE.md`](./CLAUDE.md) for the architecture and hard rules, and
[`BUILD_PLAN.md`](./BUILD_PLAN.md) for the roadmap (the living log is the Obsidian
vault, `kokintrader/04 - Build Progress & Next Phase`).

## Status

**v1 core + feature build-out shipped** — the passive loop (track → allocate → tax)
plus performance history, markets/charts, long-term signals, a cost-aware paper wallet
and strategy scoreboard, alerts, and the Iznob advisor. Automated **LIVE trading is
hard-disabled**; only paper execution exists. See `BUILD_PLAN.md` for what's next.

## Develop

```bash
pnpm install
pnpm test        # vitest
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint
pnpm verify      # typecheck + lint + Node-native tests + Electron app build
```

Copy `.env.example` to `.env` and set the relevant `KOKINCRYPTO_*` overrides
when needed.

## Package for family installs

Manual distribution is the intended path for now: no Apple Developer account,
no signing, no notarization, and no Windows code-signing certificate.

Build the macOS DMG locally:

```bash
pnpm app:dist
```

The artifact lands in `dist/` as `kokincrypto-<version>-mac-arm64.dmg`. The DMG includes
the app, an Applications shortcut, and `READ FIRST - Getting Started.md` so recipients
have the safety/install guide in the same download.

Windows builds should be produced on a Windows runner so native modules are rebuilt
for Windows instead of cross-built from macOS:

```bash
pnpm app:dist:win
```

The manual GitHub Actions workflow `.github/workflows/release-build.yml` runs the
macOS and Windows packaging jobs, attaches the real installer assets to a GitHub
Release, publishes `SHA256SUMS.txt` + `INSTALL.md`, and fresh-downloads the release
assets to verify them before the release is considered done.

## Architecture in one line

Everything an app shows is a typed object in `src/core`; app shells are thin
renderers of those same structures. `core` never imports from app UI code,
Electron, or React.
