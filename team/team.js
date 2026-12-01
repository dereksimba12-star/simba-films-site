/* =========================================================
   SIMBA FILMS — Team space
   Real-time chat in channels + video calls (JaaS / Jitsi)
   with screen sharing. Every team member can use it.
   ========================================================= */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, addDoc, deleteDoc, collection, query, orderBy, limitToLast,
  onSnapshot, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyDEOMcvIohuR8pTVw3NArXsJeflZd6VxWM',
  authDomain: 'simba-films-8ce48.firebaseapp.com',
  projectId: 'simba-films-8ce48',
  storageBucket: 'simba-films-8ce48.firebasestorage.app',
  messagingSenderId: '634862223188',
  appId: '1:634862223188:web:742761b73575d15f0b52c1'
});
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const LIVE_MS = 2 * 60 * 1000; // presence older than this = not in the call anymore

let me = null;          // { uid, name, email, role }
let channels = [];
let current = null;     // channel id
let unsubMsgs = null;
let lastSeen = {};      // channel -> ms
let latest = {};        // channel -> ms of newest message
let presence = [];
let team = [];
let call = null;        // { api, channel }
let heartbeat = null;

try { lastSeen = JSON.parse(localStorage.getItem('simba-seen') || '{}'); } catch (e) { lastSeen = {}; }
const saveSeen = () => { try { localStorage.setItem('simba-seen', JSON.stringify(lastSeen)); } catch (e) { /* ignore */ } };

/* =========================================================
   SIGN IN
   ========================================================= */
onAuthStateChanged(auth, async (user) => {
  $('#login').hidden = $('#noteam').hidden = $('#app').hidden = true;
  if (!user) { $('#login').hidden = false; return; }
  let member = null;
  try { const s = await getDoc(doc(db, 'team', user.uid)); member = s.exists() ? s.data() : null; } catch (e) { member = null; }
  if (!member) { $('#noteam-uid').textContent = user.uid; $('#noteam').hidden = false; return; }
  me = { uid: user.uid, email: user.email, name: member.name || user.email, role: member.role || 'member' };
  $('#me-avatar').textContent = initials(me.name);
  $('#me-avatar').title = `${me.name} · ${me.role}`;
  $('#to-admin').hidden = $('#to-admin-side').hidden = !(me.role === 'owner' || me.role === 'editor');
  $('#new-channel').hidden = !(me.role === 'owner' || me.role === 'editor');
  $('#app').hidden = false;
  start();
});

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target; const btn = $('button[type=submit]', f);
  $('#login-err').textContent = ''; btn.disabled = true;
  try { await signInWithEmailAndPassword(auth, f.email.value.trim(), f.password.value); }
  catch (err) { $('#login-err').textContent = 'Wrong email or password. Try again.'; }
  btn.disabled = false;
});
$('#forgot').addEventListener('click', async () => {
  const email = $('#login-form').email.value.trim();
  if (!email) { $('#login-err').textContent = 'Write your email first, then click "Forgot your password?".'; return; }
  try { await sendPasswordResetEmail(auth, email); toast('We sent you an email to choose a new password.'); }
  catch (e) { $('#login-err').textContent = 'Could not send the email. Check the address.'; }
});
$$('[data-signout]').forEach((b) => b.addEventListener('click', async () => { await leaveCall(); signOut(auth); }));

/* =========================================================
   START: channels, team, presence
   ========================================================= */
let started = false;
function start() {
  if (started) return; started = true;

  onSnapshot(query(collection(db, 'channels'), orderBy('order')), (snap) => {
    channels = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    channels.forEach(watchLatest);
    if (!current || !channels.find((c) => c.id === current)) {
      const fromHash = location.hash.slice(1);
      openChannel(channels.find((c) => c.id === fromHash) ? fromHash : (channels[0] && channels[0].id));
    }
    renderChannels();
  }, fail);

  onSnapshot(collection(db, 'team'), (snap) => {
    team = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const order = { owner: 0, editor: 1, member: 2 };
    $('#people').innerHTML = team.sort((a, b) => (order[a.role] ?? 3) - (order[b.role] ?? 3) || String(a.name).localeCompare(String(b.name)))
      .map((p) => `<li><span class="avatar avatar--sm">${esc(initials(p.name))}</span>${esc(p.name || p.email)}<span class="role">${esc(p.role || 'member')}</span></li>`).join('');
  }, fail);

  onSnapshot(collection(db, 'presence'), (snap) => {
    presence = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderPresence();
  }, fail);
  setInterval(renderPresence, 30000);

  // menu on phones
  $('[data-menu]').addEventListener('click', () => {
    const open = $('#side').classList.toggle('is-open');
    $('[data-menu]').setAttribute('aria-expanded', open);
  });

  $('#new-channel').addEventListener('click', createChannel);
  $('#join').addEventListener('click', () => joinCall(current));
  $('#leave').addEventListener('click', leaveCall);
  $('#stage-size').addEventListener('click', () => {
    const big = $('#stage').classList.toggle('is-big');
    $('#stage-size').textContent = big ? 'Smaller' : 'Bigger';
  });
  setupComposer();
  addEventListener('beforeunload', () => { if (call) deleteDoc(doc(db, 'presence', me.uid)); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) markSeen(); });
}

/* ---------- channels ---------- */
const latestUnsubs = {};
function watchLatest(c) {
  if (latestUnsubs[c.id]) return;
  latestUnsubs[c.id] = onSnapshot(query(collection(db, 'channels', c.id, 'messages'), orderBy('at'), limitToLast(1)), (snap) => {
    const d = snap.docs[0] && snap.docs[0].data();
    latest[c.id] = d && d.at ? d.at.toMillis() : 0;
    if (d && d.uid === me.uid) { lastSeen[c.id] = Math.max(lastSeen[c.id] || 0, latest[c.id]); saveSeen(); }
    renderChannels();
    updateTitle();
  });
}

function renderChannels() {
  const liveIn = new Set(livePeople().map((p) => p.channel));
  $('#channels').innerHTML = channels.map((c) => {
    const unread = c.id !== current && (latest[c.id] || 0) > (lastSeen[c.id] || 0);
    const right = liveIn.has(c.id) ? '<span class="chan__call">● CALL</span>' : unread ? '<span class="chan__dot" aria-label="new messages"></span>' : '';
    return `<button type="button" class="chan" data-ch="${esc(c.id)}" aria-current="${c.id === current}"><span class="chan__hash">#</span>${esc(c.name || c.id)}${right}</button>`;
  }).join('');
  $$('[data-ch]').forEach((b) => b.addEventListener('click', () => { openChannel(b.dataset.ch); $('#side').classList.remove('is-open'); }));
}

function openChannel(id) {
  if (!id) { $('#msgs').innerHTML = '<p class="empty-chat">No channels yet.</p>'; return; }
  current = id;
  history.replaceState(null, '', '#' + id);
  const c = channels.find((x) => x.id === id) || { name: id };
  $('#chan-title').textContent = '# ' + (c.name || id);
  $('#chan-desc').textContent = c.description || '';
  renderChannels();
  renderPresence();
  if (unsubMsgs) unsubMsgs();
  $('#msgs').innerHTML = '<p class="empty-chat">Loading…</p>';
  unsubMsgs = onSnapshot(query(collection(db, 'channels', id, 'messages'), orderBy('at'), limitToLast(200)), (snap) => {
    renderMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    markSeen();
  }, fail);
}

async function createChannel() {
  const name = (prompt('Name of the new channel (for example: blood-coltan, editing, marketing):') || '').trim();
  if (!name) return;
  const id = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
  if (!id) return;
  const description = (prompt('Short description (optional):') || '').trim();
  try {
    await setDoc(doc(db, 'channels', id), { name: id, description, order: channels.length + 1 });
    openChannel(id);
  } catch (e) { fail(e); }
}

function markSeen() {
  if (!current || document.hidden) return;
  lastSeen[current] = Math.max(Date.now(), latest[current] || 0);
  saveSeen(); renderChannels(); updateTitle();
}
function updateTitle() {
  const n = channels.filter((c) => (latest[c.id] || 0) > (lastSeen[c.id] || 0) && (c.id !== current || document.hidden)).length;
  document.title = (n ? `(${n}) ` : '') + 'Simba Films — Team space';
}

/* ---------- messages ---------- */
function linkify(text) {
  return esc(text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
function renderMessages(list) {
  const box = $('#msgs');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  if (!list.length) {
    box.innerHTML = '<p class="empty-chat">No messages yet. Say hello to the team.</p>';
    return;
  }
  let html = ''; let lastDay = ''; let prev = null;
  const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
  list.forEach((m) => {
    const t = m.at ? m.at.toDate() : new Date();
    const day = dayFmt.format(t);
    if (day !== lastDay) { html += `<div class="day">${esc(day)}</div>`; lastDay = day; prev = null; }
    const cont = prev && prev.uid === m.uid && m.type !== 'system' && prev.type !== 'system' && t - prev.t < 5 * 60 * 1000;
    const mine = m.uid === me.uid;
    const canDel = mine || me.role === 'owner';
    html += `<div class="msg${cont ? ' msg--cont' : ''}${mine ? ' msg--mine' : ''}${m.type === 'system' ? ' msg--system' : ''}">
      <span class="avatar">${esc(initials(m.name))}</span>
      <div>${cont ? '' : `<div class="msg__head"><span class="msg__name">${esc(m.name)}</span><span class="msg__time">${esc(timeFmt.format(t))}</span></div>`}
        <div class="msg__text">${linkify(m.text)}</div></div>
      ${canDel ? `<button type="button" class="msg__del" data-del="${esc(m.id)}" aria-label="Delete message">Delete</button>` : ''}
    </div>`;
    prev = { uid: m.uid, type: m.type, t };
  });
  box.innerHTML = html;
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this message?')) return;
    try { await deleteDoc(doc(db, 'channels', current, 'messages', b.dataset.del)); } catch (e) { fail(e); }
  }));
  if (nearBottom || list[list.length - 1].uid === me.uid) box.scrollTop = box.scrollHeight;
}

function setupComposer() {
  const ta = $('#msg');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px'; };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#composer').requestSubmit(); }
  });
  $('#composer').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text || !current) return;
    ta.value = ''; grow();
    try { await send(current, text); } catch (err) { ta.value = text; fail(err); }
  });
}
function send(channel, text, type) {
  return addDoc(collection(db, 'channels', channel, 'messages'), {
    uid: me.uid, name: me.name, text, at: serverTimestamp(), ...(type ? { type } : {})
  });
}

/* =========================================================
   CALLS (JaaS / Jitsi): video, audio, screen sharing
   ========================================================= */
function livePeople() {
  const now = Date.now();
  return presence.filter((p) => p.channel && p.at && now - p.at.toMillis() < LIVE_MS);
}
function renderPresence() {
  const live = livePeople();
  $('#live').innerHTML = live.length
    ? live.map((p) => `<li><span class="avatar avatar--sm avatar--live">${esc(initials(p.name))}</span>${esc(p.name)} <span class="muted small">#${esc(p.channel)}</span></li>`).join('')
    : '<li class="muted small">Nobody</li>';
  const here = live.filter((p) => p.channel === current);
  const pill = $('#live-pill');
  pill.hidden = here.length === 0;
  $('span', pill).textContent = `${here.length} in the call`;
  $('#join span').textContent = call && call.channel === current ? 'In the call' : here.length ? 'Join call' : 'Start call';
  $('#join').disabled = !!(call && call.channel === current);
  renderChannels();
}

let jitsiScript = null;
function loadJitsi(appId) {
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  if (jitsiScript) return jitsiScript;
  jitsiScript = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = `https://8x8.vc/${encodeURIComponent(appId)}/external_api.js`;
    s.onload = ok; s.onerror = () => { jitsiScript = null; no(new Error('jitsi_script')); };
    document.head.appendChild(s);
  });
  return jitsiScript;
}

async function joinCall(channel) {
  if (!channel) return;
  if (call) await leaveCall();
  const btn = $('#join'); btn.disabled = true; $('span', btn).textContent = 'Connecting…';
  try {
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch('/api/call-token', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ room: channel })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 501) throw new Error('Calls are not switched on yet: the JaaS keys still need to be added in Netlify.');
    if (!res.ok) throw new Error('Could not open the call (' + (data.error || res.status) + ').');
    await loadJitsi(data.appId);

    $('#stage').hidden = false;
    $('#stage-title').textContent = 'Call · #' + channel;
    $('#jitsi').innerHTML = '';
    const api = new window.JitsiMeetExternalAPI('8x8.vc', {
      roomName: data.roomName,
      jwt: data.jwt,
      parentNode: $('#jitsi'),
      width: '100%', height: '100%',
      userInfo: { displayName: me.name, email: me.email },
      configOverwrite: {
        prejoinConfig: { enabled: true },
        disableDeepLinking: true,
        startWithAudioMuted: false,
        startWithVideoMuted: false,
        subject: 'Simba Films · #' + channel
      },
      interfaceConfigOverwrite: { MOBILE_APP_PROMO: false, SHOW_JITSI_WATERMARK: false }
    });
    call = { api, channel };

    api.addListener('videoConferenceJoined', async () => {
      await setPresence(channel);
      const othersHere = livePeople().filter((p) => p.channel === channel && p.id !== me.uid).length;
      if (!othersHere) send(channel, `${me.name} started a call. Click "Join call" to come in.`, 'system').catch(() => {});
      heartbeat = setInterval(() => setPresence(channel), 45000);
    });
    api.addListener('readyToClose', leaveCall);
    api.addListener('videoConferenceLeft', leaveCall);
    renderPresence();
  } catch (e) {
    toast(e.message || 'Could not open the call.', true);
    $('#stage').hidden = true;
    call = null;
    renderPresence();
  }
}

async function leaveCall() {
  if (!call) return;
  const c = call; call = null;
  clearInterval(heartbeat); heartbeat = null;
  try { c.api.dispose(); } catch (e) { /* already closed */ }
  $('#jitsi').innerHTML = '';
  $('#stage').hidden = true;
  try { await deleteDoc(doc(db, 'presence', me.uid)); } catch (e) { /* ignore */ }
  renderPresence();
}

function setPresence(channel) {
  return setDoc(doc(db, 'presence', me.uid), { name: me.name, channel, at: serverTimestamp() }).catch(() => {});
}

/* ---------- messages ---------- */
let tt;
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('is-err', !!err); t.classList.add('is-on');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('is-on'), 5000);
}
function fail(e) {
  console.error(e);
  const denied = String(e && (e.code || e.message)).includes('permission');
  toast(denied ? 'Not allowed. Ask Derek to check your team access.' : 'Connection problem. Check your internet.', true);
}
