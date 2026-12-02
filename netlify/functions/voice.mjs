/* =========================================================
   /api/voice — voice notes of the Team space chat
   Stored privately in Netlify Blobs. Team members (with the
   right to chat) and the guests of that room can send and play.
     POST /api/voice?room=…   (body = audio)  → { key, size, type }
     GET  /api/voice?key=room/id              → the audio
   ========================================================= */
import { getStore } from '@netlify/blobs';
import { whoIs, guestOf, json } from '../lib/team-auth.mjs';

const MAX_BYTES = 5 * 1024 * 1024;           // about 5 minutes of voice
const ROOM_RE = /^[a-z0-9-]{1,60}$/;
const KEY_RE = /^[a-z0-9-]{1,60}\/[a-z0-9-]{1,40}$/;

async function person(req) {
  const t = await whoIs(req);
  if (!t.error) return t;
  const g = await guestOf(req);
  return g.error ? { error: t.status === 401 ? g.error : 'not_allowed', status: t.status === 401 ? g.status : 403 } : g;
}

export default async (req) => {
  const p = await person(req);
  if (p.error) return json(p.status, { error: p.error });
  const url = new URL(req.url);
  const store = getStore({ name: 'voice', consistency: 'strong' });

  if (req.method === 'GET') {
    const key = url.searchParams.get('key') || '';
    if (!KEY_RE.test(key)) return json(400, { error: 'bad_key' });
    if (p.guest && key.split('/')[0] !== p.room) return json(403, { error: 'not_your_room' });
    const entry = await store.getWithMetadata(key, { type: 'arrayBuffer' });
    if (!entry || !entry.data) return json(404, { error: 'not_found' });
    return new Response(entry.data, {
      headers: { 'content-type': (entry.metadata && entry.metadata.type) || 'audio/webm', 'cache-control': 'private, max-age=86400' }
    });
  }

  if (req.method === 'POST') {
    const room = String(url.searchParams.get('room') || '');
    if (!ROOM_RE.test(room)) return json(400, { error: 'bad_room' });
    if (p.guest ? p.room !== room : !p.can('chat')) return json(403, { error: 'not_allowed' });
    const type = (req.headers.get('content-type') || 'audio/webm').split(';')[0];
    if (!type.startsWith('audio/')) return json(400, { error: 'not_audio' });
    const buf = await req.arrayBuffer();
    if (!buf.byteLength) return json(400, { error: 'empty' });
    if (buf.byteLength > MAX_BYTES) return json(413, { error: 'too_big' });
    const key = `${room}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await store.set(key, buf, { metadata: { type, size: buf.byteLength, by: p.uid } });
    return json(200, { key, size: buf.byteLength, type });
  }

  return json(405, { error: 'method_not_allowed' });
};

export const config = { path: '/api/voice' };
