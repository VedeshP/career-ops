import assert from 'node:assert';
import { splitPosts, redactPhones } from '../index.mjs';
import { leadsFromPost } from '../_text.mjs';

const android = `05/12/2026, 9:41 pm - Me: 🏢 Company: Zeta
💼 Role: Backend Intern
📍 Location: Bengaluru
Apply here: https://zeta.keka.com/careers/jobdetails/42
05/12/2026, 9:45 pm - Me: <Media omitted>
05/12/2026, 9:50 pm - Me: Good morning everyone`;
const posts = splitPosts(android);
assert.equal(posts.length, 2, 'media placeholder dropped, sender prefix stripped');
assert.ok(!posts[0].text.startsWith('Me:'));
const leads = leadsFromPost(posts[0].text);
assert.equal(leads[0].company, 'Zeta');
assert.equal(leads[0].title, 'Backend Intern');

const pasted = `Infosys hiring Software Engineer Intern
Apply: https://career.infosys.com/job/1


Contact HR +91 98765 43210 for queries. Hiring freshers https://forms.gle/abc`;
const p2 = splitPosts(pasted);
assert.equal(p2.length, 2, 'blank-line gap splits pasted posts');
assert.ok(!redactPhones(p2[1].text).includes('98765'), 'phone number redacted');
assert.equal(leadsFromPost(p2[0].text)[0].company, 'Infosys');

const ios = `[05/12/26, 21:41:03] Krishan: Wipro hiring Developer Trainee https://careers.wipro.com/x`;
assert.equal(splitPosts(ios).length, 1);
console.log('✓ whatsapp-channels parse ok');
