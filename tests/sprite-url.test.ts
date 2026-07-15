import { describe, expect, it } from 'vitest';
import { iznobSpriteUrl } from '../src/app/renderer/src/sprite-url';

describe('iznobSpriteUrl', () => {
  it('resolves from the renderer root in development', () => {
    expect(iznobSpriteUrl('idle', 'http://localhost:5173/index.html')).toBe(
      'http://localhost:5173/iznob/idle.png',
    );
  });

  it('stays beside renderer/index.html in a packaged app', () => {
    expect(
      iznobSpriteUrl(
        'wave',
        'file:///Applications/kokincrypto.app/Contents/Resources/app.asar/out/renderer/index.html',
      ),
    ).toBe(
      'file:///Applications/kokincrypto.app/Contents/Resources/app.asar/out/renderer/iznob/wave.png',
    );
  });
});
