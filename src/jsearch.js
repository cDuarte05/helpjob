import { classify, jobLink } from './jobs.js';

export const portalCron = '19 */4 * * *';
export const portalCheckId = 'jsearch';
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
 const alternate = day % 2 === 1;
 const searches = [
  { search: 'desenvolvedor júnior em ' + (alternate ? 'Campinas SP' : 'Curitiba PR'), pages: 2 },
  null,
  { search: alternate ? 'suporte técnico remoto no Brasil' : 'service desk remoto Brasil', pages: 1 },
  { search: alternate ? 'software engineer junior remoto Brasil' : 'front-end júnior remoto no Brasil', pages: 1 },
  { search: 'desenvolvedor júnior remoto no Brasil', pages: 2 },
  null
 ];
 const search = searches[slot % searches.length];
 return search ? { slot, ...search } : null;
}

function partnerJobLink(raw) {
 let url;
 try { url = new URL(raw); } catch { return null; }
 if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
 const { hostname, pathname } = url;
 const gupy = /^[a-z0-9-]+\.gupy\.io$/i.test(hostname) && /^\/jobs\/(\d+)\/?$/.exec(pathname);
 if (gupy) return { id: 'Gupy:' + gupy[1], source: 'Gupy', url: url.origin + '/jobs/' + gupy[1] };
 const solides = hostname === 'vagas.solides.com.br' && /^\/vaga\/(\d+)\/?$/.exec(pathname);
 if (solides) return { id: 'Sólides:' + solides[1], source: 'Sólides', url: url.origin + '/vaga/' + solides[1] };
 const glassdoor = /^(?:www\.)?glassdoor\.com\.br$/.test(hostname) && /^\/job-listing\/[^/]+\.htm$/.test(pathname);
 if (glassdoor) {
  const listingId = url.searchParams.get('jl');
  const id = /^\d+$/.test(listingId || '') ? listingId : pathname.toLowerCase();
  return { id: 'Glassdoor:' + id, source: 'Glassdoor', url: url.origin + pathname + (/^\d+$/.test(listingId || '') ? '?jl=' + listingId : '') };
 }
 return null;
}

function readTimestamp(row) {
 if (Number.isFinite(row.job_posted_at_timestamp) && row.job_posted_at_timestamp > 0) {
  return row.job_posted_at_timestamp * 1000;
 }
 const parsed = Date.parse(row.job_posted_at_datetime_utc);
 return Number.isFinite(parsed) ? parsed : null;
}

export function readPortalResults(payload, extras = '', now = Date.now(), source) {
 const rows = Array.isArray(payload?.data) ? payload.data : payload?.data?.jobs;
 if (!Array.isArray(rows)) throw Error('Formato inesperado do JSearch.');
 const jobs = new Map();
 for (const row of rows) {
  const title = typeof row?.job_title === 'string' ? row.job_title.trim() : '';
  if (!title || title.length > 180) continue;
  if (row.job_country && !/^(BR|Brasil|Brazil)$/i.test(row.job_country)) continue;
  const options = Array.isArray(row.apply_options) ? row.apply_options : [];
  const links = [row.job_apply_link, ...options.map(option => option?.apply_link)];
  const link = links.map(jobLink).find(candidate => candidate && (!source || candidate.source === source))
   || (!source && links.map(partnerJobLink).find(Boolean));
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
 if (!plan) return { status: 'waiting' };
 const claim = await db.prepare(
  "INSERT INTO state VALUES ('jsearch-slot',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(state.value AS INTEGER) < ?"
 ).bind(String(plan.slot), plan.slot).run();
 if (!claim.meta.changes) return { status: 'already-checked' };

 const query = new URLSearchParams({
  query: plan.search, country: 'br',
  date_posted: 'week', num_pages: String(plan.pages), fields: fields.join(',')
 });
 let report;
 try {
  const response = await fetch('https://api.openwebninja.com/jsearch/search-v2?' + query, {
   headers: { Accept: 'application/json', 'x-api-key': env.JSEARCH_API_KEY.trim() },
   signal: AbortSignal.timeout(60_000)
  });
  if (!response.ok) throw Error('JSearch HTTP ' + response.status);
  report = readPortalResults(await response.json(), env.EXTRA_KEYWORDS, now);
 } catch (error) {
  console.warn('JSearch:', /^JSearch HTTP \d{3}$/.test(error.message) ? error.message : 'falha na resposta');
 }

 return recordPortalCheck(db, portalCheckId, now, report);
}

export async function recordPortalCheck(db, sourceId, now, report, status = report ? 'ok' : 'error') {
 const writes = (report?.jobs || []).map(job => db.prepare(
  "INSERT INTO jobs (id,title,company,location,model,source,url,reason,keywords,discovered_at,channel,published_at) " +
  "VALUES (?,?,?,?,?,?,?,?,?,?,'direct',?) ON CONFLICT(id) DO UPDATE SET published_at=COALESCE(jobs.published_at,excluded.published_at)"
 ).bind(job.id, job.title, job.company, job.location, job.model, job.source, job.url, job.reason, JSON.stringify(job.keywords), now, job.publishedAt));
 writes.push(db.prepare(
  'INSERT INTO direct_checks VALUES (?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET checked_at=excluded.checked_at,status=excluded.status,listings=excluded.listings,matches=excluded.matches'
 ).bind(sourceId, now, report ? 'ok' : 'error', report?.listings ?? 0, report?.jobs.length ?? 0));
 await db.batch(writes);
 return { status, listings: report?.listings ?? 0, matches: report?.jobs.length ?? 0 };
}
