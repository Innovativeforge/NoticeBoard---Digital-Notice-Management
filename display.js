/* ==========================================================================
   display.js — public-facing kiosk view.
   Deliberately exposes no editing, management or navigation controls.
   ========================================================================== */
(function (global) {
  'use strict';

  var NB = global.NB || (global.NB = {});
  var root = null;
  var active = false;
  var items = [];
  var featured = null;
  var cards = [];
  var activeIndex = 0;
  var elapsed = 0;
  var paused = false;
  var clockTimer = null;
  var rotationTimer = null;
  var unsubscribe = null;

  function esc(value) { return NB.ui.esc(value); }
  function icon(name, cls) { return NB.ui.icon(name, cls || 'icon'); }

  function formatClock(date) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function formatDate(date) {
    return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function categoryColor(category) { return NB.ui.catColor(category); }

  function noticeCard(notice, index) {
    return '<article class="display-card" data-index="' + index + '" style="--cat-color:' + esc(categoryColor(notice.category)) + '">' +
      '<div class="display-card-top"><span class="cat-dot"></span><span class="display-cat">' + esc(notice.category) + '</span>' +
      (notice.pinned ? '<span class="display-pin" title="Pinned">' + icon('pin', 'icon icon-sm') + '</span>' : '') +
      '</div><h3>' + esc(notice.title) + '</h3><p>' + esc(notice.description) + '</p>' +
      '<div class="display-card-foot"><span>' + esc(notice.department) + '</span><span>·</span>' +
      '<span>' + esc(NB.ui.fmtDate(notice.publishDate)) + '</span>' +
      (notice.expiryDate ? '<span>· Until ' + esc(NB.ui.fmtDate(notice.expiryDate)) + '</span>' : '') +
      '</div><span class="rotation-bar"></span></article>';
  }

  function render() {
    if (!root || !active) return;
    var prefs = NB.notices.prefs();
    items = NB.notices.visible();
    featured = items.find(function (notice) { return notice.pinned; }) || items[0] || null;
    cards = featured ? items.filter(function (notice) { return notice.id !== featured.id; }) : [];
    if (activeIndex >= cards.length) activeIndex = 0;
    elapsed = 0;

    var featuredHTML = featured
      ? '<section class="display-featured" style="--cat-color:' + esc(categoryColor(featured.category)) + '">' +
        '<span class="featured-label">' + icon(featured.pinned ? 'pin' : 'star', 'icon') +
        (featured.pinned ? 'Featured announcement' : 'Latest announcement') + '</span>' +
        '<h2>' + esc(featured.title) + '</h2><p>' + esc(featured.description) + '</p>' +
        '<div class="featured-foot"><span class="badge badge-published"><span class="dot"></span>Published</span>' +
        '<span class="badge"><span class="cat-dot"></span>' + esc(featured.category) + '</span>' +
        '<span class="badge">' + esc(featured.department) + '</span>' +
        (featured.expiryDate ? '<span class="badge badge-scheduled">Until ' + esc(NB.ui.fmtDate(featured.expiryDate)) + '</span>' : '') +
        '</div></section>'
      : '';

    var gridHTML = cards.length
      ? '<div class="display-section-title">Current notices</div><div class="display-grid">' +
        cards.map(noticeCard).join('') + '</div>'
      : '';

    var emptyHTML = !featured
      ? '<div class="display-empty">' + icon('clipboard', 'icon') + '<h2>The board is ready</h2>' +
        '<p>No notices are currently published. Published notices inside their active date range will appear here automatically.</p></div>'
      : '';

    var tickerText = items.slice(0, 8).map(function (notice) { return notice.title; }).join('     •     ');

    root.innerHTML =
      '<div class="display-screen">' +
      '<header class="display-header">' +
      '<div class="display-brand"><span class="brand-mark" aria-hidden="true">NB</span><div>' +
      '<h1>' + esc(NB.notices.prefs().orgName || 'Notice Board') + '</h1>' +
      '<p>' + esc(NB.notices.prefs().tagline || 'Official Notice Board') + '</p></div></div>' +
      (prefs.showClock ? '<div class="display-clock"><span class="time" id="display-time">' + esc(formatClock(new Date())) +
        '</span><span class="date" id="display-date">' + esc(formatDate(new Date())) + '</span></div>' : '') +
      '<div class="display-controls">' +
      '<button class="icon-btn" id="display-rotate" type="button" aria-label="' + (paused ? 'Resume rotation' : 'Pause rotation') +
      '" title="' + (paused ? 'Resume rotation' : 'Pause rotation') + '">' + icon(paused ? 'play' : 'pause', 'icon') + '</button>' +
      '<button class="icon-btn" id="display-fullscreen" type="button" aria-label="Toggle full screen" title="Toggle full screen">' +
      icon('fullscreen', 'icon') + '</button></div></header>' +
      featuredHTML + gridHTML + emptyHTML +
      (tickerText ? '<div class="display-ticker"><div class="ticker-inner"><span class="ticker-label">' + icon('info', 'icon icon-sm') +
        'Live board</span><span class="ticker-text">' + esc(tickerText) + '</span></div></div>' : '') +
      '</div>';

    root.querySelector('#display-rotate').addEventListener('click', function () {
      paused = !paused;
      render();
    });
    root.querySelector('#display-fullscreen').addEventListener('click', toggleFullscreen);
    updateActive();
  }

  function updateActive() {
    if (!root || !cards.length) return;
    root.querySelectorAll('.display-card').forEach(function (card, index) {
      card.classList.toggle('is-active', index === activeIndex);
    });
    updateProgress();
  }

  function updateProgress() {
    if (!root || !cards.length) return;
    var bar = root.querySelector('.display-card[data-index="' + activeIndex + '"] .rotation-bar');
    if (bar) bar.style.width = Math.min(100, (elapsed / (NB.notices.prefs().rotationSeconds * 1000)) * 100) + '%';
  }

  function tick() {
    if (!active) return;
    var now = new Date();
    var time = root && root.querySelector('#display-time');
    var date = root && root.querySelector('#display-date');
    if (time) time.textContent = formatClock(now);
    if (date) date.textContent = formatDate(now);
  }

  function rotate() {
    if (!active || paused || cards.length < 2) return;
    elapsed += 200;
    if (elapsed >= NB.notices.prefs().rotationSeconds * 1000) {
      elapsed = 0;
      activeIndex = (activeIndex + 1) % cards.length;
      updateActive();
    } else {
      updateProgress();
    }
  }

  function toggleFullscreen() {
    var element = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      var exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) {
        try { exit.call(document); } catch (error) { /* browser refused */ }
      }
    } else {
      var request = element.requestFullscreen || element.webkitRequestFullscreen;
      if (request) {
        try {
          var result = request.call(element);
          if (result && typeof result.catch === 'function') result.catch(function () { /* permission denied */ });
        } catch (error) { /* not supported */ }
      } else {
        NB.ui.toast('Full screen is not supported in this browser.', 'info', 'Full screen');
      }
    }
  }

  function start() {
    if (!root) return;
    active = true;
    render();
    tick();
    clearInterval(clockTimer);
    clearInterval(rotationTimer);
    clockTimer = setInterval(tick, 1000);
    rotationTimer = setInterval(rotate, 200);
  }

  function stop() {
    active = false;
    clearInterval(clockTimer);
    clearInterval(rotationTimer);
    clockTimer = null;
    rotationTimer = null;
    if (root) root.innerHTML = '';
  }

  function init(element) {
    root = element;
    unsubscribe = NB.notices.subscribe(function () { if (active) render(); });
    return api;
  }

  var api = { init: init, start: start, stop: stop, render: render };
  NB.display = api;
})(window);
