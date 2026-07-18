import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('packaged Electron hardening', () => {
  it('runs the macOS plist hardening hook in stable and Lab packages', () => {
    for (const path of ['electron-builder.yml', 'electron-builder.lab.yml']) {
      expect(readFileSync(path, 'utf8')).toContain('afterPack: build/afterPackHardening.cjs');
    }
    const hook = readFileSync('build/afterPackHardening.cjs', 'utf8');
    expect(hook).toContain('"NSAllowsArbitraryLoads":false');
    expect(hook).toContain('NSCameraUsageDescription');
    expect(hook).toContain('NSMicrophoneUsageDescription');
    expect(hook).toContain('NSBluetoothAlwaysUsageDescription');
  });

  it('gates renderer overrides and remote debugging out of packaged builds', () => {
    const main = readFileSync('src/app/main/index.ts', 'utf8');
    expect(main).toContain("if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL'])");
    expect(main).toMatch(
      /!app\.isPackaged\s*&&\s*BUILD_CHANNEL === 'lab'\s*&&\s*process\.env\['KOKINCRYPTO_ENABLE_CDP_SMOKE'\] === '1'/,
    );
  });
});
