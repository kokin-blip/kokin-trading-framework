/**
 * Free news + policy layer — awareness, never signal. Pure fetch/parse.
 *
 * READOUT ONLY by design: news has no clean historical archive aligned to
 * decision-time prices, so a news-driven trading rule can never be backtested
 * or pass the evidence gate. Nothing here feeds the strategy engine; it feeds
 * the user (dashboard widget, policy alerts, Iznob context).
 *
 * Sources (all free, keyless):
 *  - Market headlines: CoinDesk / Cointelegraph / Decrypt RSS.
 *  - Laws & regulation: the Federal Register API (official US rulemaking JSON)
 *    and the SEC press-release RSS.
 * Every fetch degrades to [] on failure (§1A).
 */

import type { HttpClient } from '../http';

export interface NewsItem {
  title: string;
  url: string;
  source: string;
  /** Publication time, ms; 0 when the feed omitted/garbled it. */
  publishedAt: number;
}

export interface PolicyItem extends NewsItem {
  /** Which watch-keywords matched (lowercase). */
  matched: string[];
}

/** RSS feeds for market headlines. */
const NEWS_FEEDS: { source: string; url: string }[] = [
  { source: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { source: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { source: 'Decrypt', url: 'https://decrypt.co/feed' },
];

const SEC_FEED = { source: 'SEC', url: 'https://www.sec.gov/news/pressreleases.rss' };

/** Terms that make an official document crypto-relevant. */
export const POLICY_KEYWORDS = [
  'crypto',
  'cryptocurrency',
  'digital asset',
  'digital assets',
  'virtual currency',
  'stablecoin',
  'bitcoin',
  'ethereum',
  'blockchain',
  'token',
  'defi',
  'exchange-traded',
];

const strip = (s: string): string =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Minimal RSS/Atom item extractor (title/link/pubDate) — deliberately tolerant;
 * a feed we can't parse yields [] rather than an error.
 */
export function parseRssItems(xml: string, source: string): NewsItem[] {
  const out: NewsItem[] = [];
  const items = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) ?? [];
  for (const item of items) {
    const title = strip(item.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
    // RSS uses <link>url</link>; Atom uses <link href="url"/>.
    const linkTag = item.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? item.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? '';
    const url = strip(linkTag);
    const dateRaw = strip(
      item.match(/<(?:pubDate|published|updated|dc:date)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated|dc:date)>/i)?.[1] ?? '',
    );
    const publishedAt = dateRaw ? Date.parse(dateRaw) || 0 : 0;
    if (title && url.startsWith('http')) out.push({ title, url, source, publishedAt });
  }
  return out;
}

/** Which policy keywords a title matches (empty = not crypto-relevant). */
export function matchPolicyKeywords(title: string, keywords: string[] = POLICY_KEYWORDS): string[] {
  const t = title.toLowerCase();
  return keywords.filter((k) => t.includes(k));
}

/** Latest market headlines across the free feeds, newest first, deduped by URL. */
export async function fetchNewsHeadlines(http: HttpClient, limit = 12): Promise<NewsItem[]> {
  const all: NewsItem[] = [];
  for (const feed of NEWS_FEEDS) {
    if (!http.getText) break;
    const res = await http.getText(feed.url).catch(() => null);
    if (res && res.ok) all.push(...parseRssItems(res.data, feed.source));
  }
  const seen = new Set<string>();
  return all
    .filter((n) => (seen.has(n.url) ? false : (seen.add(n.url), true)))
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, limit);
}

interface FederalRegisterDoc {
  title?: string;
  html_url?: string;
  publication_date?: string;
  type?: string;
}

const FEDERAL_REGISTER_URL =
  'https://www.federalregister.gov/api/v1/documents.json?per_page=20&order=newest&conditions%5Bterm%5D=cryptocurrency%20OR%20%22digital%20asset%22%20OR%20stablecoin';

/**
 * Official US policy events: newest Federal Register documents matching crypto
 * terms + SEC press releases that hit the keyword list. Newest first.
 */
export async function fetchPolicyItems(http: HttpClient, limit = 10): Promise<PolicyItem[]> {
  const out: PolicyItem[] = [];

  const fr = await http
    .getJson<{ results?: FederalRegisterDoc[] }>(FEDERAL_REGISTER_URL)
    .catch(() => null);
  if (fr && fr.ok && Array.isArray(fr.data.results)) {
    for (const d of fr.data.results) {
      const title = (d.title ?? '').trim();
      const url = d.html_url ?? '';
      if (!title || !url) continue;
      // The FR term-query matches full document TEXT, which is noisy (a visa
      // rule that mentions "digital assets" once still matches). For an alert
      // surface, precision beats recall: require the TITLE to match.
      const matched = matchPolicyKeywords(title);
      if (matched.length === 0) continue;
      out.push({
        title: d.type ? `[${d.type}] ${title}` : title,
        url,
        source: 'Federal Register',
        publishedAt: d.publication_date ? Date.parse(d.publication_date) || 0 : 0,
        matched,
      });
    }
  }

  if (http.getText) {
    const sec = await http.getText(SEC_FEED.url).catch(() => null);
    if (sec && sec.ok) {
      for (const n of parseRssItems(sec.data, SEC_FEED.source)) {
        const matched = matchPolicyKeywords(n.title);
        if (matched.length > 0) out.push({ ...n, matched });
      }
    }
  }

  return out.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, limit);
}
