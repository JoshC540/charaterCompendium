/* The new look ("Table Companion"): the old/new switch, and two small aids on the Play sheet.
   The switch is shown in both looks (footer and Settings) so the old look is always one tap away.
   Everything else only runs while <html data-ui="new"> is set; its extra elements are hidden by
   ui2.css in the old look, so switching back and forth needs no reload. */
(function () {
  'use strict';
  var KEY = 'hb-ui', FOLDS = 'hb-ui-folds', root = document.documentElement;
  function isNew() { return root.dataset.ui === 'new'; }
  function setLook(v) {
    root.dataset.ui = v;
    try { localStorage.setItem(KEY, v); } catch (e) {}
    sync();
    var h = document.querySelector('.top');
    if (h) root.style.setProperty('--head-h', h.offsetHeight + 'px');   // the header changes height between looks
  }
  window.HandbookLook = { get: function () { return root.dataset.ui || 'old'; }, set: setLook };

  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  /* ---- the switch ---- */
  function switchEl(id) {
    var wrap = h('span', { class: 'ui2-switch', role: 'group', 'aria-label': 'Look of the site', 'data-ui2': id });
    [['new', 'New look'], ['old', 'Old look']].forEach(function (o) {
      wrap.appendChild(h('button', { type: 'button', 'data-v': o[0], 'aria-pressed': String((root.dataset.ui || 'old') === o[0]), text: o[1],
        onclick: function () { setLook(o[0]); } }));
    });
    return wrap;
  }
  function sync() {
    document.querySelectorAll('.ui2-switch button').forEach(function (b) {
      b.setAttribute('aria-pressed', String((root.dataset.ui || 'old') === b.getAttribute('data-v')));
    });
  }
  function addSwitches() {
    var foot = document.querySelector('#foot .foot-inner');
    if (foot && !foot.querySelector('.ui2-switch')) foot.appendChild(switchEl('foot'));
    var page = document.querySelector('.set-page');
    if (page && !page.querySelector('.ui2-switch')) {
      var row = h('fieldset', { class: 'set-row ui2-setrow' }, [
        h('legend', { text: 'Look' }),
        h('span', { class: 'help', text: 'The new look (Table Companion) is clean and app-like. The old look is the illuminated tome. Kept on this device.' }),
        switchEl('settings')]);
      var group = page.querySelector('.set-group');
      if (group) group.insertBefore(row, group.firstChild); else page.appendChild(row);
    }
  }

  /* ---- Play: quick amounts for damage and healing ---- */
  function addQuick() {
    document.querySelectorAll('.pl-dmg').forEach(function (box) {
      if (box.querySelector('.ui2-quick')) return;
      var amt = box.querySelector('.pl-amt');
      if (!amt || amt.disabled) return;
      var add = function (n) {
        return h('button', { type: 'button', text: '+' + n, 'aria-label': 'Add ' + n + ' to the amount',
          onclick: function () { amt.value = String((parseInt(amt.value, 10) || 0) + n); amt.dispatchEvent(new Event('input', { bubbles: true })); } });
      };
      box.appendChild(h('div', { class: 'ui2-quick', role: 'group', 'aria-label': 'Quick amounts' }, [add(1), add(2), add(5), add(10),
        h('button', { type: 'button', class: 'ui2-clear', text: 'Clear', onclick: function () { amt.value = ''; amt.focus(); } })]));
    });
  }

  /* ---- Play: fold a section away, remembered on this device ---- */
  var folds = {};
  try { folds = JSON.parse(localStorage.getItem(FOLDS) || '{}') || {}; } catch (e) { folds = {}; }
  function titleOf(h2) { return (h2.firstChild && h2.firstChild.nodeType === 3 ? h2.firstChild.textContent : h2.textContent).trim(); }
  function addFolds() {
    document.querySelectorAll('.cc-play .pl-sec > h2, .cc-play .qr > .pl-h, .cc-play .dc > .pl-h').forEach(function (h2) {
      var sec = h2.parentNode, name = titleOf(h2);
      var btn = h2.querySelector(':scope > .ui2-fold');
      if (!btn) {
        btn = h('button', { type: 'button', class: 'ui2-fold', title: 'Show or hide ' + name,
          onclick: function () {
            var shut = !sec.classList.contains('ui2-folded');
            if (shut) folds[name] = 1; else delete folds[name];
            try { localStorage.setItem(FOLDS, JSON.stringify(folds)); } catch (e) {}
            paint(sec, btn, name);
          } });
        h2.appendChild(btn);
        if (h2.classList.contains('pl-h')) h2.style.display = 'flex';
      }
      paint(sec, btn, name);
    });
  }
  function paint(sec, btn, name) {
    var shut = !!folds[name] && isNew();
    sec.classList.toggle('ui2-folded', shut);
    btn.setAttribute('aria-expanded', String(!shut));
    btn.setAttribute('aria-label', (shut ? 'Show ' : 'Hide ') + name);
  }

  /* ---- watch the page: the app rebuilds its views on every render ---- */
  var queued = false;
  function run() {
    queued = false;
    addSwitches();
    if (isNew()) { addQuick(); addFolds(); }
    else document.querySelectorAll('.ui2-folded').forEach(function (s) { s.classList.remove('ui2-folded'); });
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(run); } }
  function start() {
    run();
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var t = list[i].target;
        if (t.closest && t.closest('.ui2-switch, .ui2-quick')) continue;
        queue(); return;
      }
    }).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(function () { sync(); queue(); }).observe(root, { attributes: true, attributeFilter: ['data-ui'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
