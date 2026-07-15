# Getting started with kokincrypto

kokincrypto is a **local, private** crypto portfolio, allocation, tax and
paper-trading tool for macOS. It runs entirely on your own machine — there is no
account, no cloud, no server, and nothing you enter ever leaves your computer.

> **It is a tracker and a simulator. It never places real trades or moves your money.**
> Automated trading is *paper only* (a risk-free simulation); real "LIVE" execution is
> hard-disabled in the code. Nothing here is financial advice.

---

## 1. Install it (the app is not code-signed)

Because this is a personal, un-notarized build, macOS Gatekeeper will warn the first
time you open it. This is expected — do this once:

1. Open the `.dmg`. You should see **kokincrypto**, an **Applications** shortcut, and
   **READ FIRST - Getting Started.md**.
2. Drag **kokincrypto** onto **Applications**.
3. In Applications, **right-click** `kokincrypto` → **Open** → **Open** again on the
   prompt. (A normal double-click will be blocked the first time; right-click → Open
   tells macOS you trust it.)
4. If it still won't open, run this once in Terminal:
   `xattr -dr com.apple.quarantine /Applications/kokincrypto.app`

After the first launch it opens normally.

## 2. First run — no account needed

On first launch the dashboard is empty. You can use the whole app with **zero keys**:

- **Add a holding manually** — click *Add your first holding*, pick a coin, enter the
  quantity + what you paid. That's enough for portfolio value, allocation, drift, tax
  lots, and the paper strategies.
- Everything is stored **locally** in `~/Library/Application Support/kokincrypto/`
  (a small SQLite file). Delete that folder to reset the app completely.

## 3. Connect Coinbase — optional, and READ-ONLY (important)

If you want your real balances imported automatically, you can add a Coinbase API key.
**Create it as read-only** so the app can *never* trade or move your funds:

1. In Coinbase, create an API key with **View / read-only** permission **only**.
   - ✅ enable: view accounts / balances.
   - ❌ do **NOT** enable: trade, transfer, send, or withdraw.
2. In kokincrypto: **Settings → Connect Coinbase**, paste the key + secret.
3. The key is stored **encrypted in your macOS Keychain** and **never leaves this
   machine**. The app has no server to send it to.

You can disconnect at any time (Settings), which removes the key from your Keychain.

### Upgrading from the 0.2.1 prerelease

The next prerelease uses a new `kokincrypto` Keychain service to avoid the repeated
permission dialogs caused by the old ad-hoc build. Reconnect Coinbase and Gemini once in
Settings. After both connections work, you may open **Keychain Access**, search for
`kokintrader`, and delete those unused legacy entries; the app will not read or remove them
automatically.

## 4. Track an on-chain wallet — optional, PUBLIC address only

You can watch a wallet by its **public address** (BTC / ETH / SOL):

- Paste only the **public address** (the one you'd share to receive funds).
- 🚫 **Never** enter a private key or seed / recovery phrase — anywhere, in any app.
  kokincrypto will **never** ask for one. Anyone or anything that asks for your seed
  phrase is trying to steal your funds.

## 5. The AI advisor (Iznob) — optional

The in-app advisor works with scripted help out of the box. If you add your own Google
**Gemini** API key (Settings), it can also answer free-form questions — this sends your
*question plus current market data* to Google's API using **your** key. It never sends
your API keys or private information. Skip it if you'd rather keep everything offline.

---

## Your privacy & safety, in short

- **Local-only.** Portfolio, cost basis, and settings live in a SQLite file on your Mac.
  No sign-up, no cloud sync, no analytics, no telemetry.
- **Keys stay on your machine.** Any API key you add is kept in the macOS Keychain and
  is only ever sent to the service it belongs to (Coinbase / Google), never to us — there
  is no "us" server.
- **Read-only by design.** Use read-only Coinbase keys and public wallet addresses only.
  The app cannot place trades or withdraw; automated trading is paper (simulated) and
  LIVE is disabled.
- **This app ships with no keys or data.** The copy you received contains none of anyone
  else's balances, keys, or history — you start from a clean, empty database.

Questions or trouble? Ask the person who shared this build with you.
