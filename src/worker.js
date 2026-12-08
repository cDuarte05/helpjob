import { notify, synchronize } from './sync.js';
import { sourceUrl, sources, synchronizeDirect } from './direct.js';

const headers = {
 'Cache-Control': 'no-store',
 'Referrer-Policy': 'no-referrer',
 'X-Content-Type-Options': 'nosniff',
 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
const escape = value => String(value).replace(/[&<>"']/g, char => ({
 '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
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
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
function card(job) {
 const keywords = JSON.parse(job.keywords);
 return `<article>
 <div class="meta">${job.channel === 'direct' ? 'Busca direta' : 'Gmail'} · ${escape(job.source)}</div>
 <h2><a href="${escape(job.url)}" target="_blank" rel="noopener noreferrer">${escape(job.title)}</a></h2>
 <p class="company">${escape(job.company)} · ${escape(job.model)} · ${escape(job.location)}</p><p>${escape(job.reason)}</p>
 <div class="tags">${keywords.map(term => '<span>' + escape(term) + '</span>').join('')}</div>
 <form method="post" action="/application">
 <input type="hidden" name="id" value="${escape(job.id)}">
 <label class="check"><input type="checkbox" name="applied" ${job.applied ? 'checked' : ''}> Já me candidatei</label>
 <label>Link de acompanhamento<input name="tracking" type="url" maxlength="2000" placeholder="https://…" value="${escape(job.tracking)}"></label>
 <div class="actions"><button>Salvar</button>${job.tracking ? '<a href="' + escape(job.tracking) + '" target="_blank" rel="noopener noreferrer">Acompanhar candidatura</a>' : ''}</div>
 </form></article>`;
}
function panel(jobs, lastSync, checks, page, channel, result) {
 const checkMap = new Map(checks.map(item => [item.source_id, item]));
 const filters = [['', 'Todas'], ['direct', 'Busca direta'], ['gmail', 'Gmail']].map(([value, name]) =>
  '<a href="/' + (value ? '?canal=' + value : '') + '"' + (channel === value ? ' aria-current="page"' : '') + '>' + name + '</a>'
 ).join('');
 const sourceList = sources.map(source => {
  const check = checkMap.get(source.id);
  const status = !check ? 'Aguardando consulta' : check.status === 'error'
   ? 'Última tentativa sem resposta' : check.matches + ' compatíveis de ' + check.listings + ' consultadas';
  return `<li><a href="${escape(sourceUrl(source))}" target="_blank" rel="noopener noreferrer">${escape(source.name)}</a><span>${escape(status)}${check ? ' · ' + escape(date.format(check.checked_at)) : ''}</span></li>`;
 }).join('');
 const pageUrl = number => '/?p=' + number + (channel ? '&amp;canal=' + channel : '');
 return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1"><title>HelpJob — Minhas vagas</title>
 <style>
 *{box-sizing:border-box}body{margin:0;background:#f1f5f4;color:#142824;font:1rem/1.5 system-ui,sans-serif}
 header{background:#102c28;color:#fff}main,.inner{max-width:1100px;margin:auto;padding:1.5rem}
 .brand,.meta{font-weight:650;font-size:.875rem}.brand{color:#aee3d3;letter-spacing:.09em}
 h1{font-size:clamp(2rem,5vw,3.4rem);line-height:1.05;margin:.5rem 0}.inner p{margin:0;color:#d0e4df}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:1rem}
 article,.empty{background:#fff;border:1px solid #d5e1dd;border-radius:14px;padding:1.15rem}
 article{display:flex;flex-direction:column}h2{font-size:1.27rem;line-height:1.25;margin:.55rem 0 .25rem}
 p{margin:.35rem 0 .65rem}.company,.meta{color:#45665c}.tags{margin-bottom:.75rem;display:flex;gap:.35rem;flex-wrap:wrap}
 .tags span{background:#e6f2ed;padding:.18rem .55rem;border-radius:5px;font-size:.875rem}
 form{margin-top:auto;padding-top:.8rem;border-top:1px solid #d5e1dd}label{display:block;font-size:.875rem;margin-bottom:.5rem}
 .check{display:flex;align-items:center;gap:.35rem}input[type=url]{display:block;width:100%;margin-top:.2rem;padding:.55rem;min-height:2.5rem;border:1px solid #819991;border-radius:6px;font:inherit}
 button{background:#145844;color:white;border:0;border-radius:6px;padding:.5rem .85rem;font:inherit;cursor:pointer}
 a{color:#135c47}h2 a{text-decoration:none}h2 a:hover{text-decoration:underline}.actions,nav{display:flex;align-items:center;gap:1rem}nav{margin-top:1rem}
 .controls{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap;margin-bottom:1rem}
 .controls nav,.controls form{margin:0;padding:0;border:0}.controls a{padding:.45rem .7rem;border-radius:6px}
 .controls [aria-current]{background:#d7eae1;color:#143e33;text-decoration:none;font-weight:650}
 details{background:#fff;border:1px solid #d5e1dd;border-radius:10px;margin-bottom:1rem;padding:.65rem .9rem}
 summary{font-weight:650;cursor:pointer}details ul{margin:.6rem 0 .2rem;padding:0;list-style:none}
 details li{padding:.4rem 0;display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;border-top:1px solid #e2ece8}
 details span,.feedback{color:#45665c;font-size:.875rem}
 </style></head><body><header><div class="inner"><div class="brand">HELPJOB</div><h1>Minhas vagas</h1>
 <p>${lastSync ? 'Última consulta ao Gmail em ' + escape(date.format(Number(lastSync))) : 'Aguardando a primeira consulta ao Gmail'}</p>
 </div></header><main>
 <div class="controls"><nav aria-label="Origem das vagas">${filters}</nav>
 <form method="post" action="/search"><button>Consultar próxima fonte</button></form></div>
 ${result ? '<p class="feedback" role="status">' + escape(result) + '</p>' : ''}
 <details><summary>Fontes de busca direta</summary><ul>${sourceList}</ul></details>
 ${jobs.length ? '<div class="grid">' + jobs.slice(0, 36).map(card).join('') + '</div>'
  : '<div class="empty">Nenhuma vaga compatível nesta página.</div>'}
 <nav aria-label="Paginação">${page > 0 ? '<a href="' + pageUrl(page - 1) + '">Página anterior</a>' : ''}
 ${jobs.length > 36 ? '<a href="' + pageUrl(page + 1) + '">Próxima página</a>' : ''}</nav></main></body></html>`;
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
    return new Response(null, { status: 303, headers: { ...headers, Location: '/' } });
   } catch {
    return new Response('Não foi possível salvar. Confira o link HTTPS e tente novamente.', { status: 400, headers });
   }
  }
  if (request.method !== 'GET' || url.pathname !== '/') return new Response('Página não encontrada.', { status: 404, headers });
  const requestedPage = Number(url.searchParams.get('p'));
  const page = Number.isSafeInteger(requestedPage) ? Math.max(0, Math.min(requestedPage, 10000)) : 0;
  const requestedChannel = url.searchParams.get('canal');
  const channel = ['gmail', 'direct'].includes(requestedChannel) ? requestedChannel : '';
  const jobsQuery = channel
   ? env.DB.prepare('SELECT * FROM jobs WHERE channel=? ORDER BY discovered_at DESC, id LIMIT 37 OFFSET ?').bind(channel, page * 36)
   : env.DB.prepare('SELECT * FROM jobs ORDER BY discovered_at DESC, id LIMIT 37 OFFSET ?').bind(page * 36);
  const [list, lastSync, checks] = await Promise.all([
   jobsQuery.all(),
   env.DB.prepare("SELECT value FROM state WHERE key='last-sync'").first('value'),
   env.DB.prepare('SELECT * FROM direct_checks').all()
  ]);
  return new Response(panel(list.results, lastSync, checks.results, page, channel, url.searchParams.get('consulta')?.slice(0, 180)), {
   headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' }
  });
 },
 async scheduled(event, env) {
  try {
   if (event.cron === '7,22,37,52 * * * *') await synchronizeDirect(env);
   else await synchronize(env);
  }
  finally { await notify(env); }
 }
};
