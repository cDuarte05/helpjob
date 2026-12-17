const portals = {
 'linkedin.com': ['LinkedIn', /^\/(?:comm\/)?jobs\/(?:view|collections\/[^/]+\/view)\/(?:[^/]*-)?(\d+)\/?$/i],
 'indeed.com': ['Indeed', /^\/(?:viewjob|m\/viewjob|rc\/clk|pagead\/clk|company\/[^/]+\/jobs\/[^/]+|jobs|q-[^/]+-vagas\.html)\/?$/i],
 'infojobs.com.br': ['InfoJobs', /__([0-9]+)\.aspx$/i]
};
export function jobLink(raw) {
 let url;
 try { url = new URL(raw); } catch { return null; }
 if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
 const host = url.hostname;
 if (/^[a-z0-9-]+\.pandape\.infojobs\.com\.br$/i.test(host)) {
  const ref = /^\/Detail\/(\d+)\/?$/i.exec(url.pathname)?.[1];
  return ref ? { id: 'InfoJobs:pandape:' + host + ':' + ref, source: 'InfoJobs', url: url.origin + '/Detail/' + ref } : null;
 }
 for (const [domain, [source, path]] of Object.entries(portals)) {
  if (host !== domain && !host.endsWith('.' + domain)) continue;
  const match = path.exec(url.pathname);
  const searchId = source === 'LinkedIn' && /^\/(?:comm\/)?jobs\/(?:search|collections\/[^/]+)\/?$/i.test(url.pathname)
   ? url.searchParams.get('currentJobId') : null;
  const ref = source === 'Indeed'
   ? (url.searchParams.get('jk') || url.searchParams.get('vjk'))
   : match?.[1] || searchId;
  if ((!match && !searchId) || !ref || !(source === 'Indeed' ? /^[a-z0-9]+$/i : /^\d+$/).test(ref)) return null;
  const canonical = source === 'LinkedIn' ? 'https://www.linkedin.com/jobs/view/' + ref + '/'
   : source === 'Indeed' ? url.origin + '/viewjob?jk=' + ref
   : url.origin + url.pathname;
  return { id: source + ':' + ref.toLowerCase(), source, url: canonical };
 }
 return null;
}
function normalize(value) {
 return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
export function classify(title, context, extras = '') {
 const name = normalize(title);
 const data = normalize(title + ' ' + context);
 if (/\b(senior|sr|pleno|mid.level|staff|principal|lead|gerente|coordenador)\b/.test(name)) return null;
 const local = /\b(campinas|curitiba|sumare|valinhos|vinhedo|hortolandia|paulinia|indaiatuba|pinhais|colombo|araucaria|sao jose dos pinhais|campo largo)\b/i.exec(data);
 const hybrid = /\b(hibrid[oa]|hybrid)\b/.test(data);
 const onsite = /\b(presencial|on.site|onsite)\b/.test(data);
 const remote = /\b(remoto|remota|remote|home office)\b/.test(data) && !hybrid && !onsite;
 const support = /\b(suporte|help\s?desk|service desk|technical support|support (?:analyst|engineer|specialist))\b/.test(name);
 const dev = /\b(desenvolvedor\w*|developer|dev|engenheir[oa] de software|software engineer|programador\w*|back[ -]?end|full[ -]?stack|trainee (?:em |de )?(?:ti|tecnologia|software))\b/.test(name);
 const entry = /\b(junior|jr|trainee|entry[ -]level|graduate)\b/.test(data);
 if (!(support && remote) && !(dev && !support && entry && (remote || local))) return null;
 const keywords = ['C#', '.NET', 'Node.js', 'Back-end', 'Full stack', 'Inglês', ...extras.split(',')]
  .map(term => term.trim()).filter(term => term && normalize(data).includes(normalize(term)));
 if (/\bnodejs\b/.test(data) && !keywords.includes('Node.js')) keywords.push('Node.js');
 const location = local?.[0] ? local[0][0].toUpperCase() + local[0].slice(1) : '';
 const rawLocation = context.match(/(?:localidade|localiza[çc][ãa]o|location)\s*:\s*([^\n|•]{2,75})/i)?.[1]?.trim();
 return {
  keywords: [...new Set(keywords)].slice(0, 16),
  model: remote ? 'Remoto' : hybrid ? 'Híbrido' : onsite ? 'Presencial' : 'Não informado',
  location: rawLocation || location || 'Não informada',
  reason: support ? 'Suporte técnico remoto.' : remote
   ? 'Desenvolvimento júnior ou trainee com trabalho remoto.'
   : 'Desenvolvimento júnior ou trainee na região de ' + location + '.'
 };
}
export function vacancies(anchors, subject, extras) {
 const linked = anchors.map(a => ({ ...a, job: jobLink(a.href) })).filter(a => a.job);
 const single = new Set(linked.map(a => a.job.id)).size === 1;
 const jobs = new Map();
 for (const { job, text, context = '' } of linked) {
  const caption = text.trim().replace(/\s+/g, ' ');
  const generic = !caption || /^(ver|veja|apply|view|saiba|acesse|confira|candidat|https:)/i.test(caption);
  if (generic && !single) continue;
  const candidate = (generic ? subject : caption).replace(/^\s*(?:vaga de|job opening:|job alert:)\s*/i, '').trim();
  const [title, inlineCompany] = candidate.split(/\s+(?:na|at)\s+/i, 2);
  if (!title || title.length > 180) continue;
  const match = classify(title, context, extras);
  if (!match) continue;
  const company = inlineCompany || context.match(/(?:empresa|company)\s*:\s*([^\n|•]{2,100})/i)?.[1]?.trim() || 'Não informada';
  jobs.set(job.id, { ...job, ...match, title, company });
 }
 return [...jobs.values()];
}
