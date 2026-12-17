import assert from 'node:assert/strict';
import test from 'node:test';
import { planPortalSearch, portals, readPortalResults } from '../src/jsearch.js';

const now = Date.parse('2026-12-17T12:00:00Z');

test('planeja seis horários diários e consulta cada portal duas vezes', () => {
 const first = Date.parse('2026-12-17T00:00:00Z');
 const plans = Array.from({ length: 6 }, (_, index) => planPortalSearch(first + index * 4 * 3600_000));
 assert.deepEqual(plans.map(plan => plan.portal.name), ['LinkedIn', 'Indeed', 'InfoJobs', 'LinkedIn', 'Indeed', 'InfoJobs']);
 assert.equal(new Set(plans.map(plan => plan.slot)).size, 6);
 assert.equal(plans.filter(plan => plan.search.includes('suporte técnico')).length, 1);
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
 for (const portal of portals) {
  const { jobs } = readPortalResults({ data: { jobs: [
   listing, listing,
   { ...listing, job_country: 'US' },
   { ...listing, job_posted_at_datetime_utc: '2026-12-01T00:00:00Z' },
   { ...listing, job_title: 'Desenvolvedor Sênior' },
   { ...listing, job_apply_link: 'https://fake.example/123', apply_options: [] }
  ] } }, portal, '', now);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].source, portal.name);
  assert.equal(jobs[0].publishedAt, Date.parse('2026-12-16T12:00:00Z'));
 }
 assert.throws(() => readPortalResults({ error: true }, portals[0]));
});
