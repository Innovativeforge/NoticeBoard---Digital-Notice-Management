/* ==========================================================================
   settings.js — preferences, export/import, storage information and help.
   ========================================================================== */
(function (global) {
  'use strict';

  var NB = global.NB || (global.NB = {});
  var root = null;

  function esc(value) { return NB.ui.esc(value); }
  function icon(name, cls) { return NB.ui.icon(name, cls || 'icon'); }

  function option(value, label, selected) {
    return '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
  }

  function csvCell(value) {
    var text = value === null || value === undefined ? '' : String(value);
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function exportCSV() {
    var headers = ['ID', 'Title', 'Description', 'Category', 'Department', 'Priority', 'Author',
      'Publication date', 'Expiry date', 'Status', 'Pinned', 'Attachment', 'Created', 'Updated'];
    var rows = NB.notices.list().map(function (notice) {
      return [notice.id, notice.title, notice.description, notice.category, notice.department,
        notice.priority, notice.author, notice.publishDate, notice.expiryDate,
        NB.notices.deriveStatus(notice), notice.pinned ? 'Yes' : 'No',
        notice.attachment ? notice.attachment.name : '', notice.createdAt, notice.updatedAt];
    });
    var csv = [headers.map(csvCell).join(',')].concat(rows.map(function (row) {
      return row.map(csvCell).join(',');
    })).join('\r\n');
    NB.ui.downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), 'noticeboard-notices.csv');
    NB.ui.toast('CSV export downloaded.', 'success', 'Export complete');
  }

  function exportJSON(button) {
    var original = button ? button.innerHTML : '';
    if (button) {
      button.disabled = true;
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span> Preparing…';
    }
    NB.storage.getAllAttachments().then(function (attachments) {
      return Promise.all(attachments.map(function (item) {
        return NB.storage.blobToDataUrl(item.blob).then(function (dataUrl) {
          return { id: item.id, name: item.name, type: item.type, size: item.size, dataUrl: dataUrl };
        }).catch(function () { return null; });
      })).then(function (encoded) {
        return {
          format: 'noticeboard-backup',
          version: 1,
          exportedAt: new Date().toISOString(),
          prefs: NB.notices.prefs(),
          notices: NB.notices.list(),
          activity: NB.notices.activity(),
          attachments: encoded.filter(Boolean)
        };
      });
    }).then(function (backup) {
      NB.ui.downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
        'noticeboard-backup-' + NB.notices.today() + '.json');
      NB.ui.toast('JSON backup downloaded. Store it somewhere safe.', 'success', 'Backup complete');
    }).catch(function () {
      NB.ui.toast('The backup could not be created.', 'error', 'Export failed');
    }).then(function () {
      if (button) {
        button.disabled = false;
        button.innerHTML = original;
      }
    });
  }

  function importJSON() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      if (file.size > 60 * 1024 * 1024) {
        NB.ui.toast('Backup files larger than 60 MB are not supported.', 'error', 'File too large');
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var payload;
        try {
          payload = JSON.parse(String(reader.result || ''));
        } catch (error) {
          NB.ui.toast('That file is not valid JSON.', 'error', 'Import failed');
          return;
        }
        NB.ui.confirm({
          title: 'Replace local data?',
          message: 'Importing this backup replaces all notices, preferences and attachments currently stored in this browser. Continue?',
          confirmLabel: 'Replace data',
          danger: true
        }).then(function (confirmed) {
          if (!confirmed) return;
          NB.notices.importBackup(payload).then(function (count) {
            render();
            NB.ui.applyTheme();
            NB.ui.toast(count + ' notice' + (count === 1 ? '' : 's') + ' restored from the backup.', 'success', 'Import complete');
          }).catch(function (error) {
            NB.ui.toast(error.message || 'This backup could not be imported.', 'error', 'Import failed');
          });
        });
      };
      reader.onerror = function () { NB.ui.toast('The file could not be read.', 'error', 'Import failed'); };
      reader.readAsText(file);
    });
    input.click();
  }

  function render() {
    if (!root) return;
    var prefs = NB.notices.prefs();
    var bytes = NB.storage.localStorageBytes();
    var available = NB.storage.available();
    var corrupted = NB.storage.corruptedKeys();

    root.innerHTML =
      '<div class="section-head"><div><h2>Preferences &amp; data</h2><p>Configure the board and manage the data held in this browser.</p></div></div>' +
      '<div class="settings-grid"><div class="settings-stack">' +

      '<section class="card"><div class="card-head"><h2>Appearance &amp; display</h2></div><div class="card-body">' +
      '<div class="setting-row"><span class="setting-copy"><strong>Theme</strong><span>Light, dark, or follow your system preference.</span></span>' +
      '<span class="setting-control"><select class="select" id="set-theme">' +
      option('light', 'Light', prefs.theme) + option('dark', 'Dark', prefs.theme) + option('system', 'System', prefs.theme) +
      '</select></span></div>' +
      '<div class="setting-row"><span class="setting-copy"><strong>Organisation name</strong><span>Shown in the public display header.</span></span>' +
      '<span class="setting-control"><input class="input" id="set-org" maxlength="70" value="' + esc(prefs.orgName) + '"></span></div>' +
      '<div class="setting-row"><span class="setting-copy"><strong>Tagline</strong><span>A short subtitle beneath the name.</span></span>' +
      '<span class="setting-control"><input class="input" id="set-tagline" maxlength="90" value="' + esc(prefs.tagline) + '"></span></div>' +
      '<div class="setting-row"><span class="setting-copy"><strong>Rotation interval</strong><span>Seconds between highlighted notices.</span></span>' +
      '<span class="setting-control"><input class="input mono" id="set-rotation" type="number" min="4" max="120" step="1" value="' + esc(prefs.rotationSeconds) + '"></span></div>' +
      '<div class="setting-row"><span class="setting-copy"><strong>Live clock</strong><span>Show the current time and date on the board.</span></span>' +
      '<span class="setting-control"><label class="check"><input type="checkbox" id="set-clock"' + (prefs.showClock ? ' checked' : '') + '> Enabled</label></span></div>' +
      '<div class="setting-row"><span class="setting-copy"><strong>Default notice sort</strong><span>Applied when opening the notice list.</span></span>' +
      '<span class="setting-control"><select class="select" id="set-sort">' +
      option('newest', 'Newest first', prefs.defaultSort) + option('oldest', 'Oldest first', prefs.defaultSort) +
      option('priority', 'Priority', prefs.defaultSort) + '</select></span></div>' +
      '</div></section>' +

      '<section class="card"><div class="card-head"><h2>Data management</h2></div><div class="card-body">' +
      '<p class="muted text-sm" style="margin-bottom:16px">Backups include notices, preferences, activity history and attachments. Importing replaces everything on this device.</p>' +
      '<div class="data-actions">' +
      '<button class="btn btn-primary" type="button" id="export-json">' + icon('download') + 'Export JSON backup</button>' +
      '<button class="btn" type="button" id="import-json">' + icon('upload') + 'Restore from JSON</button>' +
      '<button class="btn" type="button" id="export-csv">' + icon('download') + 'Export CSV</button>' +
      '</div><div class="divider"></div>' +
      '<div class="data-actions">' +
      '<button class="btn" type="button" id="reset-samples">' + icon('restore') + 'Reload sample notices</button>' +
      '<button class="btn btn-danger" type="button" id="clear-all">' + icon('trash') + 'Clear all data</button>' +
      '</div></div></section></div>' +

      '<div class="settings-stack">' +
      '<section class="card"><div class="card-head"><h2>Storage on this device</h2></div><div class="card-body">' +
      '<ul class="storage-list">' +
      '<li><span>Browser storage</span><b>' + (available ? 'Available' : 'Unavailable (session only)') + '</b></li>' +
      '<li><span>Metadata used</span><b class="mono">' + esc(NB.ui.bytes(bytes)) + '</b></li>' +
      '<li><span>Corrupted entries detected</span><b>' + corrupted.length + '</b></li>' +
      '<li><span>Notices</span><b>' + NB.notices.list().length + '</b></li>' +
      '</ul><div class="divider"></div>' +
      '<div class="info-note">' + icon('info', 'icon icon-sm') +
      '<span><strong>Local-only data.</strong> Notices are saved in this browser on this device. They do not sync between devices, browsers or accounts, and they are <strong>not automatically backed up</strong>. Clearing browser data can remove them permanently. Export a JSON backup to keep a copy.</span></div>' +
      '</div></section>' +

      '<section class="card"><div class="card-head"><h2>Using the board</h2></div><div class="card-body">' +
      '<ul class="storage-list">' +
      '<li><span>New notice</span><b class="mono">N</b></li>' +
      '<li><span>Focus search</span><b class="mono">/</b></li>' +
      '<li><span>Close dialog</span><b class="mono">Esc</b></li>' +
      '<li><span>Leave public display</span><b class="mono">Alt + Shift + D</b></li>' +
      '</ul><p class="muted text-sm" style="margin-top:14px">The public display intentionally has no administration controls. Use the shortcut above or your browser back button to return to the dashboard. After the first load, the app shell is cached for offline use where the browser allows service workers.</p>' +
      '</div></section></div></div>';

    root.querySelector('#set-theme').addEventListener('change', function (event) {
      NB.notices.savePrefs({ theme: event.target.value });
      NB.ui.applyTheme();
      NB.ui.toast('Theme updated.', 'success', 'Preferences');
    });
    root.querySelector('#set-sort').addEventListener('change', function (event) {
      NB.notices.savePrefs({ defaultSort: event.target.value });
      NB.ui.toast('Default sort updated.', 'success', 'Preferences');
    });
    root.querySelector('#set-org').addEventListener('change', function (event) {
      NB.notices.savePrefs({ orgName: event.target.value.trim().slice(0, 70) || 'Notice Board' });
      NB.ui.toast('Organisation name saved.', 'success', 'Preferences');
    });
    root.querySelector('#set-tagline').addEventListener('change', function (event) {
      NB.notices.savePrefs({ tagline: event.target.value.trim().slice(0, 90) || 'Official Notice Board' });
      NB.ui.toast('Tagline saved.', 'success', 'Preferences');
    });
    root.querySelector('#set-rotation').addEventListener('change', function (event) {
      var value = Math.min(120, Math.max(4, Number(event.target.value) || 12));
      event.target.value = value;
      NB.notices.savePrefs({ rotationSeconds: value });
      NB.ui.toast('Rotation interval saved.', 'success', 'Preferences');
    });
    root.querySelector('#set-clock').addEventListener('change', function (event) {
      NB.notices.savePrefs({ showClock: event.target.checked });
      NB.ui.toast('Clock setting saved.', 'success', 'Preferences');
    });
    root.querySelector('#export-json').addEventListener('click', function (event) {
      exportJSON(event.currentTarget);
    });
    root.querySelector('#import-json').addEventListener('click', importJSON);
    root.querySelector('#export-csv').addEventListener('click', exportCSV);
    root.querySelector('#reset-samples').addEventListener('click', function () {
      NB.ui.confirm({
        title: 'Reload sample notices?',
        message: 'Your current notices will be replaced with the original sample set. This cannot be undone unless you have a backup.',
        confirmLabel: 'Reload samples',
        danger: true
      }).then(function (confirmed) {
        if (!confirmed) return;
        var count = NB.notices.resetToSamples();
        render();
        NB.ui.toast(count + ' sample notices loaded.', 'success', 'Done');
      });
    });
    root.querySelector('#clear-all').addEventListener('click', function () {
      NB.ui.confirm({
        title: 'Clear all local data?',
        message: 'This permanently deletes every notice, attachment, preference and activity entry stored in this browser. Export a backup first if you need a copy.',
        confirmLabel: 'Delete everything',
        danger: true
      }).then(function (confirmed) {
        if (!confirmed) return;
        NB.notices.clearAll().then(function () {
          render();
          NB.ui.applyTheme();
          NB.ui.toast('All local data was cleared.', 'success', 'Done');
        });
      });
    });
  }

  function init(element) {
    root = element;
    return api;
  }

  var api = { init: init, render: render, exportJSON: exportJSON };
  NB.settings = api;
})(window);
