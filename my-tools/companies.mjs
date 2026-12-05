#!/usr/bin/env node
// companies.mjs — my target-company list → scanner + outreach tracker.
//
// Source: data/companies/all-companies.csv, built from my Google Sheet. Everything
// this writes is user data under data/, which git ignores.
//
//   node my-tools/companies.mjs fetch --sheet <spreadsheet-id>  # needs "Anyone with the link: Viewer"; id is remembered
//   node my-tools/companies.mjs import                # (re)build outreach.tsv + companies.yml, keeps statuses
//   node my-tools/companies.mjs next [--n 10] [--priority 1,2] [--sheet Ahmedabad]
//   node my-tools/companies.mjs show "<company>"
//   node my-tools/companies.mjs mark "<company>" --status sent [--contact "Name"] [--email a@b.c] [--channel email|linkedin] [--note "..."]
//   node my-tools/companies.mjs mark "<company>" --status ""          # clear the status
//   node my-tools/companies.mjs due                    # follow-ups due today or earlier
//   node my-tools/companies.mjs stats
//
// Statuses: (blank) → researched → drafted → sent → replied | no-reply | applied | skip
// Marking "sent" stamps Date sent and sets Follow-up on to +7 days (--follow-up-days N).
// This script never sends anything. It only records what I did.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getCareerOpsRoot } from '../path-resolver.mjs';

const ROOT = getCareerOpsRoot();
const DIR = join(ROOT, 'data', 'companies');
const CSV = join(DIR, 'all-companies.csv');
const TSV = join(DIR, 'outreach.tsv');
const YML = join(DIR, 'companies.yml');

const COLS = ['Company', 'Sheets', 'Priority', 'Website', 'Location', 'What they do', 'Intern signal', 'Signal details',
  'Status', 'Channel', 'Contact name', 'Contact email', 'Contact LinkedIn', 'Date drafted', 'Date sent', 'Follow-up on', 'Notes'];
const STATUSES = ['', 'researched', 'drafted', 'sent', 'replied', 'no-reply', 'applied', 'skip'];

export function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(Boolean));
}

const keyOf = (name) => name.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);

function readTracker() {
  if (!existsSync(TSV)) return [];
  const [head, ...lines] = readFileSync(TSV, 'utf8').split('\n').filter(Boolean);
  const h = head.split('\t');
  return lines.map(l => Object.fromEntries(h.map((k, i) => [k, l.split('\t')[i] ?? ''])));
}

function writeTracker(rows) {
  mkdirSync(DIR, { recursive: true });
  const out = [COLS.join('\t'), ...rows.map(r => COLS.map(c => clean(r[c])).join('\t'))].join('\n') + '\n';
  writeFileSync(TSV + '.tmp', out);
  renameSync(TSV + '.tmp', TSV);
}

const prio = (r) => Number(String(r.Priority).match(/\d/)?.[0] || 9);

function importCsv() {
  if (!existsSync(CSV)) throw new Error(`missing ${CSV}: export the sheet first (my-tools/README.md)`);
  const [head, ...rows] = parseCsv(readFileSync(CSV, 'utf8'));
  const ix = (n) => head.indexOf(n);
  const existing = new Map(readTracker().map(r => [keyOf(r.Company), r]));
  const merged = new Map();
  for (const r of rows) {
    const name = clean(r[ix('Company')]);
    if (!name) continue;
    const k = keyOf(name);
    const sheet = clean(r[ix('Sheet')]);
    const base = merged.get(k) || existing.get(k) || {};
    const prev = merged.get(k);
    merged.set(k, {
      ...base,
      Company: prev?.Company || name,
      Sheets: [...new Set([...(prev?.Sheets || '').split(', ').filter(Boolean), sheet])].join(', '),
      // Lowest number = highest priority wins when a company sits in two tabs.
      Priority: prev && prio(prev) <= prio({ Priority: r[ix('Priority')] }) ? prev.Priority : clean(r[ix('Priority')]),
      Website: prev?.Website || clean(r[ix('Website')]),
      Location: prev?.Location || clean(r[ix('Location')]),
      'What they do': prev?.['What they do'] || clean(r[ix('What they do')]),
      'Intern signal': prev?.['Intern signal'] || clean(r[ix('Intern signal')]),
      'Signal details': prev?.['Signal details'] || clean(r[ix('Signal details and source')]),
    });
  }
  const list = [...merged.values()].sort((a, b) => prio(a) - prio(b) || a.Company.localeCompare(b.Company));
  writeTracker(list);
  // discover-ats input: names (and websites as a hint). Workday hints can be added by hand.
  const yml = ['# Generated by my-tools/companies.mjs import. Input for: node discover-ats.mjs --in data/companies/companies.yml', 'companies:'];
  for (const c of list) {
    yml.push(`  - name: ${JSON.stringify(c.Company.replace(/\s*\(.*?\)\s*/g, ' ').trim())}`);
    if (c.Website) yml.push(`    website: ${JSON.stringify(c.Website)}`);
  }
  writeFileSync(YML, yml.join('\n') + '\n');
  const kept = list.filter(r => r.Status).length;
  console.log(`✓ ${list.length} companies (${rows.length} sheet rows, duplicates merged) → ${TSV}`);
  console.log(`  kept outreach status on ${kept}; wrote ${YML} for discover-ats`);
}

// The four tabs of my sheet. The third column is "India offices" in three tabs
// and "Tier and location" in the Ahmedabad tab, so columns are read by position.
const TABS = [
  { gid: 0, name: 'MNCs & Large Tech', file: 'mnc-large-tech.csv' },
  { gid: 1, name: 'Reputed Mid-size', file: 'reputed-mid-size.csv' },
  { gid: 2, name: 'Lesser-known', file: 'lesser-known.csv' },
  { gid: 3, name: 'Ahmedabad', file: 'ahmedabad.csv' },
];
const SOURCE = join(DIR, 'source.json');

async function fetchSheet(args) {
  let id = flag(args, 'sheet');
  if (!id && existsSync(SOURCE)) id = JSON.parse(readFileSync(SOURCE, 'utf8')).sheet;
  if (!id) throw new Error('pass --sheet <spreadsheet-id> (the long id in the sheet URL)');
  mkdirSync(DIR, { recursive: true });
  const all = [['Sheet', 'Company', 'What they do', 'Location', 'Website', 'Intern signal', 'Signal details and source', 'Priority']];
  for (const t of TABS) {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=csv&gid=${t.gid}`);
    const text = await res.text();
    if (!res.ok || /^\s*<!DOCTYPE/i.test(text)) {
      throw new Error('Google returned a sign-in page: set the sheet to "Anyone with the link: Viewer", or ask the agent to re-export it with the Google Sheets connector');
    }
    writeFileSync(join(DIR, t.file), text);
    const [, ...rows] = parseCsv(text);
    for (const r of rows) if (clean(r[0])) all.push([t.name, ...Array.from({ length: 7 }, (_, i) => clean(r[i]))]);
    console.log(`  ${t.name}: ${rows.length} rows`);
  }
  const esc = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  writeFileSync(CSV, all.map(r => r.map(esc).join(',')).join('\n') + '\n');
  writeFileSync(SOURCE, JSON.stringify({ sheet: id }, null, 2));
  console.log(`✓ ${all.length - 1} rows → ${CSV}. Now run: node my-tools/companies.mjs import`);
}

function find(rows, name) {
  const k = keyOf(name);
  const hit = rows.filter(r => keyOf(r.Company) === k);
  if (hit.length === 1) return hit[0];
  const fuzzy = rows.filter(r => keyOf(r.Company).includes(k));
  if (fuzzy.length === 1) return fuzzy[0];
  throw new Error(fuzzy.length ? `"${name}" matches ${fuzzy.map(r => r.Company).join(', ')}` : `no company "${name}"`);
}

function flag(args, name, def = '') {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] ?? '' : def;
}

function printRows(rows) {
  for (const r of rows) {
    console.log(`${r.Priority.padEnd(14)} ${r.Company.padEnd(36)} ${(r.Status || '-').padEnd(10)} ${r.Website || '(no site)'}  [${r.Sheets}]`);
    if (r['Signal details']) console.log(`${''.padEnd(15)}${r['Signal details'].slice(0, 140)}`);
  }
}

async function main(argv) {
  const [cmd, ...args] = argv;
  if (cmd === 'fetch') return fetchSheet(args);
  if (cmd === 'import') return importCsv();
  const rows = readTracker();
  if (!rows.length) throw new Error('no outreach.tsv yet: run `node my-tools/companies.mjs import`');
  if (cmd === 'next') {
    const n = Number(flag(args, 'n', '10'));
    const ps = flag(args, 'priority', '1,2,3,4').split(',').map(Number);
    const sheet = flag(args, 'sheet').toLowerCase();
    printRows(rows.filter(r => !r.Status && ps.includes(prio(r)) && (!sheet || r.Sheets.toLowerCase().includes(sheet))).slice(0, n));
  } else if (cmd === 'show') {
    const r = find(rows, args[0] || '');
    for (const c of COLS) if (r[c]) console.log(`${c.padEnd(16)} ${r[c]}`);
  } else if (cmd === 'mark') {
    const r = find(rows, args[0] || '');
    const status = flag(args, 'status');
    if (args.includes('--status') && !status) { r.Status = ''; r['Follow-up on'] = ''; }
    if (status && !STATUSES.includes(status)) throw new Error(`status must be one of: ${STATUSES.filter(Boolean).join(', ')}`);
    if (status) r.Status = status;
    if (status === 'drafted') r['Date drafted'] = today();
    if (status === 'sent') { r['Date sent'] = today(); r['Follow-up on'] = addDays(today(), Number(flag(args, 'follow-up-days', '7'))); }
    for (const [f, c] of [['contact', 'Contact name'], ['email', 'Contact email'], ['linkedin', 'Contact LinkedIn'], ['channel', 'Channel']]) {
      const v = flag(args, f); if (v) r[c] = v;
    }
    const note = flag(args, 'note');
    if (note) r.Notes = [r.Notes, `${today()}: ${note}`].filter(Boolean).join(' | ');
    writeTracker(rows);
    console.log(`✓ ${r.Company}: ${r.Status || '(no status)'}${r['Follow-up on'] ? `, follow up on ${r['Follow-up on']}` : ''}`);
  } else if (cmd === 'due') {
    printRows(rows.filter(r => r.Status === 'sent' && r['Follow-up on'] && r['Follow-up on'] <= today()));
  } else if (cmd === 'stats') {
    const by = (f) => rows.reduce((m, r) => (m[f(r) || '(none)'] = (m[f(r) || '(none)'] || 0) + 1, m), {});
    console.log('By status:', by(r => r.Status));
    console.log('By priority:', by(r => r.Priority));
  } else {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 18).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  }
}

main(process.argv.slice(2)).catch((e) => { console.error(`✗ ${e.message}`); process.exit(1); });
