/* ===========================================================================
   app.js — the little bit of scripting the arcade's pages need:
     • "Are you sure?" questions on Remove buttons
     • live progress bars while games download
     • the Full screen and Restart buttons on the Play page
     • title suggestions under the search box
   Everything works without it except the live bars (reload to update) and
   the two player buttons.
   =========================================================================== */
(function () {
  'use strict';

  // Forms with data-confirm="question" ask before they submit.
  document.addEventListener('submit', function (e) {
    var q = e.target.getAttribute && e.target.getAttribute('data-confirm');
    if (q && !window.confirm(q)) e.preventDefault();
  });

  // ---- Starting a game ----
  // The "Starting…" page: go on to the game's page (on the games port) at once.
  // replace() keeps this in-between page out of the Back button's history.
  var go = document.querySelector('[data-go]');
  if (go) window.location.replace(go.href);

  // ---- Progress bars ----
  // Any element with data-progress-for="<id>" shows a game's download state.
  // While any of them is busy, ask the server every 1.5 seconds and update.
  function busyIds() {
    var ids = [];
    document.querySelectorAll('[data-progress-for]').forEach(function (el) {
      // data-state is set by the server: only waiting and downloading games need watching.
      if (/^(queued|downloading)$/.test(el.getAttribute('data-state') || '')) ids.push(el.getAttribute('data-progress-for'));
    });
    return ids.filter(function (v, i, a) { return v && a.indexOf(v) === i; });
  }
  function poll() {
    var ids = busyIds();
    if (!ids.length) return;
    fetch('/api/progress?ids=' + encodeURIComponent(ids.join(',')), { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var reload = false;
        ids.forEach(function (id) {
          var d = data[id];
          if (!d) return;
          // Finished or failed: reload so the page shows Play / the problem.
          if (d.status === 'ready' || d.status === 'error' || d.status === 'none') { reload = true; return; }
          document.querySelectorAll('[data-progress-for="' + id + '"]').forEach(function (el) {
            if (d.status !== 'downloading') return;
            if (!el.classList.contains('ra-busy')) {
              // Swap a "Waiting" pill for a bar once the download starts.
              el.outerHTML = '<div class="ra-busy" data-state="downloading" data-progress-for="' + id + '"><div class="cl-progress blue"><i></i></div><span class="cl-small cl-muted" data-progress-text></span></div>';
              return;
            }
            var bar = el.querySelector('.cl-progress > i');
            var text = el.querySelector('[data-progress-text]');
            if (bar) bar.style.width = d.progress + '%';
            if (text) text.textContent = 'Downloading ' + d.progress + '%';
          });
        });
        if (reload) window.location.reload();
        else setTimeout(poll, 1500);
      })
      .catch(function () { setTimeout(poll, 5000); });
  }
  if (busyIds().length) setTimeout(poll, 1000);

  // ---- Search suggestions ----
  // As you type in the search box, ask the server for matching titles and
  // offer them in the box's drop-down list (a <datalist>).
  var box = document.querySelector('[data-suggest]');
  var list = document.getElementById('ra-suggest');
  if (box && list && window.fetch) {
    var timer = null;
    var asked = '';
    box.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var q = box.value.trim();
        if (q.length < 2 || q === asked) return;
        asked = q;
        fetch('/api/suggest?q=' + encodeURIComponent(q), { credentials: 'same-origin' })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (box.value.trim() !== q) return;        // they kept typing: a newer answer is coming
            list.textContent = '';
            (d.titles || []).forEach(function (t) {
              var o = document.createElement('option');
              o.value = t.title;                       // text only: never treated as HTML
              list.appendChild(o);
            });
          })
          .catch(function () { /* suggestions are optional */ });
      }, 300);
    });
  }

})();
