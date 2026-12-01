/* =========================================================
   SIMBA FILMS — site script
   Loads content/site.json, builds the page, handles the
   4 languages (EN · LN · SW · FR) and the futurist effects.
   ========================================================= */
(() => {
  'use strict';

  const CONTENT_URL = 'content/site.json';
  const LANG_KEY = 'simba-lang';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let site = null;
  let lang = 'en';

  /* ---------- flags (inline SVG, no external files) ---------- */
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
    email: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 6l8.5 7 8.5-7" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'
  };
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pick = (v) => (v && typeof v === 'object' ? (v[lang] || v[site.defaultLang] || v.en || '') : (v || ''));
  const t = (key) => {
    const d = site.i18n || {};
    return (d[lang] && d[lang][key]) || (d[site.defaultLang] && d[site.defaultLang][key]) || null;
  };

  /* ---------- start ---------- */
  document.documentElement.classList.remove('no-js');
  init();

  async function init() {
    try {
      const res = await fetch(CONTENT_URL, { cache: 'no-store' });
      site = await res.json();
    } catch (e) {
      console.error('[Simba] content could not load', e);
      ready();
      return;
    }
    lang = chooseLang();
    buildLangMenu();
    buildHero();
    buildPortraits();
    buildSocials();
    buildReels();
    applyLang();
    setupEffects();
    ready();
  }

  function ready() {
    $$('[data-year]').forEach((el) => (el.textContent = new Date().getFullYear()));
    requestAnimationFrame(() => document.body.classList.add('is-ready'));
    setupReveal();
  }

  /* ---------- languages ---------- */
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
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = box.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open);
    });
    document.addEventListener('click', () => { box.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { box.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); } });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-set-lang]');
      if (!b) return;
      lang = b.dataset.setLang;
      try { localStorage.setItem(LANG_KEY, lang); } catch (err) { /* storage blocked */ }
      applyLang();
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
    buildStats();
    buildProjects();
    buildNews();
    setupReveal();
  }

  /* ---------- hero: video or slideshow ---------- */
  function buildHero() {
    const box = $('[data-hero-media]');
    const h = site.hero || {};
    if (h.video) {
      box.innerHTML = `<video autoplay muted loop playsinline preload="auto" poster="${esc(h.poster || '')}"><source src="${esc(h.video)}" type="video/mp4"></video>`;
      return;
    }
    const slides = h.slides || [];
    box.innerHTML = slides.map((s, i) => `<img class="hero__slide${i === 0 ? ' is-on' : ''}" src="${esc(s)}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>`).join('');
    rotate($$('.hero__slide', box), h.interval || 5000);
  }

  function buildPortraits() {
    const box = $('[data-portraits]');
    const p = (site.about && site.about.portraits) || [];
    box.innerHTML = p.map((s, i) => `<img src="${esc(s)}" alt="${i === 0 ? 'Derek Simba' : ''}" loading="lazy" class="${i === 0 ? 'is-on' : ''}">`).join('');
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

  /* ---------- content blocks ---------- */
  function buildStats() {
    $('[data-stats]').innerHTML = (site.stats || []).map((s) =>
      `<div class="stat reveal"><span class="stat__num">${esc(s.value)}</span><span class="stat__label">${esc(pick(s.label))}</span></div>`
    ).join('');
  }

  function buildProjects() {
    const watch = t('work.watch') || 'Watch';
    const dev = t('work.dev') || 'In development';
    $('[data-projects]').innerHTML = (site.projects || []).map((p) => {
      const media = p.image
        ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy">`
        : `<div class="card__dev"><span>${esc(dev)}</span></div>`;
      const play = p.watchUrl ? `<span class="card__play">${PLAY}</span>` : '';
      const link = p.watchUrl ? `<a class="card__link" href="${esc(p.watchUrl)}" target="_blank" rel="noopener" aria-label="${esc(watch)}: ${esc(p.title)}"></a>` : '';
      const tags = (p.tags || []).map((tg) => `<li>${esc(pick(tg))}</li>`).join('');
      return `<article class="card reveal" data-tilt>
        <div class="card__media">${media}${play}</div>
        <div class="card__body">
          <h3 class="card__title">${esc(pick(p.title))}</h3>
          <p>${esc(pick(p.summary))}</p>
          <ul class="tags">${tags}</ul>
        </div>${link}
      </article>`;
    }).join('');
    setupTilt();
  }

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

  function buildReels() {
    const reels = site.reels || [];
    const tabs = $('[data-reel-tabs]');
    const screen = $('[data-reel-screen]');
    if (!reels.length) { $('#reel').hidden = true; return; }
    tabs.innerHTML = reels.length > 1 ? reels.map((r, i) =>
      `<button class="reel__tab" type="button" role="tab" aria-selected="${i === 0}" data-reel="${i}">${esc(r.title)}</button>`).join('') : '';
    const show = (i) => {
      const r = reels[i];
      screen.innerHTML = `<button class="reel__poster" type="button" aria-label="Play ${esc(r.title)}">
        <img src="https://i.ytimg.com/vi/${encodeURIComponent(r.youtubeId)}/hqdefault.jpg" alt="" loading="lazy"><span>${PLAY}</span></button>`;
      $('.reel__poster', screen).addEventListener('click', () => {
        screen.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(r.youtubeId)}?autoplay=1&rel=0&modestbranding=1" title="${esc(r.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
      });
      $$('.reel__tab', tabs).forEach((b) => b.setAttribute('aria-selected', b.dataset.reel === String(i)));
    };
    tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-reel]'); if (b) show(+b.dataset.reel); });
    show(0);
  }

  /* ---------- reveal on scroll ---------- */
  let revealObs = null;
  function setupReveal() {
    if (!('IntersectionObserver' in window) || reduceMotion) { $$('.reveal').forEach((el) => el.classList.add('is-in')); return; }
    revealObs = revealObs || new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const siblings = $$('.reveal', en.target.parentElement);
        en.target.style.transitionDelay = Math.min(siblings.indexOf(en.target), 5) * 90 + 'ms';
        en.target.classList.add('is-in');
        revealObs.unobserve(en.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    $$('.reveal:not(.is-in)').forEach((el) => revealObs.observe(el));
  }

  /* ---------- effects ---------- */
  function setupEffects() {
    // header + burger + active link
    const header = $('[data-header]');
    const onScroll = () => header.classList.toggle('is-scrolled', scrollY > 30);
    onScroll(); addEventListener('scroll', onScroll, { passive: true });

    const burger = $('[data-burger]'); const menu = $('[data-menu]');
    burger.addEventListener('click', () => {
      const open = menu.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', open);
    });
    $$('a', menu).forEach((a) => a.addEventListener('click', () => { menu.classList.remove('is-open'); burger.setAttribute('aria-expanded', 'false'); }));

    if ('IntersectionObserver' in window) {
      const links = $$('.nav a[href^="#"]');
      const spy = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) links.forEach((l) => l.classList.toggle('is-active', l.getAttribute('href') === '#' + en.target.id));
        });
      }, { rootMargin: '-45% 0px -50% 0px' });
      $$('main section[id]').forEach((s) => spy.observe(s));
    }

    buildRing();
    addEventListener('resize', buildRing);
    startTimecode();
    if (!reduceMotion) { startDust(); startCursorGlow(); }
  }

  // marquee bulbs around the seal, lighting one after another
  function buildRing() {
    const ring = $('[data-ring]');
    if (!ring) return;
    const n = 48;
    const r = ring.offsetWidth / 2 - 4;
    ring.innerHTML = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 360;
      return `<i style="transform: rotate(${a}deg) translateY(${-r}px); animation-delay: ${(i / n) * 2.4}s"></i>`;
    }).join('');
  }

  // camera timecode HH:MM:SS:FF at 24 fps
  function startTimecode() {
    const el = $('[data-timecode]');
    if (!el) return;
    const t0 = performance.now();
    const pad = (v) => String(v).padStart(2, '0');
    const tick = () => {
      const f = Math.floor((performance.now() - t0) / (1000 / 24));
      const s = Math.floor(f / 24);
      el.textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f % 24)}`;
      requestAnimationFrame(tick);
    };
    tick();
  }

  // floating gold dust
  function startDust() {
    const c = $('#dust'); const ctx = c.getContext('2d');
    let w, h, dpr, parts;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = c.width = innerWidth * dpr; h = c.height = innerHeight * dpr;
      const count = Math.round(Math.min(70, innerWidth / 18));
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
        const alpha = p.a * (.6 + .4 * Math.sin(p.p));
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283);
        ctx.fillStyle = `rgba(243, 213, 126, ${alpha})`;
        ctx.shadowColor = 'rgba(240, 178, 50, .9)'; ctx.shadowBlur = 8 * dpr;
        ctx.fill();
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
