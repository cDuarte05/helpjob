import assert from 'node:assert/strict';
import test from 'node:test';
import { additionalPortals, readAdditionalResults } from '../src/portal-sources.js';

const [linkedin, infojobs] = additionalPortals;
const now = Date.parse('2026-12-17T12:00:00Z');

test('usa ID canônico do LinkedIn e preserva os filtros de senioridade e localização', () => {
 const listing = { job_uid: '321', job_title: 'Desenvolvedor Node.js Júnior', job_country: 'BR', job_location: 'Brasil' };
 const { listings, jobs } = readAdditionalResults(linkedin, { data: { jobs: [
  listing, listing,
  { ...listing, job_uid: '322', job_country: 'US' },
  { ...listing, job_uid: '323', job_title: 'Desenvolvedor Sênior' },
  { ...listing, job_uid: '324', job_posted_at_datetime_utc: '2026-12-01T12:00:00Z' },
  { ...listing, job_uid: null, job_apply_link: 'https://br.indeed.com/viewjob?jk=abc' }
 ] } }, { remote: true }, '', now);
 assert.equal(listings, 6);
 assert.deepEqual(jobs.map(job => [job.id, job.model]), [['LinkedIn:321', 'Remoto']]);
});

test('seleciona páginas individuais do InfoJobs e ignora resultados genéricos e encerrados', () => {
 const listing = {
  title: 'Vaga de emprego de Desenvolvedor Full Stack Júnior em Todo Brasil',
  url: 'https://www.infojobs.com.br/vaga-de-desenvolvedor__123.aspx?ref=busca',
  snippet: 'Trabalho em home office.'
 };
 const { jobs } = readAdditionalResults(infojobs, { data: { organic_results: [
  listing, listing,
  { ...listing, url: 'https://www.infojobs.com.br/vagas-de-emprego-desenvolvedor.aspx' },
  { ...listing, url: 'https://www.infojobs.com.br/vaga-de-desenvolvedor__456.aspx', snippet: 'Essa vaga está encerrada.' },
  { ...listing, url: 'https://www.infojobs.com.br/vaga-de-desenvolvedor__789.aspx', snippet: 'Vaga presencial, sem home office.' }
 ] } }, { remote: true }, '', now);
 assert.equal(jobs.length, 1);
 assert.equal(jobs[0].id, 'InfoJobs:123');
 assert.equal(jobs[0].title, 'Desenvolvedor Full Stack Júnior');
 assert.equal(jobs[0].publishedAt, null);
});
