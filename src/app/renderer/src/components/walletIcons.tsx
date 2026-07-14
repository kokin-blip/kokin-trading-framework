import type { WalletIcon } from '../../../../core/wallets';

/** Small line-icon glyph for a wallet's chosen icon, matching App.tsx's Icon() style. */
export function WalletIconGlyph({ icon, size = 13 }: { icon: WalletIcon; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (icon) {
    case 'star':
      return (
        <svg {...common}>
          <path d="M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 21l-4.9 2.6.9-5.5-4-3.9 5.5-.8Z" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3Z" />
        </svg>
      );
    case 'rocket':
      return (
        <svg {...common}>
          <path d="M12 2c3 2 5 6 5 10 0 2-1 4-2 5l-3 3-3-3c-1-1-2-3-2-5 0-4 2-8 5-10Z" />
          <circle cx="12" cy="10" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'leaf':
      return (
        <svg {...common}>
          <path d="M5 19c8 0 14-6 14-14-8 0-14 6-14 14Z" />
          <path d="M5 19c3-4 6-7 10-10" opacity="0.6" />
        </svg>
      );
    case 'diamond':
      return (
        <svg {...common}>
          <path d="M4 9l4-6h8l4 6-10 12L4 9Z" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect x="3" y="6" width="18" height="13" rx="2" />
          <path d="M3 10h18" />
          <path d="M7 15h4" />
        </svg>
      );
  }
}
