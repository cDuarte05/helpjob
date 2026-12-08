import { accessToken, extract, google } from './gmail.js';
import { vacancies } from './jobs.js';

const windowMs = 15 * 86400 * 1000;
const lock = 'gmail-lease';
export async function synchronize(env) {
 if (!env.GMAIL_ACCOUNT || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) return;
 const db = env.DB;
 const now = Date.now();
 const cutoff = now - windowMs;
 const lease = String(now + 120_000);
 const acquired = await db.prepare(
  'INSERT INTO state VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(state.value AS INTEGER) < ?'
 ).bind(lock, lease, now).run();
 if (!acquired.meta.changes) return;
 try {
  const token = await accessToken(env);
  const profile = await google('/profile', token);
  if (profile.emailAddress.toLowerCase() !== env.GMAIL_ACCOUNT.trim().toLowerCase()) throw Error('Conta Gmail diferente da configurada.');
  const label = env.GMAIL_LABEL || 'HelpJob';
  if (!/^[A-Za-z0-9_-]+$/.test(label)) throw Error('Marcador Gmail inválido.');
  const saved = await db.prepare("SELECT value FROM state WHERE key='gmail-cursor'").first('value');
  const cursor = saved ? JSON.parse(saved) : null;
  const start = cursor?.start ?? Math.floor(cutoff / 1000);
  const query = new URLSearchParams({ q: 'after:' + start + ' label:' + label, maxResults: '8' });
  if (cursor?.page) query.set('pageToken', cursor.page);
  let page;
  try { page = await google('/messages?' + query, token); }
  catch (error) {
   if (!cursor || error.status !== 400) throw error;
   await db.prepare("DELETE FROM state WHERE key='gmail-cursor'").run();
   return;
  }
  const ids = (page.messages || []).map(message => message.id);
  const seen = ids.length ? (await db.prepare(
   'SELECT id FROM messages WHERE id IN (' + ids.map(() => '?').join(',') + ')'
  ).bind(...ids).all()).results : [];
  const known = new Set(seen.map(record => record.id));
  const writes = [];
  for (const id of ids.filter(id => !known.has(id))) {
   let message;
   try { message = await google('/messages/' + encodeURIComponent(id) + '?format=full', token); }
   catch (error) { if (error.status === 404) continue; throw error; }
   const receivedAt = Number(message.internalDate) || now;
   const content = receivedAt >= cutoff ? await extract(message) : null;
   const jobs = content ? vacancies(content.anchors, content.subject, env.EXTRA_KEYWORDS).slice(0, 20) : [];
   for (const job of jobs) writes.push(db.prepare(
    'INSERT OR IGNORE INTO jobs (id,title,company,location,model,source,url,reason,keywords,discovered_at) VALUES (?,?,?,?,?,?,?,?,?,?)'
   ).bind(job.id, job.title, job.company, job.location, job.model, job.source, job.url, job.reason, JSON.stringify(job.keywords), receivedAt));
   writes.push(db.prepare('INSERT OR IGNORE INTO messages VALUES (?,?)').bind(id, receivedAt));
  }
  writes.push(db.prepare('DELETE FROM messages WHERE seen_at < ?').bind(cutoff));
  writes.push(page.nextPageToken
   ? db.prepare("INSERT INTO state VALUES ('gmail-cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({ start, page: page.nextPageToken }))
   : db.prepare("DELETE FROM state WHERE key='gmail-cursor'"));
  writes.push(db.prepare("INSERT INTO state VALUES ('last-sync',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(now)));
  await db.batch(writes);
 } finally {
  await db.prepare('DELETE FROM state WHERE key=? AND value=?').bind(lock, lease).run();
 }
}
export async function notify(env) {
 if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
 const db = env.DB;
 const { results } = await db.prepare(
  "SELECT * FROM jobs WHERE telegram='pending' AND unavailable=0 AND (expires_at IS NULL OR expires_at>?) ORDER BY discovered_at DESC LIMIT 4"
 ).bind(Date.now()).all();
 for (const job of results) {
  const claim = await db.prepare("UPDATE jobs SET telegram='sending' WHERE id=? AND telegram='pending'").bind(job.id).run();
  if (!claim.meta.changes) continue;
  let status = 'uncertain';
  try {
   const response = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
     chat_id: env.TELEGRAM_CHAT_ID, link_preview_options: { is_disabled: true },
     text: [job.title, job.company + ' · ' + job.location + ' · ' + job.model, job.source + ' · ' + job.reason, job.url].join('\n')
    })
   });
   const result = await response.json();
   if (response.ok && result.ok) status = 'sent';
   else if (result.ok === false && response.status < 500) status = 'pending';
  } catch { /* The request may have been accepted before the connection failed. */ }
  await db.prepare("UPDATE jobs SET telegram=?, notified_at=? WHERE id=?").bind(status, status === 'sent' ? Date.now() : null, job.id).run();
  if (status !== 'sent') break;
 }
}
