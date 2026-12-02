/* =========================================================
   /api/media — pictures for the public website (people, projects,
   news, top of the page…). Stored in Netlify Blobs.
     GET  /api/media?key=…   → the picture (public, cached)
     POST /api/media?name=…  (body = image) → { url }  — owners/editors only
   ========================================================= */
import { getStore } from '@netlify/blobs';
import { whoIs, json } from '../lib/team-auth.mjs';

const MAX_BYTES = 6 * 1024 * 1024 - 200 * 1024;
const KEY_RE = /^img\/[a-z0-9-]{1,40}$/;

export default async (req) => {
  const url = new URL(req.url);
  const store = getStore({ name: 'media', consistency: 'strong' });

  if (req.method === 'GET') {
    const key = url.searchParams.get('key') || '';
    if (!KEY_RE.test(key)) return new Response('Not found', { status: 404 });
    const entry = await store.getWithMetadata(key, { type: 'arrayBuffer' });
    if (!entry || !entry.data) return new Response('Not found', { status: 404 });
    return new Response(entry.data, {
      headers: {
        'content-type': (entry.metadata && entry.metadata.type) || 'image/jpeg',
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff'
      }
    });
  }

  if (req.method === 'POST') {
    const who = await whoIs(req);
    if (who.error) return json(who.status, { error: who.error });
    if (!who.canEdit) return json(403, { error: 'not_allowed' });
    const type = (req.headers.get('content-type') || '').split(';')[0];
    if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) return json(400, { error: 'not_an_image' });
    const buf = await req.arrayBuffer();
    if (!buf.byteLength) return json(400, { error: 'empty' });
    if (buf.byteLength > MAX_BYTES) return json(413, { error: 'too_big' });
    const key = `img/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await store.set(key, buf, { metadata: { type, size: buf.byteLength, by: who.uid, name: String(url.searchParams.get('name') || '').slice(0, 120) } });
    return json(200, { url: `/api/media?key=${key}`, size: buf.byteLength });
  }

  return json(405, { error: 'method_not_allowed' });
};

export const config = { path: '/api/media' };
