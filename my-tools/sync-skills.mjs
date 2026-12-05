#!/usr/bin/env node
// sync-skills.mjs — copy my skills from .agents/skills/ (the source) into every
// CLI's project skill folder. Windows checkouts can't use the repo's symlinks,
// so each CLI gets a real copy.
//
//   node my-tools/sync-skills.mjs          # copy
//   node my-tools/sync-skills.mjs --check  # exit 1 if any copy differs
//
// .agents/skills is read directly by Codex, Cursor, Pi and Oh My Pi.

import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS = ['career-plugins'];
const TARGETS = ['.antigravitycli', '.claude', '.opencode', '.qwen', '.grok', '.kimi'];
const check = process.argv.includes('--check');

let stale = 0;
for (const skill of SKILLS) {
  const src = join(ROOT, '.agents', 'skills', skill, 'SKILL.md');
  const body = readFileSync(src, 'utf8');
  for (const t of TARGETS) {
    const dst = join(ROOT, t, 'skills', skill, 'SKILL.md');
    const same = existsSync(dst) && readFileSync(dst, 'utf8') === body;
    if (same) continue;
    stale++;
    if (check) { console.log(`✗ out of date: ${t}/skills/${skill}/SKILL.md`); continue; }
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    console.log(`✓ ${t}/skills/${skill}/SKILL.md`);
  }
}
if (check && stale) process.exit(1);
if (!stale) console.log('✓ all skill copies up to date');
