import { notify, synchronize } from './sync.js';
import { synchronizeDirect } from './direct.js';
import { jobLink } from './jobs.js';
import { portalCron, synchronizePortals } from './jsearch.js';
import { additionalPortalCron, synchronizeAdditionalPortals } from './portal-sources.js';
import { filterUrl, jobFilters, pageSize, panel, readFilters, visibleJob } from './panel.js';

const headers = {
 'Cache-Control': 'no-store',
 'Referrer-Policy': 'no-referrer',
 'X-Content-Type-Options': 'nosniff',
 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
async function authorized(request, password) {
 const credentials = request.headers.get('Authorization') || '';
 let actual;
 try { actual = credentials.startsWith('Basic ') ? atob(credentials.slice(6)) : ''; } catch { return false; }
 const expected = 'helpjob:' + password;
 const hash = async value => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
 const [a, b] = await Promise.all([hash(actual), hash(expected)]);
 return a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0) === 0;
}
function trackingLink(value) {
 if (!value) return '';
 const url = new URL(value);
 if (url.protocol !== 'https:' || url.username || url.password || value.length > 2000) throw Error('Link inválido.');
 return url.href;
}
export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (!env.PANEL_PASSWORD) return new Response('Configure PANEL_PASSWORD.', { status: 503, headers });
  if (!(await authorized(request, env.PANEL_PASSWORD))) return new Response('Acesso privado.', {
   status: 401, headers: { ...headers, 'WWW-Authenticate': 'Basic realm="HelpJob", charset="UTF-8"' }
  });
  if (request.method === 'POST' && url.pathname === '/search') {
   if (request.headers.get('Origin') !== url.origin) return new Response('Origem inválida.', { status: 403, headers });
   const report = await synchronizeDirect(env);
   if (report?.ok) await notify(env);
   const message = !report ? 'Já existe uma consulta em andamento.' : report.ok
    ? report.source + ': ' + report.listings + ' anúncios consultados.'
    : report.source + ': a fonte não respondeu nesta tentativa.';
   return new Response(null, { status: 303, headers: { ...headers, Location: '/?canal=direct&consulta=' + encodeURIComponent(message) } });
  }
  if (request.method === 'POST' && url.pathname === '/gmail') {
   if (request.headers.get('Origin') !== url.origin) return new Response('Origem inválida.', { status: 403, headers });
   let message = 'Consulta do Gmail solicitada. Confira o horário em Monitoramento.';
   try { await synchronize(env); }
   catch { message = 'A consulta ao Gmail falhou. Confira o aviso em Monitoramento.'; }
   await notify(env);
   return new Response(null, { status: 303, headers: { ...headers, Location: filterUrl({ channel: 'gmail' }, { consulta: message }) } });
  }
  if (request.method === 'POST' && url.pathname === '/portals') {
   if (request.headers.get('Origin') !== url.origin) return new Response('Origem inválida.', { status: 403, headers });
   const report = await synchronizePortals(env);
   const messages = {
    'unconfigured': 'A busca nos portais está aguardando a chave do JSearch.',
    'waiting': 'A próxima rodada nos portais começa automaticamente no horário programado.',
    'already-checked': 'O horário de busca atual já foi usado. A próxima consulta roda automaticamente.',
    'ok': 'JSearch: ' + report.listings + ' anúncios consultados e ' + report.matches + ' vagas compatíveis.',
    'error': 'Não foi possível consultar o JSearch neste horário.'
   };
   if (report.status === 'ok') await notify(env);
   return new Response(null, { status: 303, headers: { ...headers, Location: filterUrl({ channel: 'direct' }, { consulta: messages[report.status] }) } });
  }
  if (request.method === 'POST' && url.pathname === '/portal-sources') {
   if (request.headers.get('Origin') !== url.origin) return new Response('Origem inválida.', { status: 403, headers });
   const reports = await synchronizeAdditionalPortals(env);
   if (reports.some(report => report.status === 'ok')) await notify(env);
   const statuses = {
    'already-checked': 'horário já consultado',
    subscription: 'verifique a ativação do plano Basic',
    quota: 'cota do provedor atingida',
    error: 'fonte indisponível nesta tentativa'
   };
   const message = reports.map(report => report.name.split(' · ')[0] + ': '
    + (report.status === 'ok' ? report.matches + ' de ' + report.listings + ' compatíveis' : statuses[report.status])).join(' | ')
    || 'Configure a chave do OpenWeb Ninja.';
   return new Response(null, { status: 303, headers: { ...headers, Location: filterUrl({ channel: 'direct' }, { consulta: message }) } });
  }
  if (request.method === 'POST' && url.pathname === '/import') {
   if (request.headers.get('Origin') !== url.origin) return new Response('Origem inválida.', { status: 403, headers });
   if (!(request.headers.get('Content-Type') || '').startsWith('application/x-www-form-urlencoded')) {
    return new Response('Formato inválido.', { status: 415, headers });
   }
   const body = await request.text();
   if (body.length > 8000) return new Response('Formulário muito grande.', { status: 413, headers });
   const form = new URLSearchParams(body);
   const job = jobLink(form.get('url'));
   const title = form.get('title')?.trim() || '';
   const company = form.get('company')?.trim() || 'Não informada';
   let message = 'Informe o cargo e um link de vaga do LinkedIn, Indeed ou InfoJobs.';
   if (job && title && title.length <= 180 && company.length <= 100) {
    const added = await env.DB.prepare(
     "INSERT OR IGNORE INTO jobs (id,title,company,location,model,source,url,reason,keywords,discovered_at,channel,telegram) VALUES (?,?,?,?,?,?,?,?,?,?,'manual','manual')"
    ).bind(job.id, title, company, 'Não informada', 'Não informado', job.source, job.url, 'Vaga adicionada por você.', '[]', Date.now()).run();
    message = added.meta.changes ? 'Vaga salva no painel.' : 'Essa vaga já está no painel.';
    return new Response(null, { status: 303, headers: { ...headers, Location: filterUrl({ query: job.source }, { consulta: message }) } });
   }
   return new Response(null, { status: 303, headers: { ...headers, Location: filterUrl({}, { consulta: message }) } });
  }
  if (request.method === 'POST' && url.pathname === '/application') {
   if (request.headers.get('Origin') !== url.origin) return new Response('Origem inválida.', { status: 403, headers });
   if (!(request.headers.get('Content-Type') || '').startsWith('application/x-www-form-urlencoded')) {
    return new Response('Formato inválido.', { status: 415, headers });
   }
   try {
    const body = await request.text();
    if (body.length > 8000) return new Response('Formulário muito grande.', { status: 413, headers });
    const form = new URLSearchParams(body);
    const tracking = trackingLink(form.get('tracking')?.trim());
    const changed = await env.DB.prepare('UPDATE jobs SET applied=?, tracking=? WHERE id=?')
     .bind(form.has('applied') ? 1 : 0, tracking, form.get('id')).run();
    if (!changed.meta.changes) return new Response('Vaga não encontrada.', { status: 404, headers });
    return new Response(null, { status: 303, headers: { ...headers, Location: filterUrl(readFilters(url.searchParams), { salvo: '1' }) } });
   } catch {
    return new Response('Não foi possível salvar. Confira o link HTTPS e tente novamente.', { status: 400, headers });
   }
  }
  if (request.method !== 'GET' || url.pathname !== '/') return new Response('Página não encontrada.', { status: 404, headers });
  const filters = readFilters(url.searchParams);
  const now = Date.now();
  const { where, bindings } = jobFilters(filters, now);
  const jobsQuery = env.DB.prepare('SELECT * FROM jobs' + where + ' ORDER BY discovered_at DESC, id LIMIT ? OFFSET ?')
   .bind(...bindings, pageSize + 1, filters.page * pageSize);
  const countQuery = env.DB.prepare('SELECT COUNT(*) AS total FROM jobs' + where);
  const [list, total, stats, lastSync, gmailError, checks] = await Promise.all([
   jobsQuery.all(),
   countQuery.bind(...bindings).first('total'),
   env.DB.prepare("SELECT COUNT(*) AS total, SUM(channel='direct') AS direct, SUM(channel='gmail') AS gmail, SUM(applied=1) AS applied FROM jobs WHERE " + visibleJob).bind(now).first(),
   env.DB.prepare("SELECT value FROM state WHERE key='last-sync'").first('value'),
   env.DB.prepare("SELECT value FROM state WHERE key='gmail-error'").first('value'),
   env.DB.prepare('SELECT * FROM direct_checks').all()
  ]);
  return new Response(panel({
   jobs: list.results, total, stats, lastSync, gmailError, checks: checks.results, filters,
   portalsEnabled: !!env.JSEARCH_API_KEY?.trim(),
   result: url.searchParams.get('consulta')?.slice(0, 180), saved: url.searchParams.get('salvo') === '1'
  }), {
   headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' }
  });
 },
 async scheduled(event, env) {
  try {
   if (event.cron === portalCron) await synchronizePortals(env, event.scheduledTime);
   else if (event.cron === additionalPortalCron) await synchronizeAdditionalPortals(env, event.scheduledTime);
   else if (event.cron === '7,22,37,52 * * * *') await synchronizeDirect(env);
   else await synchronize(env);
  }
  finally { await notify(env); }
 }
};
