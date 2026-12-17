import { sourceUrl, sources } from './direct.js';
import { portalCheckId } from './jsearch.js';
import { additionalPortals } from './portal-sources.js';

const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const number = new Intl.NumberFormat('pt-BR');
const escape = value => String(value).replace(/[&<>"']/g, char => ({
 '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const formatDate = value => date.format(Number(value));
const channels = [['', 'Todas as origens'], ['direct', 'Busca direta'], ['gmail', 'Gmail'], ['manual', 'Adicionadas por mim']];
const channelNames = Object.fromEntries(channels);
const stages = [['', 'Todas as etapas'], ['open', 'A considerar'], ['applied', 'Candidatei-me']];
export const pageSize = 18;
export const visibleJob = '(applied=1 OR (unavailable=0 AND (expires_at IS NULL OR expires_at>?)))';

export function readFilters(params) {
 const channel = params.get('canal');
 const stage = params.get('etapa');
 const page = Number(params.get('p'));
 return {
  channel: channels.some(([value]) => value === channel) ? channel : '',
  stage: stages.some(([value]) => value === stage) ? stage : '',
  query: (params.get('q') || '').trim().slice(0, 100),
  page: Number.isSafeInteger(page) ? Math.max(0, Math.min(page, 10000)) : 0
 };
}
export function filterUrl(filters, optional = {}) {
 const params = new URLSearchParams();
 if (filters.channel) params.set('canal', filters.channel);
 if (filters.stage) params.set('etapa', filters.stage);
 if (filters.query) params.set('q', filters.query);
 if (filters.page) params.set('p', String(filters.page));
 for (const [key, value] of Object.entries(optional)) if (value) params.set(key, value);
 const query = params.toString();
 return query ? '/?' + query : '/';
}
export function jobFilters(filters, now) {
 const terms = [visibleJob];
 const bindings = [now];
 if (filters.channel) {
  terms.push('channel=?');
  bindings.push(filters.channel);
 }
 if (filters.stage) {
  terms.push('applied=?');
  bindings.push(filters.stage === 'applied' ? 1 : 0);
 }
 for (const word of filters.query.split(/\s+/).filter(Boolean).slice(0, 8)) {
  const pattern = '%' + word.replace(/[!%_]/g, char => '!' + char) + '%';
  terms.push("(title LIKE ? ESCAPE '!' OR company LIKE ? ESCAPE '!' OR keywords LIKE ? ESCAPE '!' OR location LIKE ? ESCAPE '!' OR source LIKE ? ESCAPE '!' OR model LIKE ? ESCAPE '!')");
  bindings.push(pattern, pattern, pattern, pattern, pattern, pattern);
 }
 return { where: terms.length ? ' WHERE ' + terms.join(' AND ') : '', bindings };
}
function options(list, current) {
 return list.map(([value, label]) => '<option value="' + escape(value) + '"'
  + (value === current ? ' selected' : '') + '>' + escape(label) + '</option>').join('');
}
function card(job, filters) {
 const tags = JSON.parse(job.keywords);
 const company = job.company === 'Não informada' ? 'Empresa não informada' : job.company;
 const inactive = job.unavailable || (job.expires_at !== null && job.expires_at <= Date.now());
 return `<article class="job">
  <div class="job-top"><span class="badge ${job.channel === 'direct' ? 'direct' : 'mail'}">${escape(channelNames[job.channel] || job.channel)} · ${escape(job.source)}</span>
  <span class="stage ${job.applied ? 'applied' : ''}">${job.applied ? 'Candidatura registrada' : 'A considerar'}</span></div>
  <h3>${inactive ? escape(job.title) : '<a href="' + escape(job.url) + '" target="_blank" rel="noopener noreferrer">' + escape(job.title) + '</a>'}</h3>
  <p class="company">${escape(company)}</p>
  <ul class="facts"><li>${escape(job.model)}</li><li>${escape(job.location)}</li></ul>
  ${job.published_at ? '<time>Publicada em ' + escape(formatDate(job.published_at)) + '</time>' : ''}
  <p class="reason">${escape(job.reason)}</p>
  ${tags.length ? '<ul class="tags" aria-label="Palavras-chave">' + tags.map(term => '<li>' + escape(term) + '</li>').join('') + '</ul>' : ''}
  <div class="job-actions">
   ${inactive ? '<span class="stage">Vaga encerrada</span>' : '<a class="button secondary" href="' + escape(job.url) + '" target="_blank" rel="noopener noreferrer">Abrir vaga</a>'}
   ${job.tracking ? '<a class="text-link" href="' + escape(job.tracking) + '" target="_blank" rel="noopener noreferrer">Acompanhar</a>' : ''}
  </div>
  <details class="track" ${job.applied ? 'open' : ''}>
   <summary>Gerenciar candidatura</summary>
   <form method="post" action="/application${escape(filterUrl(filters).slice(1))}">
    <input type="hidden" name="id" value="${escape(job.id)}">
    <label class="check"><input type="checkbox" name="applied" ${job.applied ? 'checked' : ''}> Já me candidatei</label>
    <label>Link de acompanhamento<input name="tracking" type="url" maxlength="2000" placeholder="https://…" value="${escape(job.tracking)}"></label>
    <button>Salvar</button>
   </form>
  </details>
 </article>`;
}
function sourceStatus(check) {
 if (!check) return ['waiting', 'Aguardando consulta'];
 if (check.status === 'error') return ['error', 'Fonte indisponível na última tentativa'];
 return ['ok', number.format(check.matches) + ' compatíveis de ' + number.format(check.listings)];
}
function sourceRows(checks) {
 const byId = new Map(checks.map(item => [item.source_id, item]));
 return sources.map(source => {
  const check = byId.get(source.id);
  const [state, label] = sourceStatus(check);
  return `<li class="source"><div><a href="${escape(sourceUrl(source))}" target="_blank" rel="noopener noreferrer">${escape(source.name)}</a>
   <span class="source-status ${state}">${escape(label)}</span></div>
   ${check ? '<time datetime="' + new Date(check.checked_at).toISOString() + '">' + escape(formatDate(check.checked_at)) + '</time>' : ''}
  </li>`;
 }).join('');
}
function statsLinks(stats) {
 const boxes = [
  ['Vagas no painel', stats.total, '/'],
  ['Busca direta', stats.direct, '/?canal=direct'],
  ['Alertas do Gmail', stats.gmail, '/?canal=gmail'],
  ['Candidaturas registradas', stats.applied, '/?etapa=applied']
 ];
 return boxes.map(([label, total, href]) =>
  `<a class="metric" href="${href}"><strong>${number.format(total || 0)}</strong><span>${label}</span></a>`
 ).join('');
}
export function panel({ jobs, total, stats, lastSync, gmailError, checks, filters, result, saved, portalsEnabled }) {
 const visible = jobs.slice(0, pageSize);
 const start = visible.length ? filters.page * pageSize + 1 : 0;
 const end = start ? start + visible.length - 1 : 0;
 const active = filters.channel || filters.stage || filters.query;
 const latestDirect = checks.reduce((latest, check) => Math.max(latest, check.checked_at), 0);
 return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1"><title>Minhas vagas | HelpJob</title>
 <style>${styles}</style></head><body>
 <a class="skip" href="#vagas">Ir para as vagas</a>
 <header class="topbar"><div class="frame"><a class="logo" href="/" aria-label="HelpJob, página inicial"><span aria-hidden="true">H</span> HelpJob</a>
 <form method="post" action="/search"><button class="toolbar-button">Consultar próxima fonte</button></form></div></header>
 <main class="frame">
  <div class="intro"><h1>Minhas vagas</h1><p>Encontre oportunidades e acompanhe suas candidaturas.</p></div>
  <nav class="metrics" aria-label="Resumo das vagas">${statsLinks(stats)}</nav>
  ${result || saved ? '<p class="feedback" role="status">' + escape(result || 'Candidatura atualizada.') + '</p>' : ''}
  ${gmailError === 'authorization' ? '<p class="feedback" role="status">Gmail desconectado. Autorize novamente para receber os próximos alertas do LinkedIn, Indeed e InfoJobs.</p>' : ''}
  <div class="layout">
  <section class="feed" id="vagas" aria-labelledby="feed-title">
   <div class="feed-title"><h2 id="feed-title">Oportunidades</h2><span>${number.format(total)} ${total === 1 ? 'vaga' : 'vagas'}</span></div>
   <form class="filters" action="/" method="get" role="search" aria-label="Buscar vagas">
     <label class="search-input">Buscar vagas<input name="q" type="search" maxlength="100" placeholder="Cargo, empresa ou tecnologia" value="${escape(filters.query)}"></label>
     <label>Origem<select name="canal">${options(channels, filters.channel)}</select></label>
     <label>Candidatura<select name="etapa">${options(stages, filters.stage)}</select></label>
     <button>Filtrar</button>${active ? '<a class="clear" href="/">Limpar</a>' : ''}
   </form>
   ${visible.length ? '<div class="jobs">' + visible.map(job => card(job, filters)).join('') + '</div>' :
    '<div class="empty"><h3>Nenhuma vaga encontrada</h3><p>' + (active ? 'Tente outro termo ou retire um filtro.' : 'As oportunidades aparecem aqui após a coleta.') + '</p></div>'}
   ${filters.page || jobs.length > pageSize ? `<nav class="pagination" aria-label="Paginação"><span>${start}–${end} de ${number.format(total)}</span>
    ${filters.page > 0 ? '<a class="button secondary" href="' + escape(filterUrl({ ...filters, page: filters.page - 1 })) + '">Anterior</a>' : ''}
    ${jobs.length > pageSize ? '<a class="button secondary" href="' + escape(filterUrl({ ...filters, page: filters.page + 1 })) + '">Próxima</a>' : ''}</nav>` : ''}
  </section>
  <aside class="monitor" aria-labelledby="monitor-title">
    <h2 id="monitor-title">Monitoramento</h2>
    <dl class="monitor-summary"><div><dt>Alertas do Gmail</dt><dd>${gmailError === 'unavailable' ? 'A última tentativa falhou. ' : ''}${lastSync
      ? 'Última consulta ao Gmail em ' + escape(formatDate(lastSync)) : 'Aguardando a primeira consulta ao Gmail'}</dd></div>
    <div><dt>Busca direta</dt><dd>${latestDirect ? 'Última consulta em ' + escape(formatDate(latestDirect)) : 'Aguardando a primeira consulta'}</dd></div></dl>
    <details class="sources" open><summary>Fontes de busca direta</summary><ul>${sourceRows(checks)}</ul></details>
    <details class="track" open><summary>LinkedIn, Indeed, InfoJobs e outras fontes via JSearch</summary>
     ${portalsEnabled ? '<p class="source-status">' + escape(sourceStatus(checks.find(item => item.source_id === portalCheckId))[1])
      + '</p><form method="post" action="/portals"><button>Consultar portais agora</button></form>'
      : '<p class="source-status">Aguardando configuração da chave gratuita.</p>'}
    </details>
    ${portalsEnabled ? '<details class="track" open><summary>LinkedIn e InfoJobs · fontes adicionais</summary><ul class="facts">'
     + additionalPortals.map(source => '<li class="source-status">' + escape(source.name + ' · '
      + sourceStatus(checks.find(item => item.source_id === source.id))[1]) + '</li>').join('')
     + '</ul><form method="post" action="/portal-sources"><button>Consultar fontes adicionais</button></form></details>' : ''}
    <div class="track"><form method="post" action="/gmail"><button>Consultar Gmail agora</button></form></div>
    <details class="track"><summary>Salvar uma vaga pelo link</summary>
     <div class="job-actions">
      <a href="https://www.linkedin.com/jobs/search/?keywords=desenvolvedor%20junior&amp;location=Brasil&amp;f_TPR=r86400" target="_blank" rel="noopener noreferrer">LinkedIn</a>
      <a href="https://br.indeed.com/jobs?q=desenvolvedor+j%C3%BAnior&amp;fromage=1" target="_blank" rel="noopener noreferrer">Indeed</a>
      <a href="https://www.infojobs.com.br/vagas-de-emprego.aspx" target="_blank" rel="noopener noreferrer">InfoJobs</a>
     </div>
     <form method="post" action="/import">
      <label>Link da vaga<input type="url" name="url" required maxlength="3000" placeholder="https://…"></label>
      <label>Cargo<input name="title" required maxlength="180"></label>
      <label>Empresa (opcional)<input name="company" maxlength="100"></label>
      <button>Salvar vaga</button>
     </form>
    </details>
  </aside></div>
 </main></body></html>`;
}

const styles = `
:root{color-scheme:light;--ink:#17283e;--muted:#526278;--blue:#254cb6;--line:#dce4ef;--white:#fff;--surface:#f2f5fa;--radius:14px}
*{box-sizing:border-box}
body{margin:0;background:var(--surface);color:var(--ink);font:1rem/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
a{color:var(--blue);text-underline-offset:.18em}
button,input,select{font:inherit}button,.button{border:1px solid transparent;border-radius:8px;min-height:2.55rem;padding:.5rem .8rem;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;font-size:.875rem;font-weight:650;text-decoration:none}
button{background:var(--blue);color:#fff}button:hover{background:#173b96}
a:focus-visible,button:focus-visible,summary:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #6389f0;outline-offset:3px}
.frame{width:min(100% - 2.5rem,88rem);margin-inline:auto}
.skip{position:fixed;top:.5rem;left:.5rem;transform:translateY(-150%);background:#fff;padding:.55rem;z-index:2}.skip:focus{transform:translateY(0)}
.topbar{background:#17283e;color:#fff}.topbar .frame{min-height:4rem;display:flex;justify-content:space-between;align-items:center;gap:1rem}
.logo{display:inline-flex;gap:.6rem;align-items:center;color:#fff;text-decoration:none;font-size:1.13rem;font-weight:750;white-space:nowrap}
.logo span{background:#365bc1;border-radius:8px;display:grid;place-items:center;width:2rem;height:2rem}
.toolbar-button{background:#283d58;border-color:#677c99}.toolbar-button:hover{background:#3b5373}
main.frame{padding:2rem 0 3rem}.intro h1,.intro p{margin:0}.intro h1{font-size:clamp(2rem,4vw,3.05rem);line-height:1.12;letter-spacing:-.035em}
.intro p{color:var(--muted);margin-top:.45rem}
.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:.75rem;margin:1.35rem 0 1.55rem}
.metric{background:var(--white);border:1px solid var(--line);border-radius:var(--radius);padding:.85rem 1rem;color:var(--ink);text-decoration:none;min-width:0}
.metric:hover{border-color:#839bd1}.metric strong{display:block;font-size:1.65rem;line-height:1.2;font-variant-numeric:tabular-nums}.metric span{color:var(--muted);font-size:.875rem}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 19rem;gap:1.25rem;align-items:start}
.feed-title{display:flex;justify-content:space-between;gap:1rem;align-items:baseline;margin-bottom:.7rem}
h2,h3{margin:0}h2{font-size:1.27rem}.feed-title span{color:var(--muted);font-size:.875rem}
.filters{display:flex;flex-wrap:wrap;gap:.6rem;align-items:end;padding:.85rem;background:#fff;border:1px solid var(--line);border-radius:var(--radius);margin-bottom:.85rem}
label{display:block;font-size:.875rem;font-weight:650}input:not([type=checkbox]),select{display:block;width:100%;margin-top:.25rem;padding:.5rem .6rem;min-height:2.55rem;border:1px solid #a6b4c8;border-radius:8px;background:#fff;color:var(--ink)}
.filters .search-input{flex:1 1 14rem}.filters label{min-width:0}.clear{padding:.5rem .2rem;font-size:.875rem}
.jobs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.8rem}
.job,.empty,.monitor{background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:1rem;min-width:0}
.job{display:flex;flex-direction:column;overflow-wrap:anywhere}.job-top,.job-actions,.facts,.tags{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap}
.job h3{font-size:1.12rem;line-height:1.3;margin:.65rem 0 .25rem}.job h3 a{color:var(--ink);text-decoration:none}.job h3 a:hover{text-decoration:underline}
.badge,.stage{border-radius:5px;padding:.17rem .4rem;font-size:.875rem;color:#394865;background:#edf1f7}
.badge.direct{background:#e5f1ff;color:#224487}.stage.applied{background:#e1f3ea;color:#155340}
.company,.reason{margin:.2rem 0 .5rem}.company{font-weight:650}.reason{color:var(--muted)}
.facts,.tags,.sources ul{margin:0;padding:0;list-style:none}.facts,.tags{margin-bottom:.55rem}.facts li{font-size:.875rem;color:var(--muted)}
.facts li+li::before{content:"·";padding-right:.4rem}.tags li{background:#edf2fa;border-radius:6px;padding:.12rem .4rem;font-size:.875rem}
.job-actions{margin-top:auto;padding-top:.35rem;gap:.65rem}.button.secondary{border-color:#a9badb;background:#fff;color:var(--blue)}.button.secondary:hover{background:#edf3ff}
.text-link{font-size:.875rem}.track{margin-top:.65rem;padding-top:.6rem;border-top:1px solid var(--line)}
summary{cursor:pointer;font-size:.875rem;font-weight:650}.track form{display:grid;gap:.55rem;padding-top:.65rem}.track button{justify-self:start}.check{display:flex;align-items:center;gap:.4rem}
.check input{accent-color:var(--blue);width:1.08rem;height:1.08rem;margin:0}.empty p{margin-bottom:0;color:var(--muted)}
.feedback{padding:.65rem .85rem;border:1px solid #a6bddc;background:#eaf2ff;border-radius:8px;font-size:.875rem}
.monitor h2{margin-bottom:.7rem}.monitor-summary{margin:0}.monitor-summary div{margin-bottom:.75rem}.monitor-summary dt{font-weight:650}.monitor-summary dd{margin:.15rem 0 0;color:var(--muted);font-size:.875rem}
.sources{border-top:1px solid var(--line);padding-top:.65rem}.sources ul{margin-top:.45rem}.source{padding:.55rem 0;border-top:1px solid var(--line)}
.source a{font-weight:650}.source-status,time{display:block;color:var(--muted);font-size:.875rem}.source-status.ok{color:#235942}.source-status.error{color:#952b37}
.pagination{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:.6rem;margin-top:1rem;font-size:.875rem}
@media(max-width:70rem){.layout{grid-template-columns:minmax(0,1fr) 16rem}}
@media(max-width:55rem){.layout{grid-template-columns:1fr}.monitor{order:1}}
@media(max-width:39rem){.frame{width:calc(100% - 1.2rem)}main.frame{padding-top:1.25rem}.metrics{grid-template-columns:repeat(2,1fr)}.jobs{grid-template-columns:1fr}.filters label:not(.search-input){flex:1 1 8rem}.topbar .frame{gap:.45rem}}
`;
