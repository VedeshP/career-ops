// @ts-check
// Shared text helpers for turning a free-text post (a video description, a
// channel message, a search snippet) into job leads. Kept identical in each of
// the three personal plugins, because a plugin directory must be self-contained
// (its files are hashed for tamper detection).
//
// Everything here is PURE: no network, no file system. The post text is
// untrusted third-party content: it is only parsed for links and names, never
// followed as instructions.

const URL_RE = /https?:\/\/[^\s<>"'`)\]}]+/gi;

// Links that are never a job posting: social profiles, chat invites, app
// stores, video sites, donation and course-selling pages.
const JUNK_HOSTS = [
  'youtube.com', 'youtu.be', 'instagram.com', 'facebook.com', 'fb.me', 'twitter.com', 'x.com',
  't.me', 'telegram.me', 'telegram.dog', 'wa.me', 'whatsapp.com', 'chat.whatsapp.com',
  'discord.gg', 'discord.com', 'play.google.com', 'apps.apple.com', 'topmate.io',
  'patreon.com', 'buymeacoffee.com', 'razorpay.me', 'rzp.io', 'paytm.me', 'upi.link',
  'amzn.to', 'amazon.in', 'flipkart.com', 'spotify.com', 'threads.net', 'pinterest.com',
];

// LinkedIn profile/company pages are people, not postings. Posts and job views are kept.
const JUNK_PATHS = [/linkedin\.com\/(in|company|school|newsletters)\//i];

// Words that mark a lead as worth a look. Matched case-insensitively on word starts.
// Only words that announce an opening: "developer" or "apply" alone also fill
// every tutorial description.
export const JOB_WORDS = [
  'hiring', 'intern', 'interns', 'internship', 'off campus', 'off-campus', 'freshers', 'fresher',
  'vacancy', 'vacancies', 'job opening', 'openings', 'recruitment', 'hiring drive',
  'walk-in', 'trainee', 'ppo', 'apply now', 'apply link', 'apply here', 'job alert',
];

// Red flags in Indian job channels: a real employer never charges to apply.
const FEE_RE = /(registration|application|processing|security|training)\s*(fee|charges?)|pay\s*(rs\.?|₹|inr)\s*\d|deposit|refundable/i;

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

function isJunk(url) {
  const h = hostOf(url);
  if (!h) return true;
  if (JUNK_HOSTS.some(j => h === j || h.endsWith('.' + j))) return true;
  return JUNK_PATHS.some(re => re.test(url));
}

/** Strip trailing punctuation and common tracking parameters. */
export function cleanUrl(raw) {
  let u = raw.replace(/[.,;:!?*_~]+$/, '');
  try {
    const url = new URL(u);
    for (const k of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|igshid|si$|ref_src)/i.test(k)) url.searchParams.delete(k);
    }
    return url.toString();
  } catch { return ''; }
}

/** Every distinct, non-junk https link in the text, in order of appearance. */
export function jobLinks(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').match(URL_RE) || []) {
    const u = cleanUrl(m);
    if (!u || isJunk(u) || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

export function looksLikeJob(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  return JOB_WORDS.some(w => t.includes(` ${w}`) || t.includes(`#${w.replace(/\s/g, '')}`));
}

export function hasFeeRedFlag(text) { return FEE_RE.test(String(text || '')); }

/** Lines of the post that sit right before (or on) the line holding a link. */
function contextLines(text, url) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim());
  const i = lines.findIndex(l => l.includes(url) || l.includes(url.replace(/\/$/, '')));
  if (i < 0) return [];
  return [lines[i], lines[i - 1], lines[i - 2]].filter(Boolean);
}

const FIELD_RE = {
  company: /^(?:🏢|🏦|🏭)?\s*\*?(?:company(?:\s*name)?|organi[sz]ation|employer)\*?\s*[:\-–]\s*\*?(.+?)\*?$/im,
  role: /^(?:💼|👨‍💻|🧑‍💻)?\s*\*?(?:role|position|job\s*role|designation|post|profile|job\s*title)\*?\s*[:\-–]\s*\*?(.+?)\*?$/im,
  location: /^(?:📍)?\s*\*?(?:location|job\s*location|work\s*location)\*?\s*[:\-–]\s*\*?(.+?)\*?$/im,
};

const tidy = (s) => String(s || '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);

/**
 * Best-effort {company, role, location} from a post. Never guesses an employer
 * from thin air: a field is filled only when the post states it.
 */
export function readFields(text) {
  const t = String(text || '');
  let company = tidy(t.match(FIELD_RE.company)?.[1]);
  let role = tidy(t.match(FIELD_RE.role)?.[1]);
  const location = tidy(t.match(FIELD_RE.location)?.[1]);
  if (!company || !role) {
    // "Acme is hiring SDE Interns" / "Acme hiring for Backend Intern"
    const m = t.match(/([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})\s+(?:is\s+)?hiring(?:\s+for)?\s*[:\-–]?\s*([^\n.!|]{3,80})/);
    // "We're hiring", "Now hiring", "Urgently hiring": the subject is not an employer.
    const notEmployer = /^(we|we're|were|we are|i|i'm|im|i am|now|still|actively|urgently|currently|is|are|also|team|our team|my team)$/i;
    if (m && !notEmployer.test(m[1].trim())) { company ||= tidy(m[1]); role ||= tidy(m[2]); }
    else if (m) role ||= tidy(m[2]);
  }
  if (!role) {
    const m = t.match(/\b((?:SDE|Software|Backend|Back-end|Frontend|Full[\s-]?Stack|AI|ML|Data|Python|Java|DevOps|Cloud|Graduate)[\w\s/&+-]{0,40}?(?:Intern(?:ship)?|Engineer|Developer|Trainee|Analyst))\b/i);
    if (m) role = tidy(m[1]);
  }
  // "SDE Interns at Razorpay #hiring" → "SDE Interns"
  role = tidy(role.replace(/#\S+/g, '').replace(/\s+(?:at|@|in|with|for)\s+.*$/i, ''));
  return { company, role, location };
}

/** Company guess from the link's domain, only for an employer's own site. */
export function companyFromUrl(url) {
  const h = hostOf(url);
  const ats = h.match(/^(?:boards|job-boards|jobs)\.(?:greenhouse\.io|lever\.co|ashbyhq\.com)$/) ? new URL(url).pathname.split('/')[1] : '';
  if (ats) return ats;
  const wd = h.match(/^([a-z0-9-]+)\.(?:wd\d+\.myworkdayjobs\.com|keka\.com|darwinbox\.in|zohorecruit\.(?:com|in)|freshteam\.com|recruitee\.com|breezy\.hr|workable\.com)$/);
  if (wd) return wd[1];
  return '';
}

/**
 * Turn one post into Job leads: one per job link. `source` is the permalink of
 * the post itself (kept in the description for provenance).
 * @returns {{title:string,url:string,company:string,location:string,description:string}[]}
 */
export function leadsFromPost(text, { source = '', sourceLabel = '', fallbackTitle = '' } = {}) {
  const body = String(text || '');
  if (!looksLikeJob(body) && !looksLikeJob(fallbackTitle)) return [];
  const links = jobLinks(body);
  if (!links.length) return [];
  const post = readFields(body);
  const fee = hasFeeRedFlag(body);
  const multi = links.length > 1;
  return links.map((url) => {
    // In a digest of several jobs, read the fields next to each link instead.
    const near = multi ? readFields(contextLines(body, url).join('\n')) : post;
    const company = near.company || (multi ? '' : post.company) || companyFromUrl(url);
    const role = near.role || (multi ? '' : post.role) || tidy(fallbackTitle) || 'Job lead';
    const header = [
      fee ? '⚠ Post mentions a fee or deposit: real employers never charge to apply. Treat as a scam signal (Block G).' : '',
      sourceLabel ? `Found via ${sourceLabel}.` : '',
      source ? `Source: ${source}` : '',
      'Channel lead: confirm the role on the employer\'s own careers page before applying.',
    ].filter(Boolean);
    const description = `${header.join('\n')}\n\n${body.slice(0, 2000)}`;
    return { title: role, url, company, location: near.location || post.location || '', description };
  });
}
