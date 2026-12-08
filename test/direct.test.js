import assert from 'node:assert/strict';
import test from 'node:test';
import { directJobs, sources } from '../src/direct.js';

test('Greenhouse mantém vagas acessíveis do Brasil e usa o ID oficial', () => {
 const source = sources.find(item => item.id === 'sezzle');
 const posting = { id: 20, title: 'Junior Software Engineer', location: { name: 'Brazil, Remote' } };
 const data = directJobs(source, { jobs: [
  posting,
  { ...posting, absolute_url: 'https://example.com/incorrect' },
  { ...posting, id: 21, location: { name: 'Argentina, Remote' } },
  { ...posting, id: 22, location: { name: 'São Paulo, Hybrid' } },
  { ...posting, id: 23, location: { name: 'Campinas, Brazil, Hybrid' } },
  { ...posting, id: 24, title: 'Intermediate Support Analyst', location: { name: 'Campinas, Brazil' } }
 ] });
 assert.equal(data.listings, 6);
 assert.deepEqual(data.jobs.map(job => job.id), ['greenhouse:sezzle:20', 'greenhouse:sezzle:23']);
 assert.equal(data.jobs[0].url, 'https://job-boards.greenhouse.io/sezzle/jobs/20');
 assert.equal(data.jobs[1].model, 'Híbrido');
});

test('Backend Brasil ignora anúncios fechados, antigos, não verificados e pull requests', () => {
 const source = sources.find(item => item.provider === 'github');
 const now = Date.parse('2026-12-08T12:00:00Z');
 const posting = {
  number: 42, title: '[Remoto] Dev Node.js Júnior na Exemplo', state: 'open',
  labels: [{ name: 'verificada' }, { name: 'Node.js' }],
  updated_at: '2026-12-01T00:00:00Z'
 };
 const data = directJobs(source, [
  posting,
  { ...posting, number: 43, state: 'closed' },
  { ...posting, number: 44, labels: [] },
  { ...posting, number: 45, pull_request: {} },
  { ...posting, number: 46, updated_at: '2026-06-01T00:00:00Z' }
 ], '', now);
 assert.deepEqual(data.jobs.map(job => job.id), ['github:backend-br/vagas:42']);
 assert.equal(data.jobs[0].company, 'Exemplo');
 assert.deepEqual(data.jobs[0].keywords, ['Node.js']);
});
