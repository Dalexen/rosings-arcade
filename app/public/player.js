/* ===========================================================================
   player.js — the games page on the games port: the bar's buttons (Restart,
   Full screen) and, for a Flash game, starting it in Ruffle. Must load
   BEFORE ruffle.js.

   A Flash game believes it still lives at its original address (for example
   http://www.example.com/games/fun.swf) and asks for its other files there.
   Ruffle fetches those files with the browser's fetch(), so we wrap fetch()
   to send any request for another website to this server instead, at
   /c/<game id>/<host>/<path>, where the saved copy is served from.
   =========================================================================== */
(function () {
  'use strict';

  // ---- The bar ----
  var stage = document.getElementById('stage');
  var fsButton = document.querySelector('[data-fullscreen]');
  if (stage && fsButton) {
    fsButton.addEventListener('click', function () {
      var go = stage.requestFullscreen || stage.webkitRequestFullscreen;   // the game area only, without the bar
      if (go) go.call(stage);
    });
  }
  var restart = document.querySelector('[data-restart]');
  if (restart) restart.addEventListener('click', function () { window.location.reload(); });
  // An HTML5 game: give it the keyboard once it has loaded.
  var frame = document.getElementById('game');
  if (frame) frame.addEventListener('load', function () { try { frame.focus(); } catch (e) { /* not important */ } });

  // ---- A Flash game ----
  var el = document.getElementById('player');
  if (!el) return;                                  // an HTML5 game: nothing more to do
  var id = el.getAttribute('data-id');             // the Flashpoint game id
  var launch = el.getAttribute('data-launch');     // the game's original address
  var base = launch.slice(0, launch.lastIndexOf('/') + 1); // its folder, for relative addresses

  // Where this server keeps the file at `address`. Our own files (Ruffle) are left alone.
  function local(address) {
    var u;
    try { u = new URL(address, base); } catch (e) { return address; }
    if (u.origin === location.origin) return address;
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return address;
    return '/c/' + id + '/' + u.hostname + u.pathname + u.search;
  }

  // Wrap fetch() so Ruffle's requests go through local().
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    if (typeof Request !== 'undefined' && input instanceof Request) return realFetch(new Request(local(input.url), input), init);
    return realFetch(local(String(input)), init);
  };

  // Ruffle's settings (see https://ruffle.rs). Our own copy of Ruffle, no
  // automatic replacing of <embed> tags, start straight away, let the game
  // go full screen, and ask before a game opens another website.
  window.RufflePlayer = window.RufflePlayer || {};
  window.RufflePlayer.config = {
    publicPath: '/ruffle/',
    polyfills: false,
    autoplay: 'on',
    unmuteOverlay: 'visible',
    letterbox: 'on',
    allowFullscreen: true,
    openUrlMode: 'confirm',
    warnOnUnsupportedContent: false,
    showSwfDownload: false,
    logLevel: 'warn',
  };

  // When the page (and ruffle.js) has loaded, make a player that fills the window and start the game.
  window.addEventListener('load', function () {
    if (!window.RufflePlayer || !window.RufflePlayer.newest) {
      el.innerHTML = '<p>Ruffle didn\u2019t load. Reload the page to try again.</p>';
      return;
    }
    var player = window.RufflePlayer.newest().createPlayer();
    player.style.width = '100%';
    player.style.height = '100%';
    el.appendChild(player);
    // The game file's own address is given; fetch() above sends it to our copy.
    player.ruffle().load({ url: launch, base: base, allowScriptAccess: false }).catch(function (e) {
      el.innerHTML = '';
      var p = document.createElement('p');
      p.textContent = 'This game could not be started: ' + (e && e.message ? e.message : e);
      el.appendChild(p);
    });
  });
})();
