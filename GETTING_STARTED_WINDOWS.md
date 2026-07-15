# Getting started with kokincrypto on Windows

kokincrypto is a **local, private** crypto portfolio, allocation, tax and
paper-trading tool. It runs on your own computer: there is no account, no cloud,
no server, and nothing you enter is sent to a kokincrypto service.

> **It is a tracker and simulator. It never places real trades or moves your money.**
> Automated trading is paper only, and LIVE execution is hard-disabled in the code.
> Nothing here is financial advice.

## 1. Install it

This is a personal unsigned family build, so Windows may show a SmartScreen warning.
That is expected for this manual distribution path.

1. Download `kokincrypto-0.2.2-win-x64-setup.exe`.
2. If Windows shows "Windows protected your PC", click **More info**.
3. Click **Run anyway**.
4. Follow the installer prompts.

If you received `kokincrypto-0.2.2-win-x64-portable.zip` instead, unzip it and open
`kokincrypto.exe` from the extracted folder.

## 2. First run

You can use the app with zero keys:

- Add holdings manually to track value, allocation, tax lots and paper strategies.
- Your local app data is stored under `%APPDATA%\kokincrypto`.
- Use **Settings -> Back up data** before replacing your computer or resetting Windows.
- Use **Settings -> Restore backup** to restore a previous kokincrypto SQLite backup.

## 3. Connect Coinbase — optional and read-only

If you connect Coinbase, create the API key with **View / read-only** permission only.

- Enable: view accounts / balances.
- Do not enable: trade, transfer, send or withdraw.

The app cannot place live trades, but read-only keys are still the right safety habit.

## 4. Track an on-chain wallet — optional

Only paste public BTC / ETH / SOL wallet addresses. Never enter a private key, seed
phrase, or recovery phrase. kokincrypto will never ask for one.

## 5. Safety summary

- Local-only portfolio data.
- No telemetry or kokincrypto server.
- Paper trading only.
- No real order placement.
- Backups are your responsibility, through **Settings -> Back up data**.

Questions or trouble? Ask the person who shared this build with you.
