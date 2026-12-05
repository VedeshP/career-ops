// @ts-check
// linkedin-posts — "we're hiring" LinkedIn POSTS (not job listings) that match
// your target roles, found through Google search (Serper.dev API).
//
// Why search and not LinkedIn itself: scraping LinkedIn with your logged-in
// account (browser automation, cookies, unofficial APIs) breaks its terms and
// gets accounts restricted. Google already indexes public posts, so this plugin
// asks Google for `site:linkedin.com/posts hiring "<role>"` and never sends a
// request to linkedin.com. Results are leads to open by hand: a post is not a
// posting, so confirm the role at the employer before applying.
//
// Needs SERPER_API_KEY in .env (free tier: 2,500 searches, no card).
// Settings (config/plugins.yml):
//   linkedin-posts:
//     enabled: true
//     recency: w            # d | w | m  (past day / week / month)
//     country: in           # Google country code
//     extra_terms: ["India", "2027"]   # optional words every query must have
//     keywords:             # optional; defaults below match the CV
//       - "SDE intern"
//
// Run: node plugins.mjs run linkedin-posts [--dry-run]
//      node plugins.mjs run linkedin-posts search "fastapi intern"   (one-off query)

import { readFields, hasFeeRedFlag } from './_text.mjs';

const ENDPOINT = 'https://google.serper.dev/search';

export const DEFAULT_KEYWORDS = [
  'SDE intern', 'software engineer intern', 'software developer intern',
  'backend intern', 'python developer intern', 'AI engineer intern',
  'AI/ML intern', 'data engineer intern', 'GenAI intern', '6 month internship',
];

/** Build the Google query for one keyword. */
export function buildQuery(keyword, extraTerms = []) {
  const extra = extraTerms.map(t => `"${t}"`).join(' ');
  return `site:linkedin.com/posts (hiring OR "we're hiring" OR "looking for") "${keyword}" ${extra}`.trim();
}

const POST_RE = /^https:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:posts|feed\/update)\//i;

/** Map one Serper organic result to a Job, or null when it is not a post. */
export function resultToJob(r, keyword) {
  const url = String(r.link || '');
  if (!POST_RE.test(url)) return null;
  const text = `${r.title || ''}\n${r.snippet || ''}`;
  const f = readFields(text);
  // Result titles look like "Asha R. on LinkedIn: We're hiring SDE interns at Acme ..."
  const author = String(r.title || '').match(/^(.+?)\s+on LinkedIn/i)?.[1] || '';
  const atCompany = text.match(/\b(?:at|@|join)\s+([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})/)?.[1] || '';
  const role = f.role || keyword.replace(/\b\w/g, c => c.toUpperCase());
  return {
    title: role,
    url: url.split('?')[0],
    company: f.company || atCompany,
    location: f.location,
    description: [
      hasFeeRedFlag(text) ? '⚠ Post mentions a fee or deposit: real employers never charge to apply.' : '',
      `LinkedIn post${author ? ` by ${author}` : ''}${r.date ? ` (${r.date})` : ''}, found by Google search for "${keyword}".`,
      'A post is a lead, not a posting: confirm the role on the employer\'s careers page, or message the poster.',
      '',
      String(r.snippet || ''),
    ].filter((l, i) => l || i === 3).join('\n'),
  };
}

async function searchOnce(ctx, q) {
  const key = ctx.env.SERPER_API_KEY;
  if (!key) throw new Error('SERPER_API_KEY is not set in .env');
  const recency = String(ctx.settings.recency || 'w');
  const data = /** @type {any} */ (await ctx.fetchJson(ENDPOINT, {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q, gl: String(ctx.settings.country || 'in'), num: 20, tbs: `qdr:${recency}` }),
  }));
  return Array.isArray(data?.organic) ? data.organic : [];
}

async function run(ctx, keywords) {
  const extra = /** @type {string[]} */ (ctx.settings.extra_terms || []);
  const seen = new Set();
  const jobs = [];
  for (const kw of keywords) {
    try {
      const results = await searchOnce(ctx, buildQuery(kw, extra));
      let n = 0;
      for (const r of results) {
        const job = resultToJob(r, kw);
        if (!job || seen.has(job.url)) continue;
        seen.add(job.url);
        jobs.push(job);
        n++;
      }
      ctx.log(`linkedin-posts: "${kw}" → ${n} posts`);
    } catch (err) {
      ctx.log(`linkedin-posts: "${kw}" failed: ${/** @type {Error} */ (err).message}`);
    }
  }
  return jobs;
}

export default {
  async ingest(ctx) {
    const kws = /** @type {string[]} */ (ctx.settings.keywords?.length ? ctx.settings.keywords : DEFAULT_KEYWORDS);
    return run(ctx, kws);
  },
  async search(query, ctx) {
    return run(ctx, [String(query || '').trim()].filter(Boolean));
  },
};
