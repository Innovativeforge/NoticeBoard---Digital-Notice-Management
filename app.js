/* ==========================================================================
   app.js — application shell, UI primitives, routing, editor, list and dialogs.
   Loaded last: exposes NB.ui before any module renders its first view.
   ========================================================================== */
(function (global) {
  'use strict';

  var NB = global.NB || (global.NB = {});
  var doc = global.document;

  var ROUTES = {
    dashboard: { title: 'Dashboard', eyebrow: 'Overview' },
    notices: { title: 'Notices', eyebrow: 'Content management' },
    analytics: { title: 'Analytics', eyebrow: 'Local insights' },
    display: { title: 'Public display', eyebrow: 'Presentation' },
    settings: { title: 'Settings', eyebrow: 'Preferences & data' }
  };

  var state = {
    route: 'dashboard',
    filters: {
      query: '', category: 'all', department: 'all', priority: 'all',
      status: 'all', dateFrom: '', dateTo: '', sort: 'newest'
    }
  };

  var modalState = null;
  var sidebarOpen = false;
  var systemTheme = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;
  var dom = {};

  /* ---- UI primitives ---------------------------------------------------- */

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function icon(name, cls) {
    var safe = /^[a-z-]+$/.test(name) ? name : 'info';
    return '<svg class="' + esc(cls || 'icon') + '" aria-hidden="true"><use href="#i-' + safe + '"></use></svg>';
  }

  function fmtDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '';
    var date = new Date(value + 'T12:00:00');
    if (isNaN(date.getTime())) return '';
    return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function fmtRelative(value) {
    var time = Date.parse(value);
    if (isNaN(time)) return '';
    var seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
    if (seconds < 60) return 'just now';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' minute' + (Math.floor(seconds / 60) === 1 ? '' : 's') + ' ago';
    if (seconds < 86400) return Math.floor(seconds / 3600) + ' hour' + (Math.floor(seconds / 3600) === 1 ? '' : 's') + ' ago';
    if (seconds < 172800) return 'yesterday';
    if (seconds < 604800) return Math.floor(seconds / 86400) + ' days ago';
    return fmtDate(new Date(time).toISOString().slice(0, 10));
  }

  function bytes(value) {
    var size = Number(value) || 0;
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
    return (size / (1024 * 1024)).toFixed(1) + ' MB';
  }

  var CATEGORY_COLORS = {
    General: '#6f8fb0', Announcement: '#3f7fb8', Event: '#9c73b5', Academic: '#3f8d7c',
    Finance: '#b07e3f', HR: '#6d7fb0', Facilities: '#4f8a9c', Safety: '#b45c5c',
    Policy: '#7d8ba8', Technology: '#4d7fa8',
    Low: '#8aa0b8', Normal: '#3c78af', High: '#b4792e', Urgent: '#b42332',
    Published: '#1f7a5a', Scheduled: '#2c6b9e', Draft: '#718096', Expired: '#9a6512',
    Archived: '#94a3b8', Active: '#1f7a5a'
  };

  function catColor(label) {
    if (CATEGORY_COLORS[label]) return CATEGORY_COLORS[label];
    var palette = ['#3f7fb8', '#3f8d7c', '#9c73b5', '#b07e3f', '#4f8a9c', '#7d8ba8'];
    var sum = 0;
    String(label).split('').forEach(function (character) { sum += character.charCodeAt(0); });
    return palette[sum % palette.length];
  }

  function toast(message, type, title) {
    var root = doc.getElementById('toast-root');
    if (!root) return;
    var kinds = { success: 'check', error: 'alert', info: 'info' };
    var kind = kinds[type] ? type : 'info';
    var item = doc.createElement('div');
    item.className = 'toast is-' + kind;
    item.innerHTML = icon(kinds[kind], 'icon') +
      '<div class="toast-body"><strong>' + esc(title || (kind === 'error' ? 'Notice' : 'Done')) + '</strong>' +
      '<span>' + esc(message) + '</span></div>' +
      '<button class="toast-close" type="button" aria-label="Dismiss notification">' + icon('x', 'icon icon-sm') + '</button>';
    root.appendChild(item);
    while (root.children.length > 4) root.removeChild(root.firstChild);
    var timer = global.setTimeout(function () { if (item.parentNode) item.parentNode.removeChild(item); }, 5000);
    item.querySelector('.toast-close').addEventListener('click', function () {
      global.clearTimeout(timer);
      if (item.parentNode) item.parentNode.removeChild(item);
    });
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var link = doc.createElement('a');
    link.href = url;
    link.download = filename;
    doc.body.appendChild(link);
    link.click();
    doc.body.removeChild(link);
    global.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function openModal(options) {
    var root = doc.getElementById('modal-root');
    root.innerHTML = '<div class="modal-backdrop" data-backdrop>' +
      '<div class="modal ' + esc(options.size || '') + '" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      options.content + '</div></div>';
    var backdrop = root.querySelector('[data-backdrop]');
    modalState = {
      previousFocus: doc.activeElement,
      objectUrls: [],
      onClose: options.onClose || null
    };
    backdrop.addEventListener('mousedown', function (event) {
      if (event.target === backdrop) closeModal();
    });
    doc.addEventListener('keydown', modalKeydown);
    var focusTarget = root.querySelector('[data-autofocus]') || root.querySelector('button, input, select, textarea, [href]');
    if (focusTarget) focusTarget.focus();
    return root.querySelector('.modal');
  }

  function closeModal() {
    if (!modalState) return;
    var previous = modalState.previousFocus;
    var onClose = modalState.onClose;
    modalState.objectUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    modalState = null;
    doc.removeEventListener('keydown', modalKeydown);
    doc.getElementById('modal-root').innerHTML = '';
    if (typeof onClose === 'function') onClose();
    if (previous && typeof previous.focus === 'function' && doc.contains(previous)) previous.focus();
  }

  function modalKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== 'Tab') return;
    var modal = doc.querySelector('#modal-root .modal');
    if (!modal) return;
    var focusable = Array.prototype.filter.call(
      modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
      function (element) { return element.offsetParent !== null; }
    );
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && doc.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && doc.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function confirmDialog(options) {
    return new Promise(function (resolve) {
      var settled = false;
      var danger = options.danger !== false;
      var content =
        '<div class="modal-head"><div><h2 id="modal-title">' + esc(options.title || 'Please confirm') + '</h2></div>' +
        '<button class="icon-btn" type="button" data-close aria-label="Close dialog">' + icon('x', 'icon') + '</button></div>' +
        '<div class="modal-body"><div class="confirm-icon">' + icon(danger ? 'alert' : 'info', 'icon icon-lg') + '</div>' +
        '<p class="confirm-copy">' + esc(options.message || '') + '</p></div>' +
        '<div class="modal-foot"><span class="spacer"></span>' +
        '<button class="btn" type="button" data-close>Cancel</button>' +
        '<button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" type="button" data-confirm data-autofocus>' +
        esc(options.confirmLabel || 'Continue') + '</button></div>';
      var modal = openModal({
        size: 'modal-small',
        content: content,
        onClose: function () { if (!settled) { settled = true; resolve(false); } }
      });
      modal.querySelector('[data-confirm]').addEventListener('click', function () {
        if (!settled) { settled = true; resolve(true); }
        closeModal();
      });
      Array.prototype.forEach.call(modal.querySelectorAll('[data-close]'), function (button) {
        button.addEventListener('click', closeModal);
      });
    });
  }

  function applyTheme() {
    var prefs = NB.notices.prefs();
    var theme = prefs.theme;
    if (theme === 'system') theme = systemTheme && systemTheme.matches ? 'dark' : 'light';
    doc.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
    var toggle = doc.getElementById('theme-toggle');
    if (toggle) {
      var use = toggle.querySelector('use');
      if (use) use.setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
      toggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    }
  }

  /* ---- Shared notice presentation -------------------------------------- */

  function statusBadge(notice) {
    var status = NB.notices.deriveStatus(notice);
    return '<span class="badge badge-' + esc(status.toLowerCase()) + '"><span class="dot"></span>' + esc(status) + '</span>';
  }

  function priorityBadge(notice) {
    return '<span class="badge badge-' + esc(notice.priority.toLowerCase()) + '">' + esc(notice.priority) + '</span>';
  }

  /* ---- Notice list ------------------------------------------------------ */

  function selectOptions(values, selected, allLabel) {
    var html = '<option value="all"' + (selected === 'all' ? ' selected' : '') + '>' + esc(allLabel || 'All') + '</option>';
    values.forEach(function (value) {
      html += '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(value) + '</option>';
    });
    return html;
  }

  function renderNoticesView() {
    var root = dom.viewNotices;
    var filters = state.filters;
    root.innerHTML =
      '<div class="section-head"><div><h2>Notice library</h2><p>Create, review, schedule and archive notices. Filters combine with each other.</p></div>' +
      '<div class="head-actions"><button class="btn btn-primary" type="button" id="list-new">' + icon('plus') + 'New notice</button></div></div>' +
      '<section class="card filter-card" aria-label="Search and filters">' +
      '<div class="filter-top"><div class="search-wrap">' + icon('search') +
      '<input class="input" id="f-query" type="search" placeholder="Search titles, descriptions, authors…" value="' + esc(filters.query) + '" aria-label="Search notices"></div>' +
      '<span class="result-count" id="result-count"></span></div>' +
      '<div class="filter-grid">' +
      '<select class="select" id="f-status" aria-label="Filter by status">' + selectOptions(['Published', 'Draft', 'Scheduled', 'Expired', 'Archived', 'Pinned'], filters.status, 'All statuses') + '</select>' +
      '<select class="select" id="f-category" aria-label="Filter by category">' + selectOptions(NB.notices.CATEGORIES, filters.category, 'All categories') + '</select>' +
      '<select class="select" id="f-department" aria-label="Filter by department">' + selectOptions(NB.notices.DEPARTMENTS, filters.department, 'All departments') + '</select>' +
      '<select class="select" id="f-priority" aria-label="Filter by priority">' + selectOptions(NB.notices.PRIORITIES, filters.priority, 'All priorities') + '</select>' +
      '<input class="input" id="f-date-from" type="date" aria-label="Published from" title="Published from" value="' + esc(filters.dateFrom) + '">' +
      '<input class="input" id="f-date-to" type="date" aria-label="Published to" title="Published to" value="' + esc(filters.dateTo) + '">' +
      '<select class="select" id="f-sort" aria-label="Sort notices">' +
      '<option value="newest"' + (filters.sort === 'newest' ? ' selected' : '') + '>Newest first</option>' +
      '<option value="oldest"' + (filters.sort === 'oldest' ? ' selected' : '') + '>Oldest first</option>' +
      '<option value="priority"' + (filters.sort === 'priority' ? ' selected' : '') + '>Priority first</option></select>' +
      '</div><div class="filter-foot"><button class="btn btn-sm" type="button" id="clear-filters">' + icon('x', 'icon icon-sm') + 'Clear all filters</button>' +
      '<div class="active-chips" id="active-chips"></div></div></section>' +
      '<section class="card" id="notice-results" aria-live="polite"></section>';

    var searchTimer = null;
    root.querySelector('#f-query').addEventListener('input', function (event) {
      global.clearTimeout(searchTimer);
      var value = event.target.value;
      searchTimer = global.setTimeout(function () {
        state.filters.query = value;
        refreshNoticeList();
      }, 120);
    });
    [['f-status', 'status'], ['f-category', 'category'], ['f-department', 'department'],
      ['f-priority', 'priority'], ['f-date-from', 'dateFrom'], ['f-date-to', 'dateTo'], ['f-sort', 'sort']
    ].forEach(function (pair) {
      root.querySelector('#' + pair[0]).addEventListener('change', function (event) {
        state.filters[pair[1]] = event.target.value;
        refreshNoticeList();
      });
    });
    root.querySelector('#clear-filters').addEventListener('click', function () {
      state.filters = {
        query: '', category: 'all', department: 'all', priority: 'all',
        status: 'all', dateFrom: '', dateTo: '', sort: NB.notices.prefs().defaultSort
      };
      renderNoticesView();
    });
    root.querySelector('#list-new').addEventListener('click', function () { openEditor(); });
    root.querySelector('#notice-results').addEventListener('click', handleListAction);
    refreshNoticeList();
  }

  function activeChip(label) {
    return '<span class="chip">' + esc(label) + '</span>';
  }

  function refreshNoticeList() {
    var root = dom.viewNotices;
    if (!root || root.hidden) return;
    var results = root.querySelector('#notice-results');
    if (!results) return;
    var items = NB.notices.filter(state.filters);
    var total = NB.notices.list().length;
    root.querySelector('#result-count').textContent = 'Showing ' + items.length + ' of ' + total + ' notices';

    var chips = [];
    var filters = state.filters;
    if (filters.query) chips.push(activeChip('Search: ' + filters.query));
    if (filters.status !== 'all') chips.push(activeChip(filters.status));
    if (filters.category !== 'all') chips.push(activeChip(filters.category));
    if (filters.department !== 'all') chips.push(activeChip(filters.department));
    if (filters.priority !== 'all') chips.push(activeChip(filters.priority + ' priority'));
    if (filters.dateFrom) chips.push(activeChip('From ' + fmtDate(filters.dateFrom)));
    if (filters.dateTo) chips.push(activeChip('To ' + fmtDate(filters.dateTo)));
    root.querySelector('#active-chips').innerHTML = chips.join('');

    if (!items.length) {
      results.innerHTML = '<div class="empty"><span class="empty-icon">' + icon('search', 'icon') + '</span>' +
        '<h3>' + (total ? 'No notices match these filters' : 'No notices yet') + '</h3>' +
        '<p>' + (total ? 'Adjust or clear a filter to see more results.' : 'Create your first notice to start building the board.') + '</p>' +
        (total ? '<button class="btn" type="button" data-clear>Clear filters</button>'
          : '<button class="btn btn-primary" type="button" data-action="new">Create a notice</button>') + '</div>';
      var clearButton = results.querySelector('[data-clear]');
      if (clearButton) clearButton.addEventListener('click', function () { root.querySelector('#clear-filters').click(); });
      return;
    }

    results.innerHTML = '<div class="notice-table-wrap"><table class="notice-table">' +
      '<thead><tr><th>Notice</th><th>Status</th><th>Category</th><th>Priority</th><th>Published</th><th style="text-align:right">Actions</th></tr></thead><tbody>' +
      items.map(function (notice) {
        var archived = NB.notices.deriveStatus(notice) === 'Archived';
        return '<tr>' +
          '<td data-col="title"><div class="notice-title">' +
          (notice.pinned ? icon('pin', 'icon pin-mark') : '') +
          '<button class="title-btn" type="button" data-act="view" data-id="' + esc(notice.id) + '" title="' + esc(notice.title) + '">' + esc(notice.title) + '</button>' +
          '</div><div class="notice-desc">' + esc(notice.description) + '</div></td>' +
          '<td data-col="status">' + statusBadge(notice) + '</td>' +
          '<td data-col="category"><span class="text-sm">' + esc(notice.category) + '</span><br><span class="muted text-sm">' + esc(notice.department) + '</span></td>' +
          '<td data-col="priority">' + priorityBadge(notice) + '</td>' +
          '<td data-col="date" class="cell-date">' + esc(fmtDate(notice.publishDate)) +
          (notice.expiryDate ? '<br><span class="muted">to ' + esc(fmtDate(notice.expiryDate)) + '</span>' : '') + '</td>' +
          '<td data-col="actions"><div class="notice-actions">' +
          actionButton('view', 'eye', notice.id, 'View notice') +
          actionButton('edit', 'edit', notice.id, 'Edit notice') +
          actionButton('duplicate', 'copy', notice.id, 'Duplicate notice') +
          actionButton('pin', 'pin', notice.id, notice.pinned ? 'Unpin notice' : 'Pin notice', notice.pinned) +
          actionButton(archived ? 'restore' : 'archive', archived ? 'restore' : 'archive', notice.id,
            archived ? 'Restore notice' : 'Archive notice') +
          actionButton('delete', 'trash', notice.id, 'Delete notice', false, true) +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="table-foot"><span>' + items.length + ' record' + (items.length === 1 ? '' : 's') + ' shown</span>' +
      '<span style="margin-left:auto">Sorted by ' + esc(state.filters.sort) + '</span></div>';
  }

  function actionButton(action, iconName, id, label, on, danger) {
    return '<button class="icon-btn' + (on ? ' is-on' : '') + (danger ? ' is-danger' : '') +
      '" type="button" data-act="' + action + '" data-id="' + esc(id) + '" aria-label="' + esc(label) +
      '" title="' + esc(label) + '">' + icon(iconName, 'icon icon-sm') + '</button>';
  }

  function handleListAction(event) {
    var button = event.target.closest('[data-act]');
    if (!button) return;
    var action = button.getAttribute('data-act');
    var id = button.getAttribute('data-id');
    if (action === 'view') return openNotice(id);
    if (action === 'edit') return openEditor(id);
    if (action === 'duplicate') {
      var copy = NB.notices.duplicate(id);
      if (copy) toast('A draft copy was created.', 'success', 'Notice duplicated');
      return;
    }
    if (action === 'pin') {
      var pinned = NB.notices.togglePin(id);
      if (pinned) toast(pinned.pinned ? 'Notice pinned to the board.' : 'Notice unpinned.', 'success', 'Updated');
      return;
    }
    if (action === 'archive') {
      NB.notices.setArchived(id, true);
      toast('Notice moved to the archive.', 'success', 'Archived');
      return;
    }
    if (action === 'restore') {
      var restored = NB.notices.setArchived(id, false);
      toast(restored && restored.status === 'Draft' ? 'Notice restored as a draft.' : 'Notice restored as published.', 'success', 'Restored');
      return;
    }
    if (action === 'delete') {
      var notice = NB.notices.get(id);
      confirmDialog({
        title: 'Delete this notice?',
        message: '“' + (notice ? notice.title : 'This notice') + '” will be permanently removed from this browser, along with its attachment. This cannot be undone.',
        confirmLabel: 'Delete notice',
        danger: true
      }).then(function (confirmed) {
        if (!confirmed) return;
        NB.notices.remove(id).then(function (ok) {
          toast(ok ? 'Notice deleted.' : 'Notice could not be found.', ok ? 'success' : 'error', 'Delete');
        });
      });
    }
  }

  /* ---- Notice editor ---------------------------------------------------- */

  function formField(label, name, control, hint, required) {
    return '<div class="field"><label for="fld-' + name + '">' + esc(label) +
      (required ? ' <span class="req" aria-hidden="true">*</span>' : '') + '</label>' + control +
      (hint ? '<span class="field-hint">' + esc(hint) + '</span>' : '') +
      '<span class="field-error" data-error="' + name + '"></span></div>';
  }

  function openEditor(id, initialStatus) {
    var notice = id ? NB.notices.get(id) : null;
    if (id && !notice) {
      toast('That notice no longer exists.', 'error', 'Not found');
      return;
    }
    var status = notice ? notice.status : (initialStatus || 'Published');
    var attachment = notice ? notice.attachment : null;
    var accept = NB.notices.ALLOWED_FILE_TYPES.join(',');

    var content =
      '<form id="notice-form" novalidate>' +
      '<div class="modal-head"><div><h2 id="modal-title">' + (notice ? 'Edit notice' : 'Create a notice') + '</h2>' +
      '<p>' + (notice ? 'Update the details and save your changes.' : 'Fields marked * are required.') + '</p></div>' +
      '<button class="icon-btn" type="button" data-close aria-label="Close editor">' + icon('x', 'icon') + '</button></div>' +
      '<div class="modal-body"><div class="form-error-banner" id="form-banner" hidden></div>' +
      '<div class="editor-grid"><div class="stack">' +
      '<section class="card"><div class="card-head"><h2>Content</h2></div><div class="card-body">' +
      '<div class="form-grid">' +
      formField('Title', 'title', '<input class="input" id="fld-title" maxlength="140" value="' + esc(notice ? notice.title : '') + '" data-autofocus>', 'A short, clear headline.', true) +
      formField('Author', 'author', '<input class="input" id="fld-author" maxlength="100" value="' + esc(notice ? notice.author : '') + '">', '', true) +
      '<div class="span-2">' + formField('Description', 'description',
        '<textarea class="textarea" id="fld-description" maxlength="5000">' + esc(notice ? notice.description : '') + '</textarea>',
        'Plain text only. Formatting is intentionally not supported.', true) + '</div>' +
      '</div></div></section>' +
      '<section class="card"><div class="card-head"><h2>Classification</h2></div><div class="card-body"><div class="form-grid">' +
      formField('Category', 'category', '<select class="select" id="fld-category">' +
        selectOptions(NB.notices.CATEGORIES, notice ? notice.category : 'General', 'Select category').replace('value="all"', 'value=""') + '</select>', '', true) +
      formField('Department', 'department', '<select class="select" id="fld-department">' +
        selectOptions(NB.notices.DEPARTMENTS, notice ? notice.department : 'Administration', 'Select department').replace('value="all"', 'value=""') + '</select>', '', true) +
      formField('Priority', 'priority', '<select class="select" id="fld-priority">' +
        selectOptions(NB.notices.PRIORITIES, notice ? notice.priority : 'Normal', 'Select priority').replace('value="all"', 'value=""') + '</select>', '', true) +
      formField('Status', 'status', '<select class="select" id="fld-status">' +
        '<option value="Published"' + (status === 'Published' ? ' selected' : '') + '>Published</option>' +
        '<option value="Draft"' + (status === 'Draft' ? ' selected' : '') + '>Draft</option>' +
        '<option value="Archived"' + (status === 'Archived' ? ' selected' : '') + '>Archived</option></select>', '', true) +
      '</div></div></section></div>' +

      '<aside class="editor-side">' +
      '<section class="card"><div class="card-head"><h2>Schedule</h2></div><div class="card-body">' +
      formField('Publication date', 'publishDate', '<input class="input" id="fld-publishDate" type="date" value="' + esc(notice ? notice.publishDate : NB.notices.today()) + '">', '', true) +
      '<div style="height:12px"></div>' +
      formField('Expiry date', 'expiryDate', '<input class="input" id="fld-expiryDate" type="date" value="' + esc(notice ? notice.expiryDate : '') + '">', 'Optional. Leave blank for no expiry.') +
      '<div class="divider"></div><label class="check"><input type="checkbox" id="fld-pinned"' + (notice && notice.pinned ? ' checked' : '') + '> Pin to the public board</label>' +
      '<p class="field-hint" style="margin-top:9px">A future publication date schedules the notice automatically. Expired notices leave the public board on their own.</p>' +
      '</div></section>' +
      '<section class="card"><div class="card-head"><h2>Attachment</h2></div><div class="card-body">' +
      '<div class="attachment-box"><label class="field-label" for="fld-attachment">Attach a file</label>' +
      '<span class="field-hint">Image, PDF, text or Office document · max 20 MB</span>' +
      '<input class="input" style="margin-top:9px;padding:6px" type="file" id="fld-attachment" accept="' + esc(accept) + '">' +
      '<span class="field-error" data-error="attachment"></span></div>' +
      (attachment ? '<div class="attachment-file">' + icon('file', 'icon') +
        '<span class="file-name" title="' + esc(attachment.name) + '">' + esc(attachment.name) + '</span></div>' +
        '<label class="check" style="margin-top:9px"><input type="checkbox" id="fld-removeAttachment"> Remove this attachment</label>' : '') +
      '</div></section></aside></div></div>' +
      '<div class="modal-foot"><span class="spacer"></span>' +
      '<button class="btn" type="button" data-close>Cancel</button>' +
      '<button class="btn" type="button" id="editor-draft">Save as draft</button>' +
      '<button class="btn btn-primary" type="button" id="editor-save" data-autofocus>' +
      (notice ? 'Save changes' : 'Publish notice') + '</button></div></form>';

    var modal = openModal({ content: content, size: 'modal-wide' });
    Array.prototype.forEach.call(modal.querySelectorAll('[data-close]'), function (button) {
      button.addEventListener('click', closeModal);
    });

    function clearErrors() {
      Array.prototype.forEach.call(modal.querySelectorAll('[data-error]'), function (node) { node.textContent = ''; });
      modal.querySelector('#form-banner').hidden = true;
      Array.prototype.forEach.call(modal.querySelectorAll('[aria-invalid]'), function (node) { node.removeAttribute('aria-invalid'); });
    }

    function collect(forcedStatus) {
      function value(id) { return modal.querySelector('#' + id).value; }
      return {
        id: notice ? notice.id : '',
        title: value('fld-title'),
        author: value('fld-author'),
        description: value('fld-description'),
        category: value('fld-category'),
        department: value('fld-department'),
        priority: value('fld-priority'),
        status: forcedStatus || value('fld-status'),
        publishDate: value('fld-publishDate'),
        expiryDate: value('fld-expiryDate'),
        pinned: modal.querySelector('#fld-pinned').checked,
        removeAttachment: !!(modal.querySelector('#fld-removeAttachment') && modal.querySelector('#fld-removeAttachment').checked),
        attachmentFile: modal.querySelector('#fld-attachment').files[0] || null
      };
    }

    function submit(forcedStatus) {
      clearErrors();
      var payload = collect(forcedStatus);
      var errors = NB.notices.validate(payload);
      var keys = Object.keys(errors);
      if (keys.length) {
        keys.forEach(function (key) {
          var node = modal.querySelector('[data-error="' + key + '"]');
          if (node) node.textContent = errors[key];
          var input = modal.querySelector('#fld-' + key);
          if (input) input.setAttribute('aria-invalid', 'true');
        });
        var banner = modal.querySelector('#form-banner');
        banner.textContent = 'Please correct ' + keys.length + ' field' + (keys.length === 1 ? '' : 's') + ' before saving.';
        banner.hidden = false;
        var firstInvalid = modal.querySelector('[aria-invalid="true"]');
        if (firstInvalid) firstInvalid.focus();
        return;
      }
      var saveButton = modal.querySelector('#editor-save');
      var draftButton = modal.querySelector('#editor-draft');
      saveButton.disabled = true;
      draftButton.disabled = true;
      saveButton.textContent = 'Saving…';
      NB.notices.save(payload).then(function (result) {
        if (!result.ok) {
          saveButton.disabled = false;
          draftButton.disabled = false;
          saveButton.textContent = notice ? 'Save changes' : 'Publish notice';
          return;
        }
        closeModal();
        var label = result.notice.status === 'Draft' ? 'Draft saved.'
          : NB.notices.deriveStatus(result.notice) === 'Scheduled' ? 'Notice scheduled for publication.'
            : 'Notice published to the board.';
        toast(label + (result.warnings && result.warnings.length ? ' ' + result.warnings[0] : ''),
          result.warnings && result.warnings.length ? 'info' : 'success', 'Notice saved');
      }).catch(function () {
        saveButton.disabled = false;
        draftButton.disabled = false;
        saveButton.textContent = 'Save changes';
        toast('The notice could not be saved.', 'error', 'Save failed');
      });
    }

    modal.querySelector('#editor-save').addEventListener('click', function () { submit(null); });
    modal.querySelector('#editor-draft').addEventListener('click', function () { submit('Draft'); });
    modal.addEventListener('submit', function (event) { event.preventDefault(); submit(null); });
    modal.querySelector('#fld-attachment').addEventListener('change', function (event) {
      var file = event.target.files[0];
      if (!file) return;
      var error = NB.notices.validate({ title: 'x', description: 'x', author: 'x', category: 'General',
        department: 'Administration', priority: 'Normal', status: 'Draft', publishDate: NB.notices.today(),
        attachmentFile: file }).attachment;
      var node = modal.querySelector('[data-error="attachment"]');
      node.textContent = error || file.name + ' (' + bytes(file.size) + ') ready to attach.';
      node.style.color = error ? 'var(--danger)' : 'var(--muted)';
    });
  }

  /* ---- Notice detail & attachments ------------------------------------- */

  function openNotice(id) {
    var notice = NB.notices.get(id);
    if (!notice) {
      toast('That notice no longer exists.', 'error', 'Not found');
      return;
    }
    var content =
      '<div class="modal-head"><div><h2 id="modal-title">Notice details</h2><p>Read-only view</p></div>' +
      '<button class="icon-btn" type="button" data-close aria-label="Close details">' + icon('x', 'icon') + '</button></div>' +
      '<div class="modal-body detail-head" style="padding-bottom:18px">' +
      '<div class="detail-meta">' + statusBadge(notice) + priorityBadge(notice) +
      '<span class="badge"><span class="cat-dot" style="background:' + esc(catColor(notice.category)) + '"></span>' + esc(notice.category) + '</span>' +
      (notice.pinned ? '<span class="badge badge-pinned">' + icon('pin', 'icon icon-sm') + 'Pinned</span>' : '') +
      '</div><h2>' + esc(notice.title) + '</h2>' +
      '<p class="muted text-sm">Published by ' + esc(notice.author) + ' · ' + esc(notice.department) + '</p></div>' +
      '<div class="modal-body detail-body"><div class="description">' + esc(notice.description) + '</div>' +
      '<div class="detail-facts">' +
      fact('Publication date', fmtDate(notice.publishDate)) +
      fact('Expiry date', notice.expiryDate ? fmtDate(notice.expiryDate) : 'No expiry') +
      fact('Category', notice.category) + fact('Department', notice.department) +
      fact('Priority', notice.priority) + fact('Author', notice.author) +
      fact('Created', NB.ui.fmtRelative(notice.createdAt)) + fact('Last updated', NB.ui.fmtRelative(notice.updatedAt)) +
      '</div>' +
      (notice.attachment ? '<h3>Attachment</h3><p class="muted text-sm">' + esc(notice.attachment.name) + ' · ' +
        esc(bytes(notice.attachment.size)) + '</p><div class="data-actions" style="margin-top:10px">' +
        '<button class="btn btn-sm" type="button" id="detail-preview">' + icon('eye', 'icon icon-sm') + 'Preview</button>' +
        '<button class="btn btn-sm" type="button" id="detail-download">' + icon('download', 'icon icon-sm') + 'Download</button></div>' : '') +
      '</div><div class="modal-foot"><span class="spacer"></span>' +
      '<button class="btn" type="button" id="detail-print">' + icon('print') + 'Print</button>' +
      '<button class="btn btn-primary" type="button" id="detail-edit">' + icon('edit') + 'Edit notice</button></div>';

    var modal = openModal({ content: content, size: 'modal-wide' });
    Array.prototype.forEach.call(modal.querySelectorAll('[data-close]'), function (button) {
      button.addEventListener('click', closeModal);
    });
    modal.querySelector('#detail-edit').addEventListener('click', function () { openEditor(id); });
    modal.querySelector('#detail-print').addEventListener('click', function () { global.print(); });
    if (notice.attachment) {
      modal.querySelector('#detail-preview').addEventListener('click', function () { previewAttachment(notice.attachment); });
      modal.querySelector('#detail-download').addEventListener('click', function () {
        NB.storage.getAttachment(notice.attachment.id).then(function (record) {
          if (!record) return toast('The attachment is no longer available.', 'error', 'Attachment');
          downloadBlob(record.blob, record.name);
        });
      });
    }
  }

  function fact(label, value) {
    return '<div><div class="fact-label">' + esc(label) + '</div><div class="fact-value">' + esc(value) + '</div></div>';
  }

  function previewAttachment(attachment) {
    NB.storage.getAttachment(attachment.id).then(function (record) {
      if (!record) return toast('The attachment is no longer available.', 'error', 'Attachment');
      var type = record.type || '';
      var isText = /^text\//.test(type) && type !== 'text/html';
      var preview;
      if (/^image\//.test(type)) preview = '<img alt="Attachment preview">';
      else if (type === 'application/pdf') preview = '<iframe title="PDF preview"></iframe>';
      else if (/^video\//.test(type)) preview = '<video controls></video>';
      else if (/^audio\//.test(type)) preview = '<audio controls style="width:100%"></audio>';
      else if (isText) preview = '<pre id="text-preview">Loading…</pre>';
      else preview = '<div class="empty"><span class="empty-icon">' + icon('file', 'icon') + '</span><h3>Preview unavailable</h3>' +
        '<p>This file type can be downloaded but not previewed in the browser.</p></div>';
      var modal = openModal({
        size: 'modal-wide',
        content: '<div class="modal-head"><div><h2 id="modal-title">' + esc(record.name) + '</h2>' +
          '<p>' + esc(bytes(record.size)) + '</p></div>' +
          '<button class="icon-btn" type="button" data-close aria-label="Close preview">' + icon('x', 'icon') + '</button></div>' +
          '<div class="modal-body"><div class="preview-box">' + preview + '</div></div>' +
          '<div class="modal-foot"><span class="spacer"></span><button class="btn" type="button" id="preview-download">' + icon('download') + 'Download</button></div>'
      });
      Array.prototype.forEach.call(modal.querySelectorAll('[data-close]'), function (button) {
        button.addEventListener('click', closeModal);
      });
      var url = URL.createObjectURL(record.blob);
      modalState.objectUrls.push(url);
      if (/^image\//.test(type)) modal.querySelector('img').src = url;
      else if (type === 'application/pdf') modal.querySelector('iframe').src = url;
      else if (/^video\//.test(type)) modal.querySelector('video').src = url;
      else if (/^audio\//.test(type)) modal.querySelector('audio').src = url;
      else if (isText) {
        record.blob.text().then(function (text) {
          var pre = modal.querySelector('#text-preview');
          if (pre) pre.textContent = text.slice(0, 100000);
        }).catch(function () {
          var pre = modal.querySelector('#text-preview');
          if (pre) pre.textContent = 'This file could not be read as text.';
        });
      }
      modal.querySelector('#preview-download').addEventListener('click', function () { downloadBlob(record.blob, record.name); });
    }).catch(function () {
      toast('The attachment could not be opened.', 'error', 'Preview failed');
    });
  }

  /* ---- Routing and shell ------------------------------------------------ */

  function updateNavCount() {
    if (dom.navCount) dom.navCount.textContent = String(NB.notices.list().length);
  }

  function handleRoute() {
    var route = String(global.location.hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
    if (!ROUTES[route]) route = 'dashboard';
    if (state.route === 'display' && route !== 'display') NB.display.stop();
    state.route = route;

    doc.body.classList.toggle('is-kiosk', route === 'display');
    Object.keys(ROUTES).forEach(function (key) {
      var view = doc.getElementById('view-' + key);
      if (view) view.hidden = key !== route;
    });
    Array.prototype.forEach.call(doc.querySelectorAll('.nav-item[data-route]'), function (button) {
      var selected = button.getAttribute('data-route') === route;
      button.classList.toggle('is-active', selected);
      if (selected) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    dom.pageTitle.textContent = ROUTES[route].title;
    dom.pageEyebrow.textContent = ROUTES[route].eyebrow;
    closeSidebar();

    if (route === 'dashboard') NB.dashboard.renderDashboard(dom.viewDashboard);
    if (route === 'notices') renderNoticesView();
    if (route === 'analytics') NB.dashboard.renderAnalytics(dom.viewAnalytics);
    if (route === 'settings') NB.settings.render();
    if (route === 'display') NB.display.start();
    else NB.display.stop();
    global.scrollTo(0, 0);
  }

  function navigate(route) {
    if (!ROUTES[route]) return;
    if (String(global.location.hash || '').replace(/^#\/?/, '') === route) handleRoute();
    else global.location.hash = '#/' + route;
  }

  function openSidebar() {
    sidebarOpen = true;
    doc.body.classList.add('sidebar-open');
    dom.sidebarOverlay.hidden = false;
    dom.menuBtn.setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    sidebarOpen = false;
    doc.body.classList.remove('sidebar-open');
    if (dom.sidebarOverlay) dom.sidebarOverlay.hidden = true;
    if (dom.menuBtn) dom.menuBtn.setAttribute('aria-expanded', 'false');
  }

  function handleQuickAction(action) {
    if (action === 'new') openEditor();
    else if (action === 'draft') openEditor(null, 'Draft');
    else if (action === 'notices') navigate('notices');
    else if (action === 'display') navigate('display');
    else if (action === 'settings') navigate('settings');
    else if (action === 'export') NB.settings.exportJSON();
  }

  function bindShell() {
    dom.menuBtn.addEventListener('click', function () { sidebarOpen ? closeSidebar() : openSidebar(); });
    dom.sidebarClose.addEventListener('click', closeSidebar);
    dom.sidebarOverlay.addEventListener('click', closeSidebar);
    Array.prototype.forEach.call(doc.querySelectorAll('.nav-item[data-route]'), function (button) {
      button.addEventListener('click', function () { navigate(button.getAttribute('data-route')); });
    });
    dom.quickNew.addEventListener('click', function () { openEditor(); });
    dom.themeToggle.addEventListener('click', function () {
      var next = doc.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      NB.notices.savePrefs({ theme: next });
      applyTheme();
      if (state.route === 'settings') NB.settings.render();
    });
    global.addEventListener('hashchange', handleRoute);
    if (systemTheme && typeof systemTheme.addEventListener === 'function') {
      systemTheme.addEventListener('change', function () {
        if (NB.notices.prefs().theme === 'system') applyTheme();
      });
    }
    doc.addEventListener('keydown', function (event) {
      var target = event.target;
      var typing = target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);
      if (event.altKey && event.shiftKey && String(event.key).toLowerCase() === 'd') {
        event.preventDefault();
        closeModal();
        navigate('dashboard');
        return;
      }
      if (event.key === 'Escape' && sidebarOpen && !modalState) closeSidebar();
      if (modalState || typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '/') {
        event.preventDefault();
        if (state.route !== 'notices') navigate('notices');
        global.setTimeout(function () {
          var search = doc.getElementById('f-query');
          if (search) search.focus();
        }, 20);
      } else if (String(event.key).toLowerCase() === 'n') {
        event.preventDefault();
        openEditor();
      }
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in global.navigator)) return;
    if (/^file:/.test(global.location.protocol)) return;
    global.navigator.serviceWorker.register('sw.js').catch(function () { /* offline caching is optional */ });
  }

  /* ---- NB.ui public surface used by every module ------------------------ */

  NB.ui = {
    esc: esc,
    icon: icon,
    fmtDate: fmtDate,
    fmtRelative: fmtRelative,
    bytes: bytes,
    catColor: catColor,
    toast: toast,
    confirm: confirmDialog,
    downloadBlob: downloadBlob,
    applyTheme: applyTheme,
    openNotice: openNotice,
    openEditor: openEditor,
    handleQuickAction: handleQuickAction,
    navigate: navigate
  };

  function boot() {
    NB.notices.init();
    dom = {
      appShell: doc.getElementById('app-shell'),
      viewDashboard: doc.getElementById('view-dashboard'),
      viewNotices: doc.getElementById('view-notices'),
      viewAnalytics: doc.getElementById('view-analytics'),
      viewDisplay: doc.getElementById('view-display'),
      viewSettings: doc.getElementById('view-settings'),
      pageTitle: doc.getElementById('page-title'),
      pageEyebrow: doc.getElementById('page-eyebrow'),
      navCount: doc.getElementById('nav-notice-count'),
      menuBtn: doc.getElementById('menu-btn'),
      sidebarClose: doc.getElementById('sidebar-close'),
      sidebarOverlay: doc.getElementById('sidebar-overlay'),
      quickNew: doc.getElementById('quick-new'),
      themeToggle: doc.getElementById('theme-toggle')
    };
    state.filters.sort = NB.notices.prefs().defaultSort;
    applyTheme();
    NB.display.init(dom.viewDisplay);
    NB.settings.init(dom.viewSettings);
    bindShell();
    NB.notices.subscribe(function () {
      updateNavCount();
      if (state.route === 'notices') refreshNoticeList();
      else if (state.route === 'dashboard') NB.dashboard.renderDashboard(dom.viewDashboard);
      else if (state.route === 'analytics') NB.dashboard.renderAnalytics(dom.viewAnalytics);
    });
    updateNavCount();
    if (!global.location.hash) global.location.hash = '#/dashboard';
    handleRoute();
    doc.getElementById('boot-loader').hidden = true;
    dom.appShell.hidden = false;
    registerServiceWorker();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
