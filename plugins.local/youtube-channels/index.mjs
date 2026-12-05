// @ts-check
// youtube-channels — job leads from the descriptions of recent videos on the
// YouTube channels you list. Reads each channel's public RSS feed
// (youtube.com/feeds/videos.xml): no API key, no login, no scraping of the
// watch page. A video becomes leads only when its title or description reads
// like a job post AND the description links somewhere that is not YouTube or a
// social site. One lead per link; the video URL rides along as the source.
//
// Settings (config/plugins.yml):
//   youtube-channels:
//     enabled: true
//     days_back: 14
//     channels:
//       - "@SomeJobsChannel"            # a handle (resolved once, then cached)
//       - "UCxxxxxxxxxxxxxxxxxxxxxx"    # or a channel id
//
// Run: node plugins.mjs run youtube-channels [--dry-run]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { leadsFromPost } from './_text.mjs';

const FEED = 'https://www.youtube.com/feeds/videos.xml?channel_id=';
const CACHE = join('data', 'youtube-channels-ids.json'); // handle → channel id

const decode = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

const tag = (xml, name) => decode(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] || '').trim();

/** Parse the Atom feed into {id, title, url, published, description}. */
export function parseFeed(xml) {
  const channel = tag(xml.split('<entry>')[0], 'title');
  return xml.split('<entry>').slice(1).map((e) => ({
    channel,
    id: tag(e, 'yt:videoId'),
    title: tag(e, 'title'),
    url: e.match(/<link rel="alternate" href="([^"]+)"/)?.[1] || '',
    published: tag(e, 'published'),
    description: tag(e, 'media:description'),
  }));
}

function loadCache(ctx) {
  try { return JSON.parse(readFileSync(join(ctx.dataRoot || process.cwd(), CACHE), 'utf8')); } catch { return {}; }
}
function saveCache(ctx, cache) {
  if (ctx.dryRun) return;
  const p = join(ctx.dataRoot || process.cwd(), CACHE);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(cache, null, 2));
}

async function channelId(entry, ctx, cache) {
  const s = String(entry).trim();
  if (/^UC[\w-]{22}$/.test(s)) return s;
  const m = s.match(/youtube\.com\/channel\/(UC[\w-]{22})/);
  if (m) return m[1];
  const handle = s.replace(/^https?:\/\/(www\.)?youtube\.com\//, '').replace(/^@?/, '@').replace(/\/.*$/, '');
  if (cache[handle]) return cache[handle];
  const html = await ctx.fetchText(`https://www.youtube.com/${encodeURIComponent(handle)}`);
  const id = html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] || html.match(/channel\/(UC[\w-]{22})/)?.[1];
  if (!id) throw new Error(`could not resolve YouTube handle ${handle}`);
  cache[handle] = id;
  return id;
}

export default {
  async ingest(ctx) {
    const channels = /** @type {string[]} */ (ctx.settings.channels || []);
    if (!channels.length) {
      ctx.log('youtube-channels: no channels configured (config/plugins.yml → youtube-channels.channels).');
      return [];
    }
    const daysBack = Number(ctx.settings.days_back ?? 14);
    const since = Date.now() - daysBack * 86400_000;
    const cache = loadCache(ctx);
    const jobs = [];
    for (const ch of channels) {
      try {
        const id = await channelId(ch, ctx, cache);
        const videos = parseFeed(await ctx.fetchText(FEED + id));
        let n = 0;
        for (const v of videos) {
          if (v.published && Date.parse(v.published) < since) continue;
          const leads = leadsFromPost(`${v.title}\n${v.description}`, {
            source: v.url, sourceLabel: `YouTube: ${v.channel}`, fallbackTitle: v.title,
          });
          n += leads.length;
          jobs.push(...leads);
        }
        ctx.log(`youtube-channels: ${ch} → ${videos.length} recent videos, ${n} leads`);
      } catch (err) {
        ctx.log(`youtube-channels: ${ch} failed: ${/** @type {Error} */ (err).message}`);
      }
    }
    saveCache(ctx, cache);
    return jobs;
  },
};
