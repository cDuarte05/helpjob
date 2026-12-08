import { classify } from './jobs.js';
import { boardEndpoint, boardJob, jobicyAvailability, nextBoardCursor } from './boards.js';

export const sources = [
 { id: 'sezzle', name: 'Sezzle', provider: 'greenhouse' },
 { id: 'backend-br/vagas', name: 'Backend Brasil', provider: 'github' },
 { id: 'agibank', name: 'Agibank', provider: 'greenhouse' },
 { id: 'inter', name: 'Inter', provider: 'greenhouse' },
 { id: 'ebanx', name: 'EBANX', provider: 'greenhouse' },
 { id: 'abinbev', name: 'AB InBev', provider: 'greenhouse' },
 { id: 'vtex', name: 'VTEX', provider: 'greenhouse' },
 { id: 'jobicy', name: 'Jobicy', provider: 'jobicy' },
 { id: 'himalayas-dev', name: 'Himalayas · Desenvolvimento', provider: 'himalayas', query: 'software developer' },
 { id: 'himalayas-support', name: 'Himalayas · Suporte', provider: 'himalayas', query: 'technical support' }
];

const isJobBoard = source => ['jobicy', 'himalayas'].includes(source.provider);
const ghMaxAge = 45 * 86400 * 1000;
const eligibleRegion = /\b(brasil|brazil|latam|am[eé]rica latina|latin america|worldwide|anywhere in the world|global remote|campinas|curitiba|sumar[eé]|valinhos|vinhedo|hortol[aâ]ndia|paul[ií]nia|indaiatuba|pinhais|colombo|arauc[aá]ria|s[aã]o jos[eé] dos pinhais|campo largo)\b/i;

export function sourceUrl(source) {
 if (source.provider === 'jobicy') return 'https://jobicy.com/jobs';
 if (source.provider === 'himalayas') return 'https://himalayas.app/jobs';
 return source.provider === 'github'
  ? 'https://github.com/' + source.id + '/issues?q=is%3Aissue+is%3Aopen+label%3Averificada'
  : 'https://job-boards.greenhouse.io/' + source.id;
}
function endpoint(source, now, cursor) {
 if (isJobBoard(source)) return boardEndpoint(source, cursor);
 if (source.provider === 'greenhouse') {
  return 'https://boards-api.greenhouse.io/v1/boards/' + source.id + '/jobs';
 }
 const params = new URLSearchParams({
  state: 'open', labels: 'verificada', sort: 'updated', direction: 'desc',
  per_page: '30', since: new Date(now - ghMaxAge).toISOString()
 });
 return 'https://api.github.com/repos/' + source.id + '/issues?' + params;
}
function greenhouseJob(row, source, extras) {
 const ref = String(row.id);
 const location = row.location?.name?.trim();
 const title = row.title?.trim();
 if (!/^\d+$/.test(ref) || !title || title.length > 180 || !location || !eligibleRegion.test(location)) return null;
 const fit = classify(title, location, extras);
 if (!fit) return null;
 return {
  ...fit, id: 'greenhouse:' + source.id + ':' + ref,
  source: source.name, company: source.name, location, title,
  url: 'https://job-boards.greenhouse.io/' + source.id + '/jobs/' + ref
 };
}
function githubJob(row, source, extras, now) {
 if (row.pull_request || row.state !== 'open' || !Number.isSafeInteger(row.number) || row.number < 1) return null;
 const updatedAt = Date.parse(row.updated_at);
 if (!Number.isFinite(updatedAt) || updatedAt < now - ghMaxAge) return null;
 const title = row.title?.trim();
 if (!title || title.length > 180) return null;
 const labels = (row.labels || []).map(label => typeof label === 'string' ? label : label.name).filter(Boolean);
 if (!labels.includes('verificada') || labels.some(label => /^(pleno|s[eê]nior|especialista|staff)$/i.test(label))) return null;
 const fit = classify(title, labels.join(' '), extras);
 if (!fit) return null;
 const company = (row.body || '').slice(0, 6000).match(/^#{2,4}\s+(?:empresa|company)\s*\r?\n+\s*([^\r\n]{2,100})/im)?.[1]?.trim()
  || title.match(/\s+(?:na|at|@)\s+([^\r\n]{2,100})$/i)?.[1]?.trim()
  || 'Não informada';
 return {
  ...fit, id: 'github:' + source.id + ':' + row.number,
  source: source.name, company, title,
  url: 'https://github.com/' + source.id + '/issues/' + row.number
 };
}
export function directJobs(source, payload, extras = '', now = Date.now()) {
 const rows = source.provider === 'github' ? payload : payload.jobs;
 if (!Array.isArray(rows)) throw Error('Formato inesperado da fonte pública.');
 const jobs = new Map();
 for (const row of rows) {
  if (!row || typeof row !== 'object') continue;
  const job = isJobBoard(source) ? boardJob(row, source, extras, now)
   : source.provider === 'github' ? githubJob(row, source, extras, now)
   : greenhouseJob(row, source, extras);
  if (job) jobs.set(job.id, job);
 }
 return { listings: rows.length, jobs: [...jobs.values()] };
}

export async function synchronizeDirect(env) {
 const db = env.DB;
 const now = Date.now();
 const lease = String(now + 120_000);
 const lock = await db.prepare(
  "INSERT INTO state VALUES ('direct-lease',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(state.value AS INTEGER) < ?"
 ).bind(lease, now).run();
 if (!lock.meta.changes) return;
 try {
  const current = await db.prepare("SELECT value FROM state WHERE key='direct-cursor'").first('value');
  const index = (Number(current) || 0) % sources.length;
  const source = sources[index];
  const cursorKey = 'board-cursor:' + source.id;
  const cursor = isJobBoard(source)
   ? await db.prepare('SELECT value FROM state WHERE key=?').bind(cursorKey).first('value') || '' : '';
  let report, nextPage;
  try {
   const response = await fetch(endpoint(source, now, cursor), {
    headers: { Accept: 'application/json', 'User-Agent': 'HelpJob vacancy monitor' },
    signal: AbortSignal.timeout(10_000)
   });
   if (!response.ok) {
    if (response.status === 400 && cursor) nextPage = '';
    throw Error('Fonte pública: HTTP ' + response.status);
   }
   const payload = await response.json();
   report = directJobs(source, payload, env.EXTRA_KEYWORDS, now);
   if (isJobBoard(source)) nextPage = nextBoardCursor(source, cursor, payload);
  } catch { report = null; }

  const writes = [];
  for (const job of report?.jobs || []) {
   const values = [job.id, job.title, job.company, job.location, job.model, job.source, job.url, job.reason, JSON.stringify(job.keywords), now];
   if (isJobBoard(source)) {
    writes.push(db.prepare(
     "INSERT INTO jobs (id,title,company,location,model,source,url,reason,keywords,discovered_at,channel,expires_at) " +
     "SELECT ?,?,?,?,?,?,?,?,?,?,'direct',? WHERE NOT EXISTS (SELECT 1 FROM jobs " +
     "WHERE id<>? AND company<>'Não informada' AND lower(trim(company))=lower(trim(?)) " +
     "AND lower(trim(title))=lower(trim(?)) AND model='Remoto' AND unavailable=0 AND (expires_at IS NULL OR expires_at>?)) " +
     "ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at"
    ).bind(...values, job.expiresAt, job.id, job.company, job.title, now));
   } else {
    writes.push(db.prepare(
     "INSERT OR IGNORE INTO jobs (id,title,company,location,model,source,url,reason,keywords,discovered_at,channel) VALUES (?,?,?,?,?,?,?,?,?,?,'direct')"
    ).bind(...values));
   }
  }
  if (source.provider === 'jobicy') {
   try { writes.push(...await jobicyAvailability(db, now)); } catch { /* Check again on the next rotation. */ }
  }
  if (typeof nextPage === 'string') writes.push(db.prepare(
   "INSERT INTO state VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  ).bind(cursorKey, nextPage));
  writes.push(db.prepare(
   'INSERT INTO direct_checks VALUES (?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET checked_at=excluded.checked_at,status=excluded.status,listings=excluded.listings,matches=excluded.matches'
  ).bind(source.id, now, report ? 'ok' : 'error', report?.listings ?? 0, report?.jobs.length ?? 0));
  writes.push(db.prepare(
   "INSERT INTO state VALUES ('direct-cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  ).bind(String((index + 1) % sources.length)));
  await db.batch(writes);
  return { source: source.name, ok: !!report, listings: report?.listings ?? 0 };
 } finally {
  await db.prepare("DELETE FROM state WHERE key='direct-lease' AND value=?").bind(lease).run();
 }
}
