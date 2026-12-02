/* =========================================================
   SIMBA PICTURES — Admin
   Sign in with Firebase, then edit everything the website shows.
   ========================================================= */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, collection } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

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
const LANGS = [['en', 'English'], ['ln', 'Lingála'], ['sw', 'Kiswahili'], ['fr', 'Français']];
const VIDEO_HELP = 'Paste a YouTube, Vimeo, Mwinda Prime (Mux) or .mp4 link.';

let me = null; // { uid, email, role }

/* ---------- what each part of the site contains ---------- */
const SCHEMAS = {
  projects: {
    title: 'Projects', one: 'project',
    help: 'Every project here appears in "Selected projects". Set the status to Upcoming for films in development.',
    fields: [
      { k: 'title', l: 'Title', t: 'i18n' },
      { k: 'summary', l: 'Short description', t: 'i18n-area' },
      { k: 'status', l: 'Status', t: 'select', o: [['released', 'Released'], ['upcoming', 'Upcoming / in development']] },
      { k: 'poster', l: 'Poster', t: 'image', h: 'The official film poster, standing (portrait), e.g. 1000 × 1500 px. This is what shows on the website.' },
      { k: 'image', l: 'Picture (if no poster)', t: 'image', h: 'Used only when there is no poster. Leave empty to use the video picture.' },
      { k: 'video', l: 'Video', t: 'url', h: VIDEO_HELP },
      { k: 'tags', l: 'Line under the poster', t: 'tags', h: 'Separate with commas, e.g. Short 35\', Drama, 2025' },
      { k: 'order', l: 'Position', t: 'number', h: '1 = first' },
      { k: 'visible', l: 'Show on the website', t: 'bool' }
    ],
    blank: { status: 'released', visible: true, order: 99, tags: [] },
    thumb: (d) => d.poster || d.image || ytThumb(d.video),
    pills: (d) => [d.status === 'upcoming' ? 'Upcoming' : 'Released']
  },
  reels: {
    title: 'Showreels', one: 'showreel',
    help: 'Each showreel becomes its own card. With 3 or more, the first one becomes the big featured card.',
    fields: [
      { k: 'title', l: 'Title', t: 'i18n' },
      { k: 'category', l: 'Small label above the title', t: 'text', h: 'e.g. Showreel, Commercial, Documentary' },
      { k: 'video', l: 'Video', t: 'url', h: VIDEO_HELP },
      { k: 'thumbnail', l: 'Picture (optional)', t: 'image', h: 'Leave empty to use the video\'s own picture.' },
      { k: 'order', l: 'Position', t: 'number', h: '1 = first' },
      { k: 'visible', l: 'Show on the website', t: 'bool' }
    ],
    blank: { visible: true, order: 99 },
    thumb: (d) => d.thumbnail || ytThumb(d.video),
    pills: (d) => [d.category || '']
  },
  news: {
    title: 'News', one: 'news item',
    help: 'Newest date first. Add a link if the news has a page somewhere else (article, festival, Instagram post).',
    fields: [
      { k: 'title', l: 'Title', t: 'i18n' },
      { k: 'text', l: 'Text', t: 'i18n-area' },
      { k: 'date', l: 'Date', t: 'date' },
      { k: 'image', l: 'Picture (link)', t: 'image' },
      { k: 'link', l: 'Link (optional)', t: 'url' },
      { k: 'visible', l: 'Show on the website', t: 'bool' }
    ],
    blank: { visible: true, date: new Date().toISOString().slice(0, 10) },
    thumb: (d) => d.image,
    pills: (d) => [d.date || '']
  }
};

const SETTINGS_FIELDS = [
  { k: 'hero.video', l: 'Top of the page — video', t: 'url', h: 'A short silent .mp4 link (e.g. from Cloudflare R2). Leave empty to show the pictures below.' },
  { k: 'hero.slides', l: 'Top of the page — pictures', t: 'lines', images: true, h: 'One picture link per line. They change one after another.' },
  { k: 'hero.interval', l: 'Time per picture (milliseconds)', t: 'number', h: '5000 = 5 seconds' },
  { k: 'portraits', l: '"The studio" — portraits', t: 'lines', images: true, h: 'One picture link per line.' },
  { k: 'stats', l: 'Numbers', t: 'list', sub: [{ k: 'value', l: 'Number', t: 'text' }, { k: 'label', l: 'Label', t: 'i18n' }] },
  { k: 'contact.email', l: 'Contact email', t: 'text' },
  { k: 'contact.locations', l: 'Locations', t: 'i18n' },
  { k: 'socials', l: 'Social links', t: 'list', sub: [{ k: 'platform', l: 'Platform', t: 'select', o: [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['facebook', 'Facebook'], ['x', 'X (Twitter)'], ['youtube', 'YouTube']] }, { k: 'url', l: 'Link', t: 'url' }] },
  { k: 'defaultLang', l: 'Main language', t: 'select', o: LANGS }
];

const PEOPLE_FIELDS = [
  { k: 'people', l: 'Directors, producers and crew', t: 'list', rowTitle: (r) => r.name,
    sub: [
      { k: 'name', l: 'Name', t: 'text' },
      { k: 'role', l: 'Role (e.g. Director · Producer)', t: 'i18n' },
      { k: 'bio', l: 'Biography', t: 'i18n-area' },
      { k: 'photo', l: 'Photo', t: 'image' },
      { k: 'instagram', l: 'Instagram link (optional)', t: 'url' },
      { k: 'website', l: 'Website or IMDb link (optional)', t: 'url' }
    ] }
];

const TEXT_GROUPS = [
  ['nav', 'Menu'], ['hero', 'Top of the page'], ['about', 'The studio'], ['work', 'Projects'],
  ['reel', 'Showreel'], ['news', 'News'], ['contact', 'Contact'], ['form', 'Contact form'],
  ['people', 'People'], ['footer', 'Footer'], ['modal', 'Video pop-up'], ['scene', 'Other']
];

// pictures saved as "assets/..." live at the site root
const abs = (u) => (!u || /^(https?:|\/|data:)/.test(u) ? u : '/' + u);

function ytThumb(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : '';
}

/* ---------- auth ---------- */
onAuthStateChanged(auth, async (user) => {
  $('#login').hidden = $('#noteam').hidden = $('#app').hidden = true;
  if (!user) { $('#login').hidden = false; return; }
  let member = null;
  try { const snap = await getDoc(doc(db, 'team', user.uid)); member = snap.exists() ? snap.data() : null; } catch (e) { member = null; }
  if (!member) { $('#noteam-uid').textContent = user.uid; $('#noteam').hidden = false; return; }
  me = { uid: user.uid, email: user.email, role: member.role || 'member', name: member.name || '' };
  // members only use the Team space (chat and calls)
  if (me.role !== 'owner' && me.role !== 'editor') { location.replace('/team/'); return; }
  $('#who').textContent = `${me.name || me.email} · ${me.role}`;
  $('[data-tab="team"]').hidden = false;
  $('#app').hidden = false;
  openTab(location.hash.slice(1) || 'projects');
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
$$('[data-signout]').forEach((b) => b.addEventListener('click', () => signOut(auth)));

/* ---------- tabs ---------- */
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) openTab(b.dataset.tab); });
function openTab(tab) {
  if (!['projects', 'reels', 'people', 'news', 'texts', 'settings', 'team'].includes(tab)) tab = 'projects';
  history.replaceState(null, '', '#' + tab);
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab));
  if (SCHEMAS[tab]) return showList(tab);
  if (tab === 'texts') return showTexts('en');
  if (tab === 'settings') return showSettings();
  if (tab === 'people') return showPeople();
  if (tab === 'team') return showTeam();
}

/* ---------- lists: projects / reels / news ---------- */
async function showList(col) {
  const S = SCHEMAS[col];
  const main = $('#main');
  main.innerHTML = `<div class="head"><h2>${S.title}</h2><button class="btn btn--gold" type="button" id="add">+ Add ${S.one}</button></div><p class="help">${S.help}</p><div class="items" id="items"><p class="muted">Loading…</p></div>`;
  $('#add').addEventListener('click', () => showEditor(col, null, { ...S.blank }));
  let items = [];
  try { items = (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, ...d.data() })); }
  catch (e) { return fail(e); }
  items.sort(col === 'news' ? (a, b) => String(b.date || '').localeCompare(String(a.date || '')) : (a, b) => (a.order ?? 999) - (b.order ?? 999));
  const box = $('#items');
  if (!items.length) { box.innerHTML = `<div class="empty">Nothing here yet. Click "+ Add ${S.one}".</div>`; return; }
  box.innerHTML = items.map((d, i) => {
    const title = typeof d.title === 'object' ? (d.title.en || Object.values(d.title)[0] || '') : (d.title || '');
    const pills = S.pills(d).filter(Boolean).map((p) => `<span class="pill">${esc(p)}</span>`).join('');
    const off = d.visible === false ? '<span class="pill pill--off">Hidden</span>' : '';
    const th = abs(S.thumb(d));
    return `<button class="item" type="button" data-i="${i}">
      <span class="item__thumb" style="${th ? `background-image:url('${esc(th)}')` : ''}"></span>
      <span><span class="item__title">${esc(title || '(no title)')}</span><span class="item__meta">${pills}${off}</span></span>
      <span class="muted small">${d.order != null && col !== 'news' ? '#' + esc(d.order) : ''} Edit →</span>
    </button>`;
  }).join('');
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { const d = items[+b.dataset.i]; showEditor(col, d.id, d); } });
}

function showEditor(col, id, data) {
  const S = SCHEMAS[col];
  const main = $('#main');
  main.innerHTML = `<div class="head"><h2>${id ? 'Edit' : 'New'} ${S.one}</h2><button class="btn btn--ghost btn--sm" type="button" id="back">← Back</button></div>
    <form class="form" id="ed">${S.fields.map((f) => fieldHTML(f, getPath(data, f.k), f.k)).join('')}
      <div class="bar">${id ? '<button class="btn btn--danger" type="button" id="del">Delete</button>' : '<span></span>'}
        <div class="bar__right"><button class="btn btn--ghost" type="button" id="cancel">Cancel</button><button class="btn btn--gold" type="submit">Save</button></div></div>
    </form>`;
  wireForm($('#ed'));
  const back = () => showList(col);
  $('#back').addEventListener('click', back); $('#cancel').addEventListener('click', back);
  $('#ed').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', e.target); btn.disabled = true;
    const values = collect(e.target);
    const newId = id || makeId(values.title);
    try { await setDoc(doc(db, col, newId), values); toast('Saved. Refresh the website to see it.'); back(); }
    catch (err) { fail(err); btn.disabled = false; }
  });
  if (id) $('#del').addEventListener('click', async () => {
    if (!confirm('Delete this ' + S.one + '? This cannot be undone.')) return;
    try { await deleteDoc(doc(db, col, id)); toast('Deleted.'); back(); } catch (err) { fail(err); }
  });
}

/* ---------- site settings ---------- */
async function showSettings() {
  const main = $('#main');
  main.innerHTML = '<div class="head"><h2>Site settings</h2></div><p class="muted">Loading…</p>';
  let data = {};
  try { const s = await getDoc(doc(db, 'settings', 'site')); data = s.exists() ? s.data() : {}; } catch (e) { return fail(e); }
  main.innerHTML = `<div class="head"><h2>Site settings</h2></div><p class="help">Pictures and video at the top, portraits, numbers, contact and social links.</p>
    <form class="form" id="st">${SETTINGS_FIELDS.map((f) => fieldHTML(f, getPath(data, f.k), f.k)).join('')}
    <div class="bar"><span></span><div class="bar__right"><button class="btn btn--gold" type="submit">Save settings</button></div></div></form>`;
  wireForm($('#st'));
  $('#st').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', e.target); btn.disabled = true;
    const values = collect(e.target);
    try { await setDoc(doc(db, 'settings', 'site'), values, { merge: true }); toast('Settings saved.'); }
    catch (err) { fail(err); }
    btn.disabled = false;
  });
}

/* ---------- people: directors, producers… ---------- */
async function showPeople() {
  const main = $('#main');
  main.innerHTML = '<div class="head"><h2>People</h2></div><p class="muted">Loading…</p>';
  let data = {};
  try { const s = await getDoc(doc(db, 'settings', 'site')); data = s.exists() ? s.data() : {}; } catch (e) { return fail(e); }
  main.innerHTML = `<div class="head"><h2>People</h2></div>
    <p class="help">The directors, producers and crew shown in the "People" section of the website. Each person gets a card; visitors click it to read the biography. Use ↑ ↓ to change the order. Empty languages show the English text.</p>
    <form class="form" id="pp">${PEOPLE_FIELDS.map((f) => fieldHTML(f, data[f.k] || [], f.k)).join('')}
    <div class="bar"><span></span><div class="bar__right"><button class="btn btn--gold" type="submit">Save people</button></div></div></form>`;
  wireForm($('#pp'));
  $('#pp').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', e.target); btn.disabled = true;
    const v = collect(e.target);
    const people = (v.people || []).filter((p) => p && p.name);
    try { await setDoc(doc(db, 'settings', 'site'), { people }, { merge: true }); toast('People saved. Refresh the website to see them.'); showPeople(); }
    catch (err) { fail(err); btn.disabled = false; }
  });
}

/* ---------- texts in 4 languages ---------- */
async function showTexts(lang) {
  const main = $('#main');
  main.innerHTML = '<div class="head"><h2>Texts &amp; languages</h2></div><p class="muted">Loading…</p>';
  let all = {};
  try { (await getDocs(collection(db, 'texts'))).forEach((d) => { all[d.id] = d.data(); }); } catch (e) { return fail(e); }
  const en = all.en || {}; const cur = all[lang] || {};
  const keys = Object.keys(en).concat(Object.keys(cur).filter((k) => !(k in en)));
  const groups = TEXT_GROUPS.map(([p, name]) => [name, keys.filter((k) => k.split('_')[0] === p).sort()]).filter((g) => g[1].length);
  main.innerHTML = `<div class="head"><h2>Texts &amp; languages</h2></div>
    <p class="help">Every sentence of the website. Choose a language, change the text, then Save. Words between &lt;em&gt; and &lt;/em&gt; are shown in gold; &lt;strong&gt; makes words bold.</p>
    <div class="ltabs">${LANGS.map(([c, n]) => `<button type="button" data-lang="${c}" aria-pressed="${c === lang}">${n}</button>`).join('')}</div>
    <form class="form" id="tx">${groups.map(([name, ks]) => `<div class="group"><h3>${esc(name)}</h3><div class="tgrid">${ks.map((k) => {
      const v = cur[k] ?? ''; const long = String(en[k] || v).length > 60;
      const hint = lang !== 'en' && en[k] ? `<span class="hint">English: ${esc(en[k])}</span>` : '';
      const input = long ? `<textarea name="${esc(k)}" rows="3">${esc(v)}</textarea>` : `<input type="text" name="${esc(k)}" value="${esc(v)}">`;
      return `<label class="f"><span>${esc(k.replace(/^[^_]+_/, '').replace(/([A-Z])/g, ' $1'))}</span>${input}${hint}</label>`;
    }).join('')}</div></div>`).join('')}
    <div class="bar"><span></span><div class="bar__right"><button class="btn btn--gold" type="submit">Save ${esc(LANGS.find((l) => l[0] === lang)[1])}</button></div></div></form>`;
  $$('[data-lang]').forEach((b) => b.addEventListener('click', () => showTexts(b.dataset.lang)));
  $('#tx').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', e.target); btn.disabled = true;
    const out = { ...cur };
    $$('[name]', e.target).forEach((el) => { out[el.name] = el.value; });
    try { await setDoc(doc(db, 'texts', lang), out); toast('Texts saved.'); all[lang] = out; }
    catch (err) { fail(err); }
    btn.disabled = false;
  });
}

/* ---------- team ---------- */
const PERM_DEFAULTS = { call: true, chat: true, admitGuests: true, upload: false };
const ROLE_LABEL = { member: 'Member — Team space only (chat, calls, reading room)', editor: 'Editor — Team space + can change the website', owner: 'Owner — everything, and manages the team' };
const inviteLink = (inv) => `${location.origin}/team/?join=1&email=${encodeURIComponent(inv.email)}&name=${encodeURIComponent(inv.name || '')}`;
const inviteText = (inv) => `Hello ${inv.name || ''}, you are invited to the Simba Pictures team. Open this link, choose your password, and you're in: ${inviteLink(inv)}`;

async function showTeam() {
  const main = $('#main');
  main.innerHTML = '<div class="head"><h2>Team</h2></div><p class="muted">Loading…</p>';
  let rows = [], invites = [];
  try {
    rows = (await getDocs(collection(db, 'team'))).docs.map((d) => ({ id: d.id, ...d.data() }));
    if (me.role === 'owner') invites = (await getDocs(collection(db, 'invites'))).docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { return fail(e); }
  const owner = me.role === 'owner';
  main.innerHTML = `<div class="head"><h2>Team</h2></div>
    <p class="help">Everyone here can use the <a href="/team/">Team space</a>. <strong>Members</strong> only see the Team space. <strong>Editors</strong> can also change the website. <strong>Owners</strong> can do everything. <em>Guests</em> (temporary, no password) are invited from the Team space, under "Guests".</p>
    ${owner ? `<section class="row" style="margin-bottom:30px">
      <h3 style="font-size:16px;text-transform:uppercase">Invite someone</h3>
      <form class="form" id="inv" style="gap:14px">
        <label class="f"><span>Name</span><input type="text" name="name" required placeholder="e.g. Grace Mbuyi"></label>
        <label class="f"><span>Email</span><input type="email" name="email" required placeholder="their@email.com"></label>
        <label class="f"><span>Role</span><select name="role">${Object.entries(ROLE_LABEL).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
        <div><button class="btn btn--gold" type="submit">Create invitation</button></div>
      </form>
      <div id="inv-out"></div>
    </section>` : ''}
    <h3 style="font-size:16px;text-transform:uppercase;margin:0 0 6px">People and permissions</h3>
    <p class="help" style="margin:0 0 14px">Switches save immediately. <strong>Call</strong>: can start and join calls. <strong>Chat</strong>: can write messages. <strong>Let guests in</strong>: can invite guests and click Allow. <strong>Upload</strong>: can add screenplays and documents to the reading room (editors always can).</p>
    <div class="scroll"><table class="perm-table"><thead><tr><th>Person</th><th>Role</th><th>Call</th><th>Chat</th><th>Let guests in</th><th>Upload</th><th></th></tr></thead><tbody>
    ${rows.map((r) => {
      const perms = { ...PERM_DEFAULTS, ...(r.perms || {}) };
      const locked = !owner || r.id === me.uid || r.role === 'owner';
      const sw = (p) => `<td><label class="switch"><input type="checkbox" data-perm="${p}" data-uid="${esc(r.id)}"${perms[p] || r.role === 'owner' ? ' checked' : ''}${locked ? ' disabled' : ''}><span></span><b class="sr">${p}</b></label></td>`;
      const roleCell = owner && r.id !== me.uid
        ? `<select data-role="${esc(r.id)}">${['member', 'editor', 'owner'].map((x) => `<option value="${x}"${(r.role || 'member') === x ? ' selected' : ''}>${x}</option>`).join('')}</select>`
        : `<span class="pill ${r.role === 'owner' ? 'pill--gold' : ''}">${esc(r.role || 'member')}</span>`;
      return `<tr><td><strong>${esc(r.name || '')}</strong><br><span class="muted small">${esc(r.email || '')}</span></td><td>${roleCell}</td>${sw('call')}${sw('chat')}${sw('admitGuests')}${sw('upload')}
        <td>${owner && r.id !== me.uid ? `<button class="btn btn--danger btn--sm" type="button" data-rm="${esc(r.id)}">Remove</button>` : ''}</td></tr>`;
    }).join('')}
    ${invites.map((i) => `<tr><td><strong>${esc(i.name || '')}</strong><br><span class="muted small">${esc(i.email)}</span></td><td><span class="pill">Invited · ${esc(i.role)}</span></td><td colspan="4" class="muted small">Waiting for them to create their password</td>
      <td style="white-space:nowrap"><button class="btn btn--ghost btn--sm" type="button" data-share="${esc(i.id)}">Send link</button> <button class="link" type="button" data-cancel="${esc(i.id)}">Cancel</button></td></tr>`).join('')}
    </tbody></table></div>`;

  $$('[data-perm]').forEach((cb) => cb.addEventListener('change', async () => {
    const r = rows.find((x) => x.id === cb.dataset.uid);
    const perms = { ...PERM_DEFAULTS, ...(r.perms || {}), [cb.dataset.perm]: cb.checked };
    try { await setDoc(doc(db, 'team', r.id), { perms }, { merge: true }); r.perms = perms; toast('Saved.'); }
    catch (e) { cb.checked = !cb.checked; fail(e); }
  }));
  $$('[data-role]').forEach((sel) => sel.addEventListener('change', async () => {
    const r = rows.find((x) => x.id === sel.dataset.role);
    if (sel.value === 'owner' && !confirm(`Make ${r.name} an owner? Owners can do everything, including removing you.`)) { sel.value = r.role || 'member'; return; }
    try { await setDoc(doc(db, 'team', r.id), { role: sel.value }, { merge: true }); toast('Role changed.'); showTeam(); }
    catch (e) { sel.value = r.role || 'member'; fail(e); }
  }));

  $$('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Remove this person from the team? They will lose access to the Team space and the admin.')) return;
    try { await deleteDoc(doc(db, 'team', b.dataset.rm)); toast('Removed.'); showTeam(); } catch (e) { fail(e); }
  }));
  $$('[data-cancel]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Cancel this invitation? The link will stop working.')) return;
    try { await deleteDoc(doc(db, 'invites', b.dataset.cancel)); toast('Invitation cancelled.'); showTeam(); } catch (e) { fail(e); }
  }));
  $$('[data-share]').forEach((b) => b.addEventListener('click', () => {
    const inv = invites.find((x) => x.id === b.dataset.share);
    showShare(inv);
    $('#inv-out').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
  if (owner) $('#inv').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const email = f.email.value.trim().toLowerCase();
    if (rows.some((r) => String(r.email || '').toLowerCase() === email)) { toast('This person is already on the team.', true); return; }
    const inv = { name: f.name.value.trim(), email, role: f.role.value, invitedBy: me.uid, at: new Date().toISOString().slice(0, 10) };
    try {
      await setDoc(doc(db, 'invites', email), inv);
      await showTeam();
      showShare(inv);
      toast('Invitation created. Now send the link.');
    } catch (err) { fail(err); }
  });
}

function showShare(inv) {
  const box = $('#inv-out'); if (!box || !inv) return;
  const link = inviteLink(inv); const text = inviteText(inv);
  box.innerHTML = `<div class="row" style="margin-top:16px;border-color:var(--gold)">
    <strong>Send this link to ${esc(inv.name || inv.email)}</strong>
    <code class="uid" style="text-align:left">${esc(link)}</code>
    <div style="display:flex;flex-wrap:wrap;gap:8px">
      <button class="btn btn--gold btn--sm" type="button" id="copy-link">Copy link</button>
      <a class="btn btn--ghost btn--sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">WhatsApp</a>
      <a class="btn btn--ghost btn--sm" href="mailto:${encodeURIComponent(inv.email)}?subject=${encodeURIComponent('Your invitation to the Simba Pictures team')}&body=${encodeURIComponent(text)}">Email</a>
    </div>
    <small class="muted">The link only works for ${esc(inv.email)}. Send it privately.</small></div>`;
  $('#copy-link').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch (e) { toast('Select the link and copy it.', true); }
  });
}

/* =========================================================
   FORM BUILDER
   ========================================================= */
function fieldHTML(f, val, path) {
  const help = f.h ? `<small>${esc(f.h)}</small>` : '';
  const n = esc(path);
  switch (f.t) {
    case 'i18n':
    case 'i18n-area': {
      const obj = typeof val === 'object' && val ? val : { en: val || '' };
      return `<fieldset class="f"><legend>${esc(f.l)}</legend><div class="langs">${LANGS.map(([c]) => {
        const v = esc(obj[c] || '');
        const input = f.t === 'i18n-area' ? `<textarea name="${n}.${c}" data-t="text" rows="3">${v}</textarea>` : `<input type="text" name="${n}.${c}" data-t="text" value="${v}">`;
        return `<label class="lang-in"><b>${c.toUpperCase()}</b>${input}</label>`;
      }).join('')}</div><small>Empty languages show the English text.</small>${help}</fieldset>`;
    }
    case 'select':
      return `<label class="f"><span>${esc(f.l)}</span><select name="${n}" data-t="text">${f.o.map(([v, l]) => `<option value="${esc(v)}"${String(val) === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>${help}</label>`;
    case 'number':
      return `<label class="f"><span>${esc(f.l)}</span><input type="number" name="${n}" data-t="number" value="${esc(val ?? '')}">${help}</label>`;
    case 'bool':
      return `<label class="check"><input type="checkbox" name="${n}" data-t="bool"${val !== false ? ' checked' : ''}> ${esc(f.l)}</label>`;
    case 'date':
      return `<label class="f"><span>${esc(f.l)}</span><input type="date" name="${n}" data-t="text" value="${esc(val || '')}">${help}</label>`;
    case 'tags':
      return `<label class="f"><span>${esc(f.l)}</span><input type="text" name="${n}" data-t="tags" value="${esc((val || []).join(', '))}">${help}</label>`;
    case 'lines':
      return `<div class="f"><label><span>${esc(f.l)}</span><textarea name="${n}" data-t="lines" rows="5">${esc((val || []).join('\n'))}</textarea></label>${help}${f.images ? `<div class="up-row"><button type="button" class="btn btn--ghost btn--sm up-btn" data-upload>+ Upload a picture</button><input type="file" accept="image/*" hidden data-upload-file><span class="up-status muted small"></span></div>` : ''}</div>`;
    case 'image':
      return `<div class="f"><label><span>${esc(f.l)}</span><input type="text" name="${n}" data-t="text" data-preview value="${esc(val || '')}" placeholder="Upload a picture, or paste a link"></label>${help}
        <div class="up-row"><button type="button" class="btn btn--ghost btn--sm up-btn" data-upload>Upload a picture</button><input type="file" accept="image/*" hidden data-upload-file><span class="up-status muted small"></span></div>
        <span class="preview" style="${val ? `background-image:url('${esc(abs(val))}')` : 'display:none'}"></span></div>`;
    case 'list': {
      const rows = Array.isArray(val) ? val : [];
      return `<fieldset class="f" data-list="${n}"><legend>${esc(f.l)}</legend><div class="rows">${rows.map((r, i) => rowHTML(f, r, `${path}.${i}`)).join('')}</div>
        <div><button type="button" class="btn btn--ghost btn--sm" data-add-row>+ Add</button></div>${help}</fieldset>`;
    }
    default:
      return `<label class="f"><span>${esc(f.l)}</span><input type="${f.t === 'url' ? 'url' : 'text'}" name="${n}" data-t="text" value="${esc(val ?? '')}">${help}</label>`;
  }
}
function rowHTML(f, r, path) {
  const title = f.rowTitle ? (f.rowTitle(r || {}) || 'New') : 'Item';
  return `<div class="row"><div class="row__top"><strong class="small">${esc(title)}</strong><span class="row__btns">
    <button type="button" class="link" data-move="-1" aria-label="Move up">↑ Up</button><button type="button" class="link" data-move="1" aria-label="Move down">↓ Down</button>
    <button type="button" class="link" data-rm-row>Remove</button></span></div>${f.sub.map((s) => fieldHTML(s, (r || {})[s.k], `${path}.${s.k}`)).join('')}</div>`;
}
const LIST_FIELD = (key) => [...SETTINGS_FIELDS, ...PEOPLE_FIELDS].find((x) => x.k === key);

// pictures: shrink in the browser, then upload to /api/media
function shrinkImage(file, max = 2000) {
  return new Promise((ok, no) => {
    if (file.type === 'image/gif') return ok(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const png = file.type === 'image/png' && file.size < 1.5e6;
      c.toBlob((b) => (b ? ok(b) : no(new Error('encode'))), png ? 'image/png' : 'image/jpeg', 0.86);
    };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('read')); };
    img.src = url;
  });
}
async function uploadImage(file) {
  const blob = await shrinkImage(file);
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(`/api/media?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': blob.type || file.type }, body: blob });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error === 'too_big' ? 'The picture is too big.' : out.error === 'not_allowed' ? 'Only owners and editors can upload.' : 'Upload failed.');
  return out.url;
}

function wireForm(form) {
  form.addEventListener('input', (e) => {
    if (e.target.matches('[data-preview]')) {
      const p = e.target.closest('.f').querySelector('.preview');
      if (!p) return;
      p.style.display = e.target.value ? '' : 'none';
      p.style.backgroundImage = e.target.value ? `url('${abs(e.target.value).replace(/'/g, '%27')}')` : '';
    }
  });
  form.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-upload-file]')) return;
    const file = e.target.files[0]; if (!file) return;
    const box = e.target.closest('.f'); const status = box.querySelector('.up-status');
    status.textContent = 'Uploading…';
    try {
      const url = await uploadImage(file);
      const input = box.querySelector('[data-preview]');
      if (input) { input.value = url; input.dispatchEvent(new Event('input', { bubbles: true })); }
      const ta = box.querySelector('textarea[data-t="lines"]');
      if (ta) ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + url;
      status.textContent = 'Uploaded. Remember to save.';
    } catch (err) { status.textContent = err.message || 'Upload failed.'; }
    e.target.value = '';
  });
  form.addEventListener('click', (e) => {
    if (e.target.matches('[data-upload]')) { e.target.parentElement.querySelector('[data-upload-file]').click(); return; }
    if (e.target.matches('[data-rm-row]')) { e.target.closest('.row').remove(); return; }
    if (e.target.matches('[data-move]')) {
      const row = e.target.closest('.row');
      const sib = +e.target.dataset.move < 0 ? row.previousElementSibling : row.nextElementSibling;
      if (sib) +e.target.dataset.move < 0 ? sib.before(row) : sib.after(row);
      return;
    }
    if (e.target.matches('[data-add-row]')) {
      const fs = e.target.closest('[data-list]');
      const key = fs.dataset.list;
      const f = LIST_FIELD(key);
      const i = Date.now();
      fs.querySelector('.rows').insertAdjacentHTML('beforeend', rowHTML(f, {}, `${key}.${i}`));
    }
  });
}

function collect(form) {
  // list rows keep the order they have on screen (after ↑ ↓)
  $$('[data-list]', form).forEach((fs) => {
    const key = fs.dataset.list;
    $$(':scope > .rows > .row', fs).forEach((row, i) => {
      $$('[name]', row).forEach((el) => { el.name = el.name.replace(new RegExp('^' + key.replace(/\./g, '\\.') + '\\.\\d+\\.'), `${key}.${String(i).padStart(4, '0')}.`); });
    });
  });
  const out = {};
  $$('[name]', form).forEach((el) => {
    let v;
    switch (el.dataset.t) {
      case 'number': v = el.value === '' ? null : Number(el.value); break;
      case 'bool': v = el.checked; break;
      case 'tags': v = el.value.split(',').map((s) => s.trim()).filter(Boolean); break;
      case 'lines': v = el.value.split('\n').map((s) => s.trim()).filter(Boolean); break;
      default: v = el.value.trim();
    }
    setPath(out, el.name, v);
  });
  return compact(out);
}
function setPath(obj, path, v) {
  const parts = path.split('.');
  let o = obj;
  parts.forEach((p, i) => {
    if (i === parts.length - 1) { o[p] = v; return; }
    if (!o[p]) o[p] = /^\d+$/.test(parts[i + 1]) ? {} : {};
    o = o[p];
  });
}
// lists are stored as numbered keys while editing; turn them back into arrays
function compact(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
  const keys = Object.keys(o);
  if (keys.length && keys.every((k) => /^\d+$/.test(k))) return keys.sort((a, b) => a - b).map((k) => compact(o[k])).filter((x) => !isEmpty(x));
  const r = {}; keys.forEach((k) => { r[k] = compact(o[k]); });
  return r;
}
// a list row with nothing filled in is not saved
function isEmpty(x) {
  if (x == null || x === '') return true;
  if (typeof x === 'object') return Object.values(x).every(isEmpty);
  return false;
}
function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
function makeId(title) {
  const t = typeof title === 'object' ? (title.en || Object.values(title).find(Boolean) || '') : (title || '');
  const slug = t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return (slug || 'item') + '-' + Date.now().toString(36);
}

/* ---------- messages ---------- */
let tt;
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('is-err', !!err); t.classList.add('is-on');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('is-on'), 3500);
}
function fail(e) {
  console.error(e);
  const denied = String(e && (e.code || e.message)).includes('permission');
  toast(denied ? 'Not allowed: your account cannot change this.' : 'Something went wrong. Check your internet and try again.', true);
}

/* ---------- settings panel ---------- */
$('#settings-btn').addEventListener('click', () => $('#settings').showModal());
