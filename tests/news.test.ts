import { describe, expect, it } from 'vitest';
import {
  parseRssItems,
  matchPolicyKeywords,
  fetchNewsHeadlines,
  fetchPolicyItems,
} from '../src/core/market/news';
import type { HttpClient, HttpResult } from '../src/core/http';

const RSS = `<?xml version="1.0"?><rss><channel>
  <item><title><![CDATA[Bitcoin steadies as &amp; markets calm]]></title><link>https://x.test/a</link><pubDate>Fri, 04 Jul 2026 12:00:00 GMT</pubDate></item>
  <item><title>Second story</title><link>https://x.test/b</link><pubDate>Fri, 04 Jul 2026 10:00:00 GMT</pubDate></item>
  <item><title>No link story</title></item>
</channel></rss>`;

const ATOM = `<feed><entry><title>Atom headline</title><link href="https://x.test/atom1"/><updated>2026-07-03T09:00:00Z</updated></entry></feed>`;

function httpWith(map: Record<string, unknown>, textMap: Record<string, string> = {}): HttpClient {
  return {
    getJson<T>(url: string): Promise<HttpResult<T>> {
      for (const [k, v] of Object.entries(map)) {
        if (url.includes(k)) return Promise.resolve({ ok: true, data: v as T, status: 200 } as HttpResult<T>);
      }
      return Promise.resolve({ ok: false, status: 404, reason: 'http', retried: 0 } as HttpResult<T>);
    },
    getText(url: string): Promise<HttpResult<string>> {
      for (const [k, v] of Object.entries(textMap)) {
        if (url.includes(k)) return Promise.resolve({ ok: true, data: v, status: 200 });
      }
      return Promise.resolve({ ok: false, status: 404, reason: 'http', retried: 0 });
    },
  };
}

describe('parseRssItems', () => {
  it('extracts titles, links, dates; strips CDATA/entities; skips linkless items', () => {
    const items = parseRssItems(RSS, 'Test');
    expect(items).toHaveLength(2);
    expect(items[0]!.title).toBe('Bitcoin steadies as & markets calm');
    expect(items[0]!.url).toBe('https://x.test/a');
    expect(items[0]!.publishedAt).toBeGreaterThan(0);
    expect(items[0]!.source).toBe('Test');
  });

  it('handles Atom link href form', () => {
    const items = parseRssItems(ATOM, 'Atom');
    expect(items).toHaveLength(1);
    expect(items[0]!.url).toBe('https://x.test/atom1');
  });

  it('unparseable feeds yield [] rather than throwing', () => {
    expect(parseRssItems('not xml at all', 'X')).toEqual([]);
  });
});

describe('matchPolicyKeywords', () => {
  it('matches case-insensitively and returns all hits', () => {
    expect(matchPolicyKeywords('SEC Charges Crypto Exchange Over Stablecoin')).toEqual(
      expect.arrayContaining(['crypto', 'stablecoin']),
    );
    expect(matchPolicyKeywords('Farm subsidies update')).toEqual([]);
  });
});

describe('fetchNewsHeadlines', () => {
  it('merges feeds newest-first, dedupes by url, degrades per-feed', async () => {
    const http = httpWith({}, { 'coindesk.com': RSS, 'cointelegraph.com': ATOM });
    const items = await fetchNewsHeadlines(http, 10);
    expect(items.length).toBe(3);
    expect(items[0]!.publishedAt).toBeGreaterThanOrEqual(items[1]!.publishedAt);
  });

  it('returns [] when the client has no getText', async () => {
    const http: HttpClient = { getJson: () => Promise.resolve({ ok: false, status: 0, reason: 'network', retried: 0 }) };
    expect(await fetchNewsHeadlines(http)).toEqual([]);
  });
});

describe('fetchPolicyItems', () => {
  it('maps Federal Register docs and keyword-filters SEC items', async () => {
    const http = httpWith(
      {
        'federalregister.gov': {
          results: [
            { title: 'Regulation of Digital Asset Markets', html_url: 'https://fr.test/1', publication_date: '2026-07-01', type: 'Rule' },
            { title: '', html_url: 'https://fr.test/skip' },
          ],
        },
      },
      {
        'sec.gov': `<rss><channel>
          <item><title>SEC announces crypto enforcement action</title><link>https://sec.test/1</link><pubDate>Fri, 04 Jul 2026 12:00:00 GMT</pubDate></item>
          <item><title>Municipal bond advisory update</title><link>https://sec.test/2</link><pubDate>Fri, 04 Jul 2026 11:00:00 GMT</pubDate></item>
        </channel></rss>`,
      },
    );
    const items = await fetchPolicyItems(http, 10);
    expect(items.map((i) => i.url)).toEqual(['https://sec.test/1', 'https://fr.test/1']);
    expect(items[1]!.title).toContain('[Rule]');
    expect(items[0]!.matched).toContain('crypto');
    // The non-crypto SEC item was filtered out.
    expect(items.some((i) => i.url === 'https://sec.test/2')).toBe(false);
  });

  it('degrades to [] when both sources fail', async () => {
    const items = await fetchPolicyItems(httpWith({}, {}));
    expect(items).toEqual([]);
  });
});
