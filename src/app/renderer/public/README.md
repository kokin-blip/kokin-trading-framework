# Renderer static assets

Files here are served at the web root (`/`).

## Advisor sprite

Drop the advisor mascot image here as **`advisor.png`** (or `.gif` for an animated
sprite — then update the `<img src>` in `components/Advisor.tsx`). It renders at the
floating button (40px) and the chat header (22px), so a square, transparent-background
sprite works best. Until a file exists, the Advisor shows a placeholder avatar.
