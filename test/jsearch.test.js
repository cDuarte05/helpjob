import assert from 'node:assert/strict';
import test from 'node:test';
import { planPortalSearch, readPortalResults } from '../src/jsearch.js';

const now = Date.parse('2026-12-17T12:00:00Z');

test('planeja quatro consultas diárias respeitando as seis páginas gratuitas por dia', () => {
 const first = Date.parse('2026-12-17T00:00:00Z');
 const plans = [];
 for (const day of [0, 1]) {
  const daily = Array.from({ length: 6 }, (_, index) => planPortalSearch(first + (day * 24 + index * 4) * 3600_000)).filter(Boolean);
  assert.equal(daily.length, 4);
  assert.equal(new Set(daily.map(plan => plan.slot)).size, 4);
  assert.deepEqual(daily.map(plan => plan.pages), [2, 1, 1, 2]);
  plans.push(...daily);
 }
 for (const term of ['Campinas', 'Curitiba', 'desenvolvedor júnior remoto', 'suporte técnico remoto']) {
  assert.ok(plans.some(plan => plan.search.includes(term)));
 }
 assert.ok(plans.every(plan => !/via (LinkedIn|Indeed|InfoJobs)/.test(plan.search)));
});

test('valida anúncios pelos links do portal e usa a data que o provedor informa', () => {
 const listing = {
  job_title: 'Desenvolvedor .NET Júnior', employer_name: 'Empresa',
  job_country: 'BR', job_location: 'Curitiba, PR', job_posted_at_datetime_utc: '2026-12-16T12:00:00Z',
  job_apply_link: 'https://www.linkedin.com/jobs/view/123/',
  apply_options: [
   { apply_link: 'https://br.indeed.com/viewjob?jk=abcd1234' },
   { apply_link: 'https://www.infojobs.com.br/vaga-de-desenvolvedor__123.aspx' }
  ]
 };
 const { jobs } = readPortalResults({ data: { jobs: [
  listing, listing,
  { ...listing, job_apply_link: listing.apply_options[0].apply_link, apply_options: [] },
  { ...listing, job_apply_link: listing.apply_options[1].apply_link, apply_options: [] },
  { ...listing, job_apply_link: 'https://empresa.gupy.io/jobs/123?ref=google', apply_options: [] },
  { ...listing, job_apply_link: 'https://vagas.solides.com.br/vaga/951388', apply_options: [] },
  { ...listing, job_apply_link: 'https://www.glassdoor.com.br/job-listing/desenvolvedor-junior.htm?jl=42930566&ref=google', apply_options: [] },
  { ...listing, job_country: 'US' },
  { ...listing, job_posted_at_datetime_utc: '2026-12-01T00:00:00Z' },
  { ...listing, job_title: 'Desenvolvedor Sênior' },
  { ...listing, job_apply_link: 'https://gupy.io.fake.example/jobs/123', apply_options: [] },
  { ...listing, job_apply_link: 'https://vagas.solides.com.br/vagas', apply_options: [] }
 ] } }, '', now);
 assert.deepEqual(jobs.map(job => job.source), ['LinkedIn', 'Indeed', 'InfoJobs', 'Gupy', 'Sólides', 'Glassdoor']);
 assert.ok(jobs.every(job => job.publishedAt === Date.parse('2026-12-16T12:00:00Z')));
 assert.equal(jobs[3].url, 'https://empresa.gupy.io/jobs/123');
 assert.equal(jobs[5].url, 'https://www.glassdoor.com.br/job-listing/desenvolvedor-junior.htm?jl=42930566');
 assert.throws(() => readPortalResults({ error: true }));
});
