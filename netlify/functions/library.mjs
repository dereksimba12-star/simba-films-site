/* =========================================================
   /api/library — private files of the Team space reading room
   (screenplays, treatments, budgets…). Stored in Netlify Blobs.
   Only team members can read; owners and editors can add/delete.
     GET    /api/library?key=…                       → the file
     POST   /api/library?project=…&name=…  (body = file) → { key, size, type }
     DELETE /api/library?key=…
   ========================================================= */
import { getStore } from '@netlify/blobs';
import { whoIs, json } from '../lib/team-auth.mjs';

const MAX_BYTES = 5.5 * 1024 * 1024; // a Netlify function accepts about 6 MB per request
const KEY_RE = /^[a-z0-9-]{1,60}\/[a-z0-9-]{1,40}$/;

export default async (req) => {
  const who = await whoIs(req);
  if (who.error) return json(who.status, { error: who.error });

  const url = new URL(req.url);
  const store = getStore({ name: 'library', consistency: 'strong' });

  if (req.method === 'GET') {
    const key = url.searchParams.get('key') || '';
    if (!KEY_RE.test(key)) return json(400, { error: 'bad_key' });
    const entry = await store.getWithMetadata(key, { type: 'arrayBuffer' });
    if (!entry || !entry.data) return json(404, { error: 'not_found' });
    const m = entry.metadata || {};
    const safeName = String(m.name || 'file').replace(/[^\w.\- ]/g, '_');
    return new Response(entry.data, {
      status: 200,
      headers: {
        'content-type': m.type || 'application/octet-stream',
        'content-disposition': `inline; filename="${safeName}"`,
        'cache-control': 'private, no-store'
      }
    });
  }

  if (!who.canEdit && !who.can('upload')) return json(403, { error: 'not_allowed' });

  if (req.method === 'POST') {
    const project = String(url.searchParams.get('project') || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60);
    if (!project) return json(400, { error: 'no_project' });
    const name = String(url.searchParams.get('name') || 'file').slice(0, 140);
    const type = (req.headers.get('content-type') || 'application/octet-stream').split(';')[0];
    const buf = await req.arrayBuffer();
    if (!buf.byteLength) return json(400, { error: 'empty_file' });
    if (buf.byteLength > MAX_BYTES) return json(413, { error: 'too_big' });
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const key = `${project}/${id}`;
    await store.set(key, buf, { metadata: { name, type, size: buf.byteLength, by: who.uid } });
    return json(200, { key, size: buf.byteLength, type });
  }

  if (req.method === 'DELETE') {
    const key = url.searchParams.get('key') || '';
    if (!KEY_RE.test(key)) return json(400, { error: 'bad_key' });
    await store.delete(key);
    return json(200, { ok: true });
  }

  return json(405, { error: 'method_not_allowed' });
};

export const config = { path: '/api/library' };
