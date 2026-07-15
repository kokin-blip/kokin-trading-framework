/** Resolve public sprite strips beside renderer/index.html in dev and packaged file:// builds. */
export function iznobSpriteUrl(anim: string, baseUrl: string): string {
  return new URL(`./iznob/${anim}.png`, baseUrl).href;
}
