/* ==========================================================================
   storage.js — persistence boundary.
   LocalStorage: notice metadata, preferences, activity, seed marker.
   IndexedDB: larger binary attachments (with a small-file LocalStorage fallback).
   Nothing in this project talks to a network or external service.
   ========================================================================== */
(function (global) {
  'use strict';

  var NB = global.NB || (global.NB = {});
  var PREFIX = 'noticeboard.v1.';
  var KEYS = {
    notices: 'notices',
    prefs: 'prefs',
    activity: 'activity',
    seeded: 'seeded'
  };
  var ATTACH_PREFIX = PREFIX + 'attachment.';
  var MAX_FALLBACK_BYTES = 1.5 * 1024 * 1024;

  var memory = Object.create(null);
  var localStorageReady = true;
  var corruptedKeys = [];

  try {
    var probe = PREFIX + '__probe';
    global.localStorage.setItem(probe, '1');
    global.localStorage.removeItem(probe);
  } catch (error) {
    localStorageReady = false;
  }

  function read(key, fallback) {
    if (!localStorageReady) {
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : fallback;
    }
    try {
      var raw = global.localStorage.getItem(PREFIX + key);
      if (raw === null || raw === undefined) return fallback;
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (error) {
      if (corruptedKeys.indexOf(key) === -1) corruptedKeys.push(key);
      /* Corrupted data is ignored, never allowed to break startup. */
      return fallback;
    }
  }

  function write(key, value) {
    memory[key] = value;
    if (!localStorageReady) return false;
    try {
      global.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch (error) {
      /* Quota exceeded or storage disabled: keep an in-memory copy for this session. */
      return false;
    }
  }

  function remove(key) {
    delete memory[key];
    if (!localStorageReady) return;
    try { global.localStorage.removeItem(PREFIX + key); } catch (error) { /* no-op */ }
  }

  /* ---- Blob helpers ---------------------------------------------------- */

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      if (!blob || typeof blob.arrayBuffer !== 'function') {
        reject(new Error('Unsupported attachment data.'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('Could not read attachment.')); };
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    return new Promise(function (resolve, reject) {
      if (typeof dataUrl !== 'string' || !/^data:[^;]+;base64,/.test(dataUrl)) {
        reject(new Error('Invalid embedded attachment.'));
        return;
      }
      var parts = dataUrl.split(',');
      var meta = parts[0].slice(5, -7); /* strip "data:" and ";base64" */
      var binary;
      try {
        if (typeof atob === 'function') {
          var raw = atob(parts.slice(1).join(','));
          var bytes = new Uint8Array(raw.length);
          for (var i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
          binary = bytes;
        } else if (global.Buffer) {
          binary = new Uint8Array(global.Buffer.from(parts.slice(1).join(','), 'base64'));
        } else {
          throw new Error('No base64 decoder available.');
        }
      } catch (error) {
        reject(error);
        return;
      }
      resolve(new Blob([binary], { type: meta || 'application/octet-stream' }));
    });
  }

  /* ---- IndexedDB attachment store -------------------------------------- */

  var dbPromise = null;

  function openDatabase() {
    if (!global.indexedDB) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      var request;
      try {
        request = global.indexedDB.open('noticeboard-attachments', 1);
      } catch (error) {
        resolve(null);
        return;
      }
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { resolve(null); };
      request.onblocked = function () { resolve(null); };
    });
    return dbPromise;
  }

  function idbRequest(storeName, mode, action) {
    return openDatabase().then(function (db) {
      if (!db) return Promise.reject(new Error('IndexedDB unavailable.'));
      return new Promise(function (resolve, reject) {
        var tx;
        try {
          tx = db.transaction(storeName, mode);
          var request = action(tx.objectStore(storeName));
          request.onsuccess = function () { resolve(request.result); };
          request.onerror = function () { reject(request.error || new Error('Attachment store error.')); };
          tx.onerror = function () { reject(tx.error || new Error('Attachment transaction failed.')); };
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  function normalizeAttachment(record, fallback) {
    if (!record) return null;
    return {
      id: record.id || fallback.id,
      name: String(record.name || fallback.name || 'attachment'),
      type: String(record.type || fallback.type || 'application/octet-stream'),
      size: Number(record.size || fallback.size || 0),
      blob: record.blob || null
    };
  }

  var api = {
    KEYS: KEYS,
    PREFIX: PREFIX,
    available: function () { return localStorageReady; },
    corruptedKeys: function () { return corruptedKeys.slice(); },

    read: read,
    write: write,
    remove: remove,

    loadNotices: function () { return read(KEYS.notices, []); },
    saveNotices: function (notices) { return write(KEYS.notices, notices); },
    loadPrefs: function () { return read(KEYS.prefs, {}); },
    savePrefs: function (prefs) { return write(KEYS.prefs, prefs); },
    loadActivity: function () { return read(KEYS.activity, []); },
    saveActivity: function (items) { return write(KEYS.activity, items); },
    wasSeeded: function () { return read(KEYS.seeded, false) === true; },
    markSeeded: function () { write(KEYS.seeded, true); },
    clearSeeded: function () { remove(KEYS.seeded); },

    blobToDataUrl: blobToDataUrl,
    dataUrlToBlob: dataUrlToBlob,

    putAttachment: function (id, blob, meta) {
      meta = meta || {};
      var record = {
        id: String(id),
        name: String(meta.name || 'attachment'),
        type: String(meta.type || blob.type || 'application/octet-stream'),
        size: Number(meta.size || blob.size || 0),
        blob: blob,
        updatedAt: new Date().toISOString()
      };
      return idbRequest('files', 'readwrite', function (store) { return store.put(record); })
        .then(function () { return true; })
        .catch(function () {
          /* Fallback: only small files, encoded as a data URL in LocalStorage. */
          if (blob.size > MAX_FALLBACK_BYTES) return false;
          return blobToDataUrl(blob).then(function (dataUrl) {
            return write(ATTACH_PREFIX + String(id), {
              id: String(id), name: record.name, type: record.type,
              size: record.size, dataUrl: dataUrl
            });
          }).catch(function () { return false; });
        });
    },

    getAttachment: function (id) {
      var key = ATTACH_PREFIX + String(id);
      return idbRequest('files', 'readonly', function (store) { return store.get(String(id)); })
        .then(function (record) {
          if (record && record.blob) return normalizeAttachment(record, { id: id });
          throw new Error('Not in IndexedDB.');
        })
        .catch(function () {
          var stored = read(key, null);
          if (!stored || typeof stored.dataUrl !== 'string') return null;
          return dataUrlToBlob(stored.dataUrl).then(function (blob) {
            return normalizeAttachment({
              id: stored.id, name: stored.name, type: stored.type,
              size: stored.size, blob: blob
            }, { id: id });
          }).catch(function () { return null; });
        });
    },

    getAllAttachments: function () {
      var records = [];
      return idbRequest('files', 'readonly', function (store) { return store.getAll(); })
        .then(function (rows) {
          (rows || []).forEach(function (row) {
            if (row && row.blob) records.push(normalizeAttachment(row, {}));
          });
          return records;
        })
        .catch(function () { return []; })
        .then(function (fromIdb) {
          var ids = Object.create(null);
          fromIdb.forEach(function (row) { ids[row.id] = true; });
          /* Merge any LocalStorage fallbacks that are not already present. */
          var keys = [];
          try {
            for (var i = 0; i < global.localStorage.length; i += 1) {
              var key = global.localStorage.key(i);
              if (key && key.indexOf(ATTACH_PREFIX) === 0) keys.push(key);
            }
          } catch (error) { /* storage unavailable */ }
          return Promise.all(keys.map(function (key) {
            var stored = read(key.slice(PREFIX.length), null);
            if (!stored || ids[stored.id]) return null;
            return dataUrlToBlob(stored.dataUrl).then(function (blob) {
              return normalizeAttachment({
                id: stored.id, name: stored.name, type: stored.type, size: stored.size, blob: blob
              }, {});
            }).catch(function () { return null; });
          })).then(function (extras) {
            return fromIdb.concat(extras.filter(Boolean));
          });
        });
    },

    putAttachmentFromBackup: function (id, meta, dataUrl) {
      return dataUrlToBlob(dataUrl).then(function (blob) {
        return api.putAttachment(id, blob, {
          name: meta.name, type: meta.type || blob.type, size: blob.size
        });
      });
    },

    deleteAttachment: function (id) {
      var key = ATTACH_PREFIX + String(id);
      if (!localStorageReady) delete memory[key];
      else {
        try { global.localStorage.removeItem(key); } catch (error) { /* no-op */ }
      }
      return idbRequest('files', 'readwrite', function (store) { return store.delete(String(id)); })
        .then(function () { return true; })
        .catch(function () { return false; });
    },

    clearAttachments: function () {
      var keys = [];
      try {
        for (var i = 0; i < global.localStorage.length; i += 1) {
          var key = global.localStorage.key(i);
          if (key && key.indexOf(ATTACH_PREFIX) === 0) keys.push(key);
        }
      } catch (error) { /* no-op */ }
      keys.forEach(function (key) {
        try { global.localStorage.removeItem(key); } catch (error) { /* no-op */ }
        delete memory[key];
      });
      return idbRequest('files', 'readwrite', function (store) { return store.clear(); })
        .then(function () { return true; })
        .catch(function () { return false; });
    },

    localStorageBytes: function () {
      var total = 0;
      try {
        for (var i = 0; i < global.localStorage.length; i += 1) {
          var key = global.localStorage.key(i);
          if (key && key.indexOf(PREFIX) === 0) {
            total += (key.length + (global.localStorage.getItem(key) || '').length) * 2;
          }
        }
      } catch (error) { /* no-op */ }
      return total;
    }
  };

  NB.storage = api;
})(window);
