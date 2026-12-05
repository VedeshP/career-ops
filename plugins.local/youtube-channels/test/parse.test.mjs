import assert from 'node:assert';
import { parseFeed } from '../index.mjs';
import { leadsFromPost, jobLinks } from '../_text.mjs';

const xml = `<feed><title>Jobs Daily</title><entry><yt:videoId>abc</yt:videoId><title>Acme hiring SDE Intern | Off campus 2027</title>
<link rel="alternate" href="https://www.youtube.com/watch?v=abc"/><published>2026-12-04T10:00:00+00:00</published>
<media:group><media:description>Company: Acme Labs
Role: SDE Intern
Location: Bengaluru
Apply: https://boards.greenhouse.io/acme/jobs/123?utm_source=yt
Join telegram https://t.me/jobs  insta https://instagram.com/x</media:description></media:group></entry></feed>`;
const [v] = parseFeed(xml);
assert.equal(v.channel, 'Jobs Daily');
assert.equal(v.id, 'abc');
const leads = leadsFromPost(`${v.title}\n${v.description}`, { source: v.url, fallbackTitle: v.title });
assert.equal(leads.length, 1, 'social links dropped, one job link kept');
assert.equal(leads[0].url, 'https://boards.greenhouse.io/acme/jobs/123', 'tracking params stripped');
assert.equal(leads[0].company, 'Acme Labs');
assert.equal(leads[0].title, 'SDE Intern');
assert.equal(leads[0].location, 'Bengaluru');
assert.match(leads[0].description, /Source: https:\/\/www\.youtube\.com\/watch\?v=abc/);

assert.deepEqual(leadsFromPost('My vlog https://example.com/blog'), [], 'non-job post yields nothing');
assert.equal(jobLinks('see https://linkedin.com/in/someone and https://jobs.lever.co/x/1.').length, 1);
assert.match(leadsFromPost('Hiring intern, pay registration fee Rs 500 https://x.example/apply')[0].description, /fee/);
console.log('✓ youtube-channels parse ok');
