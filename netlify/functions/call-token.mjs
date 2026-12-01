/* =========================================================
   /api/call-token
   Gives a team member a pass (JWT) to join a Simba Films call
   on JaaS (Jitsi as a Service). Only people on the team get one.

   Netlify environment variables (Site configuration → Environment variables):
     JAAS_APP_ID       vpaas-magic-cookie-xxxxxxxx
     JAAS_KEY_ID       the API key ID from JaaS (with or without the "AppID/" in front)
     JAAS_PRIVATE_KEY  the private key text (-----BEGIN PRIVATE KEY----- ...)
   ========================================================= */
import { createSign, createPrivateKey } from 'node:crypto';

const FIREBASE_API_KEY = 'AIzaSyDEOMcvIohuR8pTVw3NArXsJeflZd6VxWM';
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/simba-films-8ce48/databases/(default)/documents';

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const appId = (process.env.JAAS_APP_ID || '').trim();
  let kid = (process.env.JAAS_KEY_ID || '').trim();
  const privateKey = fixPem(process.env.JAAS_PRIVATE_KEY || '');
  if (!appId || !kid || !privateKey) return json(501, { error: 'not_configured' });
  if (!kid.includes('/')) kid = `${appId}/${kid}`;

  // 1) who is asking? (Firebase login token)
  const idToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!idToken) return json(401, { error: 'not_signed_in' });
  const look = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken })
  });
  if (!look.ok) return json(401, { error: 'not_signed_in' });
  const user = ((await look.json()).users || [])[0];
  if (!user) return json(401, { error: 'not_signed_in' });

  // 2) are they on the team? (read with their own login, so the security rules decide)
  const t = await fetch(`${FIRESTORE}/team/${encodeURIComponent(user.localId)}`, { headers: { authorization: `Bearer ${idToken}` } });
  if (!t.ok) return json(403, { error: 'not_on_team' });
  const f = (await t.json()).fields || {};
  const name = f.name?.stringValue || user.displayName || user.email || 'Team member';
  const role = f.role?.stringValue || 'member';

  // 3) which room?
  let body = {};
  try { body = await req.json(); } catch { /* empty body */ }
  const room = String(body.room || 'general').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'general';
  const roomName = `simba-${room}`;

  // 4) sign the pass
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid, typ: 'JWT' };
  const payload = {
    aud: 'jitsi', iss: 'chat', sub: appId, room: '*',
    iat: now, nbf: now - 10, exp: now + 4 * 3600,
    context: {
      user: { id: user.localId, name, email: user.email || '', avatar: '', moderator: role === 'owner' || role === 'editor' ? 'true' : 'false' },
      features: { livestreaming: false, recording: false, transcription: false, 'outbound-call': false, 'sip-outbound-call': false }
    }
  };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  let signature;
  try { signature = createSign('RSA-SHA256').update(data).sign(createPrivateKey(privateKey)); }
  catch (e) { return json(500, { error: 'bad_private_key' }); }

  return json(200, { jwt: `${data}.${b64url(signature)}`, appId, roomName: `${appId}/${roomName}` });
};

// A key pasted into a one-line box loses its line breaks ("-----BEGIN ... KEY----- MIIE... -----END ... KEY-----").
// Rebuild a clean PEM: header, base64 body in 64-character lines, footer.
function fixPem(raw) {
  const text = String(raw).replace(/\\n/g, '\n').trim();
  const m = text.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) return text;
  const label = m[1].trim();
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, '');
  return `-----BEGIN ${label}-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;
}

export const config = { path: '/api/call-token' };
