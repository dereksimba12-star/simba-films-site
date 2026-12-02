/* Theme switch (dark · white · yellow), remembered on this device */
(function () {
  var KEY = 'simba-theme';
  function apply(t) {
    if (t === 'light' || t === 'yellow') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === 'yellow' ? '#f2c230' : t === 'light' ? '#ffffff' : '#000000';
    document.querySelectorAll('[data-theme-set]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.themeSet === (t || 'dark'))); });
  }
  var saved = 'dark';
  try { saved = localStorage.getItem(KEY) || 'dark'; } catch (e) {}
  apply(saved);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-theme-set]');
    if (!b) return;
    try { localStorage.setItem(KEY, b.dataset.themeSet); } catch (err) {}
    apply(b.dataset.themeSet);
  });
  document.addEventListener('DOMContentLoaded', function () { apply(saved); });
})();
