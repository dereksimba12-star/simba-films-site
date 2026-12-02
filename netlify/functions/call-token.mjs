/* =========================================================
   /api/call-token
   Gives a team member a pass (JWT) to join a Simba Pictures call
   on JaaS (Jitsi as a Service). Only people on the team get one.

   Netlify environment variables (Site configuration → Environment variables):
     JAAS_APP_ID       vpaas-magic-cookie-xxxxxxxx
     JAAS_KEY_ID       the API key ID from JaaS (with or without the "AppID/" in front)
     JAAS_PRIVATE_KEY  the private key text (-----BEGIN PRIVATE KEY----- ...)
   ========================================================= */
import { createSign, createPrivateKey } from 'node:crypto';
import { whoIs, guestOf, json } from '../lib/team-auth.mjs';

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const appId = (process.env.JAAS_APP_ID || '').trim();
  let kid = (process.env.JAAS_KEY_ID || '').trim();
  const privateKey = fixPem(process.env.JAAS_PRIVATE_KEY || '');
  if (!appId || !kid || !privateKey) return json(501, { error: 'not_configured' });
  if (!kid.includes('/')) kid = `${appId}/${kid}`;

  // 1) + 2) who is asking: a team member (with the right to call) or an allowed guest
  let person = await whoIs(req);
  if (person.error) {
    const g = await guestOf(req);
    if (g.error) return json(person.status === 401 ? g.status : person.status, { error: person.error === 'not_signed_in' ? g.error : person.error });
    person = g;
  } else if (!person.can('call')) {
    return json(403, { error: 'calls_not_allowed' });
  }
  const name = person.name;
  const role = person.guest ? 'guest' : person.role;
  const user = { localId: person.uid, email: person.email || '' };

  // 3) which room?
  let body = {};
  try { body = await req.json(); } catch { /* empty body */ }
  const room = String(body.room || 'general').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60) || 'general';
  if (person.guest && room !== person.room) return json(403, { error: 'not_your_room' });
  const roomName = `simba-${room}`;

  // 4) sign the pass
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid, typ: 'JWT' };
  const payload = {
    aud: 'jitsi', iss: 'chat', sub: appId, room: '*',
    iat: now, nbf: now - 10, exp: now + 4 * 3600,
    context: {
      user: { id: user.localId, name, email: user.email, avatar: '', moderator: role === 'owner' || role === 'editor' ? 'true' : 'false' },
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
