/* =========================================================
   SIMBA PICTURES — site script
   - loads content/site.json and builds the page
   - 4 languages (EN · LN · SW · FR)
   - "scene" navigation: the page changes with a build-up
     transition instead of scrolling
   - video pop-up for YouTube, Vimeo, Mwinda Prime (Mux), MP4
   ========================================================= */
(() => {
  'use strict';

  const CONTENT_URL = 'content/site.json';
  const LANG_KEY = 'simba-lang';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // phones and tablets: normal, steady scrolling (no screen-by-screen swiping, no heavy effects)
  const isPhone = matchMedia('(max-width: 860px), (pointer: coarse)').matches;
  if (isPhone) document.documentElement.classList.add('is-phone');

  let site = null;
  let lang = 'en';
  let filter = 'all';

  /* ---------- flags & icons (inline SVG) ---------- */
  const FLAGS = {
    gb: '<svg viewBox="0 0 60 30" aria-hidden="true"><clipPath id="gbc"><path d="M0 0v30h60V0z"/></clipPath><g clip-path="url(#gbc)"><path d="M0 0v30h60V0z" fill="#012169"/><path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0l60 30m0-30L0 30" stroke="#C8102E" stroke-width="2.5"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></g></svg>',
    cd: '<svg viewBox="0 0 800 600" aria-hidden="true"><path fill="#007fff" d="M0 0h800v600H0z"/><path fill="#f7d618" d="M0 450L600 0h200v150L200 600H0z"/><path fill="#ce1021" d="M0 510L680 0h120v90L120 600H0z"/><path fill="#f7d618" d="M150 40l22 64 68 2-54 41 20 65-56-39-56 39 20-65-54-41 68-2z"/></svg>',
    tz: '<svg viewBox="0 0 72 48" aria-hidden="true"><path fill="#1eb53a" d="M0 0h72v48H0z"/><path fill="#00a3dd" d="M72 0v48H0z"/><path d="M0 48L72 0" stroke="#fcd116" stroke-width="19"/><path d="M0 48L72 0" stroke="#000" stroke-width="12"/></svg>',
    fr: '<svg viewBox="0 0 3 2" aria-hidden="true"><path fill="#002654" d="M0 0h1v2H0z"/><path fill="#fff" d="M1 0h1v2H1z"/><path fill="#ce1126" d="M2 0h1v2H2z"/></svg>'
  };
  const ICONS = {
    instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.4" cy="6.6" r="1.2" fill="currentColor"/></svg>',
    tiktok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3v11.5a3.5 3.5 0 1 1-3-3.46V8.1a6.5 6.5 0 1 0 6 6.4V9.2a7 7 0 0 0 4 1.3V7.4A4 4 0 0 1 17 3z" fill="currentColor"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.6-1.5H17V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H8.2v3h2.6V21z" fill="currentColor"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z" fill="currentColor"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3z" fill="currentColor"/></svg>',
    email: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 6l8.5 7 8.5-7" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'
  };
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pick = (v) => (v && typeof v === 'object' ? (v[lang] || v[site.defaultLang] || v.en || '') : (v || ''));
  const t = (key) => {
    const d = (site && site.i18n) || {};
    return (d[lang] && d[lang][key]) || (d[site.defaultLang] && d[site.defaultLang][key]) || null;
  };

  /* =========================================================
     VIDEO SOURCES — paste any link, the site finds the type
     ========================================================= */
  function parseVideo(url) {
    const u = String(url || '').trim();
    if (!u) return null;
    let m;
    if ((m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/))) {
      return { type: 'youtube', label: 'YouTube', id: m[1],
        embed: `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0&modestbranding=1`,
        thumb: `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg` };
    }
    if ((m = u.match(/vimeo\.com\/(?:video\/)?(\d+)(?:\/(\w+))?/))) {
      const hash = m[2] ? `&h=${m[2]}` : '';
      return { type: 'vimeo', label: 'Vimeo', id: m[1],
        embed: `https://player.vimeo.com/video/${m[1]}?autoplay=1&title=0&byline=0&portrait=0${hash}`,
        thumb: `https://vumbnail.com/${m[1]}.jpg` };
    }
    if ((m = u.match(/^mux:([\w]+)$/)) || (m = u.match(/(?:stream|player|image)\.mux\.com\/([\w]+)/))) {
      return { type: 'mux', label: 'Mwinda Prime', id: m[1],
        embed: `https://player.mux.com/${m[1]}?autoplay=true&accent-color=%23d4a23a`,
        thumb: `https://image.mux.com/${m[1]}/thumbnail.webp?width=960` };
    }
    if (/mwindaprime\.com/i.test(u)) {
      return { type: 'link', label: 'Mwinda Prime', url: u, thumb: '' };
    }
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(u)) {
      return { type: 'file', label: 'Video', src: u, thumb: '' };
    }
    return { type: 'link', label: 'Link', url: u, thumb: '' };
  }


  /* =========================================================
     FIREBASE — all website content lives in Firestore
     settings/site · texts/{en,ln,sw,fr} · projects · reels · news
     ========================================================= */
  const FIREBASE = { projectId: 'simba-films-8ce48', apiKey: 'AIzaSyDEOMcvIohuR8pTVw3NArXsJeflZd6VxWM' };
  const FS = `https://firestore.googleapis.com/v1/projects/${FIREBASE.projectId}/databases/(default)/documents`;

  function fsValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsValue);
    if ('mapValue' in v) return fsFields(v.mapValue.fields || {});
    return null;
  }
  function fsFields(f) { const o = {}; for (const k in f) o[k] = fsValue(f[k]); return o; }

  async function fsGet(path) {
    const r = await fetch(`${FS}/${path}?key=${FIREBASE.apiKey}`);
    if (!r.ok) throw new Error(path + ' ' + r.status);
    return fsFields((await r.json()).fields || {});
  }
  async function fsList(col) {
    const r = await fetch(`${FS}/${col}?pageSize=300&key=${FIREBASE.apiKey}`);
    if (!r.ok) throw new Error(col + ' ' + r.status);
    const data = await r.json();
    return (data.documents || []).map((d) => ({ id: d.name.split('/').pop(), ...fsFields(d.fields || {}) }));
  }

  async function loadFirebase() {
    const timeout = new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 6000));
    try {
      const [settings, texts, projects, reels, news] = await Promise.race([
        Promise.all([fsGet('settings/site'), fsList('texts'), fsList('projects'), fsList('reels'), fsList('news')]),
        timeout
      ]);
      return { settings, texts, projects, reels, news };
    } catch (e) {
      console.warn('[Simba] Firebase not reachable, using the safety copy', e.message);
      return null;
    }
  }

  // Firebase values win; anything missing falls back to content/site.json
  function mergeContent(local, cloud) {
    const s = local ? JSON.parse(JSON.stringify(local)) : null;
    if (!cloud) return s;
    const out = s || { brand: {}, about: {}, i18n: {}, contact: {} };
    const c = cloud.settings || {};
    out.brand = out.brand || {};
    if (c.brandName) out.brand.name = c.brandName;
    if (c.logo) out.brand.logo = c.logo;
    ['defaultLang', 'languages', 'hero', 'stats', 'socials', 'contact', 'people'].forEach((k) => { if (c[k] !== undefined && c[k] !== null) out[k] = c[k]; });
    if (c.portraits) { out.about = out.about || {}; out.about.portraits = c.portraits; }
    out.i18n = out.i18n || {};
    (cloud.texts || []).forEach((doc) => {
      const lang = doc.id; const dict = Object.assign({}, out.i18n[lang] || {});
      Object.keys(doc).forEach((k) => { if (k !== 'id') dict[k.replace('_', '.')] = doc[k]; });
      out.i18n[lang] = dict;
    });
    const shown = (list) => list.filter((x) => x.visible !== false);
    const byOrder = (a, b) => (a.order ?? 999) - (b.order ?? 999);
    out.projects = shown(cloud.projects || []).sort(byOrder);
    out.reels = shown(cloud.reels || []).sort(byOrder);
    out.news = shown(cloud.news || []);
    return out;
  }

  /* ---------- start ---------- */
  document.documentElement.classList.remove('no-js');
  init();

  async function init() {
    // 1) content/site.json = safety copy  2) Firebase = the real content (wins)
    const [local, cloud] = await Promise.all([
      fetch(CONTENT_URL, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      loadFirebase()
    ]);
    site = mergeContent(local, cloud);
    if (!site) {
      console.error('[Simba] content could not load');
      document.body.classList.add('is-ready');
      $$('.reveal').forEach((el) => el.classList.add('is-in'));
      return;
    }
    lang = chooseLang();
    buildLangMenu();
    buildHero();
    buildPortraits();
    buildSocials();
    applyLang();
    setupPlayer();
    setupChrome();
    setupScenes();
    $$('[data-year]').forEach((el) => (el.textContent = new Date().getFullYear()));
    requestAnimationFrame(() => document.body.classList.add('is-ready'));
  }

  /* =========================================================
     LANGUAGES
     ========================================================= */
  function chooseLang() {
    const codes = site.languages.map((l) => l.code);
    const fromUrl = new URLSearchParams(location.search).get('lang');
    if (codes.includes(fromUrl)) return fromUrl;
    let saved = null;
    try { saved = localStorage.getItem(LANG_KEY); } catch (e) { /* storage blocked */ }
    if (codes.includes(saved)) return saved;
    return site.defaultLang || 'en';
  }

  function buildLangMenu() {
    const list = $('[data-lang-list]');
    list.innerHTML = site.languages.map((l) =>
      `<li role="none"><button type="button" role="menuitem" data-set-lang="${esc(l.code)}" lang="${esc(l.code)}"><span class="flag">${FLAGS[l.flag] || ''}</span>${esc(l.label)}</button></li>`
    ).join('');
    const box = $('[data-lang]');
    const toggle = $('[data-lang-toggle]');
    const close = () => { box.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); };
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      toggle.setAttribute('aria-expanded', box.classList.toggle('is-open'));
    });
    document.addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-set-lang]');
      if (!b) return;
      lang = b.dataset.setLang;
      try { localStorage.setItem(LANG_KEY, lang); } catch (err) { /* storage blocked */ }
      applyLang();
      revealScene(current, true);
    });
  }

  function applyLang() {
    document.documentElement.lang = lang;
    const meta = site.languages.find((l) => l.code === lang) || site.languages[0];
    $('[data-lang-flag]').innerHTML = FLAGS[meta.flag] || '';
    $('[data-lang-code]').textContent = lang.toUpperCase();
    $$('[data-set-lang]').forEach((b) => b.setAttribute('aria-current', b.dataset.setLang === lang));
    $$('[data-i18n]').forEach((el) => { const v = t(el.dataset.i18n); if (v) el.textContent = v; });
    $$('[data-i18n-html]').forEach((el) => { const v = t(el.dataset.i18nHtml); if (v) el.innerHTML = v; });
    $$('[data-i18n-ph]').forEach((el) => { const v = t(el.dataset.i18nPh); if (v) el.placeholder = v; });
    const formLang = $('[data-form-lang]'); if (formLang) formLang.value = lang;
    const mail = site.contact && site.contact.email;
    if (mail) { const a = $('[data-email]'); a.href = 'mailto:' + mail; a.textContent = mail; }
    if (site.contact && site.contact.locations) $('[data-locations]').textContent = pick(site.contact.locations);
    const closeBtn = $('.player__close'); if (closeBtn) closeBtn.setAttribute('aria-label', t('modal.close') || 'Close');
    buildStats();
    buildFilters();
    buildPeople();
    buildProjects();
    buildReels();
    buildNews();
    buildDots();
  }

  /* =========================================================
     CONTENT BLOCKS
     ========================================================= */
  function buildHero() {
    const box = $('[data-hero-media]');
    const h = site.hero || {};
    const v = h.video ? parseVideo(h.video) : null;
    if (v && v.type === 'file') {
      box.innerHTML = `<video autoplay muted loop playsinline preload="auto" poster="${esc(h.poster || '')}"><source src="${esc(v.src)}"></video>`;
      return;
    }
    const slides = h.slides || [];
    box.innerHTML = slides.map((s, i) => `<img class="hero__slide${i === 0 ? ' is-on' : ''}" src="${esc(s)}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>`).join('');
    rotate($$('.hero__slide', box), h.interval || 5000);
  }

  function buildPortraits() {
    const box = $('[data-portraits]');
    const p = (site.about && site.about.portraits) || [];
    box.innerHTML = p.map((s, i) => `<img src="${esc(s)}" alt="${i === 0 ? 'Derek Simba' : ''}" class="${i === 0 ? 'is-on' : ''}">`).join('');
    rotate($$('img', box), 4200);
  }

  function rotate(items, ms) {
    if (items.length < 2 || reduceMotion) return;
    let i = 0;
    setInterval(() => {
      items[i].classList.remove('is-on');
      i = (i + 1) % items.length;
      items[i].classList.add('is-on');
    }, ms);
  }

  function buildStats() {
    $('[data-stats]').innerHTML = (site.stats || []).map((s) =>
      `<div class="stat reveal"><span class="stat__num">${esc(s.value)}</span><span class="stat__label">${esc(pick(s.label))}</span></div>`
    ).join('');
  }

  // Projects: released + upcoming, any number
  function buildFilters() {
    const list = site.projects || [];
    const counts = { all: list.length, released: list.filter((p) => p.status !== 'upcoming').length, upcoming: list.filter((p) => p.status === 'upcoming').length };
    const box = $('[data-filters]');
    box.innerHTML = ['all', 'released', 'upcoming'].filter((k) => k === 'all' || counts[k] > 0).map((k) =>
      `<button type="button" class="chip" role="tab" aria-selected="${filter === k}" data-filter="${k}">${esc(t('work.' + k) || k)}<b>${counts[k]}</b></button>`
    ).join('');
    if (!box.dataset.bound) {
      box.dataset.bound = '1';
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-filter]');
        if (!b) return;
        filter = b.dataset.filter;
        $$('[data-filter]', box).forEach((x) => x.setAttribute('aria-selected', x === b));
        $$('[data-projects] .card').forEach((c) => c.classList.toggle('is-hidden', filter !== 'all' && c.dataset.status !== filter));
      });
    }
  }

  function buildProjects() {
    const watch = t('work.watch') || 'Watch';
    const dev = t('work.dev') || 'In development';
    const up = t('work.upcoming') || 'Upcoming';
    const box = $('[data-projects]');
    const list = site.projects || [];
    box.classList.toggle('is-many', list.length > 4);
    box.innerHTML = list.map((p, i) => {
      const status = p.status === 'upcoming' ? 'upcoming' : 'released';
      const v = parseVideo(p.video);
      const poster = p.poster || '';
      const img = poster || p.image || (v && v.thumb) || '';
      const media = img
        ? `<img src="${esc(img)}" alt="${esc(pick(p.title))}" loading="lazy" onerror="this.remove()">`
        : `<div class="card__dev"><span>${esc(dev)}</span></div>`;
      const badge = status === 'upcoming' && img ? `<span class="badge">${esc(up)}</span>` : '';
      const play = v ? `<span class="card__play">${PLAY}</span>` : '';
      const link = v ? `<button class="card__link" type="button" data-play-project="${i}" aria-label="${esc(watch)}: ${esc(pick(p.title))}"></button>` : '';
      const tags = (p.tags || []).map((tg) => `<li>${esc(pick(tg))}</li>`).join('');
      const hidden = filter !== 'all' && filter !== status ? ' is-hidden' : '';
      // a real poster already shows the title: the title panel only slides up on hover
      return `<article class="card reveal${poster ? ' has-poster' : ''}${hidden}" data-tilt data-status="${status}">
        <div class="card__media">${media}${badge}${play}
          <div class="card__info"><h3 class="card__title">${esc(pick(p.title))}</h3>${pick(p.summary) ? `<p>${esc(pick(p.summary))}</p>` : ''}</div>
        </div>
        ${tags ? `<ul class="card__tags">${tags}</ul>` : ''}${link}
      </article>`;
    }).join('');
    setupTilt();
  }

  // Showreels: one card each
  function buildReels() {
    const reels = site.reels || [];
    const section = $('#reel');
    section.hidden = reels.length === 0;
    $('[data-reels]').classList.toggle('is-featured', reels.length >= 3);
    $('[data-reels]').innerHTML = reels.map((r, i) => {
      const v = parseVideo(r.video);
      const thumb = r.thumbnail || (v && v.thumb) || '';
      const img = `<span class="rcard__fallback"></span>` + (thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" onerror="this.remove()">` : '');
      const src = v ? `<span class="badge badge--src">${esc(v.label)}</span>` : '';
      const cat = r.category ? `<small>${esc(pick(r.category))}</small>` : '';
      return `<button type="button" class="rcard reveal" data-play-reel="${i}" aria-label="${esc(t('reel.play') || 'Play')}: ${esc(pick(r.title))}">
        ${img}${src}<span class="rcard__play">${PLAY}</span>
        <span class="rcard__text">${cat}<strong>${esc(pick(r.title))}</strong></span>
      </button>`;
    }).join('');
  }

  // People: directors, producers… (from the admin "People" tab)
  const imgUrl = (u) => String(u || '').replace(/'/g, '%27');
  function buildPeople() {
    const list = (site.people || []).filter((p) => p && p.name);
    const section = $('#people');
    section.hidden = list.length === 0;
    $$('a[href="#people"]').forEach((a) => (a.hidden = list.length === 0));
    const more = t('people.read') || 'Read the bio';
    $('[data-people]').innerHTML = list.map((p, i) => {
      const photo = p.photo
        ? `<span class="person__photo" style="background-image:url('${esc(imgUrl(p.photo))}')"></span>`
        : `<span class="person__photo person__photo--none">${esc(String(p.name).trim().charAt(0))}</span>`;
      return `<button type="button" class="person reveal" data-person="${i}" aria-label="${esc(p.name)}: ${esc(more)}">
        ${photo}<span class="person__text"><span class="person__role">${esc(pick(p.role))}</span><span class="person__name">${esc(p.name)}</span><span class="person__more">${esc(more)} →</span></span>
      </button>`;
    }).join('');
    if (!buildPeople.bound) {
      buildPeople.bound = true;
      $('[data-people]').addEventListener('click', (e) => { const b = e.target.closest('[data-person]'); if (b) openBio(+b.dataset.person); });
      $$('[data-bio-close]').forEach((b) => b.addEventListener('click', closeBio));
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('[data-bio]').hidden) closeBio(); });
    }
  }
  let bioFocus = null;
  function openBio(i) {
    const p = (site.people || []).filter((x) => x && x.name)[i];
    if (!p) return;
    $('[data-bio-photo]').style.backgroundImage = p.photo ? `url('${imgUrl(p.photo)}')` : '';
    $('[data-bio-photo]').hidden = !p.photo;
    $('[data-bio-role]').textContent = pick(p.role);
    $('[data-bio-name]').textContent = p.name;
    $('[data-bio-body]').innerHTML = String(pick(p.bio) || '').split(/\n+/).filter(Boolean).map((para) => `<p>${esc(para)}</p>`).join('');
    const links = [];
    if (p.instagram) links.push(`<a class="btn btn--ghost" href="${esc(p.instagram)}" target="_blank" rel="noopener">${ICONS.instagram} Instagram</a>`);
    if (p.website) links.push(`<a class="btn btn--ghost" href="${esc(p.website)}" target="_blank" rel="noopener">Website ↗</a>`);
    $('[data-bio-links]').innerHTML = links.join('');
    bioFocus = document.activeElement;
    $('[data-bio]').hidden = false;
    $('.bio__close').focus();
  }
  function closeBio() { $('[data-bio]').hidden = true; if (bioFocus) bioFocus.focus(); }

  function buildNews() {
    const section = $('#news');
    const items = (site.news || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    section.hidden = items.length === 0;
    $$('a[href="#news"]').forEach((a) => (a.hidden = items.length === 0));
    const locale = { en: 'en-GB', fr: 'fr-CH', sw: 'sw-TZ', ln: 'fr-CD' }[lang] || 'en-GB';
    const read = t('news.read') || 'Read more';
    $('[data-news]').innerHTML = items.map((n) => {
      let date = n.date || '';
      try { date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(n.date + 'T12:00:00')); } catch (e) { /* keep raw */ }
      const tag = n.link ? 'a' : 'article';
      const attrs = n.link ? ` href="${esc(n.link)}" target="_blank" rel="noopener"` : '';
      const img = n.image ? `<div class="post__media"><img src="${esc(n.image)}" alt="" loading="lazy"></div>` : '';
      const more = n.link ? `<span class="link-arrow">${esc(read)} →</span>` : '';
      return `<${tag} class="post reveal"${attrs}>${img}<div class="post__body"><time datetime="${esc(n.date)}">${esc(date)}</time><h3>${esc(pick(n.title))}</h3><p>${esc(pick(n.text))}</p>${more}</div></${tag}>`;
    }).join('');
  }

  function buildSocials() {
    const items = (site.socials || []).slice();
    if (site.contact && site.contact.email) items.push({ platform: 'email', url: 'mailto:' + site.contact.email });
    $('[data-socials]').innerHTML = items.map((s) => {
      const name = s.platform === 'x' ? 'X' : s.platform.charAt(0).toUpperCase() + s.platform.slice(1);
      const ext = s.platform === 'email' ? '' : ' target="_blank" rel="noopener"';
      return `<li><a href="${esc(s.url)}"${ext} aria-label="${esc(name)}">${ICONS[s.platform] || ''}</a></li>`;
    }).join('');
  }

  /* =========================================================
     VIDEO POP-UP
     ========================================================= */
  let lastFocus = null;
  function setupPlayer() {
    document.addEventListener('click', (e) => {
      const pr = e.target.closest('[data-play-project]');
      const rl = e.target.closest('[data-play-reel]');
      if (pr) { const p = site.projects[+pr.dataset.playProject]; openPlayer(pick(p.title), p.video, pick(p.summary)); }
      if (rl) { const r = site.reels[+rl.dataset.playReel]; openPlayer(pick(r.title), r.video, ''); }
      if (e.target.closest('[data-player-close]')) closePlayer();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('[data-player]').hidden) closePlayer(); });
  }

  function openPlayer(title, url, text) {
    const v = parseVideo(url);
    if (!v) return;
    if (v.type === 'link') { window.open(v.url, '_blank', 'noopener'); return; }
    const screen = $('[data-player-screen]');
    $('[data-player-title]').textContent = title;
    screen.innerHTML = v.type === 'file'
      ? `<video src="${esc(v.src)}" controls autoplay playsinline></video>`
      : `<iframe src="${esc(v.embed)}" title="${esc(title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
    $('[data-player-info]').innerHTML = text ? `<p>${esc(text)}</p>` : '';
    lastFocus = document.activeElement;
    $('[data-player]').hidden = false;
    $('.player__close').focus();
  }

  function closePlayer() {
    $('[data-player]').hidden = true;
    $('[data-player-screen]').innerHTML = '';
    if (lastFocus) lastFocus.focus();
  }

  /* =========================================================
     SCENES — the page changes instead of scrolling
     ========================================================= */
  let scenes = [];
  let current = 0;
  let busy = false;
  let sceneMode = false;
  const DURATION = isPhone ? 1150 : 1450;

  function setupScenes() {
    scenes = $$('main > .scene');
    sceneMode = !reduceMotion && scenes.length > 1;   // screen-by-screen transitions on every device

    // links (nav, buttons, logo) go to a scene
    $$('[data-go]').forEach((a) => a.addEventListener('click', (e) => {
      const id = a.getAttribute('href').slice(1);
      const i = visibleScenes().findIndex((s) => s.id === id);
      if (!sceneMode || i < 0) return;
      e.preventDefault();
      goTo(i);
    }));

    if (!sceneMode) { setupScrollReveal(); return; }
    document.documentElement.classList.add('scenes');
    buildDots();

    const start = Math.max(0, visibleScenes().findIndex((s) => '#' + s.id === location.hash));
    current = start;
    visibleScenes().forEach((s, i) => s.classList.toggle('is-active', i === current));
    updateChrome();
    setTimeout(() => revealScene(current), 500);
    markLong(); addEventListener('resize', markLong);
    addEventListener('load', markLong);

    // mouse wheel / trackpad
    // One swipe (or one wheel push) = one scene. A Mac trackpad keeps sending
    // "inertia" events for a second after the fingers lift; those are ignored,
    // but a NEW swipe is recognised even while the inertia is still running.
    let lastT = 0, lastAbs = 0, acc = 0, locked = false, innerGesture = false, pending = 0, pendingAt = 0;
    addEventListener('wheel', (e) => {
      if (blocked(e)) return;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
      const abs = Math.abs(dy);
      const now = Date.now();
      const gap = now - lastT;
      lastT = now;
      // a new gesture: a pause, or a clear new push during the inertia tail
      const fresh = gap > 160 || (abs > 12 && abs > lastAbs * 1.6 && gap < 160 && lastAbs < 40);
      lastAbs = abs;
      if (fresh) { locked = false; acc = 0; innerGesture = false; }

      const inner = $('.scene__inner', visibleScenes()[current]);
      const down = dy > 0;
      // a tall scene scrolls inside first; reaching its end needs a new swipe to change scene
      if (busy) { e.preventDefault(); if (fresh) { pending = down ? 1 : -1; pendingAt = now; } return; }
      if (!locked && canScroll(inner, down)) { innerGesture = true; return; }
      e.preventDefault();
      if (locked || innerGesture || abs < 1) return;
      acc += dy;
      if (Math.abs(acc) >= 30) { locked = true; acc = 0; step(down ? 1 : -1); }
    }, { passive: false });
    // a swipe made while a transition was finishing is not lost
    setInterval(() => {
      if (!pending || busy) return;
      const d = pending; pending = 0;
      const inner = $('.scene__inner', visibleScenes()[current]);
      if (canScroll(inner, d > 0)) return;   // a long scene: let the person read it first
      if (Date.now() - pendingAt < 600) { locked = true; step(d); }   // only a swipe made at the very end of the transition
    }, 60);

    // touch swipe
    // a swipe changes scene only if the scene was already at its top/bottom
    // when the finger touched the screen (so reading a tall scene never jumps)
    let y0 = null, x0 = 0, couldDown = false, couldUp = false;
    addEventListener('touchstart', (e) => {
      if (blocked(e)) { y0 = null; return; }
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX;
      const inner = $('.scene__inner', visibleScenes()[current]);
      couldDown = canScroll(inner, true, 2);
      couldUp = canScroll(inner, false, 2);
    }, { passive: true });
    // stop the phone's own "rubber band" bounce: when the screen can't scroll
    // further in that direction, the finger movement only prepares the transition
    addEventListener('touchmove', (e) => {
      if (y0 === null) return;
      if (busy) { e.preventDefault(); return; }
      const dy = y0 - e.touches[0].clientY;
      const inner = $('.scene__inner', visibleScenes()[current]);
      const down = dy > 0;
      if (!canScroll(inner, down, 1) || (down && !couldDown) || (!down && !couldUp)) e.preventDefault();
    }, { passive: false });
    addEventListener('touchend', (e) => {
      if (y0 === null) return;
      const dy = y0 - e.changedTouches[0].clientY;
      const dx = x0 - e.changedTouches[0].clientX;
      y0 = null;
      if (Math.abs(dy) < 50 || Math.abs(dy) < Math.abs(dx) * 1.2 || busy) return;   // a clear vertical swipe only
      const down = dy > 0;
      if ((down && couldDown) || (!down && couldUp)) return;
      step(down ? 1 : -1);
    }, { passive: true });

    // keyboard
    addEventListener('keydown', (e) => {
      if (blocked(e) || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
      const inner = $('.scene__inner', visibleScenes()[current]);
      const map = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 };
      if (e.key === 'Home') { e.preventDefault(); goTo(0); return; }
      if (e.key === 'End') { e.preventDefault(); goTo(visibleScenes().length - 1); return; }
      const dir = map[e.key];
      if (!dir || canScroll(inner, dir > 0)) return;
      e.preventDefault();
      step(dir);
    });

    addEventListener('hashchange', () => {
      const i = visibleScenes().findIndex((s) => '#' + s.id === location.hash);
      if (i >= 0 && i !== current) goTo(i);
    });
  }

  const visibleScenes = () => scenes.filter((s) => !s.hidden);
  const blocked = (e) => !$('[data-player]').hidden || !$('[data-bio]').hidden || (e.target.closest && e.target.closest('.lang__list'));

  function canScroll(el, down, slack = 1) {
    if (!el || !el.classList.contains('is-long')) return false;   // only real long content scrolls inside
    return down ? el.scrollTop + el.clientHeight < el.scrollHeight - slack : el.scrollTop > slack;
  }

  function step(dir) {
    const n = visibleScenes().length;
    const next = current + dir;
    if (next < 0 || next >= n) return;
    goTo(next);
  }

  function goTo(next) {
    const list = visibleScenes();
    if (busy || next === current || !list[next]) return;
    busy = true;
    const down = next > current;
    const from = list[current], to = list[next];
    const build = $('.build');

    // new scene starts at its top (or bottom when going up)
    markLong();
    const inner = $('.scene__inner', to);
    inner.scrollTop = down ? 0 : inner.scrollHeight;
    hideReveals(to);

    from.classList.add('is-leaving', down ? 'leave-down' : 'leave-up');
    from.classList.remove('is-active');
    to.classList.add('is-active', down ? 'enter-down' : 'enter-up');
    build.classList.remove('go-down', 'go-up'); void build.offsetWidth;
    build.classList.add(down ? 'go-down' : 'go-up');

    current = next;
    updateChrome();
    history.replaceState(null, '', current === 0 ? location.pathname + location.search : '#' + to.id);
    setTimeout(() => revealScene(current), 520);

    setTimeout(() => {
      from.classList.remove('is-leaving', 'leave-down', 'leave-up');
      to.classList.remove('enter-down', 'enter-up');
      hideReveals(from);
      busy = false;
    }, DURATION);
  }

  function hideReveals(scene) {
    $$('.reveal', scene).forEach((el) => { el.style.transitionDelay = '0ms'; el.classList.remove('is-in'); });
  }

  // elements build in one after another
  // a scene scrolls inside only when its real content is taller than the screen
  // (measured without the slide-in movement, so it never scrolls "empty")
  function markLong() {
    const root = document.documentElement;
    root.classList.add('measuring');
    $$('.scene__inner').forEach((el) => el.classList.toggle('is-long', el.scrollHeight > el.clientHeight + 2));
    root.classList.remove('measuring');
  }
  function revealScene(i, instant) {
    markLong();
    if (!sceneMode) { observeReveals(); return; }
    const scene = visibleScenes()[i];
    if (!scene) return;
    $$('.reveal', scene).forEach((el, k) => {
      el.style.transitionDelay = instant ? '0ms' : Math.min(k, 10) * 110 + 'ms';
      el.classList.add('is-in');
    });
  }

  function buildDots() {
    const box = $('[data-dots]');
    if (!box) return;
    box.innerHTML = visibleScenes().map((s, i) =>
      `<button type="button" data-dot="${i}" aria-label="${esc(t(s.dataset.name) || s.id)}" aria-current="${i === current}"><span>${esc(t(s.dataset.name) || s.id)}</span><i></i></button>`
    ).join('');
    if (!box.dataset.bound) {
      box.dataset.bound = '1';
      box.addEventListener('click', (e) => { const b = e.target.closest('[data-dot]'); if (b) goTo(+b.dataset.dot); });
    }
  }

  function updateChrome() {
    const scene = visibleScenes()[current];
    $$('[data-dot]').forEach((b) => b.setAttribute('aria-current', +b.dataset.dot === current));
    $$('.nav a[href^="#"]').forEach((l) => l.classList.toggle('is-active', scene && l.getAttribute('href') === '#' + scene.id));
    $('[data-header]').classList.toggle('is-scrolled', current > 0);
  }

  // fallback when motion is reduced: normal scrolling with reveal
  // phones / reduced motion: normal scrolling; on phones things still appear one by one as you scroll
  let revealIO = null;
  function setupScrollReveal() {
    const header = $('[data-header]');
    const onScroll = () => header.classList.toggle('is-scrolled', scrollY > 30);
    onScroll(); addEventListener('scroll', onScroll, { passive: true });
    observeReveals();
  }
  function observeReveals() {
    if (reduceMotion || !('IntersectionObserver' in window)) { $$('.reveal').forEach((el) => el.classList.add('is-in')); return; }
    revealIO = revealIO || new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const sibs = $$('.reveal', en.target.parentElement);
      en.target.style.transitionDelay = Math.min(Math.max(sibs.indexOf(en.target), 0), 5) * 90 + 'ms';
      en.target.classList.add('is-in');
      revealIO.unobserve(en.target);
    }), { threshold: 0.12, rootMargin: '0px 0px -30px 0px' });
    $$('.reveal:not(.is-in)').forEach((el) => revealIO.observe(el));
  }

  /* =========================================================
     CHROME & EFFECTS
     ========================================================= */
  function setupChrome() {
    const burger = $('[data-burger]'); const menu = $('[data-menu]');
    burger.addEventListener('click', () => burger.setAttribute('aria-expanded', menu.classList.toggle('is-open')));
    $$('a', menu).forEach((a) => a.addEventListener('click', () => { menu.classList.remove('is-open'); burger.setAttribute('aria-expanded', 'false'); }));

    buildRing();
    // rebuild the bulb ring only when the width really changes (phones resize when the address bar moves)
    let lastW = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; buildRing(); } });
    if (!reduceMotion) startDust();
    if (!reduceMotion && !isPhone) startCursorGlow();
  }

  // marquee bulbs around the seal, lighting one after another
  function buildRing() {
    const ring = $('[data-ring]');
    if (!ring) return;
    const n = 48;
    const r = ring.offsetWidth / 2 - 4;
    ring.innerHTML = Array.from({ length: n }, (_, i) =>
      `<i style="transform: rotate(${(i / n) * 360}deg) translateY(${-r}px); animation-delay: ${(i / n) * 2.4}s"></i>`
    ).join('');
  }

  function startDust() {
    const c = $('#dust'); const ctx = c.getContext('2d');
    let w, h, dpr, parts;
    const resize = () => {
      dpr = 1;
      w = c.width = innerWidth * dpr; h = c.height = innerHeight * dpr;
      const count = Math.round(Math.min(isPhone ? 28 : 70, innerWidth / 18));
      parts = Array.from({ length: count }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: (Math.random() * 1.6 + .4) * dpr,
        vx: (Math.random() - .5) * .15 * dpr, vy: -(Math.random() * .35 + .08) * dpr, a: Math.random() * .6 + .2, p: Math.random() * 6.28
      }));
    };
    resize(); addEventListener('resize', resize);
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.p += .02;
        if (p.y < -10) { p.y = h + 10; p.x = Math.random() * w; }
        if (p.x < -10) p.x = w + 10; if (p.x > w + 10) p.x = -10;
        const a = p.a * (.6 + .4 * Math.sin(p.p));
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3.2, 0, 6.283);
        ctx.fillStyle = `rgba(240, 178, 50, ${a * .16})`; ctx.fill();   // soft glow (cheaper than shadowBlur)
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283);
        ctx.fillStyle = `rgba(243, 213, 126, ${a})`; ctx.fill();
      }
      requestAnimationFrame(draw);
    };
    draw();
  }

  function startCursorGlow() {
    if (!matchMedia('(pointer: fine)').matches) return;
    const g = $('.cursor-glow');
    let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y;
    addEventListener('pointermove', (e) => { tx = e.clientX; ty = e.clientY; document.body.classList.add('has-pointer'); }, { passive: true });
    const loop = () => { x += (tx - x) * .12; y += (ty - y) * .12; g.style.transform = `translate(${x}px, ${y}px)`; requestAnimationFrame(loop); };
    loop();
  }

  function setupTilt() {
    if (reduceMotion || !matchMedia('(pointer: fine)').matches) return;
    $$('[data-tilt]').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const b = card.getBoundingClientRect();
        const px = (e.clientX - b.left) / b.width - .5, py = (e.clientY - b.top) / b.height - .5;
        card.style.transform = `perspective(900px) rotateY(${px * 7}deg) rotateX(${-py * 7}deg) translateY(-4px)`;
      });
      card.addEventListener('pointerleave', () => { card.style.transform = ''; });
    });
  }
})();
