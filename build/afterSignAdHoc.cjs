// electron-builder afterSign hook: ad-hoc code-sign the mac .app bundle.
// `mac.identity: null` (electron-builder.yml / electron-builder.lab.yml) skips real
// Developer-ID signing since we don't have an Apple Developer account, but a
// COMPLETELY unsigned arm64 app fails Apple Silicon's kernel-level signature
// requirement outright — macOS reports it as "damaged" and offers only "Move to
// Trash", not the older "unidentified developer" override. An ad-hoc signature
// (no certificate needed) satisfies that requirement; the app still shows an
// "unidentified developer" prompt on first open (right-click -> Open, per INSTALL.md),
// but it no longer refuses to run at all.
const { execFileSync } = require('node:child_process');

module.exports = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appName = context.packager.appInfo.productFilename;
  const appPath = `${context.appOutDir}/${appName}.app`;
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
};
