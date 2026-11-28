/* ==========================================================================
   notices.js — notice model, validation, persistence, filtering and metrics.
   This is the single source of truth for notice business logic.
   UI modules read from here and subscribe to changes; they never mutate
   stored records directly.
   ========================================================================== */
(function (global) {
  'use strict';

  var NB = global.NB || (global.NB = {});
  var storage = NB.storage;

  var CATEGORIES = ['General', 'Announcement', 'Event', 'Academic', 'Finance', 'HR', 'Facilities', 'Safety', 'Policy', 'Technology'];
  var DEPARTMENTS = ['Administration', 'Academic Affairs', 'Finance', 'Human Resources', 'IT Services', 'Facilities', 'Student Services', 'Communications'];
  var PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
  var STATUSES = ['Draft', 'Published', 'Archived'];
  var STATUS_RANK = { Draft: 0, Published: 1, Archived: 2 };
  var PRIORITY_RANK = { Low: 0, Normal: 1, High: 2, Urgent: 3 };

  var DEFAULT_PREFS = {
    theme: 'light',
    orgName: 'Northfield Institute',
    tagline: 'Official Notice Board',
    rotationSeconds: 12,
    showClock: true,
    defaultSort: 'newest'
  };

  var MAX_TITLE = 140;
  var MAX_DESCRIPTION = 5000;
  var MAX_FILE_BYTES = 20 * 1024 * 1024;
  var ALLOWED_FILE_TYPES = [
    'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml',
    'application/pdf', 'text/plain', 'text/csv', 'text/html',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ];

  var notices = [];
  var activity = [];
  var prefs = {};
  var listeners = [];
  var initialized = false;

  /* ---- Small utilities -------------------------------------------------- */

  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function str(value, max) {
    var out = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    return max && out.length > max ? out.slice(0, max) : out;
  }

  function oneOf(value, options, fallback) {
    return options.indexOf(value) !== -1 ? value : fallback;
  }

  function pad(number) { return number < 10 ? '0' + number : String(number); }

  function dateISO(offsetDays) {
    var date = new Date();
    date.setHours(12, 0, 0, 0);
    if (offsetDays) date.setDate(date.getDate() + offsetDays);
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function today() { return dateISO(0); }

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parts = value.split('-').map(Number);
    var date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date.getFullYear() === parts[0] && date.getMonth() === parts[1] - 1 && date.getDate() === parts[2];
  }

  function normalizeNotice(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var attachment = null;
    if (raw.attachment && typeof raw.attachment === 'object' && typeof raw.attachment.id === 'string' && raw.attachment.id) {
      attachment = {
        id: str(raw.attachment.id, 120),
        name: str(raw.attachment.name, 200) || 'attachment',
        type: str(raw.attachment.type, 120) || 'application/octet-stream',
        size: Number(raw.attachment.size) || 0
      };
    }
    var status = oneOf(str(raw.status), STATUSES, 'Draft');
    var publishDate = validDate(str(raw.publishDate)) ? str(raw.publishDate) : today();
    var expiryDate = validDate(str(raw.expiryDate)) ? str(raw.expiryDate) : '';
    var created = typeof raw.createdAt === 'string' && !isNaN(Date.parse(raw.createdAt))
      ? raw.createdAt : new Date().toISOString();
    return {
      id: str(raw.id, 120) || uid(),
      title: str(raw.title, MAX_TITLE),
      description: str(raw.description, MAX_DESCRIPTION),
      category: oneOf(str(raw.category), CATEGORIES, 'General'),
      department: oneOf(str(raw.department), DEPARTMENTS, 'Administration'),
      priority: oneOf(str(raw.priority), PRIORITIES, 'Normal'),
      author: str(raw.author, 100),
      publishDate: publishDate,
      expiryDate: expiryDate,
      status: status,
      pinned: raw.pinned === true,
      attachment: attachment,
      archivedFrom: oneOf(str(raw.archivedFrom), STATUSES, 'Published'),
      createdAt: created,
      updatedAt: typeof raw.updatedAt === 'string' && !isNaN(Date.parse(raw.updatedAt))
        ? raw.updatedAt : created,
      publishedAt: typeof raw.publishedAt === 'string' && !isNaN(Date.parse(raw.publishedAt))
        ? raw.publishedAt : (status === 'Published' ? created : null)
    };
  }

  function normalizeActivity(raw) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      id: str(raw.id, 120) || uid(),
      type: str(raw.type, 40) || 'updated',
      noticeId: str(raw.noticeId, 120),
      title: str(raw.title, MAX_TITLE),
      at: typeof raw.at === 'string' && !isNaN(Date.parse(raw.at)) ? raw.at : new Date().toISOString()
    };
  }

  function persist() {
    var okNotices = storage.saveNotices(notices);
    storage.saveActivity(activity);
    return okNotices;
  }

  function emit() {
    listeners.slice().forEach(function (listener) {
      try { listener(); } catch (error) { /* one bad listener must not break the app */ }
    });
  }

  function log(type, notice) {
    activity.unshift({
      id: uid(),
      type: type,
      noticeId: notice ? notice.id : '',
      title: notice ? notice.title : '',
      at: new Date().toISOString()
    });
    if (activity.length > 120) activity.length = 120;
  }

  function findIndex(id) {
    for (var i = 0; i < notices.length; i += 1) {
      if (notices[i].id === id) return i;
    }
    return -1;
  }

  function deriveStatus(notice, referenceDate) {
    var todayISO = referenceDate || today();
    if (notice.status === 'Archived') return 'Archived';
    if (notice.status === 'Draft') return 'Draft';
    if (notice.expiryDate && notice.expiryDate < todayISO) return 'Expired';
    if (notice.publishDate > todayISO) return 'Scheduled';
    return 'Published';
  }

  /* ---- Seed data (first visit only) ------------------------------------ */

  function sampleNotices() {
    function make(title, category, department, priority, author, publishOffset, expiryOffset, status, pinned) {
      return {
        id: uid(), title: title, category: category, department: department, priority: priority,
        author: author, publishDate: dateISO(publishOffset), expiryDate: dateISO(expiryOffset),
        status: status, pinned: pinned === true, attachment: null,
        description: 'Please review this notice carefully and share it with anyone who may be affected. ' +
          'Further details and the complete schedule are available from ' + department + '. ' +
          'Contact the office during working hours if you require clarification or assistance.',
        createdAt: new Date(Date.now() - Math.abs(publishOffset) * 86400000).toISOString(),
        updatedAt: new Date().toISOString(),
        publishedAt: status === 'Published' ? new Date().toISOString() : null
      };
    }
    return [
      make('Annual Foundation Day Celebration', 'Event', 'Student Services', 'High', 'A. Raman', -3, 18, 'Published', true),
      make('Library Extended Hours During Examinations', 'Academic', 'Academic Affairs', 'Normal', 'Dr. S. Iqbal', -1, 30, 'Published', false),
      make('Campus Water Supply Maintenance', 'Facilities', 'Facilities', 'Urgent', 'Works Office', 0, 3, 'Published', true),
      make('Fee Payment Deadline — Semester 2', 'Finance', 'Finance', 'High', 'Accounts Office', -6, 7, 'Published', false),
      make('Staff Development Workshop', 'Announcement', 'Human Resources', 'Normal', 'HR Office', 4, 25, 'Published', false),
      make('Cybersecurity Awareness Session', 'Technology', 'IT Services', 'High', 'IT Services', 8, 34, 'Published', false),
      make('Research Grant Applications Open', 'General', 'Administration', 'Normal', 'Research Cell', 10, 45, 'Draft', false),
      make('Inter-College Sports Meet Practice', 'Event', 'Student Services', 'Low', 'Sports Office', -12, -1, 'Published', false),
      make('Fire Safety Drill — Building A', 'Safety', 'Facilities', 'Urgent', 'Safety Officer', -20, -5, 'Published', false),
      make('Updated Remote Work Guidelines', 'Policy', 'Human Resources', 'Normal', 'HR Office', -30, 60, 'Archived', false),
      make('New Student Orientation Programme', 'Academic', 'Academic Affairs', 'High', 'Student Services', 2, 40, 'Published', false),
      make('Quarterly Budget Review Meeting', 'Finance', 'Finance', 'Normal', 'Finance Office', 6, 20, 'Draft', false)
    ];
  }

  function seedIfNeeded() {
    if (storage.wasSeeded() || notices.length) return;
    notices = sampleNotices();
    activity = [
      { id: uid(), type: 'created', noticeId: notices[0].id, title: notices[0].title, at: new Date(Date.now() - 3600000).toISOString() },
      { id: uid(), type: 'published', noticeId: notices[2].id, title: notices[2].title, at: new Date(Date.now() - 7200000).toISOString() },
      { id: uid(), type: 'created', noticeId: notices[4].id, title: notices[4].title, at: new Date(Date.now() - 86400000).toISOString() }
    ];
    storage.markSeeded();
    persist();
  }

  /* ---- Validation ------------------------------------------------------- */

  function validate(input) {
    var errors = {};
    var title = str(input.title).trim();
    var description = str(input.description).trim();
    var author = str(input.author).trim();

    if (!title) errors.title = 'A title is required.';
    else if (title.length > MAX_TITLE) errors.title = 'Keep the title under ' + MAX_TITLE + ' characters.';
    if (!description) errors.description = 'A description is required.';
    else if (description.length > MAX_DESCRIPTION) errors.description = 'Keep the description under ' + MAX_DESCRIPTION + ' characters.';
    if (!CATEGORIES.includes(input.category)) errors.category = 'Choose a category.';
    if (!DEPARTMENTS.includes(input.department)) errors.department = 'Choose a department.';
    if (!PRIORITIES.includes(input.priority)) errors.priority = 'Choose a priority.';
    if (!author) errors.author = 'An author is required.';
    if (!validDate(str(input.publishDate))) errors.publishDate = 'Enter a valid publication date.';
    if (str(input.expiryDate) && !validDate(str(input.expiryDate))) errors.expiryDate = 'Enter a valid expiry date.';
    if (!errors.publishDate && !errors.expiryDate && input.expiryDate && input.expiryDate < input.publishDate) {
      errors.expiryDate = 'Expiry must be on or after the publication date.';
    }
    if (!STATUSES.includes(input.status)) errors.status = 'Choose a valid status.';

    var file = input.attachmentFile;
    if (file) {
      if (file.size > MAX_FILE_BYTES) errors.attachment = 'Attachment must be 20 MB or smaller.';
      else if (file.type && ALLOWED_FILE_TYPES.indexOf(file.type) === -1) {
        errors.attachment = 'This file type is not supported. Use an image, PDF, text or office document.';
      }
    }
    return errors;
  }

  /* ---- Public API ------------------------------------------------------- */

  var api = {
    CATEGORIES: CATEGORIES,
    DEPARTMENTS: DEPARTMENTS,
    PRIORITIES: PRIORITIES,
    STATUSES: STATUSES,
    DEFAULT_PREFS: DEFAULT_PREFS,
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    ALLOWED_FILE_TYPES: ALLOWED_FILE_TYPES,

    init: function () {
      if (initialized) return;
      var storedNotices = storage.loadNotices();
      notices = Array.isArray(storedNotices)
        ? storedNotices.map(normalizeNotice).filter(Boolean)
        : [];
      var storedActivity = storage.loadActivity();
      activity = Array.isArray(storedActivity)
        ? storedActivity.map(normalizeActivity).filter(Boolean)
        : [];
      var storedPrefs = storage.loadPrefs();
      prefs = Object.assign({}, DEFAULT_PREFS);
      if (storedPrefs && typeof storedPrefs === 'object' && !Array.isArray(storedPrefs)) {
        Object.keys(DEFAULT_PREFS).forEach(function (key) {
          var value = storedPrefs[key];
          if (typeof value === typeof DEFAULT_PREFS[key]) prefs[key] = value;
        });
        prefs.theme = oneOf(prefs.theme, ['light', 'dark', 'system'], 'light');
        prefs.defaultSort = oneOf(prefs.defaultSort, ['newest', 'oldest', 'priority'], 'newest');
        prefs.rotationSeconds = Math.min(120, Math.max(4, Number(prefs.rotationSeconds) || 12));
      }
      seedIfNeeded();
      initialized = true;
    },

    subscribe: function (listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.push(listener);
      return function () {
        var index = listeners.indexOf(listener);
        if (index !== -1) listeners.splice(index, 1);
      };
    },

    emit: emit,
    list: function () { return notices.slice(); },
    get: function (id) {
      var index = findIndex(id);
      return index === -1 ? null : notices[index];
    },
    activity: function () { return activity.slice(); },
    prefs: function () { return Object.assign({}, prefs); },
    today: today,
    dateISO: dateISO,
    deriveStatus: deriveStatus,
    validate: validate,

    savePrefs: function (next) {
      var allowed = Object.keys(DEFAULT_PREFS);
      var updated = Object.assign({}, prefs);
      allowed.forEach(function (key) {
        if (next[key] !== undefined && typeof next[key] === typeof DEFAULT_PREFS[key]) updated[key] = next[key];
      });
      updated.theme = oneOf(updated.theme, ['light', 'dark', 'system'], 'light');
      updated.defaultSort = oneOf(updated.defaultSort, ['newest', 'oldest', 'priority'], 'newest');
      updated.rotationSeconds = Math.min(120, Math.max(4, Number(updated.rotationSeconds) || 12));
      prefs = updated;
      storage.savePrefs(prefs);
      emit();
      return api.prefs();
    },

    save: function (input) {
      var errors = validate(input || {});
      if (Object.keys(errors).length) return Promise.resolve({ ok: false, errors: errors });

      var warnings = [];
      var existing = input.id ? api.get(input.id) : null;
      var isNew = !existing;
      var now = new Date().toISOString();
      var status = input.status;
      var next = normalizeNotice({
        id: existing ? existing.id : uid(),
        title: str(input.title).trim(),
        description: str(input.description).trim(),
        category: input.category,
        department: input.department,
        priority: input.priority,
        author: str(input.author).trim(),
        publishDate: input.publishDate,
        expiryDate: input.expiryDate || '',
        status: status,
        pinned: status === 'Archived' ? false : input.pinned === true,
        attachment: existing && !input.removeAttachment ? existing.attachment : null,
        archivedFrom: existing ? existing.archivedFrom : 'Published',
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
        publishedAt: status === 'Published'
          ? (existing && existing.publishedAt ? existing.publishedAt : now)
          : null
      });

      var attachmentWork = Promise.resolve();
      if (input.attachmentFile) {
        var attachmentId = uid();
        var file = input.attachmentFile;
        attachmentWork = storage.putAttachment(attachmentId, file, {
          name: file.name, type: file.type, size: file.size
        }).then(function (stored) {
          if (!stored) {
            warnings.push('The attachment could not be stored locally; the notice was saved without it.');
            next.attachment = null;
          } else {
            next.attachment = { id: attachmentId, name: str(file.name, 200), type: str(file.type, 120), size: file.size };
          }
        });
      } else if (input.removeAttachment && existing && existing.attachment) {
        attachmentWork = storage.deleteAttachment(existing.attachment.id);
      }

      return attachmentWork.then(function () {
        if (isNew) notices.unshift(next);
        else notices[findIndex(next.id)] = next;
        log(isNew ? 'created' : 'updated', next);
        persist();
        emit();
        return { ok: true, notice: next, warnings: warnings, created: isNew };
      });
    },

    remove: function (id) {
      var index = findIndex(id);
      if (index === -1) return Promise.resolve(false);
      var notice = notices[index];
      var cleanup = notice.attachment ? storage.deleteAttachment(notice.attachment.id) : Promise.resolve(true);
      return cleanup.then(function () {
        notices.splice(findIndex(id), 1);
        activity = activity.filter(function (item) { return item.noticeId !== id; });
        log('deleted', notice);
        persist();
        emit();
        return true;
      });
    },

    duplicate: function (id) {
      var original = api.get(id);
      if (!original) return null;
      var now = new Date().toISOString();
      var copy = normalizeNotice(Object.assign({}, original, {
        id: uid(),
        title: str(original.title, MAX_TITLE - 8) + ' (Copy)',
        status: 'Draft',
        pinned: false,
        attachment: null,
        publishDate: today(),
        expiryDate: original.expiryDate > today() ? original.expiryDate : '',
        createdAt: now,
        updatedAt: now,
        publishedAt: null
      }));
      notices.unshift(copy);
      log('duplicated', copy);
      persist();
      emit();
      return copy;
    },

    togglePin: function (id) {
      var notice = api.get(id);
      if (!notice) return null;
      notice.pinned = !notice.pinned;
      notice.updatedAt = new Date().toISOString();
      log(notice.pinned ? 'pinned' : 'unpinned', notice);
      persist();
      emit();
      return notice;
    },

    setArchived: function (id, archived) {
      var notice = api.get(id);
      if (!notice) return null;
      if (archived) {
        notice.archivedFrom = notice.status === 'Draft' ? 'Draft' : 'Published';
        notice.status = 'Archived';
        notice.pinned = false;
      } else {
        notice.status = notice.archivedFrom === 'Draft' ? 'Draft' : 'Published';
      }
      notice.updatedAt = new Date().toISOString();
      log(archived ? 'archived' : 'restored', notice);
      persist();
      emit();
      return notice;
    },

    setStatus: function (id, status) {
      var notice = api.get(id);
      if (!notice || STATUSES.indexOf(status) === -1) return null;
      notice.status = status;
      notice.updatedAt = new Date().toISOString();
      notice.publishedAt = status === 'Published' ? (notice.publishedAt || new Date().toISOString()) : null;
      if (status === 'Archived') notice.pinned = false;
      log('status-' + status.toLowerCase(), notice);
      persist();
      emit();
      return notice;
    },

    /** Visible on the public board: published, within its publication window. */
    visible: function () {
      var todayISO = today();
      return notices.filter(function (notice) {
        return deriveStatus(notice, todayISO) === 'Published';
      }).sort(function (a, b) {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) return PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
        if (a.publishDate !== b.publishDate) return a.publishDate < b.publishDate ? 1 : -1;
        return String(b.createdAt).localeCompare(String(a.createdAt));
      });
    },

    filter: function (filters) {
      filters = filters || {};
      var todayISO = today();
      var query = str(filters.query).trim().toLowerCase();
      var items = notices.filter(function (notice) {
        var status = deriveStatus(notice, todayISO);
        if (filters.status && filters.status !== 'all') {
          if (filters.status === 'pinned') {
            if (!notice.pinned || status === 'Archived') return false;
          } else if (status !== filters.status) return false;
        }
        if (filters.category && filters.category !== 'all' && notice.category !== filters.category) return false;
        if (filters.department && filters.department !== 'all' && notice.department !== filters.department) return false;
        if (filters.priority && filters.priority !== 'all' && notice.priority !== filters.priority) return false;
        if (filters.dateFrom && notice.publishDate < filters.dateFrom) return false;
        if (filters.dateTo && notice.publishDate > filters.dateTo) return false;
        if (query) {
          var haystack = [notice.title, notice.description, notice.category, notice.department,
            notice.priority, notice.author, status].join(' ').toLowerCase();
          if (haystack.indexOf(query) === -1) return false;
        }
        return true;
      });

      var sort = oneOf(filters.sort, ['newest', 'oldest', 'priority'], 'newest');
      items.sort(function (a, b) {
        if (sort === 'oldest') return String(a.createdAt).localeCompare(String(b.createdAt));
        if (sort === 'priority') {
          var diff = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
          if (diff) return diff;
          return String(b.createdAt).localeCompare(String(a.createdAt));
        }
        return String(b.createdAt).localeCompare(String(a.createdAt));
      });
      return items;
    },

    stats: function () {
      var todayISO = today();
      var counts = { total: notices.length, published: 0, draft: 0, expired: 0, scheduled: 0, archived: 0, pinned: 0 };
      var categories = Object.create(null);
      var departments = Object.create(null);
      var priorities = Object.create(null);
      var trends = Object.create(null);
      var i;

      PRIORITIES.forEach(function (p) { priorities[p] = 0; });
      for (i = 0; i < notices.length; i += 1) {
        var notice = notices[i];
        var status = deriveStatus(notice, todayISO);
        counts[status.toLowerCase()] += 1;
        if (notice.pinned && status !== 'Archived') counts.pinned += 1;
        if (status !== 'Archived') {
          categories[notice.category] = (categories[notice.category] || 0) + 1;
          departments[notice.department] = (departments[notice.department] || 0) + 1;
        }
        priorities[notice.priority] = (priorities[notice.priority] || 0) + 1;
        if (notice.status !== 'Draft') {
          var month = str(notice.publishDate).slice(0, 7);
          trends[month] = (trends[month] || 0) + 1;
        }
      }

      var monthKeys = [];
      var now = new Date();
      now.setDate(1);
      for (i = 5; i >= 0; i -= 1) {
        var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        monthKeys.push(d.getFullYear() + '-' + pad(d.getMonth() + 1));
      }

      var upcoming = notices.filter(function (notice) {
        var status = deriveStatus(notice, todayISO);
        return status !== 'Archived' && status !== 'Expired' && status !== 'Draft' &&
          notice.expiryDate && notice.expiryDate >= todayISO;
      }).sort(function (a, b) {
        return a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : 0;
      }).slice(0, 6);

      function toArray(map) {
        return Object.keys(map).map(function (key) { return { label: key, value: map[key] }; })
          .sort(function (a, b) { return b.value - a.value || a.label.localeCompare(b.label); });
      }

      return {
        counts: counts,
        categories: toArray(categories),
        departments: toArray(departments),
        priorities: PRIORITIES.map(function (p) { return { label: p, value: priorities[p] || 0 }; }),
        trends: monthKeys.map(function (key) {
          var parts = key.split('-');
          var label = new Date(Number(parts[0]), Number(parts[1]) - 1, 1).toLocaleString(undefined, { month: 'short' });
          return { key: key, label: label, value: trends[key] || 0 };
        }),
        upcoming: upcoming,
        activity: activity.slice(0, 6)
      };
    },

    /** Replace all local application data with a validated backup object. */
    importBackup: function (payload) {
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.notices)) {
        return Promise.reject(new Error('This file is not a NoticeBoard backup.'));
      }
      var importedNotices = payload.notices.map(normalizeNotice).filter(Boolean);
      if (!importedNotices.length && payload.notices.length) {
        return Promise.reject(new Error('No valid notices were found in this backup.'));
      }
      var ids = Object.create(null);
      importedNotices.forEach(function (notice) {
        while (ids[notice.id]) notice.id = uid();
        ids[notice.id] = true;
      });
      var importedActivity = Array.isArray(payload.activity)
        ? payload.activity.map(normalizeActivity).filter(Boolean).slice(0, 120) : [];
      var attachments = Array.isArray(payload.attachments) ? payload.attachments : [];

      return storage.clearAttachments().then(function () {
        return Promise.all(attachments.map(function (item) {
          if (!item || typeof item.id !== 'string' || typeof item.dataUrl !== 'string') return Promise.resolve(false);
          return storage.putAttachmentFromBackup(item.id, item, item.dataUrl).catch(function () { return false; });
        }));
      }).then(function () {
        var importedAttachmentIds = Object.create(null);
        attachments.forEach(function (item) {
          if (item && typeof item.id === 'string') importedAttachmentIds[item.id] = true;
        });
        importedNotices.forEach(function (notice) {
          if (notice.attachment && !importedAttachmentIds[notice.attachment.id]) notice.attachment = null;
        });
        notices = importedNotices;
        activity = importedActivity;
        if (payload.prefs && typeof payload.prefs === 'object') api.savePrefs(payload.prefs);
        storage.markSeeded();
        persist();
        emit();
        return importedNotices.length;
      });
    },

    resetToSamples: function () {
      notices = sampleNotices();
      activity = [];
      storage.markSeeded();
      persist();
      emit();
      return notices.length;
    },

    clearAll: function () {
      notices = [];
      activity = [];
      return storage.clearAttachments().then(function () {
        storage.markSeeded();
        persist();
        emit();
      });
    }
  };

  NB.notices = api;
})(window);
