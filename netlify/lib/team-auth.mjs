/* Checks who is calling a Netlify function, using their Firebase login.
   Returns { uid, email, name, role, canEdit } or { error, status }. */
export const FIREBASE_API_KEY = 'AIzaSyDEOMcvIohuR8pTVw3NArXsJeflZd6VxWM';
export const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/simba-films-8ce48/databases/(default)/documents';

export async function whoIs(req) {
  const idToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!idToken) return { error: 'not_signed_in', status: 401 };
  const look = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken })
  });
  if (!look.ok) return { error: 'not_signed_in', status: 401 };
  const user = ((await look.json()).users || [])[0];
  if (!user) return { error: 'not_signed_in', status: 401 };
  // read their team card with their own login, so the security rules decide
  const t = await fetch(`${FIRESTORE}/team/${encodeURIComponent(user.localId)}`, { headers: { authorization: `Bearer ${idToken}` } });
  if (!t.ok) return { error: 'not_on_team', status: 403 };
  const f = (await t.json()).fields || {};
  const role = f.role?.stringValue || 'member';
  return {
    uid: user.localId, email: user.email || '', role,
    name: f.name?.stringValue || user.displayName || user.email || 'Team member',
    canEdit: role === 'owner' || role === 'editor'
  };
}

export const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});
