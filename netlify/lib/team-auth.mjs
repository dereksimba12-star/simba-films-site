/* Checks who is calling a Netlify function, using their Firebase login.
   whoIs(req)  → team member  { uid, email, name, role, perms, canEdit, can(p) }
   guestOf(req) → guest      { uid, name, room, guest: true }
   Both return { error, status } when not allowed. */
export const FIREBASE_API_KEY = 'AIzaSyDEOMcvIohuR8pTVw3NArXsJeflZd6VxWM';
export const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/simba-films-8ce48/databases/(default)/documents';

const tokenOf = (req) => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');

async function lookup(idToken) {
  if (!idToken) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken })
  });
  if (!r.ok) return null;
  return ((await r.json()).users || [])[0] || null;
}

// read a document with the caller's own login, so the security rules decide
async function readDoc(path, idToken) {
  const r = await fetch(`${FIRESTORE}/${path}`, { headers: { authorization: `Bearer ${idToken}` } });
  if (!r.ok) return null;
  return (await r.json()).fields || {};
}

function boolMap(f) {
  const out = {};
  const m = f && f.mapValue && f.mapValue.fields;
  if (m) for (const k in m) if ('booleanValue' in m[k]) out[k] = m[k].booleanValue;
  return out;
}

const DEFAULTS = { call: true, chat: true, admitGuests: true, upload: false };

export async function whoIs(req) {
  const idToken = tokenOf(req);
  const user = await lookup(idToken);
  if (!user) return { error: 'not_signed_in', status: 401 };
  const f = await readDoc(`team/${encodeURIComponent(user.localId)}`, idToken);
  if (!f) return { error: 'not_on_team', status: 403 };
  const role = f.role?.stringValue || 'member';
  const perms = { ...DEFAULTS, ...boolMap(f.perms) };
  const canEdit = role === 'owner' || role === 'editor';
  return {
    uid: user.localId, email: user.email || '', role, perms, canEdit,
    name: f.name?.stringValue || user.displayName || user.email || 'Team member',
    can: (p) => role === 'owner' || perms[p] === true
  };
}

export async function guestOf(req) {
  const idToken = tokenOf(req);
  const user = await lookup(idToken);
  if (!user) return { error: 'not_signed_in', status: 401 };
  const f = await readDoc(`guests/${encodeURIComponent(user.localId)}`, idToken);
  if (!f) return { error: 'not_allowed', status: 403 };
  const expires = Date.parse(f.expires?.timestampValue || '') || 0;
  if (expires < Date.now()) return { error: 'expired', status: 403 };
  return { uid: user.localId, name: f.name?.stringValue || 'Guest', room: f.room?.stringValue || '', guest: true };
}

export const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});
