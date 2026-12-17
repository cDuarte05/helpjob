const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me';
export async function accessToken(env) {
 const response = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  body: new URLSearchParams({
   client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
   refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token'
  })
 });
 if (!response.ok) {
  const detail = await response.json().catch(() => ({}));
  const error = Error('OAuth do Gmail: HTTP ' + response.status);
  error.needsAuthorization = ['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(detail.error);
  throw error;
 }
 return (await response.json()).access_token;
}
export function alertQuery(start, label) {
 const trusted = '{from:jobalerts-noreply@linkedin.com from:jobs-noreply@linkedin.com}';
 const otherAlerts = '{from:no-reply@indeed.com from:indeedmail.com from:info@infojobs.com.br} {subject:vaga subject:vagas subject:job subject:jobs subject:alerta subject:alert}';
 return 'after:' + start + ' {label:' + label + ' (' + trusted + ') (' + otherAlerts + ')}';
}
export async function google(path, token) {
 const response = await fetch(gmail + path, { headers: { Authorization: 'Bearer ' + token } });
 if (!response.ok) {
  const error = Error('Gmail: HTTP ' + response.status);
  error.status = response.status;
  throw error;
 }
 return response.json();
}
function decode(value) {
 const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
 return new TextDecoder().decode(Uint8Array.from(atob(base64), char => char.charCodeAt(0)));
}
function parts(part, result) {
 if (part.filename) return;
 if (part.body?.data && ['text/html', 'text/plain'].includes(part.mimeType)) {
  result[part.mimeType] ||= decode(part.body.data).slice(0, 240_000);
 }
 for (const child of part.parts || []) parts(child, result);
}
export async function extract(message) {
 const payload = message.payload || {};
 const subject = payload.headers?.find(item => item.name.toLowerCase() === 'subject')?.value || '';
 const bodies = {};
 parts(payload, bodies);
 const html = bodies['text/html'];
 if (!html) {
  const plain = bodies['text/plain'] || '';
  const matches = [...plain.matchAll(/https:\/\/[^\s<>"\]]+/g)];
  return { subject, anchors: matches.map(match => ({
   href: match[0], text: '', context: plain.slice(Math.max(0, match.index - 180), match.index + 180)
  })) };
 }
 const anchors = [];
 let body = '';
 const rewriter = new HTMLRewriter()
  .onDocument({ text(chunk) { if (body.length < 100_000) body += chunk.text; } })
  .on('br,p,td,tr,div,li', { element() { body += '\n'; } })
  .on('a[href]', { element(element) {
   const anchor = { href: element.getAttribute('href'), start: body.length };
   element.onEndTag(() => { anchor.end = body.length; anchors.push(anchor); });
  } });
 await rewriter.transform(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })).arrayBuffer();
 return { subject, anchors: anchors.map((anchor, index) => ({
  href: anchor.href, text: body.slice(anchor.start, anchor.end),
  context: body.slice(anchor.end, Math.min(anchors[index + 1]?.start ?? body.length, anchor.end + 350))
 })) };
}
