import { readPortalResults, recordPortalCheck } from './jsearch.js';

export const additionalPortalCron = '43 */8 * * *';
export const additionalPortals = [
 { id: 'linkedin-api', name: 'LinkedIn · API dedicada', endpoint: 'realtime-linkedin-data/search' },
 { id: 'infojobs-web', name: 'InfoJobs · anúncios indexados na web', endpoint: 'realtime-web-search/search' }
];

const hour = 3600_000;
const searchProfiles = [
 { title: 'desenvolvedor júnior', location: 'Brasil', remote: true },
 { title: 'analista de suporte', location: 'Brasil', remote: true },
 { title: 'desenvolvedor júnior', location: 'Campinas, São Paulo, Brasil' },
 { title: 'desenvolvedor júnior', location: 'Curitiba, Paraná, Brasil' }
];

function searchParams(source, profile) {
 if (source.id === 'linkedin-api') {
  const params = new URLSearchParams({
   query: profile.title, location: profile.location, country: 'br', date_posted: 'week', include_details: 'false', num_pages: '1'
  });
  if (profile.remote) params.set('remote_jobs_only', 'true');
  return params;
 }
 const scope = 'site:infojobs.com.br/vaga-de- -inurl:vagas-de-emprego';
 const location = profile.remote ? '(remoto OR "home office")' : profile.location.split(',')[0];
 return new URLSearchParams({ q: scope + ' ' + profile.title + ' ' + location, gl: 'br', hl: 'pt-br', tbs: 'qdr:w' });
}

export function readAdditionalResults(source, payload, profile, extras, now) {
 if (source.id === 'linkedin-api') {
  const rows = Array.isArray(payload?.data) ? payload.data : payload?.data?.jobs;
  if (!Array.isArray(rows)) throw Error('Formato inesperado da API de LinkedIn.');
  const recent = rows.slice(0, 10).map(row => {
   if (!row || typeof row !== 'object') return null;
   const uid = String(row.job_uid ?? '');
   const jobUrl = /^\d+$/.test(uid) ? 'https://www.linkedin.com/jobs/view/' + uid + '/' : row.job_apply_link;
   return {
    ...row, job_apply_link: jobUrl,
    job_is_remote: row.job_is_remote ?? Boolean(profile.remote),
    job_location: row.job_location || ''
   };
  });
  return readPortalResults({ data: recent }, extras, now, 'LinkedIn');
 }

 const rows = payload?.data?.organic_results;
 if (!Array.isArray(rows)) throw Error('Formato inesperado da busca web.');
 const indexed = rows.slice(0, 10).map(row => {
  if (typeof row?.title !== 'string') return null;
  const snippet = typeof row.snippet === 'string' ? row.snippet : '';
  if (/vaga (?:est[aá] )?(?:encerrada|expirada|indispon[ií]vel)|n[aã]o est[aá] (?:mais )?dispon[ií]vel/i.test(snippet)) return null;
  const title = row.title.replace(/\s*[|–-]\s*infojobs\s*$/i, '').trim();
  const detail = /^vaga de emprego de\s+(.+)\s+em\s+(.+)$/i.exec(title);
  const arrangement = /\bh[ií]brid[oa]\b/i.test(snippet) ? 'híbrido'
   : /\b(?:presencial|sem home office|n[aã]o (?:[ée] )?remoto)\b/i.test(snippet) ? 'presencial'
   : /\b(?:remot[oa]|home office)\b/i.test(snippet) ? 'remoto' : '';
  return {
   job_title: detail?.[1] || title.replace(/^vaga de emprego de\s+/i, ''),
   job_apply_link: row.url,
   job_location: [detail?.[2], arrangement].filter(Boolean).join(' · ')
  };
 });
 return readPortalResults({ data: indexed }, extras, now, 'InfoJobs');
}

async function synchronizeSource(env, source, key, slot, now) {
 const db = env.DB;
 const claim = await db.prepare(
  'INSERT INTO state VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(state.value AS INTEGER) < ?'
 ).bind(source.id + '-slot', String(slot), slot).run();
 if (!claim.meta.changes) return { status: 'already-checked' };

 const profile = searchProfiles[slot % searchProfiles.length];
 const query = searchParams(source, profile);
 let report, status;
 try {
  const response = await fetch('https://api.openwebninja.com/' + source.endpoint + '?' + query, {
   headers: { Accept: 'application/json', 'x-api-key': key },
   signal: AbortSignal.timeout(40_000)
  });
  if (response.ok) report = readAdditionalResults(source, await response.json(), profile, env.EXTRA_KEYWORDS, now);
  else if (response.status === 401 || response.status === 403) status = 'subscription';
  else if (response.status === 429) status = 'quota';
 } catch { status = 'error'; }
 return recordPortalCheck(db, source.id, now, report, status);
}

export async function synchronizeAdditionalPortals(env, now = Date.now()) {
 const key = env.JSEARCH_API_KEY?.trim();
 if (!key) return [];
 const slot = Math.floor(now / (8 * hour));
 return Promise.all(additionalPortals.map(async source => ({
  name: source.name, ...await synchronizeSource(env, source, key, slot, now)
 })));
}
