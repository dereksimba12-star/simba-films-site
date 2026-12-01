/* =========================================================
   SIMBA FILMS — Team space
   Real-time chat in channels + video calls (JaaS / Jitsi)
   with screen sharing. Every team member can use it.
   ========================================================= */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, collection, query, orderBy, limitToLast,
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
let view = 'chat';       // chat | project | reader
let library = [];       // reading-room projects
let pendingName = '';   // name typed on the join page

try { lastSeen = JSON.parse(localStorage.getItem('simba-seen') || '{}'); } catch (e) { lastSeen = {}; }
const saveSeen = () => { try { localStorage.setItem('simba-seen', JSON.stringify(lastSeen)); } catch (e) { /* ignore */ } };

/* =========================================================
   SIGN IN
   ========================================================= */
const params = new URLSearchParams(location.search);
onAuthStateChanged(auth, async (user) => {
  $('#login').hidden = $('#signup').hidden = $('#noteam').hidden = $('#app').hidden = true;
  if (!user) {
    if (params.get('join')) {
      const f = $('#join-form');
      f.email.value = params.get('email') || '';
      f.name.value = params.get('name') || '';
      $('#signup').hidden = false;
    } else $('#login').hidden = false;
    return;
  }
  let member = null;
  try { const s = await getDoc(doc(db, 'team', user.uid)); member = s.exists() ? s.data() : null; } catch (e) { member = null; }
  if (!member) member = await claimInvite(user);
  if (!member) { $('#noteam-uid').textContent = user.uid; $('#noteam').hidden = false; return; }
  if (params.get('join')) history.replaceState(null, '', location.pathname + location.hash);
  me = { uid: user.uid, email: user.email, name: member.name || user.email, role: member.role || 'member' };
  $('#me-avatar').textContent = initials(me.name);
  $('#me-avatar').title = `${me.name} · ${me.role}`;
  $('#to-admin').hidden = $('#to-admin-side').hidden = !(me.role === 'owner' || me.role === 'editor');
  $('#new-channel').hidden = $('#new-project').hidden = !(me.role === 'owner' || me.role === 'editor');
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
// invited person: create the account, then the invitation turns into a team card
$('#join-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target; const err = $('#join-err'); err.textContent = '';
  if (f.password.value !== f.password2.value) { err.textContent = 'The two passwords are different.'; return; }
  pendingName = f.name.value.trim();
  const btn = $('button[type=submit]', f); btn.disabled = true;
  try { await createUserWithEmailAndPassword(auth, f.email.value.trim(), f.password.value); }
  catch (e2) {
    const code = String(e2.code || '');
    err.textContent = code.includes('email-already-in-use') ? 'You already have an account with this email. Click "I already have an account" and sign in.'
      : code.includes('weak-password') ? 'Choose a longer password (at least 8 characters).'
      : code.includes('invalid-email') ? 'This email address is not valid.'
      : 'Could not create the account. Try again.';
  }
  btn.disabled = false;
});
$('#have-account').addEventListener('click', () => {
  $('#signup').hidden = true; $('#login').hidden = false;
  $('#login-form').email.value = $('#join-form').email.value;
});

async function claimInvite(user) {
  const id = String(user.email || '').toLowerCase();
  if (!id) return null;
  try {
    const s = await getDoc(doc(db, 'invites', id));
    if (!s.exists()) return null;
    const inv = s.data();
    const card = { name: pendingName || inv.name || user.email, email: id, role: inv.role || 'member', addedAt: new Date().toISOString().slice(0, 10), invitedBy: inv.invitedBy || '' };
    await setDoc(doc(db, 'team', user.uid), card);
    await deleteDoc(doc(db, 'invites', id)).catch(() => {});
    toast('Welcome to the Simba Films team!');
    return card;
  } catch (e) { console.error(e); return null; }
}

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
let pendingProject = null;
const firstChannel = () => { const c = channels.find((x) => !x.project); return c && c.id; };
function start() {
  if (started) return; started = true;

  onSnapshot(query(collection(db, 'channels'), orderBy('order')), (snap) => {
    channels = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    channels.forEach(watchLatest);
    if (!current) {
      const h = location.hash.slice(1);
      if (h.startsWith('p/')) { pendingProject = h.slice(2); }
      else openChannel(channels.find((c) => c.id === h && !c.project) ? h : firstChannel());
    }
    renderChannels();
  }, fail);

  onSnapshot(query(collection(db, 'library'), orderBy('order')), (snap) => {
    library = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderProjects();
    if (pendingProject) { const p = pendingProject; pendingProject = null; library.find((x) => x.id === p) ? openProject(p) : openChannel(firstChannel()); }
    if (view === 'project' && current && library.find((x) => x.id === current)) renderProjectHead();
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
  $('#new-project').addEventListener('click', () => projectForm(null));
  setupReadingRoom();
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
  renderProjects();
  $('#channels').innerHTML = channels.filter((c) => !c.project).map((c) => {
    const unread = c.id !== current && (latest[c.id] || 0) > (lastSeen[c.id] || 0);
    const right = liveIn.has(c.id) ? '<span class="chan__call">● CALL</span>' : unread ? '<span class="chan__dot" aria-label="new messages"></span>' : '';
    return `<button type="button" class="chan" data-ch="${esc(c.id)}" aria-current="${view === 'chat' && c.id === current}"><span class="chan__hash">#</span>${esc(c.name || c.id)}${right}</button>`;
  }).join('');
  $$('[data-ch]').forEach((b) => b.addEventListener('click', () => { openChannel(b.dataset.ch); $('#side').classList.remove('is-open'); }));
}

function openChannel(id) {
  if (!id) { $('#msgs').innerHTML = '<p class="empty-chat">No channels yet.</p>'; return; }
  current = id;
  setView('chat');
  history.replaceState(null, '', '#' + id);
  const c = channels.find((x) => x.id === id) || { name: id };
  const proj = c.project && library.find((p) => p.id === c.project);
  $('#chan-title').textContent = proj ? `${proj.title} · chat` : '# ' + (c.name || id);
  $('#chan-desc').textContent = proj ? 'Project chat' : (c.description || '');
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
    const pj = library.find((x) => x.id === channel);
    $('#stage-title').textContent = 'Call · ' + (pj ? pj.title : '#' + channel);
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

/* =========================================================
   READING ROOM — projects, screenplays and documents
   Files are private: they are stored behind /api/library and
   only team members can open them.
   ========================================================= */
const STAGES = [['development', 'In development'], ['preproduction', 'Pre-production'], ['shooting', 'Shooting'], ['post', 'Post-production'], ['released', 'Released']];
const KINDS = { screenplay: 'Screenplay', treatment: 'Treatment', schedule: 'Schedule', budget: 'Budget', moodboard: 'Moodboard', other: 'Document' };
const MAX_UPLOAD = 5.5 * 1024 * 1024;
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/';
const canEdit = () => me && (me.role === 'owner' || me.role === 'editor');
let unsubFiles = null;
let files = [];

function setView(v) {
  view = v;
  $('.chat').hidden = v !== 'chat';
  $('#proj').hidden = v !== 'project';
  $('#reader').hidden = v !== 'reader';
  if (v !== 'reader') closeReader();
}

function renderProjects() {
  const box = $('#projects'); if (!box) return;
  const liveIn = new Set(livePeople().map((p) => p.channel));
  box.innerHTML = library.length ? library.map((p) => {
    const right = liveIn.has(p.id) ? '<span class="chan__call">● CALL</span>' : '';
    return `<button type="button" class="chan" data-proj="${esc(p.id)}" aria-current="${view !== 'chat' && p.id === current}">
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="color:var(--gold-text);flex:none"><path d="M4 4h6l2 2h8v14H4z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>${esc(p.title)}${right}</button>`;
  }).join('') : `<p class="muted small" style="padding:0 10px;margin:0">${canEdit() ? 'No projects yet. Click "+ New".' : 'No projects yet.'}</p>`;
  $$('[data-proj]', box).forEach((b) => b.addEventListener('click', () => { openProject(b.dataset.proj); $('#side').classList.remove('is-open'); }));
}

function openProject(id) {
  const p = library.find((x) => x.id === id);
  if (!p) return;
  if (unsubMsgs) { unsubMsgs(); unsubMsgs = null; }
  current = id;
  setView('project');
  history.replaceState(null, '', '#p/' + id);
  renderProjectHead();
  renderChannels();
  renderPresence();
  if (unsubFiles) unsubFiles();
  $('#files').innerHTML = '<p class="muted">Loading…</p>';
  unsubFiles = onSnapshot(query(collection(db, 'library', id, 'files'), orderBy('at')), (snap) => {
    files = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderFiles();
  }, fail);
}

function renderProjectHead() {
  const p = library.find((x) => x.id === current); if (!p) return;
  const stage = (STAGES.find((s) => s[0] === p.stage) || [0, ''])[1];
  $('#chan-title').textContent = p.title;
  $('#chan-desc').textContent = p.description || '';
  $('#proj-actions').innerHTML = `
    ${stage ? `<span class="pill pill--gold">${esc(stage)}</span>` : ''}
    <button class="btn btn--ghost btn--sm" type="button" id="pa-chat">Project chat</button>
    ${canEdit() ? `<button class="btn btn--gold btn--sm" type="button" id="pa-add">+ Add screenplay or document</button>
      <button class="link" type="button" id="pa-edit">Edit project</button>` : ''}`;
  $('#pa-chat').addEventListener('click', () => openChannel(p.id));
  if (canEdit()) {
    $('#pa-add').addEventListener('click', () => { $('#proj-upload').hidden = false; $('#up-file').focus(); });
    $('#pa-edit').addEventListener('click', () => projectForm(p));
  }
}

const ICON_DOC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h9l5 5v15H6z M15 2v5h5 M9 12h8 M9 16h8 M9 8h3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const ICON_LINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1 M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const fmtSize = (b) => !b ? '' : b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

function renderFiles() {
  const box = $('#files');
  if (!files.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1">${canEdit() ? 'No documents yet. Click "+ Add screenplay or document" and choose the PDF you exported from Final Draft.' : 'No documents in this project yet.'}</div>`;
    return;
  }
  const order = { screenplay: 0, treatment: 1, schedule: 2, budget: 3, moodboard: 4, other: 5 };
  const dFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  box.innerHTML = files.slice().sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9)).map((f) => `
    <button type="button" class="file" data-file="${esc(f.id)}">
      <span class="file__cover"><span>${f.url ? ICON_LINK : ICON_DOC}<b>${esc(KINDS[f.kind] || 'Document')}</b></span></span>
      <span class="file__body"><span class="file__name">${esc(f.name)}</span>
        <span class="file__meta">${esc([f.url ? 'Link' : fmtSize(f.size), f.at ? dFmt.format(f.at.toDate()) : '', f.by].filter(Boolean).join(' · '))}</span></span>
      ${canEdit() ? `<span class="file__del" role="button" tabindex="0" data-delfile="${esc(f.id)}">Delete</span>` : ''}
    </button>`).join('');
  $$('[data-file]', box).forEach((b) => b.addEventListener('click', (e) => {
    const del = e.target.closest('[data-delfile]');
    const f = files.find((x) => x.id === b.dataset.file);
    if (del) { e.stopPropagation(); deleteFile(f); return; }
    openFile(f);
  }));
}

async function apiFetch(url, opts = {}) {
  const token = await auth.currentUser.getIdToken();
  return fetch(url, { ...opts, headers: { ...(opts.headers || {}), authorization: `Bearer ${token}` } });
}

function setupReadingRoom() {
  const status = $('#up-status');
  const reset = () => { $('#up-file').value = ''; $('#up-link').value = ''; $('#up-name').value = ''; status.textContent = ''; };
  $('#up-cancel').addEventListener('click', () => { reset(); $('#proj-upload').hidden = true; });
  $('#up-file').addEventListener('change', () => {
    const f = $('#up-file').files[0];
    if (f && !$('#up-name').value) $('#up-name').value = f.name.replace(/\.[^.]+$/, '');
  });
  $('#up-go').addEventListener('click', async () => {
    const file = $('#up-file').files[0];
    const link = $('#up-link').value.trim();
    const kind = $('#up-kind').value;
    const name = $('#up-name').value.trim() || (file ? file.name : link);
    const project = current;
    if (!file && !link) { status.textContent = 'Choose a file, or paste a link.'; return; }
    if (file && file.size > MAX_UPLOAD) { status.textContent = `This file is ${fmtSize(file.size)}. The limit is 5 MB: export the PDF again with smaller pictures, or share it as a Google Drive link.`; return; }
    const btn = $('#up-go'); btn.disabled = true;
    try {
      let data;
      if (file) {
        status.textContent = 'Uploading… please wait.';
        const res = await apiFetch(`/api/library?project=${encodeURIComponent(project)}&name=${encodeURIComponent(file.name)}`, {
          method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error === 'too_big' ? 'The file is too big (max 5 MB).' : 'Upload failed (' + (out.error || res.status) + ').');
        data = { name, kind, key: out.key, type: out.type, size: out.size };
      } else {
        if (!/^https?:\/\//i.test(link)) throw new Error('The link must start with https://');
        data = { name, kind, url: link };
      }
      await addDoc(collection(db, 'library', project, 'files'), { ...data, by: me.name, uid: me.uid, at: serverTimestamp() });
      send(project, `${me.name} added "${name}" to the project.`, 'system').catch(() => {});
      reset(); $('#proj-upload').hidden = true;
      toast('Added to the project.');
    } catch (e) { status.textContent = e.message || 'Something went wrong.'; }
    btn.disabled = false;
  });

  $('#rd-back').addEventListener('click', () => openProject(current));
  $('#rd-in').addEventListener('click', () => zoomReader(1.2));
  $('#rd-out').addEventListener('click', () => zoomReader(1 / 1.2));
}

async function deleteFile(f) {
  if (!confirm(`Delete "${f.name}" from the project? This cannot be undone.`)) return;
  try {
    if (f.key) await apiFetch(`/api/library?key=${encodeURIComponent(f.key)}`, { method: 'DELETE' });
    await deleteDoc(doc(db, 'library', current, 'files', f.id));
    toast('Deleted.');
  } catch (e) { fail(e); }
}

/* ---------- new / edit project ---------- */
function projectForm(p) {
  if (unsubMsgs) { unsubMsgs(); unsubMsgs = null; }
  setView('project');
  $('#proj-upload').hidden = true;
  $('#chan-title').textContent = p ? 'Edit project' : 'New project';
  $('#chan-desc').textContent = p ? p.title : 'A project gets its own reading room, chat and call.';
  $('#proj-actions').innerHTML = '';
  $('#files').innerHTML = `<form class="proj-form" id="pf" style="grid-column:1/-1;padding:0">
    <label class="f"><span>Title</span><input type="text" name="title" required value="${esc(p ? p.title : '')}" placeholder="e.g. Blood Coltan"></label>
    <label class="f"><span>Short description</span><textarea name="description" rows="3" placeholder="Logline, format, who is involved…">${esc(p ? p.description : '')}</textarea></label>
    <label class="f"><span>Stage</span><select name="stage">${STAGES.map(([v, l]) => `<option value="${v}"${p && p.stage === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f"><span>Position in the list</span><input type="number" name="order" value="${esc(p ? p.order : library.length + 1)}"></label>
    <div class="bar" style="position:static;background:none;padding:6px 0">${p ? '<button class="btn btn--danger btn--sm" type="button" id="pf-del">Delete project</button>' : '<span></span>'}
      <div class="bar__right"><button class="btn btn--ghost" type="button" id="pf-cancel">Cancel</button><button class="btn btn--gold" type="submit">${p ? 'Save' : 'Create project'}</button></div></div>
  </form>`;
  $('#pf-cancel').addEventListener('click', () => (p ? openProject(p.id) : openChannel(firstChannel())));
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const title = f.title.value.trim();
    const id = p ? p.id : title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project-' + Date.now().toString(36);
    if (!p && (library.some((x) => x.id === id) || channels.some((c) => c.id === id))) { toast('A project or channel with this name already exists.', true); return; }
    const data = { title, description: f.description.value.trim(), stage: f.stage.value, order: Number(f.order.value) || 99 };
    try {
      if (p) await setDoc(doc(db, 'library', id), data, { merge: true });
      else {
        await setDoc(doc(db, 'library', id), { ...data, createdBy: me.uid, at: serverTimestamp() });
        await setDoc(doc(db, 'channels', id), { name: id, description: title + ' — project chat', order: 100, project: id });
      }
      pendingProject = null;
      setTimeout(() => openProject(id), 150);
      toast(p ? 'Project saved.' : 'Project created. Now add the screenplay.');
    } catch (err) { fail(err); }
  });
  if (p) $('#pf-del').addEventListener('click', async () => {
    if (!confirm(`Delete the project "${p.title}" and all its documents? This cannot be undone.`)) return;
    try {
      const fs = (await getDocs(collection(db, 'library', p.id, 'files'))).docs;
      for (const d of fs) {
        const f = d.data();
        if (f.key) await apiFetch(`/api/library?key=${encodeURIComponent(f.key)}`, { method: 'DELETE' }).catch(() => {});
        await deleteDoc(d.ref);
      }
      await deleteDoc(doc(db, 'library', p.id));
      await deleteDoc(doc(db, 'channels', p.id)).catch(() => {});
      toast('Project deleted.');
      openChannel(firstChannel());
    } catch (err) { fail(err); }
  });
}

/* ---------- reader ---------- */
let reader = null; // { pdf, scale, url, obs }
function closeReader() {
  if (!reader) return;
  if (reader.obs) reader.obs.disconnect();
  if (reader.url) URL.revokeObjectURL(reader.url);
  if (reader.pdf) reader.pdf.destroy();
  reader = null;
  $('#rd-body').innerHTML = '';
}

function embedFor(url) {
  let m;
  if ((m = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/))) return `https://drive.google.com/file/d/${m[1]}/preview`;
  if ((m = url.match(/docs\.google\.com\/(document|presentation|spreadsheets)\/d\/([\w-]+)/))) return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
  if ((m = url.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/))) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
  if ((m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/))) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
}

async function openFile(f) {
  if (f.url) {
    const embed = embedFor(f.url);
    if (!embed) { window.open(f.url, '_blank', 'noopener'); return; }
    setView('reader');
    reader = {};
    $('#rd-title').textContent = f.name; $('#rd-pages').textContent = '';
    $('#rd-dl').hidden = true; $('#rd-in').hidden = $('#rd-out').hidden = true;
    $('#rd-body').innerHTML = `<iframe src="${esc(embed)}" title="${esc(f.name)}" allow="autoplay; fullscreen" allowfullscreen style="width:100%;height:100%;min-height:70vh"></iframe>`;
    return;
  }
  setView('reader');
  reader = {};
  $('#rd-title').textContent = f.name; $('#rd-pages').textContent = 'Opening…';
  $('#rd-in').hidden = $('#rd-out').hidden = true; $('#rd-dl').hidden = true;
  $('#rd-body').innerHTML = '<p class="reader__msg">Opening the document…</p>';
  try {
    const res = await apiFetch(`/api/library?key=${encodeURIComponent(f.key)}`);
    if (!res.ok) throw new Error(res.status === 403 ? 'not allowed' : 'not found');
    const buf = await res.arrayBuffer();
    if (!reader) return; // closed meanwhile
    const type = f.type || res.headers.get('content-type') || '';
    reader.url = URL.createObjectURL(new Blob([buf], { type }));
    const dl = $('#rd-dl'); dl.href = reader.url; dl.download = f.name + (type.includes('pdf') && !/\.pdf$/i.test(f.name) ? '.pdf' : ''); dl.hidden = false;
    if (type.includes('pdf')) return showPdf(buf);
    if (type.startsWith('image/')) {
      $('#rd-pages').textContent = '';
      $('#rd-body').innerHTML = `<img src="${reader.url}" alt="${esc(f.name)}">`;
      return;
    }
    $('#rd-pages').textContent = '';
    $('#rd-body').innerHTML = `<div class="reader__msg"><p>This type of file can't be shown in the page. Download it to open it on your device.</p><a class="btn btn--gold" href="${reader.url}" download="${esc(f.name)}">Download</a></div>`;
  } catch (e) {
    $('#rd-pages').textContent = '';
    $('#rd-body').innerHTML = '<p class="reader__msg">Could not open this document. Check your internet and try again.</p>';
  }
}

async function showPdf(buf) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  if (!reader) { pdf.destroy(); return; }
  reader.pdf = pdf; reader.zoom = 1;
  $('#rd-in').hidden = $('#rd-out').hidden = false;
  $('#rd-pages').textContent = `${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''}`;
  layoutPdf();
}

async function layoutPdf() {
  const r = reader; if (!r || !r.pdf) return;
  const body = $('#rd-body');
  if (r.obs) r.obs.disconnect();
  const first = await r.pdf.getPage(1);
  const base = first.getViewport({ scale: 1 });
  const fit = Math.min(1.6, (body.clientWidth - 24) / base.width);
  r.scale = fit * r.zoom;
  const w = Math.floor(base.width * r.scale), h = Math.floor(base.height * r.scale);
  body.innerHTML = Array.from({ length: r.pdf.numPages }, (_, i) =>
    `<div class="reader__page" data-page="${i + 1}" style="width:${w}px;max-width:100%;aspect-ratio:${base.width}/${base.height};background:#fff"><span>${i + 1}</span></div>`).join('');
  r.obs = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (en.isIntersecting && !en.target.dataset.done) { en.target.dataset.done = '1'; renderPage(en.target); }
  }), { root: body, rootMargin: '600px 0px' });
  $$('.reader__page', body).forEach((el) => r.obs.observe(el));
}

async function renderPage(el) {
  const r = reader; if (!r || !r.pdf) return;
  const page = await r.pdf.getPage(+el.dataset.page);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vp = page.getViewport({ scale: r.scale * dpr });
  const canvas = document.createElement('canvas');
  canvas.width = vp.width; canvas.height = vp.height;
  canvas.style.width = '100%';
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  if (reader !== r) return;
  el.style.background = 'none';
  el.prepend(canvas);
}

function zoomReader(f) {
  if (!reader || !reader.pdf) return;
  reader.zoom = Math.min(3, Math.max(0.5, reader.zoom * f));
  layoutPdf();
}
