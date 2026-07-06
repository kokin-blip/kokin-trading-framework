/**
 * Scripted (offline) advisor fallback — matches a question against the app's help
 * entries by keyword overlap and returns the best explanation, or null when
 * nothing relevant matches. Pure + deterministic; used when no AI key is set or
 * the AI call fails. The renderer feeds it the shared HELP copy.
 */

export interface HelpEntryLite {
  id: string;
  title: string;
  body: string;
}

const STOP = new Set([
  'what', 'whats', 'is', 'the', 'a', 'an', 'how', 'do', 'does', 'i', 'to', 'of', 'my', 'me',
  'are', 'can', 'in', 'on', 'for', 'and', 'or', 'with', 'this', 'that', 'it', 'you', 'tell',
  'about', 'explain', 'mean', 'means', 'work', 'works', 'use', 'used', 'app', 'kokincrypto',
]);

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

/**
 * Return the help body that best matches `question` (prefixed with its title),
 * or null when no entry clears the relevance bar. Title/id hits weigh more than
 * body hits so "what is drift?" lands on the drift entry.
 */
export function matchHelp(question: string, entries: HelpEntryLite[]): string | null {
  const qs = tokens(question);
  if (qs.length === 0) return null;

  let best: { entry: HelpEntryLite; score: number } | null = null;
  for (const entry of entries) {
    const head = `${entry.title} ${entry.id}`.toLowerCase();
    const body = entry.body.toLowerCase();
    let score = 0;
    for (const q of qs) {
      if (head.includes(q)) score += 3;
      else if (body.includes(q)) score += 1;
    }
    if (!best || score > best.score) best = { entry, score };
  }

  // Require at least one strong (title/id) hit.
  if (!best || best.score < 3) return null;
  return `${best.entry.title}: ${best.entry.body}`;
}
