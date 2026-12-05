import assert from 'node:assert';
import { buildQuery, resultToJob } from '../index.mjs';

assert.match(buildQuery('SDE intern', ['India']), /^site:linkedin\.com\/posts .*"SDE intern" "India"$/);
const job = resultToJob({
  title: "Asha R. on LinkedIn: We're hiring SDE Interns at Razorpay #hiring",
  link: 'https://www.linkedin.com/posts/asha-r_hiring-activity-7123-abcd?utm_source=share',
  snippet: "We're hiring SDE Interns at Razorpay for a 6 month internship in Bengaluru. DM me.",
  date: '2 days ago',
}, 'SDE intern');
assert.equal(job.url, 'https://www.linkedin.com/posts/asha-r_hiring-activity-7123-abcd');
assert.equal(job.company, 'Razorpay');
assert.match(job.description, /by Asha R\./);
assert.equal(resultToJob({ title: 'x', link: 'https://www.linkedin.com/in/asha' }, 'k'), null, 'profiles are not posts');
console.log('✓ linkedin-posts parse ok');
