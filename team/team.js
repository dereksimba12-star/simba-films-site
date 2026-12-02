/* =========================================================
   SIMBA PICTURES — Team space
   Chat in channels (with "sent" and "seen"), who is online,
   video calls (JaaS / Jitsi) with screen sharing, reading room,
   member profiles and colours, and temporary guests.
   ========================================================= */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInAnonymously,
  onAuthStateChanged, signOut, sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, collection, query, orderBy, limitToLast,
  onSnapshot, serverTimestamp, Timestamp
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
const initials = (n) => (String(n || '').match(/\p{L}+/gu) || ['?']).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const LIVE_MS = 2.5 * 60 * 1000;   // a presence older than this = offline / not in the call
const PERM_DEFAULTS = { call: true, chat: true, admitGuests: true, upload: false };
const COLORS = ['#e5484d', '#f76b15', '#d4a23a', '#46a758', '#12a594', '#0090ff', '#3e63dd', '#8e4ec6', '#d6409f', '#ad7f58', '#5b5bd6', '#29a383'];
const colorFor = (uid) => { let h = 0; for (const ch of String(uid)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };

let me = null;          // { uid, name, email, role, perms, color, photo, guest, room }
let channels = [];
let current = null;     // open channel / project id
let unsubMsgs = null;
let unsubReads = null;
let lastSeen = {};      // channel -> ms (this device)
let latest = {};        // channel -> ms of newest message
let presence = [];
let team = [];
let teamById = {};
let guests = [];
let requests = [];
let reads = {};         // uid -> { at, name } for the open channel
let lastList = [];      // messages of the open channel
let call = null;        // { api, channel }
let heartbeat = null;
let view = 'chat';      // chat | project | reader
let library = [];       // reading-room projects
let pendingName = '';   // name typed on the join page

try { lastSeen = JSON.parse(localStorage.getItem('simba-seen') || '{}'); } catch (e) { lastSeen = {}; }
const saveSeen = () => { try { localStorage.setItem('simba-seen', JSON.stringify(lastSeen)); } catch (e) { /* ignore */ } };
const can = (p) => !!me && !me.guest && (me.role === 'owner' || me.perms[p] === true);
const isEditor = () => !!me && (me.role === 'owner' || me.role === 'editor');

/* =========================================================
   SIGN IN — members (password) and guests (no password)
   ========================================================= */
const params = new URLSearchParams(location.search);
const SCREENS = ['#login', '#signup', '#guest-join', '#guest-wait', '#noteam', '#app'];
const show = (id) => SCREENS.forEach((s) => { $(s).hidden = s !== id; });

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    if (params.get('guest')) return showGuestJoin();
    if (params.get('join')) {
      const f = $('#join-form');
      f.email.value = params.get('email') || '';
      f.name.value = params.get('name') || '';
      return show('#signup');
    }
    return show('#login');
  }
  if (user.isAnonymous) return guestFlow(user);

  let member = null;
  try { const s = await getDoc(doc(db, 'team', user.uid)); member = s.exists() ? s.data() : null; } catch (e) { member = null; }
  if (!member) member = await claimInvite(user);
  if (!member) { $('#noteam-uid').textContent = user.uid; return show('#noteam'); }
  if (params.get('join') || params.get('guest')) history.replaceState(null, '', location.pathname + location.hash);
  setMe(user, member);
  show('#app');
  start();
});

function setMe(user, member) {
  me = {
    uid: user.uid, email: user.email, guest: false,
    name: member.name || user.email, role: member.role || 'member',
    perms: { ...PERM_DEFAULTS, ...(member.perms || {}) },
    color: member.color || colorFor(user.uid), photo: member.photo || ''
  };
  applyMe();
}

function applyMe() {
  $('#me-avatar').outerHTML = avatarHTML(me.uid, me.name, '', 'me-avatar');
  $('#me-btn').title = `${me.name} · ${me.role}`;
  $('#to-admin').hidden = $('#to-admin-side').hidden = !isEditor();
  $('#new-channel').hidden = $('#new-project').hidden = !isEditor();
  $('#guests-sec').hidden = !can('admitGuests');
  $('#join').hidden = !(me.guest || can('call'));
  const ta = $('#msg');
  const muted = !me.guest && !can('chat');
  ta.disabled = muted;
  $('#mic').hidden = muted || !window.MediaRecorder;
  $('#set-profile').hidden = me.guest;
  ta.placeholder = muted ? 'The owner has turned off writing for your account.' : 'Write a message…';
  syncComposer();
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target; const btn = $('button[type=submit]', f);
  $('#login-err').textContent = ''; btn.disabled = true;
  try { await signInWithEmailAndPassword(auth, f.email.value.trim(), f.password.value); }
  catch (err) { $('#login-err').textContent = 'Wrong email or password. Try again.'; }
  btn.disabled = false;
});
// invited member: create the account, then the invitation turns into a team card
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
  show('#login');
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
    toast('Welcome to the Simba Pictures team!');
    return card;
  } catch (e) { console.error(e); return null; }
}

$('#forgot').addEventListener('click', async () => {
  const email = $('#login-form').email.value.trim();
  if (!email) { $('#login-err').textContent = 'Write your email first, then click "Forgot your password?".'; return; }
  try { await sendPasswordResetEmail(auth, email); toast('We sent you an email to choose a new password.'); }
  catch (e) { $('#login-err').textContent = 'Could not send the email. Check the address.'; }
});
$$('[data-signout]').forEach((b) => b.addEventListener('click', async () => {
  await leaveCall();
  if (me) await deleteDoc(doc(db, 'presence', me.uid)).catch(() => {});
  signOut(auth);
}));

/* ---------- guests: no password, the team lets them in ---------- */
function showGuestJoin() {
  const name = params.get('name') || '';
  const room = params.get('room') || '';
  $('#gj-name').value = name;
  $('#gj-text').textContent = room ? `Simba Pictures invites you to the conversation “${room}”.` : 'Simba Pictures invites you to a conversation.';
  show('#guest-join');
}

$('#gj-go').addEventListener('click', async () => {
  const name = $('#gj-name').value.trim();
  const token = params.get('guest');
  const err = $('#gj-err'); err.textContent = '';
  if (!name) { err.textContent = 'Write your name first.'; $('#gj-name').focus(); return; }
  const btn = $('#gj-go'); btn.disabled = true;
  try {
    const cred = auth.currentUser && auth.currentUser.isAnonymous ? { user: auth.currentUser } : await signInAnonymously(auth);
    const inv = await getDoc(doc(db, 'guestInvites', token));
    if (!inv.exists()) throw new Error('This invitation is not valid anymore. Ask the person who invited you for a new link.');
    const i = inv.data();
    await setDoc(doc(db, 'joinRequests', cred.user.uid), {
      token, name, email: i.email || '', room: i.room, roomName: i.roomName || i.room, days: i.days || 7, status: 'waiting', at: serverTimestamp()
    });
    waitForAdmission(cred.user);
  } catch (e) {
    const code = String(e.code || '');
    err.textContent = code.includes('admin-restricted') || code.includes('operation-not-allowed')
      ? 'Guest access is not switched on yet. Tell the person who invited you.'
      : (e.message && !code ? e.message : 'Could not send your request. Check your internet and try again.');
  }
  btn.disabled = false;
});

async function guestFlow(user) {
  // already allowed?
  try {
    const g = await getDoc(doc(db, 'guests', user.uid));
    if (g.exists() && g.data().expires && g.data().expires.toMillis() > Date.now()) return enterGuest(user, g.data());
  } catch (e) { /* not allowed yet */ }
  try {
    const r = await getDoc(doc(db, 'joinRequests', user.uid));
    if (r.exists()) return waitForAdmission(user);
  } catch (e) { /* no request */ }
  if (params.get('guest')) return showGuestJoin();
  await signOut(auth);
}

let waitUnsubs = [];
function waitForAdmission(user) {
  show('#guest-wait');
  $('#gw-title').textContent = 'Waiting to be let in';
  $('#gw-spin').hidden = false;
  $('#gw-text').textContent = 'The Simba Pictures team has been told you are here. Please keep this page open.';
  waitUnsubs.forEach((u) => u()); waitUnsubs = [];
  waitUnsubs.push(onSnapshot(doc(db, 'guests', user.uid), (s) => {
    if (s.exists()) { waitUnsubs.forEach((u) => u()); waitUnsubs = []; enterGuest(user, s.data()); }
  }, () => {}));
  waitUnsubs.push(onSnapshot(doc(db, 'joinRequests', user.uid), (s) => {
    if (s.exists() && s.data().status === 'declined') {
      $('#gw-title').textContent = 'Not this time';
      $('#gw-spin').hidden = true;
      $('#gw-text').textContent = 'The team could not let you in right now. Contact the person who invited you.';
    }
  }, () => {}));
}

function enterGuest(user, g) {
  me = { uid: user.uid, email: g.email || '', name: g.name || 'Guest', role: 'guest', guest: true, room: g.room, perms: {}, color: '#8a8070', photo: '' };
  $('#app').classList.add('is-guest');
  history.replaceState(null, '', location.pathname + '#' + g.room);
  applyMe();
  $('#me-btn').disabled = true;
  $('#settings-btn').hidden = true;
  const brand = $('.ts__top .side__brand');
  brand.removeAttribute('href'); brand.removeAttribute('target');
  brand.setAttribute('aria-disabled', 'true'); brand.tabIndex = -1;
  show('#app');
  startGuest(g);
}

/* =========================================================
   START (members)
   ========================================================= */
let started = false;
let pendingProject = null;
const PROTECTED = ['general', 'production'];   // these rooms always stay
const firstChannel = () => { const c = channels.find((x) => !x.project); return c && c.id; };

function start() {
  if (started) return; started = true;

  onSnapshot(query(collection(db, 'channels'), orderBy('order')), (snap) => {
    channels = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    channels.forEach(watchLatest);
    if (current && view === 'chat' && !channels.find((c) => c.id === current) && !library.find((p) => p.id === current)) {
      toast('This channel was deleted.'); openChannel(firstChannel());
    }
    if (!current) {
      const h = location.hash.slice(1);
      if (h.startsWith('p/')) { pendingProject = h.slice(2); }
      else openChannel(channels.find((c) => c.id === h) ? h : firstChannel());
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
    teamById = Object.fromEntries(team.map((p) => [p.id, p]));
    const mine = teamById[me.uid];
    if (!mine) { toast('Your access to the team has been removed.', true); setTimeout(() => signOut(auth), 1500); return; }
    setMe(auth.currentUser, mine);
    renderPeople();
    if (lastList.length) renderMessages(lastList);
  }, fail);

  onSnapshot(collection(db, 'presence'), (snap) => {
    presence = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderPresence();
    renderPeople();
    renderGuests();
  }, fail);
  setInterval(() => { renderPresence(); renderPeople(); }, 30000);

  // guests waiting at the door, and guests inside
  if (can('admitGuests')) watchGuests();

  $('[data-menu]').addEventListener('click', () => {
    const open = $('#side').classList.toggle('is-open');
    $('[data-menu]').setAttribute('aria-expanded', open);
  });

  $('#new-channel').addEventListener('click', createChannel);
  $('#del-channel').addEventListener('click', deleteChannel);
  $('#mg-go').addEventListener('click', moveGuest);
  $('#new-project').addEventListener('click', () => projectForm(null));
  $('#new-guest').addEventListener('click', openGuestInvite);
  $('#me-btn').addEventListener('click', openProfile);
  setupReadingRoom();
  setupCommon();
}

function startGuest(g) {
  if (started) return; started = true;
  guestOpenRoom(g.room);
  setupCommon();
  // the team can move the guest to another room, or end the access
  onSnapshot(doc(db, 'guests', me.uid), async (s) => {
    if (!s.exists() || (s.data().expires && s.data().expires.toMillis() < Date.now())) return guestEnded();
    const room = s.data().room;
    if (room && room !== me.room) {
      me.room = room;
      if (call) await leaveCall();
      guestOpenRoom(room);
      toast('The team moved you to another conversation.');
    }
  }, () => {});
}
function guestOpenRoom(room) {
  history.replaceState(null, '', location.pathname + '#' + room);
  getDoc(doc(db, 'channels', room)).then((s) => {
    channels = s.exists() ? [{ id: room, ...s.data() }] : [];
    openChannel(room);
  }).catch(() => openChannel(room));
}
let guestDone = false;
async function guestEnded() {
  if (guestDone) return; guestDone = true;
  if (unsubMsgs) unsubMsgs();
  if (unsubReads) unsubReads();
  await leaveCall().catch(() => {});
  show('#guest-wait');
  $('#gw-title').textContent = 'Thank you';
  $('#gw-spin').hidden = true;
  $('#gw-text').textContent = 'Your guest access has ended. Thank you for your time with Simba Pictures.';
  setTimeout(() => signOut(auth).catch(() => {}), 1500);
}

function setupCommon() {
  $('#join').addEventListener('click', () => joinCall(current));
  $('#leave').addEventListener('click', leaveCall);
  $('#stage-size').addEventListener('click', () => {
    const big = $('#stage').classList.toggle('is-big');
    $('#stage-size').textContent = big ? 'Smaller' : 'Bigger';
  });
  setupComposer();
  setupVoice();
  setupSettings();
  // online: a small heartbeat while the page is open
  setPresence(null);
  heartbeat = setInterval(() => setPresence(call ? call.channel : null), 60000);
  addEventListener('pagehide', () => { deleteDoc(doc(db, 'presence', me.uid)).catch(() => {}); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { setPresence(call ? call.channel : null); markSeen(); }
  });
}

/* ---------- channels ---------- */
const latestUnsubs = {};
function watchLatest(c) {
  if (latestUnsubs[c.id]) return;
  latestUnsubs[c.id] = onSnapshot(query(collection(db, 'channels', c.id, 'messages'), orderBy('at'), limitToLast(1)), (snap) => {
    const d = snap.docs[0] && snap.docs[0].data();
    const before = latest[c.id];
    latest[c.id] = d && d.at ? d.at.toMillis() : 0;
    if (before !== undefined && latest[c.id] > before && d && d.uid !== me.uid && (c.id !== current || document.hidden)) ping();
    if (d && d.uid === me.uid) { lastSeen[c.id] = Math.max(lastSeen[c.id] || 0, latest[c.id]); saveSeen(); }
    renderChannels();
    updateTitle();
  }, () => {});
}

function renderChannels() {
  if (me && me.guest) return;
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
  $('#del-channel').hidden = me.guest || !isEditor() || PROTECTED.includes(id) || !!c.project;
  $('#chan-desc').textContent = me.guest ? 'You are a guest in this conversation' : proj ? 'Project chat' : (c.description || '');
  renderChannels();
  renderPresence();
  if (unsubMsgs) unsubMsgs();
  if (unsubReads) unsubReads();
  reads = {}; lastList = [];
  $('#msgs').innerHTML = '<p class="empty-chat">Loading…</p>';
  unsubMsgs = onSnapshot(query(collection(db, 'channels', id, 'messages'), orderBy('at'), limitToLast(200)), { includeMetadataChanges: true }, (snap) => {
    lastList = snap.docs.map((d) => ({ id: d.id, pending: !!(d.metadata && d.metadata.hasPendingWrites), ...d.data() }));
    renderMessages(lastList);
    markSeen();
  }, fail);
  unsubReads = onSnapshot(collection(db, 'channels', id, 'reads'), (snap) => {
    reads = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    if (lastList.length) renderMessages(lastList);
  }, () => {});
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

let lastReadWrite = {};
function markSeen() {
  if (!current || document.hidden || view !== 'chat') return;
  lastSeen[current] = Math.max(Date.now(), latest[current] || 0);
  saveSeen(); renderChannels(); updateTitle();
  // tell the others "seen" (only when there is something new)
  const newest = lastList.length ? (lastList[lastList.length - 1].at ? lastList[lastList.length - 1].at.toMillis() : Date.now()) : 0;
  if (newest && newest > (lastReadWrite[current] || 0)) {
    lastReadWrite[current] = newest;
    setDoc(doc(db, 'channels', current, 'reads', me.uid), { at: serverTimestamp(), name: me.name }).catch(() => {});
  }
}
function updateTitle() {
  const n = channels.filter((c) => (latest[c.id] || 0) > (lastSeen[c.id] || 0) && (c.id !== current || document.hidden)).length;
  const r = requests.length;
  document.title = (n + r ? `(${n + r}) ` : '') + 'Simba Pictures — Team space';
}

/* ---------- avatars and colours ---------- */
function personOf(uid, name, fallbackColor) {
  const p = teamById[uid];
  if (p) return { name: p.name || name, color: p.color || colorFor(uid), photo: p.photo || '', guest: false };
  if (me && uid === me.uid) return { name: me.name, color: me.color, photo: me.photo, guest: me.guest };
  return { name, color: fallbackColor || colorFor(uid), photo: '', guest: true };
}
function avatarHTML(uid, name, extra = '', id = '', fallbackColor) {
  const p = personOf(uid, name, fallbackColor);
  const style = `--c:${esc(p.color)}${p.photo ? `;background-image:url('${esc(p.photo)}')` : ''}`;
  return `<span class="avatar ${extra}"${id ? ` id="${id}"` : ''} style="${style}">${p.photo ? '' : esc(initials(p.name))}</span>`;
}

/* ---------- messages ---------- */
function linkify(text) {
  return esc(text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
const TICK1 = '<svg viewBox="0 0 16 12" aria-hidden="true"><path d="M1.5 6.5l3.5 3.5 7-8" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const TICK2 = '<svg viewBox="0 0 20 12" aria-hidden="true"><path d="M1 6.5l3.5 3.5 7-8M8 9.5l.5.5 7-8" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const CLOCK = '<svg viewBox="0 0 12 12" aria-hidden="true" style="width:12px"><circle cx="6" cy="6" r="4.8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6 3.5V6l1.8 1.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';

function renderMessages(list) {
  const box = $('#msgs');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  if (!list.length) {
    box.innerHTML = `<p class="empty-chat">${me.guest ? 'Say hello. The team will answer here.' : 'No messages yet. Say hello to the team.'}</p>`;
    return;
  }
  // who has read up to when (others only)
  const readers = Object.entries(reads).filter(([uid]) => uid !== me.uid).map(([uid, r]) => ({ uid, name: r.name, at: r.at ? r.at.toMillis() : 0 }));
  const lastMine = [...list].reverse().find((m) => m.uid === me.uid && m.type !== 'system');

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
    const p = personOf(m.uid, m.name, m.color);
    let tick = '';
    if (mine && m.type !== 'system') {
      const seenBy = m.at ? readers.filter((r) => r.at >= m.at.toMillis()) : [];
      tick = m.pending || !m.at
        ? `<span class="msg__tick" title="Sending">${CLOCK}</span>`
        : seenBy.length
          ? `<span class="msg__tick is-read" title="Seen">${TICK2}</span>`
          : `<span class="msg__tick" title="Delivered">${TICK2}</span>`;
    }
    let seenLine = '';
    if (lastMine && m.id === lastMine.id && m.at) {
      const names = readers.filter((r) => r.at >= m.at.toMillis()).map((r) => (teamById[r.uid] && teamById[r.uid].name) || r.name || 'Guest');
      if (names.length) seenLine = `<div class="msg__seen">Seen by ${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? ` +${names.length - 4}` : ''}</div>`;
    }
    html += `<div class="msg${cont ? ' msg--cont' : ''}${mine ? ' msg--mine' : ''}${m.type === 'system' ? ' msg--system' : ''}" style="--c:${esc(p.color)}">
      ${avatarHTML(m.uid, m.name, '', '', m.color)}
      <div>${cont ? '' : `<div class="msg__head"><span class="msg__name">${esc(p.name)}</span>${m.guest ? '<span class="tag msg__guest">Guest</span>' : ''}<span class="msg__time">${esc(timeFmt.format(t))}</span></div>`}
        <div class="msg__text">${m.voice ? voiceHTML(m) : linkify(m.text)}${tick}</div>${seenLine}</div>
      ${canDel ? `<button type="button" class="msg__del" data-del="${esc(m.id)}" aria-label="Delete message">Delete</button>` : ''}
    </div>`;
    prev = { uid: m.uid, type: m.type, t };
  });
  box.innerHTML = html;
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this message?')) return;
    try { await deleteDoc(doc(db, 'channels', current, 'messages', b.dataset.del)); } catch (e) { fail(e); }
  }));
  if (playing) {  // keep the playing voice note's button in sync after a refresh
    const nb = box.querySelector(`[data-voice="${CSS.escape(playing.key)}"]`);
    if (nb) { nb.innerHTML = playing.audio.paused ? PLAY_ICON : PAUSE_ICON; playing.btn = nb; }
  }
  if (nearBottom || list[list.length - 1].uid === me.uid) box.scrollTop = box.scrollHeight;
}

function syncComposer() {
  $('#composer').classList.toggle('is-empty', !$('#msg').value.trim() && !$('#mic').hidden);
}
function setupComposer() {
  const ta = $('#msg');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px'; syncComposer(); };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); $('#composer').requestSubmit(); }
  });
  $('#composer').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text || !current || ta.disabled) return;
    ta.value = ''; grow();
    try { await send(current, text); } catch (err) { ta.value = text; fail(err); }
  });
}
function send(channel, text, type, extra) {
  return addDoc(collection(db, 'channels', channel, 'messages'), {
    uid: me.uid, name: me.name, color: me.color, text, at: serverTimestamp(),
    ...(type ? { type } : {}), ...(me.guest ? { guest: true } : {}), ...(extra || {})
  });
}

/* =========================================================
   PEOPLE: online, team list
   ========================================================= */
const isOnline = (uid) => presence.some((p) => p.id === uid && p.at && Date.now() - p.at.toMillis() < LIVE_MS);
function renderPeople() {
  if (me.guest) return;
  const order = { owner: 0, editor: 1, member: 2 };
  const list = team.slice().sort((a, b) => (isOnline(b.id) - isOnline(a.id)) || (order[a.role] ?? 3) - (order[b.role] ?? 3) || String(a.name).localeCompare(String(b.name)));
  $('#online-n').textContent = list.filter((p) => isOnline(p.id)).length;
  $('#people').innerHTML = list.map((p) => {
    const inCall = livePeople().find((x) => x.id === p.id);
    return `<li class="${isOnline(p.id) ? 'is-online' : ''}" title="${isOnline(p.id) ? 'Online' : 'Offline'}">${avatarHTML(p.id, p.name, 'avatar--sm')}<span>${esc(p.name || p.email)}${p.id === me.uid ? ' <span class="muted small">(you)</span>' : ''}</span>${inCall ? '<span class="chan__call" style="margin-left:6px">● CALL</span>' : ''}<span class="role">${esc(p.role || 'member')}</span></li>`;
  }).join('');
}

/* =========================================================
   CALL PRESENCE
   ========================================================= */
function livePeople() {
  const now = Date.now();
  return presence.filter((p) => p.channel && p.at && now - p.at.toMillis() < LIVE_MS);
}
function renderPresence() {
  const live = livePeople();
  if (!me.guest) {
    $('#live').innerHTML = live.length
      ? live.map((p) => `<li>${avatarHTML(p.id, p.name, 'avatar--sm avatar--live')}${esc(p.name)} <span class="muted small">#${esc(p.channel)}</span></li>`).join('')
      : '<li class="muted small">Nobody</li>';
  }
  const here = live.filter((p) => p.channel === current);
  const pill = $('#live-pill');
  pill.hidden = here.length === 0;
  $('span', pill).textContent = `${here.length} in the call`;
  $('#join span').textContent = call && call.channel === current ? 'In the call' : here.length ? 'Join call' : (me.guest ? 'Join call' : 'Start call');
  $('#join').disabled = !!(call && call.channel === current);
  renderChannels();
}

/* =========================================================
   GUESTS (team side): invite, let in, remove
   ========================================================= */
let knownRequests = new Set();
function watchGuests() {
  onSnapshot(collection(db, 'joinRequests'), (snap) => {
    requests = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => r.status === 'waiting');
    requests.forEach((r) => {
      if (!knownRequests.has(r.id)) { knownRequests.add(r.id); toast(`${r.name} is asking to join “${r.roomName || r.room}”.`); ping(true); }
    });
    renderGuests();
    updateTitle();
  }, () => {});
  onSnapshot(collection(db, 'guests'), (snap) => {
    guests = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderGuests();
  }, () => {});
}

function roomLabel(id) {
  const p = library.find((x) => x.id === id);
  if (p) return p.title;
  const c = channels.find((x) => x.id === id);
  return '#' + ((c && c.name) || id);
}

function renderGuests() {
  if (!me || me.guest || !can('admitGuests')) return;
  const n = requests.length;
  $('#req-count').hidden = !n; $('#req-count').textContent = n;
  $('#requests').innerHTML = requests.map((r) => `<li class="req">
      <b>${esc(r.name)}</b><small>wants to join ${esc(roomLabel(r.room))}${r.email ? ' · ' + esc(r.email) : ''}</small>
      <label class="f req__room"><span>Let in to</span><select data-room-for="${esc(r.id)}">${roomOptions(r.room)}</select></label>
      <div class="req__btns"><button class="btn btn--join btn--sm" type="button" data-allow="${esc(r.id)}">Allow</button><button class="btn btn--ghost btn--sm" type="button" data-decline="${esc(r.id)}">Decline</button></div>
    </li>`).join('');
  const now = Date.now();
  const active = guests.filter((g) => g.expires && g.expires.toMillis() > now);
  $('#guest-list').innerHTML = active.length ? active.map((g) => `<li class="${isOnline(g.id) ? 'is-online' : ''}">${avatarHTML(g.id, g.name, 'avatar--sm', '', '#8a8070')}<span>${esc(g.name)} <span class="muted small">${esc(roomLabel(g.room))}</span></span>
      <span class="guest-acts"><button class="link small" type="button" data-move="${esc(g.id)}">Move</button><button class="link small" type="button" data-unguest="${esc(g.id)}">Remove</button></span></li>`).join('')
    : (n ? '' : '<li class="muted small">No guests</li>');
  $$('[data-allow]').forEach((b) => b.addEventListener('click', () => {
    const sel = $(`[data-room-for="${CSS.escape(b.dataset.allow)}"]`);
    allowGuest(requests.find((r) => r.id === b.dataset.allow), sel && sel.value);
  }));
  $$('[data-move]').forEach((b) => b.addEventListener('click', () => openMoveGuest(guests.find((g) => g.id === b.dataset.move))));
  $$('[data-decline]').forEach((b) => b.addEventListener('click', async () => {
    try { await setDoc(doc(db, 'joinRequests', b.dataset.decline), { status: 'declined' }, { merge: true }); } catch (e) { fail(e); }
  }));
  $$('[data-unguest]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Remove this guest? They will lose access immediately.')) return;
    try {
      await deleteDoc(doc(db, 'guests', b.dataset.unguest));
      await deleteDoc(doc(db, 'joinRequests', b.dataset.unguest)).catch(() => {});
      toast('Guest removed.');
    } catch (e) { fail(e); }
  }));
}

async function allowGuest(r, roomChoice) {
  if (!r) return;
  if (roomChoice && roomChoice !== r.room) r = { ...r, room: roomChoice };
  try {
    const days = Math.min(Math.max(Number(r.days) || 7, 1), 60);
    await setDoc(doc(db, 'guests', r.id), {
      name: r.name, email: r.email || '', room: r.room, allowedBy: me.uid, allowedByName: me.name,
      at: serverTimestamp(), expires: Timestamp.fromMillis(Date.now() + days * 86400000)
    });
    await setDoc(doc(db, 'joinRequests', r.id), { status: 'allowed' }, { merge: true });
    send(r.room, `${r.name} joined as a guest (let in by ${me.name}).`, 'system').catch(() => {});
    toast(`${r.name} is in.`);
  } catch (e) { fail(e); }
}

function openGuestInvite() {
  const sel = $('#gi-room');
  const rooms = channels.filter((c) => !c.project).map((c) => [c.id, '#' + (c.name || c.id)])
    .concat(library.map((p) => [p.id, p.title + ' (project)']));
  sel.innerHTML = rooms.map(([v, l]) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(l)}</option>`).join('');
  $('#gi-out').innerHTML = '';
  $('#gi-create').hidden = false;
  $('#ginv').showModal();
}

$('#gi-create').addEventListener('click', async () => {
  const email = $('#gi-email').value.trim().toLowerCase();
  const name = $('#gi-name').value.trim();
  const room = $('#gi-room').value;
  const days = Number($('#gi-days').value) || 7;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Write the guest\'s email.', true); $('#gi-email').focus(); return; }
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const roomName = roomLabel(room);
  try {
    await setDoc(doc(db, 'guestInvites', token), { email, name, room, roomName, days, invitedBy: me.uid, invitedByName: me.name, at: serverTimestamp() });
  } catch (e) { return fail(e); }
  const link = `${location.origin}/team/?guest=${token}&name=${encodeURIComponent(name)}&room=${encodeURIComponent(roomName)}`;
  const text = `Hello${name ? ' ' + name : ''}, ${me.name} invites you to a conversation with Simba Pictures (${roomName}). Open this link and click the yellow "Join" button: ${link}`;
  $('#gi-out').innerHTML = `<div class="share">
    <strong>Send this invitation to ${esc(email)}</strong>
    <div class="share__btns">
      <a class="btn btn--gold btn--sm" href="mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Invitation — Simba Pictures')}&body=${encodeURIComponent(text)}">Send by email</a>
      <a class="btn btn--ghost btn--sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">WhatsApp</a>
      <button class="btn btn--ghost btn--sm" type="button" id="gi-copy">Copy link</button>
    </div>
    <small class="muted">When they click "Join", you will see their request under Guests. Click Allow to let them in.</small></div>`;
  $('#gi-create').hidden = true;
  $('#gi-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch (e) { toast('Could not copy. Use "Send by email".', true); }
  });
});
$('#ginv').addEventListener('close', () => { $('#gi-email').value = ''; $('#gi-name').value = ''; });

/* =========================================================
   MY PROFILE (members): photo, colour, name
   ========================================================= */
let draft = null;
function openProfile() {
  if (!me || me.guest) return;
  draft = { name: me.name, color: me.color, photo: me.photo };
  $('#pf-name').value = draft.name;
  $('#pf-err').textContent = '';
  $('#pf-colors').innerHTML = COLORS.map((c) => `<button type="button" data-col="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${c === draft.color}"></button>`).join('');
  paintDraft();
  $('#profile').showModal();
}
function paintDraft() {
  const a = $('#pf-avatar');
  a.style.setProperty('--c', draft.color);
  a.style.backgroundImage = draft.photo ? `url('${draft.photo}')` : '';
  a.textContent = draft.photo ? '' : initials($('#pf-name').value || draft.name);
  $$('#pf-colors [data-col]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.col === draft.color));
}
$('#pf-colors').addEventListener('click', (e) => { const b = e.target.closest('[data-col]'); if (b) { draft.color = b.dataset.col; paintDraft(); } });
$('#pf-name').addEventListener('input', paintDraft);
$('#pf-remove').addEventListener('click', () => { draft.photo = ''; paintDraft(); });
$('#pf-file').addEventListener('change', async () => {
  const f = $('#pf-file').files[0];
  if (!f) return;
  try { draft.photo = await squarePhoto(f, 160); paintDraft(); }
  catch (e) { $('#pf-err').textContent = 'This picture could not be read. Try another one.'; }
  $('#pf-file').value = '';
});
$('#pf-save').addEventListener('click', async () => {
  const name = $('#pf-name').value.trim() || me.name;
  try {
    await setDoc(doc(db, 'team', me.uid), { name, color: draft.color, photo: draft.photo || '' }, { merge: true });
    $('#profile').close();
    toast('Profile saved.');
  } catch (e) { $('#pf-err').textContent = 'Could not save. Try a smaller picture.'; }
});

// crop the middle of a picture to a small square JPEG (keeps it light)
function squarePhoto(file, size) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = c.height = size;
      c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('image')); };
    img.src = url;
  });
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
    if (data.error === 'calls_not_allowed') throw new Error('The owner has turned off calls for your account.');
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
        subject: 'Simba Pictures · #' + channel
      },
      interfaceConfigOverwrite: { MOBILE_APP_PROMO: false, SHOW_JITSI_WATERMARK: false }
    });
    call = { api, channel };

    api.addListener('videoConferenceJoined', async () => {
      await setPresence(channel);
      const othersHere = livePeople().filter((p) => p.channel === channel && p.id !== me.uid).length;
      if (!othersHere) send(channel, `${me.name} started a call. Click "Join call" to come in.`, 'system').catch(() => {});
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
  try { c.api.dispose(); } catch (e) { /* already closed */ }
  $('#jitsi').innerHTML = '';
  $('#stage').hidden = true;
  await setPresence(null);
  renderPresence();
}

// online status (and which call I'm in, if any)
function setPresence(channel) {
  if (!me) return Promise.resolve();
  return setDoc(doc(db, 'presence', me.uid), { name: me.name, channel: channel || null, at: serverTimestamp(), ...(me.guest ? { guest: true } : {}) }).catch(() => {});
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
const canEdit = () => isEditor() || can('upload');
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

/* =========================================================
   SETTINGS PANEL and SOUNDS
   ========================================================= */
const soundOn = () => { try { return localStorage.getItem('simba-sound') !== 'off'; } catch (e) { return true; } };
let audioCtx = null;
function ping(strong) {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = strong ? [660, 880, 990] : [740, 990];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t0 = audioCtx.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
      o.connect(g).connect(audioCtx.destination); o.start(t0); o.stop(t0 + 0.3);
    });
  } catch (e) { /* sound not available */ }
}

function setupSettings() {
  $('#settings-btn').addEventListener('click', () => {
    if (!me.guest) {
      $('#set-avatar').outerHTML = avatarHTML(me.uid, me.name, '', 'set-avatar');
      $('#set-name').textContent = me.name;
    }
    $('#set-who').textContent = me.guest ? `${me.name} · guest` : `${me.email || ''} · ${me.role}`;
    $('#set-sound').checked = soundOn();
    $('#settings').showModal();
  });
  $('#set-sound').addEventListener('change', (e) => {
    try { localStorage.setItem('simba-sound', e.target.checked ? 'on' : 'off'); } catch (err) { /* ignore */ }
    if (e.target.checked) ping();
  });
  $('#set-edit-profile').addEventListener('click', () => { $('#settings').close(); openProfile(); });
}

/* =========================================================
   VOICE NOTES
   ========================================================= */
const MAX_VOICE_SEC = 300;
let rec = null; // { mr, chunks, stream, t0, timer, cancel, mime }
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function setupVoice() {
  $('#mic').addEventListener('click', startRecording);
  $('#rec-cancel').addEventListener('click', () => stopRecording(false));
  $('#rec-send').addEventListener('click', () => stopRecording(true));
  $('#msgs').addEventListener('click', (e) => { if (voiceClicks(e)) return; const b = e.target.closest('[data-voice]'); if (b) playVoice(b); });
}

function pickMime() {
  const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
}

const MIC_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

// Sound chain (like WhatsApp): the phone's raw microphone, then
// low rumble removed → voice made clearer → levels evened out → louder, without distortion
function voiceChain(ctx, stream) {
  const src = ctx.createMediaStreamSource(stream);
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 85;
  const clear = ctx.createBiquadFilter(); clear.type = 'peaking'; clear.frequency.value = 3200; clear.Q.value = 0.9; clear.gain.value = 3;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -28; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
  const gain = ctx.createGain(); gain.gain.value = 2.2;
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -2; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08;
  const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
  const dest = ctx.createMediaStreamDestination();
  src.connect(hp); hp.connect(clear); clear.connect(comp); comp.connect(gain); gain.connect(limit);
  limit.connect(dest); limit.connect(analyser);
  return { stream: dest.stream, analyser };
}

async function startRecording() {
  if (rec || !current) return;
  // created during the tap, so phones allow it to run
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  try { ctx = AC ? new AC() : null; } catch (e) { ctx = null; }
  let stream;
  try {
    // no "call mode" echo cancelling: that is what makes voice notes sound far away
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 } });
  } catch (e) {
    if (ctx) ctx.close().catch(() => {});
    toast('Allow the microphone in your browser to record a voice note.', true); return;
  }
  let recStream = stream, analyser = null;
  if (ctx) {
    try { await ctx.resume(); const c = voiceChain(ctx, stream); recStream = c.stream; analyser = c.analyser; }
    catch (e) { recStream = stream; analyser = null; }
  }
  const mime = pickMime();
  const bits = /mp4/.test(mime) ? 96000 : 64000;   // clear speech quality
  let mr;
  try { mr = new MediaRecorder(recStream, mime ? { mimeType: mime, audioBitsPerSecond: bits } : undefined); }
  catch (e) { recStream = stream; analyser = null; mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: bits } : undefined); }
  const r = { mr, chunks: [], stream, ctx, analyser, peaks: [], t0: Date.now(), mime: mr.mimeType || mime || 'audio/webm', room: current };
  rec = r;
  mr.ondataavailable = (e) => { if (e.data && e.data.size) r.chunks.push(e.data); };
  mr.start(250);
  $('#composer').hidden = true; $('#rec-bar').hidden = false;
  $('#rec-time').textContent = '0:00';
  const live = $('#rec-wave'); live.innerHTML = '';
  const buf = analyser ? new Float32Array(analyser.fftSize) : null;
  r.timer = setInterval(() => {
    const s = (Date.now() - r.t0) / 1000;
    $('#rec-time').textContent = fmtDur(s);
    let level = 0.15 + Math.random() * 0.1;
    if (analyser) {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      level = Math.min(1, Math.sqrt(sum / buf.length) * 3.2);
    }
    r.peaks.push(level);
    const bar = document.createElement('i');
    bar.style.height = Math.max(8, level * 100) + '%';
    live.appendChild(bar);
    while (live.children.length > 60) live.firstChild.remove();
    if (s >= MAX_VOICE_SEC) stopRecording(true);
  }, 100);
}

// 48 bars, each 1–9, saved with the message to draw the waveform
function packWave(peaks) {
  if (!peaks.length) return '';
  const n = 48, out = [];
  const max = Math.max(0.05, ...peaks);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * peaks.length));
    const seg = peaks.slice(a, b); const v = seg.reduce((x, y) => Math.max(x, y), 0) / max;
    out.push(Math.max(1, Math.min(9, Math.round(v * 9))));
  }
  return out.join('');
}

function stopRecording(sendIt) {
  if (!rec) return;
  const r = rec; rec = null;
  clearInterval(r.timer);
  const dur = Math.round((Date.now() - r.t0) / 1000);
  const wave = packWave(r.peaks);
  r.mr.onstop = async () => {
    r.stream.getTracks().forEach((t) => t.stop());
    if (r.ctx) r.ctx.close().catch(() => {});
    $('#rec-bar').hidden = true; $('#composer').hidden = false;
    if (!sendIt) return;
    if (dur < 1) { toast('Too short. Hold on a little longer.', true); return; }
    const blob = new Blob(r.chunks, { type: r.mime.split(';')[0] });
    try {
      toast('Sending voice note…');
      const token = await auth.currentUser.getIdToken();
      const res = await fetch(`/api/voice?room=${encodeURIComponent(r.room)}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': blob.type || 'audio/webm' }, body: blob });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || res.status);
      await send(r.room, '🎤 Voice note', null, { voice: { key: out.key, dur, type: out.type, ...(wave ? { wave } : {}) } });
      toast('Voice note sent.');
    } catch (e) { toast('The voice note could not be sent. Check your internet and try again.', true); }
  };
  r.mr.stop();
}

const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/></svg>';
function fakeWave(key) {   // older voice notes have no saved waveform
  let h = 0; for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  let s = ''; for (let i = 0; i < 48; i++) { h = (h * 1103515245 + 12345) >>> 0; s += 2 + (h >> 16) % 6; }
  return s;
}
function voiceHTML(m) {
  const v = m.voice || {};
  const wave = /^[1-9]{8,64}$/.test(v.wave || '') ? v.wave : fakeWave(v.key);
  const bars = [...wave].map((d) => `<i style="height:${Math.round(d / 9 * 100)}%"></i>`).join('');
  const mine = m.uid === me.uid;
  return `<span class="voice${mine ? ' is-mine' : ''}"><button type="button" class="voice__play" data-voice="${esc(v.key)}" aria-label="Play voice note">${PLAY_ICON}</button>
    <span class="voice__main"><span class="voice__wave" data-seek>${bars}</span>
    <span class="voice__time" data-dur="${Number(v.dur) || 0}">${fmtDur(Number(v.dur) || 0)}</span></span>
    <span class="voice__side"><button type="button" class="voice__speed" data-speed hidden>1×</button>
      <span class="voice__who">${avatarHTML(m.uid, m.name, 'avatar--sm', '', m.color)}<span class="voice__badge">${MIC_ICON}</span></span></span></span>`;
}

const voiceCache = {};   // key -> object URL
let playing = null;      // { audio, btn, key }
const SPEEDS = [1, 1.5, 2];
function paintWave(w, frac) {
  const bars = $$('.voice__wave i', w); const n = Math.round(frac * bars.length);
  bars.forEach((b, i) => b.classList.toggle('on', i < n));
}
async function playVoice(btn, seekFrac) {
  const key = btn.dataset.voice;
  const w = btn.closest('.voice');
  if (playing && playing.btn === btn) {
    if (seekFrac != null) { const d = isFinite(playing.audio.duration) ? playing.audio.duration : playing.total; playing.audio.currentTime = d * seekFrac; if (playing.audio.paused) { playing.audio.play(); btn.innerHTML = PAUSE_ICON; } return; }
    if (playing.audio.paused) { playing.audio.play(); btn.innerHTML = PAUSE_ICON; } else { playing.audio.pause(); btn.innerHTML = PLAY_ICON; }
    return;
  }
  if (playing) { const pw = playing.btn.closest('.voice'); playing.audio.pause(); playing.btn.innerHTML = PLAY_ICON; if (pw) { pw.classList.remove('is-active'); $('[data-speed]', pw).hidden = true; } playing = null; }
  try {
    if (!voiceCache[key]) {
      btn.disabled = true;
      const token = await auth.currentUser.getIdToken();
      const res = await fetch(`/api/voice?key=${encodeURIComponent(key)}`, { headers: { authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(res.status);
      voiceCache[key] = URL.createObjectURL(await res.blob());
      btn.disabled = false;
    }
    const audio = new Audio(voiceCache[key]);
    const total = Number($('.voice__time', w).dataset.dur) || 0;
    const sp = $('[data-speed]', w); sp.hidden = false; w.classList.add('is-active');
    audio.playbackRate = Number(sp.dataset.rate) || 1;
    const cur = () => playing && playing.audio === audio ? playing.btn.closest('.voice') : null;
    audio.addEventListener('timeupdate', () => {
      const el = cur(); if (!el) return;
      const d = isFinite(audio.duration) ? audio.duration : total;
      paintWave(el, d ? Math.min(1, audio.currentTime / d) : 0);
      $('.voice__time', el).textContent = fmtDur(audio.currentTime);
    });
    audio.addEventListener('ended', () => {
      const el = cur(); if (el) { playing.btn.innerHTML = PLAY_ICON; paintWave(el, 0); el.classList.remove('is-active'); $('[data-speed]', el).hidden = true; $('.voice__time', el).textContent = fmtDur(total); }
      playing = null;
    });
    playing = { audio, btn, key, total };
    btn.innerHTML = PAUSE_ICON;
    if (seekFrac != null) audio.addEventListener('loadedmetadata', () => { if (isFinite(audio.duration)) audio.currentTime = audio.duration * seekFrac; }, { once: true });
    await audio.play();
  } catch (e) {
    btn.disabled = false; btn.innerHTML = PLAY_ICON;
    toast('Could not play this voice note.', true);
  }
}
function voiceClicks(e) {
  const sp = e.target.closest('[data-speed]');
  if (sp) {
    const next = SPEEDS[(SPEEDS.indexOf(Number(sp.dataset.rate) || 1) + 1) % SPEEDS.length];
    sp.dataset.rate = next; sp.textContent = next + '×';
    if (playing && playing.btn.closest('.voice') === sp.closest('.voice')) playing.audio.playbackRate = next;
    return true;
  }
  const wv = e.target.closest('[data-seek]');
  if (wv) {
    const b = wv.getBoundingClientRect();
    playVoice($('[data-voice]', wv.closest('.voice')), Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)));
    return true;
  }
  return false;
}

/* =========================================================
   ROOMS: delete finished channels, move guests
   ========================================================= */
function roomOptions(selected) {
  const rooms = channels.filter((c) => !c.project).map((c) => [c.id, '#' + (c.name || c.id)])
    .concat(library.map((p) => [p.id, p.title + ' (project)']));
  return rooms.map(([v, l]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(l)}</option>`).join('');
}

async function deleteChannel() {
  const id = current;
  const c = channels.find((x) => x.id === id);
  if (!c || PROTECTED.includes(id) || c.project || !isEditor()) return;
  const inside = guests.filter((g) => g.room === id && g.expires && g.expires.toMillis() > Date.now());
  const warn = inside.length ? `\n\n${inside.length} guest(s) are in this channel and will lose access. To keep them, click Cancel and use "Move" first.` : '';
  if (!confirm(`Delete the channel #${c.name || id} and its messages? This cannot be undone.${warn}`)) return;
  try {
    if (call && call.channel === id) await leaveCall();
    for (const g of inside) {
      await deleteDoc(doc(db, 'guests', g.id)).catch(() => {});
      await deleteDoc(doc(db, 'joinRequests', g.id)).catch(() => {});
    }
    if (me.role === 'owner') {
      const msgs = (await getDocs(collection(db, 'channels', id, 'messages'))).docs;
      for (const d of msgs) await deleteDoc(d.ref).catch(() => {});
    }
    await deleteDoc(doc(db, 'channels', id));
    if (latestUnsubs[id]) { latestUnsubs[id](); delete latestUnsubs[id]; }
    toast(`#${c.name || id} deleted.`);
    openChannel(firstChannel());
  } catch (e) { fail(e); }
}

let moving = null;
function openMoveGuest(g) {
  if (!g) return;
  moving = g;
  $('#mg-text').textContent = `${g.name} is now in ${roomLabel(g.room)}. Choose the conversation they should be in. They will be moved right away.`;
  $('#mg-room').innerHTML = roomOptions(g.room);
  $('#move-guest').showModal();
}
async function moveGuest() {
  const g = moving; const room = $('#mg-room').value;
  if (!g || !room) return;
  if (room === g.room) { $('#move-guest').close(); return; }
  try {
    await setDoc(doc(db, 'guests', g.id), { room }, { merge: true });
    send(room, `${g.name} (guest) was moved here by ${me.name}.`, 'system').catch(() => {});
    $('#move-guest').close();
    toast(`${g.name} moved to ${roomLabel(room)}.`);
  } catch (e) { fail(e); }
}
