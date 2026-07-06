/** Selectable colorways. Each only needs an accent RGB triple — the whole design
 * system (surfaces, borders, glows, mesh, buttons) is derived from it in CSS. */
export interface Colorway {
  id: string;
  label: string;
  /** Space-separated sRGB triple, e.g. "25 230 160". */
  rgb: string;
}

export const COLORWAYS: Colorway[] = [
  { id: 'emerald', label: 'Emerald', rgb: '25 230 160' },
  { id: 'amethyst', label: 'Amethyst', rgb: '167 139 250' },
  { id: 'azure', label: 'Azure', rgb: '56 189 248' },
  { id: 'magenta', label: 'Magenta', rgb: '236 72 153' },
  { id: 'amber', label: 'Amber', rgb: '251 191 36' },
];

const KEY = 'kokincrypto-theme';
const LEGACY_KEYS = ['pumpdeck-theme'];
const DEFAULT = 'emerald';

export function loadTheme(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && COLORWAYS.some((c) => c.id === saved)) return saved;
    for (const legacyKey of LEGACY_KEYS) {
      const legacy = localStorage.getItem(legacyKey);
      if (legacy && COLORWAYS.some((c) => c.id === legacy)) return legacy;
    }
  } catch {
    /* localStorage unavailable */
  }
  return DEFAULT;
}

export function applyTheme(id: string): void {
  document.documentElement.dataset.theme = id;
}

export function saveTheme(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* ignore */
  }
}

/** A CSS gradient preview for a colorway swatch. */
export function swatchGradient(rgb: string): string {
  return `linear-gradient(155deg, rgb(${rgb}) 0%, color-mix(in srgb, rgb(${rgb}) 52%, #000) 100%)`;
}
