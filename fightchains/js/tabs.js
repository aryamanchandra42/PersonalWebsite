(function (root) {
  'use strict';

  var TABS = ['home', 'scout', 'fight', 'model'];
  var current = null;

  function show(id, opts) {
    opts = opts || {};
    var raw = id;
    if (id === 'record') id = 'model';
    if (TABS.indexOf(id) < 0) id = 'home';
    if (id !== current) {
      document.querySelectorAll('[data-view]').forEach(function (v) {
        var on = v.dataset.view === id;
        v.hidden = !on;
        v.classList.toggle('is-active', on);
      });
      document.querySelectorAll('.tabs [data-tab]').forEach(function (a) {
        var on = a.dataset.tab === id;
        a.classList.toggle('is-on', on);
        a.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      document.body.dataset.tab = id;
      current = id;
      root.dispatchEvent(new CustomEvent('tabchange', { detail: { tab: id } }));
    }
    if ((!opts.silent || raw === 'record') && location.hash !== '#' + id) {
      history.replaceState(null, '', location.pathname + location.search + '#' + id);
    }
    if (!opts.keepScroll) root.scrollTo(0, 0);
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-tab]');
    if (!a) return;
    e.preventDefault();
    show(a.dataset.tab);
  });

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    var n = +e.key;
    if (n >= 1 && n <= TABS.length) show(TABS[n - 1]);
  });

  root.addEventListener('hashchange', function () { show(location.hash.slice(1), { silent: true }); });

  root.FightTabs = { show: show, current: function () { return current; } };
  show(location.hash.slice(1), { silent: true, keepScroll: true });
})(this);
