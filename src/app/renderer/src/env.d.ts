/// <reference types="vite/client" />
// Ambient declarations for the renderer. The reference above supplies Vite's
// asset-module types (e.g. side-effect `*.css` imports + `import.meta.env`).

import 'react';

declare module 'react' {
  interface CSSProperties {
    /**
     * Electron custom-titlebar drag regions. Non-standard, WebKit-only, so it is
     * absent from React's `CSSProperties`; we use it on the frameless window chrome.
     */
    WebkitAppRegion?: 'drag' | 'no-drag';
  }
}
