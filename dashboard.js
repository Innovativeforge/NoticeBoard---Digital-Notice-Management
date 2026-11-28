/* ==========================================================================
   dashboard.js — overview statistics and lightweight native SVG/CSS charts.
   Reads data exclusively through NB.notices; contains no persistence logic.
   ========================================================================== */
(function (global) {
  'use strict';

  var NB = global.NB || (global.NB = {});

  function esc(value) { return NB.ui.esc(value); }
  function icon(name, cls) { return NB.ui.icon(name, cls || 'icon'); }

  function statCard(label, value, foot, tone, iconName) {
    return '<article class="card stat-card" style="--tone:' + esc(tone) + '">' +
      '<div class="stat-top"><span class="stat-label">' + esc(label) + '</span>' +
      '<span class="stat-icon">' + icon(iconName, 'icon') + '</span></div>' +
      '<div class="stat-value">' + esc(value) + '</div>' +
      '<div class="stat-foot">' + esc(foot) + '</div></article>';
  }

  function bars(data, color, emptyText) {
    if (!data.length) return '<p class="muted text-sm">No data to display yet.</p>';
    var max = Math.max.apply(null, data.map(function (row) { return row.value; })) || 1;
    return '<div class="bars">' + data.slice(0, 8).map(function (row) {
      var width = Math.max(2, Math.round((row.value / max) * 100));
      var fill = typeof color === 'function' ? color(row.label) : color;
      return '<div class="bar-row">' +
        '<span class="bar-label" title="' + esc(row.label) + '">' + esc(row.label) + '</span>' +
        '<span class="bar-track"><span class="bar-fill" style="width:' + width + '%;--bar-color:' + esc(fill) + '"></span></span>' +
        '<span class="bar-value">' + esc(row.value) + '</span></div>';
    }).join('') + '</div>' + (data.length > 8 ? '<p class="muted text-sm" style="margin-top:10px">Top 8 of ' + data.length + ' shown.</p>' : '');
  }

  function donut(data, centerLabel) {
    var total = data.reduce(function (sum, row) { return sum + row.value; }, 0);
    var circumference = 2 * Math.PI * 54;
    var offset = 0;
    var segments = data.map(function (row) {
      var length = total ? (row.value / total) * circumference : 0;
      var segment = '<circle r="54" cx="80" cy="80" fill="none" stroke="' + esc(NB.ui.catColor(row.label)) +
        '" stroke-width="18" stroke-dasharray="' + length.toFixed(2) + ' ' + (circumference - length).toFixed(2) +
        '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 80 80)">' +
        '<title>' + esc(row.label + ': ' + row.value) + '</title></circle>';
      offset += length;
      return segment;
    }).join('');

    var legend = data.map(function (row) {
      return '<span class="legend-item"><span class="legend-swatch" style="background:' + esc(NB.ui.catColor(row.label)) +
        '"></span>' + esc(row.label) + ' <b class="mono">' + esc(row.value) + '</b></span>';
    }).join('');

    return '<div class="donut-wrap"><svg viewBox="0 0 160 160" role="img" aria-label="' + esc(centerLabel) + '">' +
      '<circle r="54" cx="80" cy="80" fill="none" stroke="var(--line)" stroke-width="18"></circle>' + segments +
      '<text x="80" y="78" text-anchor="middle" class="donut-center">' + esc(total) + '</text>' +
      '<text x="80" y="96" text-anchor="middle" class="donut-caption">' + esc(centerLabel) + '</text></svg>' +
      '<div class="chart-legend">' + (legend || '<span class="muted text-sm">No notices yet</span>') + '</div></div>';
  }

  function trendChart(data) {
    var width = 640, height = 220, left = 34, right = 14, top = 14, bottom = 34;
    var max = Math.max.apply(null, data.map(function (row) { return row.value; })) || 1;
    var usableW = width - left - right;
    var usableH = height - top - bottom;
    var points = data.map(function (row, index) {
      var x = left + (data.length === 1 ? usableW / 2 : (index / (data.length - 1)) * usableW);
      var y = top + usableH - (row.value / max) * usableH;
      return { x: x, y: y, row: row };
    });
    var line = points.map(function (point, index) {
      return (index ? 'L' : 'M') + point.x.toFixed(1) + ' ' + point.y.toFixed(1);
    }).join(' ');
    var area = line + ' L' + points[points.length - 1].x.toFixed(1) + ' ' + (top + usableH) +
      ' L' + points[0].x.toFixed(1) + ' ' + (top + usableH) + ' Z';
    var grid = [0, 1, 2, 3].map(function (step) {
      var y = top + (usableH / 3) * step;
      return '<line class="trend-grid" x1="' + left + '" y1="' + y.toFixed(1) + '" x2="' + (width - right) + '" y2="' + y.toFixed(1) + '"></line>' +
        '<text class="trend-label" x="4" y="' + (y + 3).toFixed(1) + '">' + Math.round(max - (max / 3) * step) + '</text>';
    }).join('');
    var labels = points.map(function (point) {
      return '<text class="trend-label" x="' + point.x.toFixed(1) + '" y="' + (height - 9) + '" text-anchor="middle">' +
        esc(point.row.label) + '</text>' +
        '<circle class="trend-point" cx="' + point.x.toFixed(1) + '" cy="' + point.y.toFixed(1) + '" r="4">' +
        '<title>' + esc(point.row.label + ': ' + point.row.value + ' notices') + '</title></circle>';
    }).join('');
    return '<div class="trend-wrap"><svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Publication trend for the last six months">' +
      grid + '<path class="trend-area" d="' + area + '"></path><path class="trend-line" d="' + line + '"></path>' + labels + '</svg></div>';
  }

  function activityRow(item) {
    var icons = { created: 'plus', updated: 'edit', published: 'check', archived: 'archive', restored: 'restore',
      deleted: 'trash', duplicated: 'copy', pinned: 'pin', unpinned: 'pin' };
    var name = icons[item.type] || 'info';
    var verb = item.type.replace(/-/g, ' ');
    return '<li><span class="activity-icon">' + icon(name, 'icon icon-sm') + '</span>' +
      '<span class="activity-body"><p><strong>' + esc(verb.charAt(0).toUpperCase() + verb.slice(1)) + '</strong> · ' +
      esc(item.title || 'Notice') + '</p><span class="activity-time">' + esc(NB.ui.fmtRelative(item.at)) + '</span></span></li>';
  }

  function eventRow(notice) {
    var day = notice.expiryDate.slice(8, 10);
    var month = new Date(notice.expiryDate + 'T12:00:00').toLocaleString(undefined, { month: 'short' });
    return '<li><span class="event-date"><b>' + esc(day) + '</b><span>' + esc(month) + '</span></span>' +
      '<span class="event-body"><button type="button" data-notice-id="' + esc(notice.id) + '" title="' + esc(notice.title) + '">' +
      esc(notice.title) + '</button><span class="event-meta">' + esc(notice.department) + ' · Ends ' +
      esc(NB.ui.fmtDate(notice.expiryDate)) + '</span></span></li>';
  }

  function renderDashboard(root) {
    var stats = NB.notices.stats();
    var counts = stats.counts;
    var active = counts.published + counts.scheduled;

    root.innerHTML =
      '<div class="section-head"><div><h2>At a glance</h2><p>Current state of your local notice board · ' +
      esc(new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })) +
      '</p></div></div>' +
      '<div class="stat-grid">' +
      statCard('Total notices', counts.total, 'All records on this device', '#2f6fb0', 'clipboard') +
      statCard('Published', counts.published, counts.scheduled + ' scheduled', '#1f7a5a', 'check') +
      statCard('Drafts', counts.draft, 'Awaiting publication', '#718096', 'edit') +
      statCard('Expired', counts.expired, 'Past expiry date', '#9a6512', 'clock') +
      statCard('Pinned', counts.pinned, 'Featured notices', '#8a6a1e', 'pin') +
      '</div>' +

      '<div class="grid-2">' +
      '<section class="card"><div class="card-head"><h2>Category distribution</h2><span class="head-actions sub">Excludes archived</span></div>' +
      '<div class="card-body">' + bars(stats.categories, function (label) { return NB.ui.catColor(label); }) + '</div></section>' +
      '<section class="card"><div class="card-head"><h2>Quick actions</h2></div><div class="card-body">' +
      '<div class="quick-grid">' +
      '<button class="quick-btn" type="button" data-action="new"><svg class="icon"><use href="#i-plus"></use></svg>New notice</button>' +
      '<button class="quick-btn" type="button" data-action="draft"><svg class="icon"><use href="#i-edit"></use></svg>Write a draft</button>' +
      '<button class="quick-btn" type="button" data-action="notices"><svg class="icon"><use href="#i-clipboard"></use></svg>Manage notices</button>' +
      '<button class="quick-btn" type="button" data-action="display"><svg class="icon"><use href="#i-monitor"></use></svg>Open display</button>' +
      '<button class="quick-btn" type="button" data-action="export"><svg class="icon"><use href="#i-download"></use></svg>Export backup</button>' +
      '<button class="quick-btn" type="button" data-action="settings"><svg class="icon"><use href="#i-settings"></use></svg>Settings</button>' +
      '</div><div class="divider"></div>' +
      '<div class="info-note"><svg class="icon icon-sm"><use href="#i-shield"></use></svg><span>Everything is stored locally in this browser. Export a JSON backup before clearing data or changing devices.</span></div>' +
      '</div></section></div>' +

      '<div class="grid-2">' +
      '<section class="card"><div class="card-head"><h2>Recent activity</h2><span class="head-actions sub">Latest 6 events</span></div>' +
      '<div class="card-body">' + (stats.activity.length
        ? '<ul class="activity-list">' + stats.activity.map(activityRow).join('') + '</ul>'
        : '<div class="empty"><span class="empty-icon">' + icon('clock', 'icon') + '</span><h3>No activity yet</h3><p>Create or publish a notice and it will appear here.</p></div>') +
      '</div></section>' +
      '<section class="card"><div class="card-head"><h2>Upcoming expiries</h2></div><div class="card-body">' +
      (stats.upcoming.length ? '<ul class="event-list">' + stats.upcoming.map(eventRow).join('') + '</ul>'
        : '<div class="empty"><span class="empty-icon">' + icon('calendar', 'icon') + '</span><h3>Nothing upcoming</h3><p>Published notices with expiry dates will be listed here.</p></div>') +
      '</div></section></div>' +

      '<section class="card"><div class="card-head"><h2>Publication overview</h2></div><div class="card-body">' +
      '<div class="meter" role="img" aria-label="' + esc(counts.published + ' active and ' + counts.expired + ' expired notices') + '">' +
      '<span style="width:' + (counts.published + counts.expired ? (counts.published / (counts.published + counts.expired)) * 100 : 0) + '%;background:var(--success)"></span>' +
      '<span style="width:' + (counts.published + counts.expired ? (counts.expired / (counts.published + counts.expired)) * 100 : 0) + '%;background:var(--warning)"></span>' +
      '</div><div class="chart-legend"><span class="legend-item"><span class="legend-swatch" style="background:var(--success)"></span>Active ' + counts.published + '</span>' +
      '<span class="legend-item"><span class="legend-swatch" style="background:var(--warning)"></span>Expired ' + counts.expired + '</span>' +
      '<span class="legend-item muted">' + active + ' published or scheduled in total</span></div></div></section>';

    root.querySelectorAll('[data-action]').forEach(function (button) {
      button.addEventListener('click', function () { NB.ui.handleQuickAction(button.getAttribute('data-action')); });
    });
    root.querySelectorAll('[data-notice-id]').forEach(function (button) {
      button.addEventListener('click', function () { NB.ui.openNotice(button.getAttribute('data-notice-id')); });
    });
  }

  function renderAnalytics(root) {
    var stats = NB.notices.stats();
    var counts = stats.counts;
    var statusData = [
      { label: 'Published', value: counts.published },
      { label: 'Scheduled', value: counts.scheduled },
      { label: 'Draft', value: counts.draft },
      { label: 'Expired', value: counts.expired },
      { label: 'Archived', value: counts.archived }
    ];

    root.innerHTML =
      '<div class="section-head"><div><h2>Local analytics</h2><p>Calculated from notices stored in this browser — no tracking, no network requests.</p></div></div>' +
      '<div class="stat-grid">' +
      statCard('Active notices', counts.published, 'Currently on display', '#1f7a5a', 'check') +
      statCard('Scheduled', counts.scheduled, 'Future publication date', '#2c6b9e', 'calendar') +
      statCard('Archived', counts.archived, 'Retained but hidden', '#718096', 'archive') +
      statCard('Categories', stats.categories.length, 'In use', '#2f6fb0', 'tag') +
      '</div>' +

      '<div class="grid-2-even">' +
      '<section class="card"><div class="card-head"><h2>Notices by category</h2></div><div class="card-body">' +
      bars(stats.categories, function (label) { return NB.ui.catColor(label); }) + '</div></section>' +
      '<section class="card"><div class="card-head"><h2>Notices by department</h2></div><div class="card-body">' +
      bars(stats.departments, '#4d7fb3') + '</div></section></div>' +

      '<div class="grid-2-even">' +
      '<section class="card"><div class="card-head"><h2>Publication trends</h2><span class="head-actions sub">Last six months</span></div>' +
      '<div class="card-body">' + trendChart(stats.trends) + '</div></section>' +
      '<section class="card"><div class="card-head"><h2>Priority distribution</h2></div><div class="card-body">' +
      donut(stats.priorities, 'Total notices') + '</div></section></div>' +

      '<div class="grid-2-even">' +
      '<section class="card"><div class="card-head"><h2>Active versus expired</h2></div><div class="card-body">' +
      donut([{ label: 'Active', value: counts.published }, { label: 'Expired', value: counts.expired }], 'Published') +
      '<p class="muted text-sm" style="margin-top:14px">Drafts, scheduled and archived notices are excluded from this comparison.</p>' +
      '</div></section>' +
      '<section class="card"><div class="card-head"><h2>Lifecycle breakdown</h2></div><div class="card-body">' +
      bars(statusData, function (label) {
        return ({ Published: '#1f7a5a', Scheduled: '#2c6b9e', Draft: '#718096', Expired: '#9a6512', Archived: '#94a3b8' })[label] || '#2f6fb0';
      }) + '</div></section></div>';
  }

  NB.dashboard = { renderDashboard: renderDashboard, renderAnalytics: renderAnalytics };
})(window);
