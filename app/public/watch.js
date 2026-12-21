/* watch.js — added to the top of an HTML5 game's page (on the games port).
   It only notes the game's script errors for the Arcade bar around it
   (player.js), which explains a game that doesn't start instead of leaving
   a black window. It changes nothing in the game. */
(function () {
  'use strict';
  try {
    var p = window.parent;
    if (!p || p === window) return;
    var list = p.__arcadeErrors = p.__arcadeErrors || [];
    window.addEventListener('error', function (e) { if (list.length < 50) list.push(String((e && e.message) || 'error')); }, true);
  } catch (e) { /* not inside the Arcade's games page */ }
})();
