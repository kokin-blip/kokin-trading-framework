const { execFileSync } = require('node:child_process');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appName = context.packager.appInfo.productFilename;
  const plist = `${context.appOutDir}/${appName}.app/Contents/Info.plist`;
  execFileSync(
    '/usr/bin/plutil',
    ['-replace', 'NSAppTransportSecurity', '-json', '{"NSAllowsArbitraryLoads":false}', plist],
    { stdio: 'inherit' },
  );
  for (const key of [
    'NSCameraUsageDescription',
    'NSMicrophoneUsageDescription',
    'NSBluetoothAlwaysUsageDescription',
    'NSBluetoothPeripheralUsageDescription',
  ]) {
    try {
      execFileSync('/usr/bin/plutil', ['-remove', key, plist], { stdio: 'ignore' });
    } catch {
      // The desired state is absence, so a missing key is already compliant.
    }
  }
};
