import { useState, useEffect, type CSSProperties, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { COLORWAYS, applyTheme, saveTheme, loadTheme, swatchGradient } from '../theme';
import type {
  UserSettings,
  CoinbaseAuthDiagnostics,
  CoinbaseConnectResult,
  CoinbaseImportDiscrepancyView,
  CoinbaseStatus,
  TrackedWallet,
  WalletChain,
  AdvisorStatus,
  TiltConfig,
  TiltPreset,
  AppInfoView,
  WalletProfileView,
} from '../../../ipc-types';
import { InfoHint } from './InfoHint';
import {
  listVoices,
  getVoicePrefs,
  setVoicePrefs,
  speechSupported,
  ensureDefaultVoice,
  getEngine,
  setEngine,
  getAiVoice,
  setAiVoice,
  getGuideStyle,
  setGuideStyle,
  AI_VOICES,
  type VoicePrefs,
  type VoiceEngine,
  type GuideStyle,
} from '../voice';

/** A small curated set (Daniel first); we show whichever exist on this Mac. */
const PREFERRED_VOICES = ['Daniel', 'Samantha', 'Karen', 'Moira', 'Tessa', 'Arthur', 'Rishi'];
type IznobLanguage = 'en' | 'es';
type SocialStatus = {
  geminiConnected: boolean;
  primaryConnected: boolean;
  primarySource: 'coingecko' | null;
};

function getIznobLanguage(): IznobLanguage {
  return localStorage.getItem('iznob_language') === 'es' ? 'es' : 'en';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const WALLET_CHAINS: { id: WalletChain; label: string }[] = [
  { id: 'bitcoin', label: 'Bitcoin' },
  { id: 'ethereum', label: 'Ethereum' },
  { id: 'solana', label: 'Solana' },
];

const SETUP_KEY = 'family_setup_checklist_v1';
const SETUP_ITEMS = [
  { id: 'holding', label: 'Add at least one holding manually or by read-only Coinbase sync.' },
  { id: 'coinbase', label: 'Use only a read-only Coinbase key if you connect Coinbase.' },
  { id: 'wallet', label: 'Paste public wallet addresses only; never enter a seed phrase.' },
  { id: 'backup', label: 'Make a local backup before tax season or before moving Macs.' },
] as const;
type SetupId = (typeof SETUP_ITEMS)[number]['id'];

function loadSetup(): Record<SetupId, boolean> {
  try {
    const raw = localStorage.getItem(SETUP_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Record<SetupId, boolean>>) : {};
    return Object.fromEntries(SETUP_ITEMS.map((i) => [i.id, !!parsed[i.id]])) as Record<
      SetupId,
      boolean
    >;
  } catch {
    return Object.fromEntries(SETUP_ITEMS.map((i) => [i.id, false])) as Record<SetupId, boolean>;
  }
}

/** Lightweight chain guess from an address shape (prefills the selector). */
function guessChain(address: string): WalletChain | null {
  const a = address.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return 'ethereum';
  if (/^bc1[a-z0-9]{20,}$/i.test(a) || /^[13][a-km-zA-HJ-NP-Z1-9]{24,34}$/.test(a))
    return 'bitcoin';
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return 'solana';
  return null;
}

const COST_BASIS_LABELS: Record<UserSettings['costBasisMethod'], string> = {
  fifo: 'FIFO — first in, first out',
  lifo: 'LIFO — last in, first out',
  hifo: 'HIFO — highest cost first (minimizes gains)',
  average: 'Average cost',
};

const labelStyle: CSSProperties = {
  fontSize: '0.8125rem',
  fontWeight: 600,
  color: 'var(--text)',
};
const hintStyle: CSSProperties = {
  fontSize: '0.75rem',
  color: 'var(--text-muted)',
  marginTop: '0.15rem',
};
const sectionTitle: CSSProperties = {
  fontSize: '0.75rem',
  fontWeight: 600,
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  margin: '1.75rem 0 0.85rem',
};
const controlStyle: CSSProperties = {
  background: 'var(--surface-2)',
  border: '1px solid var(--border)',
  borderRadius: '0.5rem',
  color: 'var(--text)',
  padding: '0.4rem 0.6rem',
  fontSize: '0.8125rem',
  fontFamily: 'inherit',
};

function Row({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.75rem 0',
        borderBottom: '1px solid var(--border)',
      }}
    >
      {children}
    </div>
  );
}

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      style={{
        width: 42,
        height: 24,
        borderRadius: 9999,
        border: '1px solid var(--border)',
        background: on ? 'var(--accent)' : 'var(--surface-2)',
        position: 'relative',
        cursor: 'pointer',
        transition: 'background 200ms var(--ease-spring)',
        flexShrink: 0,
      }}
    >
      <motion.span
        animate={{ x: on ? 19 : 2 }}
        transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
        style={{
          position: 'absolute',
          top: 2,
          left: 0,
          width: 18,
          height: 18,
          borderRadius: '50%',
          background: on ? '#04130d' : 'var(--text-muted)',
        }}
      />
    </button>
  );
}

export function SettingsPanel({
  onActiveWalletChange,
}: {
  onActiveWalletChange: (walletId: string) => void;
}) {
  const [theme, setTheme] = useState(loadTheme);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfoView | null>(null);
  const [setup, setSetup] = useState<Record<SetupId, boolean>>(() => loadSetup());
  const [dataBusy, setDataBusy] = useState(false);
  const [dataMsg, setDataMsg] = useState<string | null>(null);

  // Coinbase connection state
  const [cb, setCb] = useState<CoinbaseStatus | null>(null);
  const [activeWallet, setActiveWallet] = useState<WalletProfileView | null>(null);
  const [walletName, setWalletName] = useState('');
  const [walletNameBusy, setWalletNameBusy] = useState(false);
  const [walletNameMsg, setWalletNameMsg] = useState<string | null>(null);
  const [addingCoinbaseWallet, setAddingCoinbaseWallet] = useState(false);
  const [newCoinbaseWalletName, setNewCoinbaseWalletName] = useState('');
  const [newCoinbaseWalletBusy, setNewCoinbaseWalletBusy] = useState(false);
  const [newCoinbaseWalletError, setNewCoinbaseWalletError] = useState<string | null>(null);
  const [cbJson, setCbJson] = useState('');
  const [cbKey, setCbKey] = useState('');
  const [cbSecret, setCbSecret] = useState('');
  const [cbMsg, setCbMsg] = useState<string | null>(null);
  const [cbDiagnostics, setCbDiagnostics] = useState<CoinbaseAuthDiagnostics | null>(null);
  const [cbBusy, setCbBusy] = useState(false);
  const [cbDiscrepancies, setCbDiscrepancies] = useState<CoinbaseImportDiscrepancyView[]>([]);

  // On-chain wallets
  const [wallets, setWallets] = useState<TrackedWallet[]>([]);
  const [wAddr, setWAddr] = useState('');
  const [wChain, setWChain] = useState<WalletChain>('ethereum');
  const [wMsg, setWMsg] = useState<string | null>(null);
  const [wBusy, setWBusy] = useState(false);

  // Strategy (signal auto-trade tilt config)
  const [strat, setStrat] = useState<TiltConfig | null>(null);

  // Advisor
  const [adv, setAdv] = useState<AdvisorStatus | null>(null);
  const [advKey, setAdvKey] = useState('');
  const [advBusy, setAdvBusy] = useState(false);
  const [advMsg, setAdvMsg] = useState<string | null>(null);
  const [social, setSocial] = useState<SocialStatus | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [vPrefs, setVPrefs] = useState<VoicePrefs>(() => getVoicePrefs());
  const [engine, setEngineState] = useState<VoiceEngine>(() => getEngine());
  const [aiVoice, setAiVoiceState] = useState(() => getAiVoice());
  const [iznobName, setIznobName] = useState(() => localStorage.getItem('iznob_user_name') ?? '');
  const [iznobLanguage, setIznobLanguage] = useState<IznobLanguage>(() => getIznobLanguage());
  const [iznobMode, setIznobMode] = useState(() =>
    localStorage.getItem('iznob_mode') === 'chat' ? 'chat' : 'buddy',
  );
  const [guideStyle, setGuideStyleState] = useState<GuideStyle>(() => getGuideStyle());

  function saveIznobName(v: string) {
    setIznobName(v);
    localStorage.setItem('iznob_user_name', v);
    window.dispatchEvent(new Event('iznob:prefs'));
  }
  function saveIznobLanguage(v: IznobLanguage) {
    setIznobLanguage(v);
    localStorage.setItem('iznob_language', v);
    window.dispatchEvent(new Event('iznob:prefs'));
  }
  function saveIznobMode(v: string) {
    setIznobMode(v);
    localStorage.setItem('iznob_mode', v);
    window.dispatchEvent(new Event('iznob:prefs'));
  }
  function saveGuideStyle(v: GuideStyle) {
    setGuideStyleState(v);
    setGuideStyle(v);
    window.dispatchEvent(new Event('iznob:prefs'));
  }

  function updVoice(p: Partial<VoicePrefs>) {
    setVoicePrefs(p);
    setVPrefs(getVoicePrefs());
  }

  useEffect(() => {
    void window.kokincrypto.getAppInfo().then(setAppInfo);
    void window.kokincrypto.getSettings().then(setSettings);
    void window.kokincrypto.getCoinbaseStatus().then(setCb);
    void window.kokincrypto.getCoinbaseImportDiscrepancies().then(setCbDiscrepancies);
    void window.kokincrypto.getActiveWalletProfile().then((wallet) => {
      setActiveWallet(wallet);
      setWalletName(wallet?.name ?? '');
    });
    void window.kokincrypto.listWallets().then(setWallets);
    void window.kokincrypto.getStrategyConfig().then(setStrat);
    void window.kokincrypto.getAdvisorStatus().then(setAdv);
    void window.kokincrypto.getSocialStatus().then(setSocial);
    void listVoices().then((all) => {
      ensureDefaultVoice(all);
      setVPrefs(getVoicePrefs());
      const picked = PREFERRED_VOICES.map((n) => all.find((v) => v.name === n)).filter(
        (v): v is SpeechSynthesisVoice => !!v,
      );
      setVoices((picked.length ? picked : all).slice(0, 4));
    });
  }, []);

  function toggleSetup(id: SetupId) {
    const next = { ...setup, [id]: !setup[id] };
    setSetup(next);
    localStorage.setItem(SETUP_KEY, JSON.stringify(next));
  }

  async function backupData() {
    setDataBusy(true);
    setDataMsg(null);
    const r = await window.kokincrypto.backupData();
    setDataMsg(r.ok ? `Backup saved: ${r.path}` : (r.error ?? 'Backup cancelled.'));
    setDataBusy(false);
  }

  async function restoreData() {
    setDataBusy(true);
    setDataMsg(null);
    const r = await window.kokincrypto.restoreData();
    if (r.ok) {
      setDataMsg(
        'Backup restored. Keychain API keys are not included; reconnect Coinbase/Gemini if needed.',
      );
      void window.kokincrypto.getSettings().then(setSettings);
      void window.kokincrypto.getCoinbaseStatus().then(setCb);
      void window.kokincrypto.listWallets().then(setWallets);
      void window.kokincrypto.getAppInfo().then(setAppInfo);
    } else {
      setDataMsg(r.error ?? 'Restore cancelled.');
    }
    setDataBusy(false);
  }

  async function revealDataFolder() {
    const r = await window.kokincrypto.revealDataFolder();
    setDataMsg(
      r.ok ? `Opened local data: ${r.path}` : (r.error ?? 'Could not open the data folder.'),
    );
  }

  async function openSupportUrl(url: string) {
    const r = await window.kokincrypto.openExternalUrl(url);
    setDataMsg(r.ok ? `Opened: ${r.path}` : (r.error ?? 'Could not open that link.'));
  }

  async function copyDiagnostics() {
    if (!appInfo) return;
    const text = [
      `kokincrypto ${appInfo.version}`,
      `revision: ${appInfo.revision}`,
      `builtAt: ${appInfo.builtAt}`,
      `product: ${appInfo.productName}`,
      `buildChannel: ${appInfo.buildChannel}`,
      `experimental: ${appInfo.experimental}`,
      `platform: ${appInfo.platform}/${appInfo.arch}`,
      `packaged: ${appInfo.packaged}`,
      `liveTradingEnabled: ${appInfo.liveTradingEnabled}`,
      `databasePath: ${appInfo.databasePath || '(not open)'}`,
      `userDataPath: ${appInfo.userDataPath}`,
      `latestReleaseUrl: ${appInfo.latestReleaseUrl}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setDataMsg('Diagnostics copied. It contains paths and app facts only, no keys.');
    } catch {
      setDataMsg(text);
    }
  }

  async function importPortfolioCsv() {
    setDataBusy(true);
    setDataMsg(null);
    const r = await window.kokincrypto.importPortfolioCsv();
    if (r.ok) {
      setDataMsg(
        `Imported ${r.importedLots} lot${r.importedLots === 1 ? '' : 's'} and ${r.importedDisposals} disposal${r.importedDisposals === 1 ? '' : 's'}` +
          (r.skipped.length
            ? ` · ${r.skipped.length} skipped row${r.skipped.length === 1 ? '' : 's'}.`
            : '.'),
      );
    } else {
      setDataMsg(r.error ?? 'Import cancelled.');
    }
    setDataBusy(false);
  }

  async function exportTaxPacket() {
    setDataBusy(true);
    setDataMsg(null);
    const r = await window.kokincrypto.exportTaxPacket();
    setDataMsg(r.ok ? `Tax packet exported: ${r.path}` : (r.error ?? 'Export cancelled.'));
    setDataBusy(false);
  }

  function toggleLaunchAtLogin() {
    if (!appInfo) return;
    void window.kokincrypto.setLaunchAtLogin(!appInfo.launchAtLogin).then(setAppInfo);
  }

  async function connectAdvisor() {
    if (!advKey.trim()) return;
    setAdvBusy(true);
    setAdvMsg(null);
    try {
      const s = await window.kokincrypto.connectAdvisor(advKey);
      setAdv(s);
      setSocial((current) => (current ? { ...current, geminiConnected: s.aiConnected } : current));
      if (s.aiConnected) setAdvKey('');
      setAdvMsg(
        s.aiConnected
          ? 'AI connected — ask the advisor anything to test the key.'
          : 'Could not save the key.',
      );
    } catch (error) {
      setAdvMsg(`Could not save the Gemini key: ${errorMessage(error)}`);
    } finally {
      setAdvBusy(false);
    }
  }
  async function disconnectAdvisor() {
    setAdvBusy(true);
    setAdvMsg(null);
    try {
      const status = await window.kokincrypto.disconnectAdvisor();
      setAdv(status);
      setSocial((current) =>
        current ? { ...current, geminiConnected: status.aiConnected } : current,
      );
      setAdvMsg('Disconnected — the advisor still works with scripted help.');
    } catch (error) {
      setAdvMsg(`Could not disconnect Gemini: ${errorMessage(error)}`);
    } finally {
      setAdvBusy(false);
    }
  }

  function onWalletAddrChange(v: string) {
    setWAddr(v);
    const g = guessChain(v);
    if (g) setWChain(g);
  }
  async function addWallet() {
    if (!wAddr.trim()) return;
    setWBusy(true);
    setWMsg(null);
    const list = await window.kokincrypto.addWallet({ chain: wChain, address: wAddr.trim() });
    setWallets(list);
    setWAddr('');
    setWBusy(false);
  }
  async function removeWallet(id: string) {
    setWallets(await window.kokincrypto.removeWallet(id));
  }
  async function syncWallets() {
    setWBusy(true);
    setWMsg('Syncing…');
    const r = await window.kokincrypto.syncWallets();
    setWMsg(
      `Imported ${r.imported} holding${r.imported === 1 ? '' : 's'}` +
        (r.errors.length
          ? ` · ${r.errors.length} error${r.errors.length === 1 ? '' : 's'}: ${r.errors.join('; ')}`
          : ' from your wallets.'),
    );
    setWBusy(false);
  }

  function update(patch: Partial<UserSettings>) {
    void window.kokincrypto.setSettings(patch).then(setSettings);
  }

  function updateCostProfile(patch: Partial<UserSettings['venueCostProfile']>) {
    if (!settings) return;
    update({ venueCostProfile: { ...settings.venueCostProfile, ...patch } });
  }

  function updateStrategy(patch: Partial<TiltConfig> & { preset?: TiltPreset }) {
    void window.kokincrypto.setStrategyConfig(patch).then(setStrat);
  }

  async function saveWalletNickname() {
    const name = walletName.trim();
    if (!activeWallet || !name || name === activeWallet.name) return;
    setWalletNameBusy(true);
    setWalletNameMsg(null);
    try {
      const updated = await window.kokincrypto.updateWalletProfile({ id: activeWallet.id, name });
      if (!updated) {
        setWalletNameMsg('Could not rename this wallet.');
        return;
      }
      setActiveWallet(updated);
      setWalletName(updated.name);
      setWalletNameMsg('Wallet nickname saved.');
      window.dispatchEvent(new Event('kokincrypto:wallet-profiles-changed'));
    } catch (error) {
      setWalletNameMsg(`Could not rename this wallet: ${errorMessage(error)}`);
    } finally {
      setWalletNameBusy(false);
    }
  }

  async function createAnotherCoinbaseWallet() {
    const name = newCoinbaseWalletName.trim();
    if (!name) return;
    setNewCoinbaseWalletBusy(true);
    setNewCoinbaseWalletError(null);
    try {
      if (cb?.connected) {
        const registration = await window.kokincrypto.syncCoinbase();
        if (registration.errorCode && registration.errorCode !== 'sync') {
          setNewCoinbaseWalletError(
            `Kokin could not verify the current wallet before adding another: ${registration.error}`,
          );
          return;
        }
      }
      const created = await window.kokincrypto.createWalletProfile({ name });
      const switched = await window.kokincrypto.switchWalletProfile(created.id);
      if (!switched) {
        setNewCoinbaseWalletError('The wallet was created, but Kokin could not switch to it.');
        return;
      }
      window.dispatchEvent(new Event('kokincrypto:wallet-profiles-changed'));
      onActiveWalletChange(switched.id);
    } catch (error) {
      setNewCoinbaseWalletError(`Could not add the wallet: ${errorMessage(error)}`);
    } finally {
      setNewCoinbaseWalletBusy(false);
    }
  }

  function showCoinbaseConnectResult(result: CoinbaseConnectResult) {
    setCb(result.status);
    setCbDiagnostics(result.diagnostics);
    if (result.status.connected) {
      setCbJson('');
      setCbKey('');
      setCbSecret('');
    }
    setCbMsg(
      result.error
        ? result.status.connected
          ? `Connected, but the initial sync failed: ${result.error}`
          : `Connection failed: ${result.error}`
        : `Connected and imported ${result.imported} holding${result.imported === 1 ? '' : 's'} from Coinbase.`,
    );
    void window.kokincrypto.getCoinbaseImportDiscrepancies().then(setCbDiscrepancies);
  }

  async function runCoinbaseConnect(connect: () => Promise<CoinbaseConnectResult | null>) {
    setCbBusy(true);
    setCbMsg('Validating and syncing…');
    try {
      const result = await connect();
      if (!result) {
        setCbMsg(null);
        return;
      }
      showCoinbaseConnectResult(result);
    } catch (error) {
      setCbMsg(`Connection failed: ${errorMessage(error)}`);
    } finally {
      setCbBusy(false);
    }
  }

  async function connectCb() {
    if (!cbKey.trim() || !cbSecret.trim()) return;
    await runCoinbaseConnect(() =>
      window.kokincrypto.connectCoinbase({ key: cbKey, secret: cbSecret }),
    );
  }

  async function connectCbFromJson() {
    if (!cbJson.trim()) return;
    await runCoinbaseConnect(() => window.kokincrypto.connectCoinbaseFromJson(cbJson));
  }

  async function connectCbFromKeyFile() {
    await runCoinbaseConnect(() => window.kokincrypto.connectCoinbaseFromKeyFile());
  }

  async function syncCb() {
    setCbBusy(true);
    setCbMsg('Syncing…');
    try {
      const r = await window.kokincrypto.syncCoinbase();
      setCbDiagnostics(r.diagnostics);
      setCb(await window.kokincrypto.getCoinbaseStatus());
      setCbMsg(
        r.error
          ? `Sync failed: ${r.error}. Reimport the downloaded Coinbase key JSON if the key needs attention.`
          : `Imported ${r.imported} holding${r.imported === 1 ? '' : 's'} from Coinbase — see the Portfolio tab.`,
      );
      setCbDiscrepancies(await window.kokincrypto.getCoinbaseImportDiscrepancies());
    } catch (error) {
      setCbMsg(`Sync failed: ${errorMessage(error)}`);
    } finally {
      setCbBusy(false);
    }
  }

  async function resolveCbImport(
    jobId: string,
    action: 'accept_adjustment' | 'cancel',
  ) {
    setCbBusy(true);
    try {
      const result = await window.kokincrypto.resolveCoinbaseImport({ jobId, action });
      setCbMsg(
        result.ok
          ? action === 'accept_adjustment'
            ? 'Staged Coinbase reconciliation accepted and portfolio updated.'
            : 'Staged Coinbase import cancelled; existing portfolio was unchanged.'
          : (result.error ?? 'Could not resolve the staged Coinbase import.'),
      );
      setCbDiscrepancies(await window.kokincrypto.getCoinbaseImportDiscrepancies());
    } finally {
      setCbBusy(false);
    }
  }

  async function copyCoinbaseDiagnostics() {
    if (!cbDiagnostics) return;
    const text = JSON.stringify(cbDiagnostics, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCbMsg('Safe Coinbase diagnostics copied. Credentials and JWTs are not included.');
    } catch {
      setCbMsg(text);
    }
  }

  async function disconnectCb() {
    setCbBusy(true);
    setCbMsg(null);
    try {
      const r = await window.kokincrypto.disconnectCoinbase();
      setCb(r.status);
      setCbDiscrepancies([]);
      setCbMsg('Disconnected — Coinbase-synced holdings removed (manual lots kept).');
    } catch (error) {
      setCbMsg(`Could not disconnect Coinbase: ${errorMessage(error)}`);
    } finally {
      setCbBusy(false);
    }
  }

  function pickTheme(id: string) {
    setTheme(id);
    applyTheme(id);
    saveTheme(id);
  }

  return (
    <div style={{ maxWidth: 720, margin: '0 auto' }}>
      <h1
        style={{
          fontSize: '1.25rem',
          fontWeight: 700,
          color: 'var(--text)',
          margin: '0 0 0.25rem',
        }}
      >
        Settings
      </h1>
      <p style={{ ...hintStyle, marginTop: 0 }}>
        Accounting and data preferences for your portfolio. Saved automatically.
      </p>

      {/* ── Release / support ── */}
      <h2 style={sectionTitle}>Release &amp; support</h2>
      <div
        className="glass-card"
        style={{ padding: '1rem 1.1rem', display: 'grid', gap: '0.75rem' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={labelStyle}>kokincrypto {appInfo?.version ?? ''}</div>
            <div style={hintStyle}>
              {appInfo
                ? `${appInfo.platform}/${appInfo.arch}${appInfo.packaged ? ' packaged' : ' dev'} / ${appInfo.buildChannel}`
                : 'Loading app facts...'}
            </div>
            {appInfo && (
              <div style={hintStyle}>
                Revision {appInfo.revision} · built {appInfo.builtAt}
              </div>
            )}
          </div>
          <span
            style={{
              alignSelf: 'flex-start',
              border: '1px solid rgba(45,212,191,0.45)',
              color: '#2dd4bf',
              borderRadius: 999,
              padding: '0.22rem 0.55rem',
              fontSize: '0.65rem',
              fontWeight: 750,
            }}
          >
            PAPER ONLY
          </span>
        </div>
        <div style={{ ...hintStyle, wordBreak: 'break-all' }}>
          Database: {appInfo?.databasePath || 'Loading…'}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            className="btn-primary"
            disabled={!appInfo}
            onClick={() => {
              if (appInfo) void openSupportUrl(appInfo.latestReleaseUrl);
            }}
          >
            Open latest release
          </button>
          <button
            disabled={!appInfo}
            onClick={() => {
              if (appInfo) void openSupportUrl(appInfo.installHelpUrl);
            }}
            style={{ ...controlStyle, cursor: appInfo ? 'pointer' : 'default' }}
          >
            Open install help
          </button>
          <button
            disabled={!appInfo}
            onClick={() => void copyDiagnostics()}
            style={{ ...controlStyle, cursor: appInfo ? 'pointer' : 'default' }}
          >
            Copy diagnostics
          </button>
          <button
            disabled={dataBusy}
            onClick={() => void revealDataFolder()}
            style={{ ...controlStyle, cursor: dataBusy ? 'default' : 'pointer' }}
          >
            Show data folder
          </button>
        </div>
      </div>

      {/* ── Family setup / safety / data ── */}
      <h2 style={sectionTitle}>Family setup</h2>
      <div
        className="glass-card"
        style={{ padding: '1rem 1.1rem', display: 'grid', gap: '0.85rem' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={labelStyle}>kokincrypto {appInfo?.version ?? ''}</div>
            <div style={hintStyle}>
              Local portfolio tracker and paper simulator. LIVE trading is disabled.
            </div>
          </div>
          <span
            style={{
              alignSelf: 'flex-start',
              border: '1px solid rgba(45,212,191,0.45)',
              color: '#2dd4bf',
              borderRadius: 999,
              padding: '0.22rem 0.55rem',
              fontSize: '0.65rem',
              fontWeight: 750,
            }}
          >
            PAPER ONLY
          </span>
        </div>

        <div style={{ display: 'grid', gap: '0.45rem' }}>
          {SETUP_ITEMS.map((item) => (
            <label
              key={item.id}
              style={{
                display: 'flex',
                gap: '0.55rem',
                alignItems: 'flex-start',
                fontSize: '0.76rem',
                color: 'var(--text-muted)',
              }}
            >
              <input
                type="checkbox"
                checked={setup[item.id]}
                onChange={() => toggleSetup(item.id)}
                style={{ marginTop: 2 }}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gap: '0.35rem',
            borderTop: '1px solid var(--border)',
            paddingTop: '0.75rem',
          }}
        >
          <div style={labelStyle}>Local data</div>
          <div style={{ ...hintStyle, wordBreak: 'break-all' }}>
            Database: {appInfo?.databasePath || 'Loading…'}
          </div>
          <div style={hintStyle}>
            Backups include holdings, lots, disposals, alerts, settings, and paper activity. API
            keys stay in the macOS Keychain and are not backed up.
          </div>
          {appInfo && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <div style={hintStyle}>
                Notifications and paper monitoring run only while kokincrypto is open. Launch at
                login can keep it available after restart.
              </div>
              <Toggle on={appInfo.launchAtLogin} onClick={toggleLaunchAtLogin} />
            </div>
          )}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
            <button className="btn-primary" disabled={dataBusy} onClick={() => void backupData()}>
              Back up data
            </button>
            <button
              disabled={dataBusy}
              onClick={() => void restoreData()}
              style={{ ...controlStyle, cursor: dataBusy ? 'default' : 'pointer' }}
            >
              Restore backup
            </button>
            <button
              disabled={dataBusy}
              onClick={() => void revealDataFolder()}
              style={{ ...controlStyle, cursor: dataBusy ? 'default' : 'pointer' }}
            >
              Show data folder
            </button>
            <button
              disabled={dataBusy}
              onClick={() => void importPortfolioCsv()}
              style={{ ...controlStyle, cursor: dataBusy ? 'default' : 'pointer' }}
            >
              Import CSV
            </button>
            <button
              disabled={dataBusy}
              onClick={() => void exportTaxPacket()}
              style={{ ...controlStyle, cursor: dataBusy ? 'default' : 'pointer' }}
            >
              Tax packet
            </button>
          </div>
          {dataMsg && (
            <div style={{ ...hintStyle, color: 'var(--accent)', wordBreak: 'break-word' }}>
              {dataMsg}
            </div>
          )}
        </div>
      </div>

      {/* ── Accounting ── */}
      <h2 style={sectionTitle}>Accounting</h2>
      <Row>
        <div>
          <div style={labelStyle}>Base currency</div>
          <div style={hintStyle}>The currency everything is valued in. USD in v1.</div>
        </div>
        <select
          value={settings?.baseCurrency ?? 'USD'}
          disabled
          style={{ ...controlStyle, opacity: 0.7 }}
        >
          <option value="USD">USD</option>
        </select>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>
            Cost-basis method
            <InfoHint id="costBasisMethod" />
          </div>
          <div style={hintStyle}>
            How sales are matched against lots for realized P&amp;L and tax.
          </div>
        </div>
        <select
          value={settings?.costBasisMethod ?? 'fifo'}
          disabled={!settings}
          onChange={(e) => {
            update({ costBasisMethod: e.target.value as UserSettings['costBasisMethod'] });
          }}
          style={{ ...controlStyle, maxWidth: 260 }}
        >
          {(Object.keys(COST_BASIS_LABELS) as UserSettings['costBasisMethod'][]).map((m) => (
            <option key={m} value={m}>
              {COST_BASIS_LABELS[m]}
            </option>
          ))}
        </select>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>
            Rebalance band
            <InfoHint id="rebalanceBand" />
          </div>
          <div style={hintStyle}>
            Drift (in percentage points) that flags a holding to rebalance.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <input
            type="number"
            min={0.5}
            step={0.5}
            value={settings?.rebalanceBandPct ?? 5}
            disabled={!settings}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > 0) update({ rebalanceBandPct: v });
            }}
            style={{ ...controlStyle, width: 80, textAlign: 'right' }}
          />
          <span style={hintStyle}>pp</span>
        </div>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>
            Cash yield assumption
            <InfoHint id="cashYield" />
          </div>
          <div style={hintStyle}>
            APR the backtests credit to defensive cash — e.g. ~4 if you’d park raised cash in USDC
            rewards. 0 = cash earns nothing.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <input
            type="number"
            min={0}
            max={12}
            step={0.5}
            value={settings?.cashYieldAprPct ?? 0}
            disabled={!settings}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0) update({ cashYieldAprPct: Math.min(12, v) });
            }}
            style={{ ...controlStyle, width: 80, textAlign: 'right' }}
          />
          <span style={hintStyle}>% APR</span>
        </div>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>
            Tax rate assumptions
            <InfoHint id="taxRates" />
          </div>
          <div style={hintStyle}>
            Marginal rates the sale tax preview uses — short-term (held under a year) and long-term.
            Estimates only, not tax advice.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <input
            type="number"
            min={0}
            max={60}
            step={1}
            value={settings?.taxShortTermPct ?? 24}
            disabled={!settings}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0) update({ taxShortTermPct: Math.min(60, v) });
            }}
            style={{ ...controlStyle, width: 64, textAlign: 'right' }}
          />
          <span style={hintStyle}>% short</span>
          <input
            type="number"
            min={0}
            max={60}
            step={1}
            value={settings?.taxLongTermPct ?? 15}
            disabled={!settings}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0) update({ taxLongTermPct: Math.min(60, v) });
            }}
            style={{ ...controlStyle, width: 64, textAlign: 'right' }}
          />
          <span style={hintStyle}>% long</span>
        </div>
      </Row>

      <h2 style={sectionTitle}>Trading cost realism</h2>
      <Row>
        <div>
          <div style={labelStyle}>Fee tier preset</div>
          <div style={hintStyle}>
            Conservative uses a taker-first Coinbase Advanced-style model for paper readiness.
          </div>
        </div>
        <select
          value={settings?.venueCostProfile.preset ?? 'conservative'}
          disabled={!settings}
          onChange={(e) =>
            updateCostProfile({ preset: e.target.value === 'custom' ? 'custom' : 'conservative' })
          }
          style={{ ...controlStyle, maxWidth: 220 }}
        >
          <option value="conservative">Conservative</option>
          <option value="custom">Custom</option>
        </select>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Maker / taker fees</div>
          <div style={hintStyle}>
            Basis points charged per trade; taker is the safer fallback for uncertain fills.
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
          }}
        >
          <input
            type="number"
            min={0}
            max={300}
            step={1}
            value={settings?.venueCostProfile.makerFeeBps ?? 40}
            disabled={!settings || settings.venueCostProfile.preset !== 'custom'}
            onChange={(e) => updateCostProfile({ makerFeeBps: Number(e.target.value) })}
            style={{ ...controlStyle, width: 72, textAlign: 'right' }}
          />
          <span style={hintStyle}>maker bps</span>
          <input
            type="number"
            min={0}
            max={300}
            step={1}
            value={settings?.venueCostProfile.takerFeeBps ?? 60}
            disabled={!settings || settings.venueCostProfile.preset !== 'custom'}
            onChange={(e) => updateCostProfile({ takerFeeBps: Number(e.target.value) })}
            style={{ ...controlStyle, width: 72, textAlign: 'right' }}
          />
          <span style={hintStyle}>taker bps</span>
        </div>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Spread / slippage buffer</div>
          <div style={hintStyle}>
            Extra friction charged to every paper rebalance before readiness can improve.
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
          }}
        >
          <input
            type="number"
            min={0}
            max={500}
            step={1}
            value={settings?.venueCostProfile.spreadBps ?? 10}
            disabled={!settings || settings.venueCostProfile.preset !== 'custom'}
            onChange={(e) => updateCostProfile({ spreadBps: Number(e.target.value) })}
            style={{ ...controlStyle, width: 72, textAlign: 'right' }}
          />
          <span style={hintStyle}>spread bps</span>
          <input
            type="number"
            min={0}
            max={500}
            step={1}
            value={settings?.venueCostProfile.slippageBps ?? 15}
            disabled={!settings || settings.venueCostProfile.preset !== 'custom'}
            onChange={(e) => updateCostProfile({ slippageBps: Number(e.target.value) })}
            style={{ ...controlStyle, width: 72, textAlign: 'right' }}
          />
          <span style={hintStyle}>slippage bps</span>
        </div>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Trade floor / profit buffer</div>
          <div style={hintStyle}>
            Trades must clear the modeled cost and tax drag by this multiple before paper execution.
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
          }}
        >
          <input
            type="number"
            min={1}
            step={1}
            value={settings?.venueCostProfile.minUsefulTradeUsd ?? 25}
            disabled={!settings || settings.venueCostProfile.preset !== 'custom'}
            onChange={(e) => updateCostProfile({ minUsefulTradeUsd: Number(e.target.value) })}
            style={{ ...controlStyle, width: 82, textAlign: 'right' }}
          />
          <span style={hintStyle}>min USD</span>
          <input
            type="number"
            min={1}
            max={10}
            step={0.25}
            value={settings?.venueCostProfile.profitBufferMultiple ?? 2}
            disabled={!settings || settings.venueCostProfile.preset !== 'custom'}
            onChange={(e) => updateCostProfile({ profitBufferMultiple: Number(e.target.value) })}
            style={{ ...controlStyle, width: 72, textAlign: 'right' }}
          />
          <span style={hintStyle}>x cost</span>
        </div>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Fill assumption</div>
          <div style={hintStyle}>
            Maker assumes resting orders; taker assumes immediate execution.
          </div>
        </div>
        <select
          value={settings?.venueCostProfile.preferredLiquidity ?? 'taker'}
          disabled={!settings || settings.venueCostProfile.preset !== 'custom'}
          onChange={(e) =>
            updateCostProfile({
              preferredLiquidity: e.target.value === 'maker' ? 'maker' : 'taker',
            })
          }
          style={{ ...controlStyle, maxWidth: 220 }}
        >
          <option value="taker">Taker first</option>
          <option value="maker">Maker preferred</option>
        </select>
      </Row>

      {/* ── Connect Coinbase ── */}
      <h2 style={sectionTitle}>
        Connect Coinbase
        <InfoHint id="coinbaseKey" />
      </h2>
      {activeWallet && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
            padding: '0.75rem 0',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={labelStyle}>Wallet nickname</div>
          <div style={hintStyle}>
            This is the local name shown in Kokin&apos;s wallet switcher. It is never sent to
            Coinbase and does not affect authentication.
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              type="text"
              value={walletName}
              maxLength={80}
              onChange={(event) => {
                setWalletName(event.target.value);
                setWalletNameMsg(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void saveWalletNickname();
              }}
              style={{ ...controlStyle, flex: 1 }}
            />
            <button
              type="button"
              disabled={
                walletNameBusy || !walletName.trim() || walletName.trim() === activeWallet.name
              }
              onClick={() => void saveWalletNickname()}
              style={{ ...controlStyle, cursor: 'pointer' }}
            >
              {walletNameBusy ? 'Saving…' : 'Save nickname'}
            </button>
          </div>
          {walletNameMsg && (
            <div style={{ ...hintStyle, color: 'var(--accent)' }}>{walletNameMsg}</div>
          )}
        </div>
      )}
      {cb?.state === 'verified' ? (
        <Row>
          <div>
            <div style={labelStyle}>
              Coinbase <span style={{ color: 'var(--tier-low)' }}>● Verified</span>
            </div>
            <div style={hintStyle}>
              Read-only key in your macOS keychain. Sync imports your balances as holdings.
              {cb.verifiedAt
                ? ` Last verified ${new Date(cb.verifiedAt).toLocaleString()}.`
                : ' Verification time unknown (v0.2 marker).'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button className="btn-primary" disabled={cbBusy} onClick={() => void syncCb()}>
              {cbBusy ? 'Working…' : 'Sync now'}
            </button>
            <button
              disabled={cbBusy}
              onClick={() => void disconnectCb()}
              style={{ ...controlStyle, cursor: 'pointer', color: 'var(--tier-high)' }}
            >
              Disconnect
            </button>
          </div>
        </Row>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
            padding: '0.75rem 0',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={hintStyle}>
            {cb?.state === 'attention' && (
              <span
                style={{ display: 'block', color: 'var(--tier-high)', marginBottom: '0.45rem' }}
              >
                ● Needs attention — Coinbase rejected the stored key. Reconnect with a matching
                active pair below.
              </span>
            )}
            Create a Coinbase API key for this wallet&apos;s portfolio with{' '}
            <strong>View only</strong>, choose Ed25519 or ECDSA, and click{' '}
            <strong>Create &amp; download</strong>. Import that JSON file here. Do not enable Trade,
            Transfer, or Receive.
          </div>
          <button
            className="btn-primary"
            disabled={cbBusy}
            onClick={() => void connectCbFromKeyFile()}
            style={{ alignSelf: 'flex-start' }}
          >
            {cbBusy ? 'Connecting and syncing…' : 'Choose downloaded key JSON'}
          </button>
          <div style={hintStyle}>
            The downloaded file contains the authentication <code>name</code> and private{' '}
            <code>privateKey</code>. The API-key nickname and Key ID shown on Coinbase&apos;s
            management table are not the private key. If the download was not saved, create a
            replacement View-only key; Coinbase cannot show that secret again.
          </div>

          <details>
            <summary style={{ ...hintStyle, cursor: 'pointer', color: 'var(--accent)' }}>
              Paste key JSON instead
            </summary>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                marginTop: '0.5rem',
              }}
            >
              <textarea
                aria-label="Coinbase key JSON"
                placeholder={'{"name":"organizations/…/apiKeys/…","privateKey":"…"}'}
                value={cbJson}
                onChange={(event) => setCbJson(event.target.value)}
                style={{
                  ...controlStyle,
                  minHeight: 92,
                  fontFamily: 'monospace',
                  resize: 'vertical',
                }}
              />
              <button
                className="btn-primary"
                disabled={cbBusy || !cbJson.trim()}
                onClick={() => void connectCbFromJson()}
                style={{ alignSelf: 'flex-start' }}
              >
                Connect from pasted JSON
              </button>
            </div>
          </details>

          <details>
            <summary style={{ ...hintStyle, cursor: 'pointer', color: 'var(--accent)' }}>
              Advanced: enter downloaded values manually
            </summary>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                marginTop: '0.5rem',
              }}
            >
              <input
                type="text"
                aria-label="Coinbase authentication name"
                placeholder="Authentication name from JSON (organizations/…/apiKeys/…)"
                value={cbKey}
                onChange={(event) => setCbKey(event.target.value)}
                style={controlStyle}
              />
              <textarea
                aria-label="Coinbase private key"
                placeholder="privateKey from JSON (Ed25519 base64 or ECDSA PEM)"
                value={cbSecret}
                onChange={(event) => setCbSecret(event.target.value)}
                style={{
                  ...controlStyle,
                  minHeight: 64,
                  fontFamily: 'monospace',
                  resize: 'vertical',
                }}
              />
              <button
                className="btn-primary"
                disabled={cbBusy || !cbKey.trim() || !cbSecret.trim()}
                onClick={() => void connectCb()}
                style={{ alignSelf: 'flex-start' }}
              >
                Connect from manual values
              </button>
            </div>
          </details>
          {cb?.state === 'attention' && (
            <button
              disabled={cbBusy}
              onClick={() => void disconnectCb()}
              style={{
                ...controlStyle,
                alignSelf: 'flex-start',
                cursor: 'pointer',
                color: 'var(--tier-high)',
              }}
            >
              Disconnect stored key
            </button>
          )}
        </div>
      )}
      {cbMsg && (
        <div style={{ ...hintStyle, color: 'var(--accent)', marginTop: '0.5rem' }}>
          {cbMsg}
          {cbDiagnostics && (
            <button
              type="button"
              onClick={() => void copyCoinbaseDiagnostics()}
              style={{ ...controlStyle, display: 'block', marginTop: '0.4rem', cursor: 'pointer' }}
            >
              Copy safe diagnostics
            </button>
          )}
        </div>
      )}
      {cbDiscrepancies.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
            padding: '0.75rem',
            marginTop: '0.6rem',
            border: '1px solid var(--tier-high)',
            borderRadius: 10,
          }}
        >
          <div style={labelStyle}>Coinbase import needs review</div>
          <div style={hintStyle}>
            Coinbase balances do not fully match the available fill history. Kokin staged the
            import and left your existing portfolio unchanged.
          </div>
          {cbDiscrepancies.map((item) => (
            <div key={item.id} style={hintStyle}>
              {item.currency}: {item.quantity} —{' '}
              {item.kind === 'unexplained_balance'
                ? 'balance without a matching acquisition fill'
                : 'outflow missing from the fill history'}
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              className="btn-primary"
              disabled={cbBusy}
              onClick={() =>
                void resolveCbImport(cbDiscrepancies[0]!.jobId, 'accept_adjustment')
              }
            >
              Accept staged adjustments
            </button>
            <button
              disabled={cbBusy}
              onClick={() => void resolveCbImport(cbDiscrepancies[0]!.jobId, 'cancel')}
              style={{ ...controlStyle, cursor: 'pointer' }}
            >
              Cancel import
            </button>
          </div>
          <div style={hintStyle}>
            Accepting may create zero-basis lots for unexplained deposits or proportionally reduce
            lots for missing outflows. Review tax records separately.
          </div>
        </div>
      )}
      {activeWallet && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            padding: '0.8rem 0',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={labelStyle}>Manage another Coinbase wallet</div>
          <div style={hintStyle}>
            Add a separate wallet for another person or Coinbase portfolio. It gets its own
            holdings, API key, history, settings, and paper-bot state. Kokin blocks the same API key
            or Coinbase portfolio from being connected twice. Automation currently runs only for the
            active wallet. If this wallet is connected, Kokin verifies it before adding the next one
            so older connections are included in the duplicate check.
          </div>
          {addingCoinbaseWallet ? (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input
                autoFocus
                type="text"
                maxLength={40}
                placeholder="e.g. Grandfather's Wallet"
                value={newCoinbaseWalletName}
                onChange={(event) => {
                  setNewCoinbaseWalletName(event.target.value);
                  setNewCoinbaseWalletError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void createAnotherCoinbaseWallet();
                  if (event.key === 'Escape') setAddingCoinbaseWallet(false);
                }}
                style={{ ...controlStyle, flex: '1 1 240px' }}
              />
              <button
                className="btn-primary"
                disabled={newCoinbaseWalletBusy || !newCoinbaseWalletName.trim()}
                onClick={() => void createAnotherCoinbaseWallet()}
              >
                {newCoinbaseWalletBusy ? 'Adding…' : 'Add and switch'}
              </button>
              <button
                type="button"
                disabled={newCoinbaseWalletBusy}
                onClick={() => {
                  setAddingCoinbaseWallet(false);
                  setNewCoinbaseWalletName('');
                  setNewCoinbaseWalletError(null);
                }}
                style={{ ...controlStyle, cursor: 'pointer' }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingCoinbaseWallet(true)}
              style={{ ...controlStyle, alignSelf: 'flex-start', cursor: 'pointer' }}
            >
              Add another Coinbase wallet
            </button>
          )}
          {newCoinbaseWalletError && (
            <div style={{ ...hintStyle, color: 'var(--tier-high)' }}>{newCoinbaseWalletError}</div>
          )}
        </div>
      )}

      {/* ── On-chain wallets ── */}
      <h2 style={sectionTitle}>
        On-chain wallets
        <InfoHint id="wallet" />
      </h2>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          padding: '0.75rem 0',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div style={hintStyle}>
          Paste a <strong>public</strong> address to import its native balance (BTC / ETH / SOL) as
          a holding. Read-only — no keys, nothing to sign. No cost basis on-chain (imported at $0
          cost).
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <select
            value={wChain}
            onChange={(e) => {
              setWChain(e.target.value as WalletChain);
            }}
            style={{ ...controlStyle, width: 130 }}
          >
            {WALLET_CHAINS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Public wallet address"
            value={wAddr}
            onChange={(e) => {
              onWalletAddrChange(e.target.value);
            }}
            style={{ ...controlStyle, flex: 1, minWidth: 220 }}
          />
          <button
            className="btn-primary"
            disabled={wBusy || !wAddr.trim()}
            onClick={() => void addWallet()}
          >
            Add
          </button>
        </div>
        {wallets.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            {wallets.map((w) => (
              <div
                key={w.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  fontSize: '0.76rem',
                  color: 'var(--text-muted)',
                }}
              >
                <span style={{ textTransform: 'capitalize', width: 64 }}>{w.chain}</span>
                <span style={{ flex: 1, fontFamily: 'monospace', color: 'var(--text-dim)' }}>
                  {w.address.length > 18
                    ? `${w.address.slice(0, 8)}…${w.address.slice(-6)}`
                    : w.address}
                </span>
                <button
                  aria-label="Remove wallet"
                  title="Remove wallet"
                  onClick={() => void removeWallet(w.id)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-dim)',
                    cursor: 'pointer',
                    fontSize: '0.95rem',
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            <button
              className="btn-primary"
              disabled={wBusy}
              onClick={() => void syncWallets()}
              style={{ alignSelf: 'flex-start', marginTop: '0.2rem' }}
            >
              {wBusy ? 'Working…' : 'Sync now'}
            </button>
          </div>
        )}
        {wMsg && <div style={{ ...hintStyle, color: 'var(--accent)' }}>{wMsg}</div>}
      </div>

      {/* ── Advisor ── */}
      <h2 style={sectionTitle}>
        Advisor
        <InfoHint id="advisor" />
      </h2>
      {adv?.aiConnected ? (
        <Row>
          <div>
            <div style={labelStyle}>
              AI <span style={{ color: 'var(--tier-low)' }}>● Connected (Gemini)</span>
            </div>
            <div style={{ ...hintStyle, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              Model:
              <input
                defaultValue={adv.model}
                onBlur={(e) => {
                  void window.kokincrypto.setAdvisorModel(e.target.value).then(setAdv);
                }}
                style={{ ...controlStyle, width: 170 }}
              />
            </div>
          </div>
          <button
            disabled={advBusy}
            onClick={() => void disconnectAdvisor()}
            style={{ ...controlStyle, cursor: 'pointer', color: 'var(--tier-high)' }}
          >
            Disconnect
          </button>
        </Row>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
            padding: '0.75rem 0',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={hintStyle}>
            The advisor works offline with scripted help. Paste a <strong>free</strong> Google
            Gemini key for free-form AI answers (get one at aistudio.google.com/apikey). When AI is
            on your questions go to Google; your portfolio data is never sent.
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              type="password"
              placeholder="Gemini API key"
              value={advKey}
              onChange={(e) => {
                setAdvKey(e.target.value);
              }}
              style={{ ...controlStyle, flex: 1 }}
            />
            <button
              className="btn-primary"
              disabled={advBusy || !advKey.trim()}
              onClick={() => void connectAdvisor()}
            >
              Connect
            </button>
          </div>
        </div>
      )}
      {advMsg && <div style={{ ...hintStyle, color: 'var(--accent)' }}>{advMsg}</div>}

      {/* ── Social intuition ── */}
      <h2 style={sectionTitle}>
        Social intuition
        <InfoHint id="socialConsensus" />
      </h2>
      <Row>
        <div>
          <div style={labelStyle}>
            Gemini qualitative read{' '}
            <span
              style={{ color: social?.geminiConnected ? 'var(--tier-low)' : 'var(--text-dim)' }}
            >
              {social?.geminiConnected ? '● Connected' : '○ Off'}
            </span>
          </div>
          <div style={hintStyle}>
            Reuses the Advisor Gemini key above. Only public market context is sent.
          </div>
        </div>
        <button
          onClick={() => {
            window.dispatchEvent(new Event('iznob:say'));
          }}
          disabled
          style={{ ...controlStyle, cursor: 'default', opacity: 0.55 }}
          title="Manage Gemini in the Advisor section above."
        >
          Advisor key
        </button>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>
            CoinGecko social read{' '}
            <span
              style={{ color: social?.primaryConnected ? 'var(--tier-low)' : 'var(--text-dim)' }}
            >
              {social?.primaryConnected ? '● Free · keyless' : '○ Off'}
            </span>
          </div>
          <div style={hintStyle}>
            The primary social signal — crowd sentiment votes, watchlist attention, and trending
            rank. Free, keyless, and on by default; used only on the Social tab, on demand.
          </div>
        </div>
        <span
          style={{ ...controlStyle, cursor: 'default', opacity: 0.55 }}
          title="No key required."
        >
          No key needed
        </span>
      </Row>

      <Row>
        <div>
          <div style={labelStyle}>Let Iznob mirror profanity</div>
          <div style={hintStyle}>
            Iznob stays professional by default. When this is on, he can lightly match your tone if
            you swear first.
          </div>
        </div>
        <Toggle
          on={settings?.iznobSwearing ?? true}
          onClick={() => {
            update({ iznobSwearing: !(settings?.iznobSwearing ?? true) });
          }}
        />
      </Row>

      <Row>
        <div>
          <div style={labelStyle}>Voice engine</div>
          <div style={hintStyle}>
            AI = neural Gemini voice (needs the key above); System = your Mac&apos;s built-in voice
            (instant, offline). AI falls back to System if unavailable.
          </div>
        </div>
        <select
          value={engine}
          onChange={(e) => {
            const v = e.target.value as VoiceEngine;
            setEngineState(v);
            setEngine(v);
          }}
          style={controlStyle}
        >
          <option value="ai">AI (Gemini)</option>
          <option value="system">System</option>
        </select>
      </Row>
      {engine === 'ai' && (
        <Row>
          <div style={labelStyle}>AI voice</div>
          <select
            value={aiVoice}
            onChange={(e) => {
              setAiVoiceState(e.target.value);
              setAiVoice(e.target.value);
            }}
            style={controlStyle}
          >
            {AI_VOICES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </Row>
      )}
      {engine === 'system' && speechSupported() && (
        <>
          <Row>
            <div style={labelStyle}>Voice</div>
            <select
              value={vPrefs.name}
              onChange={(e) => {
                updVoice({ name: e.target.value });
              }}
              style={{ ...controlStyle, maxWidth: 210 }}
            >
              <option value="">Default</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>
          </Row>
          <Row>
            <div style={labelStyle}>Speed</div>
            <input
              type="range"
              min={0.6}
              max={1.5}
              step={0.05}
              value={vPrefs.rate}
              onChange={(e) => updVoice({ rate: Number(e.target.value) })}
            />
          </Row>
          <Row>
            <div style={labelStyle}>Pitch</div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.1}
              value={vPrefs.pitch}
              onChange={(e) => updVoice({ pitch: Number(e.target.value) })}
            />
          </Row>
        </>
      )}
      <Row>
        <div style={labelStyle}>Test voice</div>
        <button
          onClick={() => {
            window.dispatchEvent(
              new CustomEvent('iznob:say', {
                detail: "Hi! I'm Iznob Buddy — here to help you get around.",
              }),
            );
          }}
          style={{ ...controlStyle, cursor: 'pointer' }}
        >
          ▶ Test
        </button>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Your name</div>
          <div style={hintStyle}>
            Iznob greets you by it and personalizes AI answers (optional).
          </div>
        </div>
        <input
          value={iznobName}
          placeholder="(optional)"
          onChange={(e) => {
            saveIznobName(e.target.value);
          }}
          style={{ ...controlStyle, maxWidth: 180 }}
        />
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Language</div>
          <div style={hintStyle}>Iznob asks this during setup and uses it for AI answers.</div>
        </div>
        <select
          value={iznobLanguage}
          onChange={(e) => {
            saveIznobLanguage(e.target.value as IznobLanguage);
          }}
          style={controlStyle}
        >
          <option value="en">English</option>
          <option value="es">Spanish</option>
        </select>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Iznob style</div>
          <div style={hintStyle}>
            Buddy = pop-out character with voice; Chat = compact text bubble.
          </div>
        </div>
        <select
          value={iznobMode}
          onChange={(e) => {
            saveIznobMode(e.target.value);
          }}
          style={controlStyle}
        >
          <option value="buddy">Buddy</option>
          <option value="chat">Chat bubble</option>
        </select>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>How Iznob guides</div>
          <div style={hintStyle}>
            Walk = he roams the app and points things out; Bubble = a tidy pop-out card.
          </div>
        </div>
        <select
          value={guideStyle}
          onChange={(e) => {
            saveGuideStyle(e.target.value as GuideStyle);
          }}
          style={controlStyle}
        >
          <option value="walk">Walk around</option>
          <option value="bubble">Stay in a bubble</option>
        </select>
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>Tour</div>
          <div style={hintStyle}>Replay Iznob&apos;s guided walkthrough of the app.</div>
        </div>
        <button
          onClick={() => {
            window.dispatchEvent(new Event('iznob:tour'));
          }}
          style={{ ...controlStyle, cursor: 'pointer' }}
        >
          Replay tour
        </button>
      </Row>

      {/* ── Data sources ── */}
      <h2 style={sectionTitle}>
        Data sources
        <InfoHint id="dataSources" />
      </h2>
      <Row>
        <div>
          <div style={labelStyle}>Coinbase primary</div>
          <div style={hintStyle}>Use Coinbase for prices, candles, and the coin catalog.</div>
        </div>
        <Toggle
          on={settings?.coinbasePrimary ?? true}
          onClick={() => {
            update({ coinbasePrimary: !(settings?.coinbasePrimary ?? true) });
          }}
        />
      </Row>
      <Row>
        <div>
          <div style={labelStyle}>CoinGecko fallback</div>
          <div style={hintStyle}>
            Fill gaps from CoinGecko&apos;s free tier when Coinbase has no data.
          </div>
        </div>
        <Toggle
          on={settings?.coinGeckoFallback ?? true}
          onClick={() => {
            update({ coinGeckoFallback: !(settings?.coinGeckoFallback ?? true) });
          }}
        />
      </Row>

      {/* ── Strategy (signal auto-trade tuning) ── */}
      <h2 style={sectionTitle}>
        Signal strategy
        <InfoHint id="strategyTuning" />
      </h2>
      {strat && (
        <>
          <div style={{ ...hintStyle, marginBottom: '0.5rem' }}>
            Shapes the <strong>Signal</strong> paper strategy (the one on the dashboard +
            Performance backtest). Pick a preset or fine-tune. Defaults are built to be effective;
            still SIMULATED — no real trades.
          </div>
          <Row>
            <div style={labelStyle}>Preset</div>
            <div
              style={{
                display: 'flex',
                gap: 4,
                padding: 3,
                borderRadius: '0.55rem',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
              }}
            >
              {(['cautious', 'balanced', 'bold'] as TiltPreset[]).map((p) => (
                <button
                  key={p}
                  onClick={() => updateStrategy({ preset: p })}
                  style={{
                    background: 'transparent',
                    color: 'var(--text-muted)',
                    border: '1px solid transparent',
                    borderRadius: '0.4rem',
                    padding: '0.25rem 0.7rem',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    textTransform: 'capitalize',
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </Row>
          <Row>
            <div>
              <div style={labelStyle}>
                Max tilt
                <InfoHint id="maxTilt" />
              </div>
              <div style={hintStyle}>How far above/below target it can push a coin.</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={strat.maxTilt}
                onChange={(e) => updateStrategy({ maxTilt: Number(e.target.value) })}
              />
              <span style={{ ...hintStyle, minWidth: 38, textAlign: 'right' }}>
                {Math.round(strat.maxTilt * 100)}%
              </span>
            </div>
          </Row>
          <Row>
            <div>
              <div style={labelStyle}>
                Volatile dampening
                <InfoHint id="volatileDampen" />
              </div>
              <div style={hintStyle}>Shrink tilts when the market is choppy.</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={strat.volatileDampen}
                onChange={(e) => updateStrategy({ volatileDampen: Number(e.target.value) })}
              />
              <span style={{ ...hintStyle, minWidth: 38, textAlign: 'right' }}>
                {Math.round(strat.volatileDampen * 100)}%
              </span>
            </div>
          </Row>
          <Row>
            <div>
              <div style={labelStyle}>
                Let winners run
                <InfoHint id="calmTrimRelief" />
              </div>
              <div style={hintStyle}>
                In a calm uptrend, trim gently (higher) or lock gains sooner (lower).
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={strat.calmTrimRelief}
                onChange={(e) => updateStrategy({ calmTrimRelief: Number(e.target.value) })}
              />
              <span style={{ ...hintStyle, minWidth: 38, textAlign: 'right' }}>
                {Math.round(strat.calmTrimRelief * 100)}%
              </span>
            </div>
          </Row>
        </>
      )}

      {/* ── Appearance ── */}
      <h2 style={sectionTitle}>Appearance</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.625rem' }}>
        {COLORWAYS.map((c) => {
          const active = c.id === theme;
          return (
            <motion.button
              key={c.id}
              onClick={() => {
                pickTheme(c.id);
              }}
              whileTap={{ scale: 0.96 }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.5rem 0.75rem',
                borderRadius: '0.75rem',
                background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                border: `1px solid ${active ? 'var(--border-bright)' : 'var(--border)'}`,
                color: active ? 'var(--accent)' : 'var(--text-muted)',
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontSize: '0.8125rem',
                fontWeight: active ? 600 : 500,
              }}
            >
              <span
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: swatchGradient(c.rgb),
                  boxShadow: '0 0 0 1px rgba(255,255,255,0.12) inset',
                }}
              />
              {c.label}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
