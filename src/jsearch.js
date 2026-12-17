import { classify, jobLink } from './jobs.js';

export const portalCron = '19 */4 * * *';
export const portals = [
 { id: 'jsearch-linkedin', name: 'LinkedIn' },
 { id: 'jsearch-indeed', name: 'Indeed' },
 { id: 'jsearch-infojobs', name: 'InfoJobs' }
];
const dayMs = 86400_000;
const slotMs = dayMs / 6;
const fields = [
 'job_title', 'employer_name', 'job_apply_link', 'apply_options', 'job_is_remote',
 'job_location', 'job_city', 'job_state', 'job_country', 'job_posted_at_timestamp',
 'job_posted_at_datetime_utc'
];

export function planPortalSearch(now) {
 const slot = Math.floor(now / slotMs);
 const day = Math.floor(now / dayMs);
 const portal = portals[slot % portals.length];
 const secondRound = slot % 6 >= 3;
 const support = secondRound && (day + slot % portals.length) % 3 === 0;
 const place = (day + slot % portals.length) % 2 === 0 ? 'Campinas SP' : 'Curitiba PR';
 const tech = ['.NET C#', 'Node.js', 'backend full stack'][day % 3];
 const remote = !secondRound || support;
 const search = support ? 'suporte técnico remoto no Brasil'
  : remote ? 'desenvolvedor júnior ' + tech + ' remoto no Brasil'
  : 'desenvolvedor júnior ' + tech + ' em ' + place;
 return { slot, portal, search, remote };
}

function readTimestamp(row) {
 if (Number.isFinite(row.job_posted_at_timestamp) && row.job_posted_at_timestamp > 0) {
  return row.job_posted_at_timestamp * 1000;
 }
 const parsed = Date.parse(row.job_posted_at_datetime_utc);
 return Number.isFinite(parsed) ? parsed : null;
}

export function readPortalResults(payload, target, extras = '', now = Date.now()) {
 const rows = Array.isArray(payload?.data) ? payload.data : payload?.data?.jobs;
 if (!Array.isArray(rows)) throw Error('Formato inesperado do JSearch.');
 const jobs = new Map();
 for (const row of rows) {
  const title = typeof row?.job_title === 'string' ? row.job_title.trim() : '';
  if (!title || title.length > 180) continue;
  if (row.job_country && !/^(BR|Brasil|Brazil)$/i.test(row.job_country)) continue;
  const options = Array.isArray(row.apply_options) ? row.apply_options : [];
  const links = [row.job_apply_link, ...options.map(option => option?.apply_link)].map(jobLink);
  const link = links.find(candidate => candidate?.source === target.name);
  if (!link) continue;
  const publishedAt = readTimestamp(row);
  if (publishedAt !== null && (publishedAt < now - 7 * dayMs || publishedAt > now + dayMs)) continue;
  const location = (typeof row.job_location === 'string' ? row.job_location :
   [row.job_city, row.job_state].filter(value => typeof value === 'string' && value).join(', ')).slice(0, 150);
  const context = location + (row.job_is_remote === true ? ' remoto' : '');
  const fit = classify(title, context, extras);
  if (!fit) continue;
  const company = typeof row.employer_name === 'string' ? row.employer_name.trim().slice(0, 100) : '';
  jobs.set(link.id, {
   ...fit, ...link, title, company: company || 'Não informada', publishedAt,
   location: location || (fit.model === 'Remoto' ? 'Brasil' : fit.location)
  });
 }
 return { listings: rows.length, jobs: [...jobs.values()] };
}

export async function synchronizePortals(env, now = Date.now()) {
 if (!env.JSEARCH_API_KEY?.trim()) return { status: 'unconfigured' };
 const db = env.DB;
 const plan = planPortalSearch(now);
 const claim = await db.prepare(
  "INSERT INTO state VALUES ('jsearch-slot',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(state.value AS INTEGER) < ?"
 ).bind(String(plan.slot), plan.slot).run();
 if (!claim.meta.changes) return { status: 'already-checked' };

 const query = new URLSearchParams({
  query: plan.search + ' via ' + plan.portal.name, country: 'br', language: 'pt',
  date_posted: 'week', num_pages: '1', fields: fields.join(',')
 });
 if (plan.remote) query.set('work_from_home', 'true');
 let report;
 try {
  const response = await fetch('https://api.openwebninja.com/jsearch/search-v2?' + query, {
   headers: { Accept: 'application/json', 'x-api-key': env.JSEARCH_API_KEY.trim() },
   signal: AbortSignal.timeout(60_000)
  });
  if (!response.ok) throw Error('JSearch HTTP ' + response.status);
  report = readPortalResults(await response.json(), plan.portal, env.EXTRA_KEYWORDS, now);
 } catch (error) {
  console.warn('JSearch:', plan.portal.id, /^JSearch HTTP \d{3}$/.test(error.message) ? error.message : 'falha na resposta');
 }

 const writes = (report?.jobs || []).map(job => db.prepare(
  "INSERT INTO jobs (id,title,company,location,model,source,url,reason,keywords,discovered_at,channel,published_at) " +
  "VALUES (?,?,?,?,?,?,?,?,?,?,'direct',?) ON CONFLICT(id) DO UPDATE SET published_at=COALESCE(jobs.published_at,excluded.published_at)"
 ).bind(job.id, job.title, job.company, job.location, job.model, job.source, job.url, job.reason, JSON.stringify(job.keywords), now, job.publishedAt));
 writes.push(db.prepare(
  'INSERT INTO direct_checks VALUES (?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET checked_at=excluded.checked_at,status=excluded.status,listings=excluded.listings,matches=excluded.matches'
 ).bind(plan.portal.id, now, report ? 'ok' : 'error', report?.listings ?? 0, report?.jobs.length ?? 0));
 await db.batch(writes);
 return { status: report ? 'ok' : 'error', portal: plan.portal.name, matches: report?.jobs.length ?? 0 };
}
