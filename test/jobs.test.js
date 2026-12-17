import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, jobLink, vacancies } from '../src/jobs.js';
import { alertQuery } from '../src/gmail.js';

test('reconhece links de alertas do LinkedIn e do Indeed sem seguir redirecionamentos', () => {
 assert.equal(jobLink('https://www.linkedin.com/jobs/search/?currentJobId=123').id, 'LinkedIn:123');
 assert.equal(jobLink('https://www.linkedin.com/jobs/search/?currentJobId=abc'), null);
 assert.equal(jobLink('https://br.indeed.com/m/viewjob?jk=abc123').url, 'https://br.indeed.com/viewjob?jk=abc123');
 assert.equal(jobLink('https://not-indeed.com/m/viewjob?jk=abc123'), null);
 const query = alertQuery(123, 'HelpJob');
 assert.ok(query.startsWith('after:123 {label:HelpJob '));
 assert.match(query, /from:jobalerts-noreply@linkedin\.com/);
 assert.match(query, /from:no-reply@indeed\.com/);
});

test('canonicaliza variações da mesma vaga e rejeita domínios parecidos', () => {
 const url = 'https://www.linkedin.com/jobs/view/123/';
 assert.equal(jobLink(url).id, jobLink('https://br.linkedin.com/comm/jobs/view/dev-123/?trk=mail').id);
 assert.equal(jobLink('https://br.indeed.com/rc/clk?jk=abc123').url, 'https://br.indeed.com/viewjob?jk=abc123');
 assert.equal(jobLink('https://www.infojobs.com.br/vaga-de-dev__12345.aspx').id, 'InfoJobs:12345');
 assert.equal(jobLink('https://linkedin.com.example.net/jobs/view/123'), null);
});
test('respeita senioridade, região e preferência de suporte remoto', () => {
 assert.equal(classify('DevOps Sênior', 'Remoto'), null);
 assert.equal(classify('Desenvolvedor Pleno', 'Remoto .NET'), null);
 assert.equal(classify('Desenvolvedor Júnior', 'Híbrido em São Paulo'), null);
 assert.equal(classify('Suporte técnico', 'Presencial em Campinas'), null);
 assert.equal(classify('Suporte técnico', '100% remoto').model, 'Remoto');
 assert.deepEqual(classify('Backend Júnior .NET', 'Híbrido em Curitiba').keywords, ['.NET']);
});
test('junta links repetidos de um alerta sem atribuir texto de vagas vizinhas', () => {
 const href = 'https://www.linkedin.com/jobs/view/123/';
 const jobs = vacancies([
  { href, text: 'Ver vaga', context: '' },
  { href: href + '?trk=mail', text: 'Desenvolvedor Júnior', context: 'Empresa: Exemplo\nRemoto' },
  { href: 'https://www.linkedin.com/jobs/view/456/', text: 'Desenvolvedor Pleno', context: 'Remoto' }
 ], 'Alerta de vagas', '');
 assert.equal(jobs.length, 1);
 assert.equal(jobs[0].company, 'Exemplo');
});
