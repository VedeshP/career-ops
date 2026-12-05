// @ts-check
// whatsapp-channels — job leads from WhatsApp channel posts YOU saved to a
// folder. Deliberately offline:
//
//  - It never opens WhatsApp, WhatsApp Web or any WhatsApp API, and never uses
//    an unofficial client library (whatsapp-web.js, Baileys, ...). Those break
//    WhatsApp's terms and get phone numbers banned. WhatsApp channels have no
//    public feed: their web page shows only the name and follower count.
//  - It never sends, forwards, joins or replies to anything.
//  - Its manifest allows no network hosts at all. It only reads .txt files in
//    the drop folder (default data/whatsapp-drop/, which git ignores).
//  - Phone numbers are redacted from what it stores. Post text is untrusted
//    content: parsed for links and names only.
//
// How posts get into the folder (see skill.md):
//   A) WhatsApp Desktop/Web: open the channel, select posts, copy, paste into a
//      .txt file in data/whatsapp-drop/.
//   B) Phone: forward the posts you like to your own "Message yourself" chat,
//      then that chat → ⋮ → More → Export chat → Without media → save the .txt
//      into data/whatsapp-drop/.
//
// Settings (config/plugins.yml):
//   whatsapp-channels:
//     enabled: true
//     drop_dir: data/whatsapp-drop   # optional
//     days_back: 21                  # optional, for exports that carry dates
//
// Run: node plugins.mjs run whatsapp-channels [--dry-run]

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { leadsFromPost } from './_text.mjs';

const STATE = join('data', 'whatsapp-channels-state.json');

// "05/12/2026, 9:41 pm - Name: text"  (Android export)
// "[05/12/26, 21:41:03] Name: text"   (iOS export)
// "[9:41 pm, 05/12/2026] Name: text"  (Desktop copy)
const STAMP_RE = /^‎?\[?(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)\]?\s*(?:-\s*)?|^‎?\[(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?),\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})\]\s*/i;

const PHONE_RE = /(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)|\+\d{1,3}[\s-]?\d{3,4}[\s-]?\d{3,4}[\s-]?\d{0,4}/g;
export const redactPhones = (s) => String(s || '').replace(PHONE_RE, '[phone removed]');

function toDate(d) {
  const [a, b, c] = d.split(/[/.-]/).map(Number);
  const year = c < 100 ? 2000 + c : c;
  // WhatsApp in India writes day/month; a first part above 12 confirms it.
  const t = Date.UTC(year, b - 1, a);
  return Number.isNaN(t) ? null : t;
}

/**
 * Split saved text into posts. Exported/copied chats split on their timestamp
 * lines (the sender prefix is dropped: it is a person's name, not job data).
 * Plain pasted text splits on blank-line gaps of two or more lines, or on
 * lines made only of dashes, underscores or equals signs.
 * @returns {{text:string, date:number|null}[]}
 */
export function splitPosts(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  const stamped = lines.filter(l => STAMP_RE.test(l)).length;
  if (stamped >= 1) {
    const posts = [];
    for (const line of lines) {
      const m = line.match(STAMP_RE);
      if (m) {
        const rest = line.slice(m[0].length).replace(/^[^:]{1,60}:\s/, '');
        posts.push({ text: rest, date: toDate(m[1] || m[4]) });
      } else if (posts.length) {
        posts[posts.length - 1].text += '\n' + line;
      }
    }
    return posts.filter(p => p.text.trim() && !/^<Media omitted>$|^This message was deleted$/i.test(p.text.trim()));
  }
  return String(raw).replace(/\r/g, '')
    .split(/\n\s*\n\s*\n+|\n\s*[-_=]{5,}\s*\n/)
    .map(t => ({ text: t.trim(), date: null }))
    .filter(p => p.text);
}

function readState(ctx) {
  try { return JSON.parse(readFileSync(join(ctx.dataRoot || process.cwd(), STATE), 'utf8')); } catch { return { files: {} }; }
}

export default {
  async ingest(ctx) {
    const root = ctx.dataRoot || process.cwd();
    const rel = String(ctx.settings.drop_dir || join('data', 'whatsapp-drop'));
    const dir = isAbsolute(rel) ? rel : join(root, rel);
    if (!existsSync(dir)) {
      if (!ctx.dryRun) mkdirSync(dir, { recursive: true });
      ctx.log(`whatsapp-channels: created ${dir} (skipped in --dry-run). Save channel posts there as .txt files, then run again.`);
      return [];
    }
    const since = Date.now() - Number(ctx.settings.days_back ?? 21) * 86400_000;
    const state = readState(ctx);
    const jobs = [];
    const done = {};
    for (const name of readdirSync(dir).filter(f => f.toLowerCase().endsWith('.txt'))) {
      const raw = readFileSync(join(dir, name), 'utf8');
      const hash = createHash('sha256').update(raw).digest('hex').slice(0, 16);
      if (state.files[name] === hash) continue; // unchanged since the last run
      let n = 0;
      for (const post of splitPosts(raw)) {
        if (post.date && post.date < since) continue;
        const leads = leadsFromPost(redactPhones(post.text), { sourceLabel: `WhatsApp channel (saved file ${name})` });
        n += leads.length;
        jobs.push(...leads);
      }
      done[name] = hash;
      ctx.log(`whatsapp-channels: ${name} → ${n} leads`);
    }
    if (!Object.keys(done).length) ctx.log('whatsapp-channels: no new or changed files.');
    if (!ctx.dryRun) {
      const p = join(root, STATE);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, JSON.stringify({ files: { ...state.files, ...done } }, null, 2));
    }
    return jobs;
  },
};
