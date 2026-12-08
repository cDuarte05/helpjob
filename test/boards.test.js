import assert from 'node:assert/strict';
import test from 'node:test';
import { boardEndpoint, nextBoardCursor } from '../src/boards.js';
import { directJobs, sources } from '../src/direct.js';

const jobicy = sources.find(source => source.provider === 'jobicy');
const himalayas = sources.find(source => source.id === 'himalayas-dev');
const now = Date.parse('2026-12-08T10:00:00Z');

test('Jobicy usa o anúncio original e ignora vagas expiradas ou fora da região', () => {
 const active = {
  id: 10, jobTitle: 'Developer .NET', companyName: 'Exemplo', jobGeo: 'Brazil',
  jobLevelSlugs: ['junior'], url: 'https://jobicy.com/jobs/10-developer', expiryDate: '2026-12-09T10:00:00Z'
 };
 const { jobs } = directJobs(jobicy, { jobs: [
  active,
  { ...active, id: 11, jobGeo: 'Canada' },
  { ...active, id: 12, expiryDate: '2026-12-01T10:00:00Z' },
  { ...active, id: 13, url: 'https://jobicy.com.example.net/jobs/13-developer' }
 ] }, '', now);
 assert.deepEqual(jobs.map(job => job.id), ['jobicy:10']);
 assert.equal(jobs[0].expiresAt, Date.parse(active.expiryDate));
 assert.equal(new URL(boardEndpoint(jobicy, 'a+b&c')).searchParams.get('cursor'), 'a+b&c');
});

test('Himalayas exige elegibilidade no Brasil e mantém o link de candidatura do provedor', () => {
 const guid = 'https://himalayas.app/companies/exemplo/jobs/backend-junior';
 const active = {
  title: 'Back-end Júnior', companyName: 'Exemplo', guid, applicationLink: guid + '?utm_source=api',
  locationRestrictions: ['Brazil'], timezoneRestrictions: [-3], expiryDate: (now + 86400000) / 1000
 };
 const { jobs } = directJobs(himalayas, { jobs: [
  active,
  { ...active, timezoneRestrictions: [-8] },
  { ...active, applicationLink: 'https://atsexterno.example/submit' }
 ] }, '', now);
 assert.equal(jobs.length, 1);
 assert.equal(jobs[0].url, active.applicationLink);
 assert.equal(nextBoardCursor(himalayas, '2', { jobs: [active] }), '3');
 assert.equal(nextBoardCursor(himalayas, '3', { jobs: [] }), '');
});
