import { classify } from './jobs.js';

const jobicyUrl = 'https://jobicy.com/api/jobs';
const himalayasUrl = 'https://himalayas.app/jobs/api/search';
const eligible = /\b(brazil|brasil|latam|latin america|worldwide|anywhere|am[eé]rica latina)\b/i;

export function boardEndpoint(source, cursor) {
 if (source.provider === 'jobicy') {
  const query = new URLSearchParams({ geo: 'brazil,latam,anywhere', industry: 'engineering,supporting', count: '18' });
  if (cursor) query.set('cursor', cursor);
  return jobicyUrl + '?' + query;
 }
 const query = new URLSearchParams({
  country: 'BR', seniority: 'Entry-level', ai_training: 'hide',
  q: source.query, sort: 'recent', page: String(Number(cursor) || 1)
 });
 return himalayasUrl + '?' + query;
}

function cleanUrl(raw, hostname, path) {
 try {
  const url = new URL(raw);
  if (url.origin !== 'https://' + hostname || url.username || url.password || !path.test(url.pathname)) return null;
  return url;
 } catch { return null; }
}

export function boardJob(row, source, extras, now) {
 const isJobicy = source.provider === 'jobicy';
 const title = (isJobicy ? row.jobTitle : row.title)?.trim();
 const company = row.companyName?.trim() || 'Não informada';
 if (!title || title.length > 180 || /\b(intern|internship|estagi[áa]ri[oa]|est[áa]gio|manag(?:er|ement)|intermediate)\b/i.test(title)) return null;
 const remoteLocation = String(row.jobGeo || '');
 const zones = row.timezoneRestrictions || [];
 const countries = row.locationRestrictions || [];
 if (isJobicy ? !eligible.test(remoteLocation)
  : (countries.length && !countries.some(country => /^(brazil|brasil|br)$/i.test(country)))
    || (zones.length && !zones.some(zone => Number(zone) === -3))) return null;

 const level = isJobicy ? row.jobLevelSlugs || [] : row.seniority || [];
 const entry = level.some(label => /^(junior|entry-level)$/i.test(label)) ? ' entry-level' : '';
 const fit = classify(title, 'remoto' + entry, extras);
 if (!fit) return null;
 const excerpt = String(isJobicy ? row.jobExcerpt || '' : row.excerpt || '').slice(0, 1000);
 const techTerms = classify(title, 'remoto' + entry + ' ' + excerpt, extras)?.keywords || fit.keywords;
 const timestamp = isJobicy ? Date.parse(row.expiryDate) : Number(row.expiryDate) * 1000;
 const expiresAt = Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
 if (expiresAt !== null && expiresAt <= now) return null;

 let id, url;
 if (isJobicy) {
  if (!Number.isSafeInteger(row.id) || row.id <= 0) return null;
  url = cleanUrl(row.url, 'jobicy.com', /^\/jobs\/[^/]+\/?$/);
  id = 'jobicy:' + row.id;
 } else {
  const listingPath = /^\/companies\/[^/]+\/jobs\/[^/]+\/?$/;
  const canonical = cleanUrl(row.guid, 'himalayas.app', listingPath);
  url = cleanUrl(row.applicationLink, 'himalayas.app', listingPath);
  if (!canonical || canonical.pathname !== url?.pathname) return null;
  id = 'himalayas:' + canonical.pathname.replace(/\/$/, '');
 }
 if (!url) return null;
 return {
  ...fit, id, title, company, source: source.name, url: url.href, expiresAt, keywords: techTerms,
  location: 'Disponível do Brasil'
 };
}

export function nextBoardCursor(source, cursor, payload) {
 if (source.provider === 'jobicy') return typeof payload.nextCursor === 'string' ? payload.nextCursor : '';
 return payload.jobs?.length ? String((Number(cursor) || 1) + 1) : '';
}

export async function jobicyAvailability(db, now) {
 const { results } = await db.prepare(
  "SELECT id FROM jobs WHERE id LIKE 'jobicy:%' AND unavailable=0 AND (expires_at IS NULL OR expires_at>?) ORDER BY availability_checked_at LIMIT 100"
 ).bind(now).all();
 const ids = results.map(job => job.id.slice('jobicy:'.length)).filter(id => /^\d+$/.test(id));
 if (!ids.length) return [];
 await new Promise(resolve => setTimeout(resolve, 1100));
 const response = await fetch(jobicyUrl + '/status?' + new URLSearchParams({ ids: ids.join(',') }), {
  headers: { Accept: 'application/json', 'User-Agent': 'HelpJob vacancy monitor' },
  signal: AbortSignal.timeout(6000)
 });
 if (!response.ok) return [];
 const payload = await response.json();
 if (!Array.isArray(payload.jobs)) return [];
 const requested = new Set(ids);
 return payload.jobs.filter(job => requested.has(String(job.id))).map(job => db.prepare(
  'UPDATE jobs SET unavailable=MAX(unavailable,?), availability_checked_at=? WHERE id=?'
 ).bind(job.status === 'closed' || job.status === 'expired' ? 1 : 0, now, 'jobicy:' + job.id));
}
