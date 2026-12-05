/*
 * Relais for ensembles: the conductor's setlists, kept on the server as well as in the browser.
 * Copyright (c) 2026 Elnath Project (Alessandro Ciccarelli)
 * Released under the GNU General Public License, version 3 or later: see the LICENSE file.
 *
 * The editor keeps the setlists in the browser (localStorage, key relais-library-v1). In the web
 * version, for a logged-in conductor, this file keeps a copy on the server (api.php, actions
 * library and library_save), so every browser where the conductor logs in finds the same setlists.
 * Used by the editor in conductor mode (app/index.html) and by the conductor's page; never in the
 * Android app, where the setlists stay on the phone.
 *
 * If the server's copy has not changed since this browser last saw it, this browser's setlists
 * replace it (edits and deletions included). If another device saved in the meantime, the result
 * holds the server's setlists followed by those this browser made or changed since it last saw
 * the server's copy. A setlist this browser had already seen on the server and that is no longer
 * there was deleted on another device, and is not brought back. A setlist changed on two devices
 * at once is kept in both versions: delete the one that is not wanted.
 * Edits made while a save is on its way are never overwritten by the server's answer: they are
 * sent right after.
 */
'use strict';
window.RelaisLib = (() => {
  const STORE = 'relais-library-v1';
  const api = new URL('../api.php', document.currentScript ? document.currentScript.src : location.href).href;
  const token = () => { try { return sessionStorage.getItem('relais.token') || localStorage.getItem('relais.token'); } catch (e) { return null; } };

  // the setlists without what only this browser uses (ids): the form compared and sent to the server
  const strip = lib => ({ setlists: ((lib && Array.isArray(lib.setlists)) ? lib.setlists : []).map(l => ({
    name: l.name, pieces: (l.pieces || []).map(w => ({ name: w.name,
      segments: (w.segments || []).map(s => s.t === 'timer' ? { t: 'timer', bg: s.bg, fg: s.fg } : { s: s.s, bg: s.bg, fg: s.fg }) })) })) });
  const key = x => JSON.stringify(x);
  // the two example setlists the editor creates in a browser that has none: not the conductor's work
  const EXAMPLE = '[["Setlist 1",[["Piece 1",[450,300,900,224]],["Piece 2",[276,416,194]]]],["Setlist 2",[]]]';
  const isEmpty = lib => !lib.setlists.length
    || key(lib.setlists.map(l => [l.name, l.pieces.map(w => [w.name, w.segments.map(s => s.s)])])) === EXAMPLE;
  // setlists of the server's copy as this browser last saw it (persistent): tells new from deleted elsewhere
  const KNOWN = 'relais.library.known';
  let known = new Set();
  try { known = new Set(JSON.parse(localStorage.getItem(KNOWN) || '[]')); } catch (e) {}
  const remember = server => { known = new Set(server.setlists.map(key)); try { localStorage.setItem(KNOWN, JSON.stringify([...known])); } catch (e) {} };
  const merge = (server, local) => {
    const have = new Set(server.setlists.map(key));
    return { setlists: server.setlists.concat(local.setlists.filter(l => !have.has(key(l)) && !known.has(key(l)))) };
  };
  const readLocal = () => { try { return strip(JSON.parse(localStorage.getItem(STORE) || 'null')); } catch (e) { return strip(null); } };

  let rev = 0;         // version of the server's copy this browser last saw
  let synced = null;   // key of the server's copy as last seen (null: unknown)
  let setLocal = null; // how the page takes a new library: (stripped library) => void
  let onStatus = () => {};
  let pushing = null, again = false, timer = 0;
  let pulled = false;  // nothing is sent before the server's copy has been read once

  async function call(a, extra) {
    const t = token(); if (!t) return null;
    const r = await fetch(api + '?a=' + a, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
                                             body: JSON.stringify({ token: t, ...extra }) });
    if (r.status === 413) return { type: 'too-large' };
    const j = await r.json();
    return j && j.type === 'library' ? j : null;
  }
  function adopt(lib) { if (key(lib) !== key(readLocal()) && setLocal) setLocal(lib); }

  // read the server's copy and bring this browser in line; this browser's own setlists go to the server too
  async function pull() {
    if (pushing) return;
    try {
      const j = await call('library', {}); if (!j) return;
      rev = j.rev;
      const local0 = readLocal(), local = isEmpty(local0) ? strip(null) : local0, server = j.library ? strip(j.library) : null;
      synced = server ? key(server) : null;
      // the server unchanged since this browser last saw it: this browser's changes simply go there
      const unchanged = server && known.size === server.setlists.length && server.setlists.every(l => known.has(key(l)));
      const result = server ? (isEmpty(local) ? server : unchanged ? local : merge(server, local)) : (isEmpty(local) ? null : local);
      if (server) remember(server);
      pulled = true;
      if (!result) return;
      adopt(result);
      if (key(result) !== synced) await push();
      else onStatus('saved');
    } catch (e) { onStatus('offline'); }
  }
  // send this browser's setlists; if another device saved in the meantime, merge and send again
  async function push() {
    if (!pulled) return;
    if (pushing) { again = true; return pushing; }
    pushing = (async () => {
      for (let tries = 0; tries < 3; tries++) {
        const lib = readLocal();
        if (key(lib) === synced || (isEmpty(lib) && synced === null)) { onStatus('saved'); return; }
        let j;
        try { j = await call('library_save', { library: lib, base: rev }); } catch (e) { onStatus('offline'); return; }
        if (!j) { onStatus('offline'); return; }
        if (j.type === 'too-large') { onStatus('too-large'); return; }
        rev = j.rev; synced = key(strip(j.library));
        const now = readLocal(); // edited again while the request was on its way?
        if (!j.conflict) {
          remember(strip(j.library));
          if (key(now) === key(lib)) adopt(strip(j.library)); // the server's cleaned copy (names cut, values in range)
          else again = true;                                   // newer edits: sent next, never overwritten
          onStatus('saved'); return;
        }
        adopt(merge(strip(j.library), now)); remember(strip(j.library));
      }
    })();
    try { await pushing; } finally { pushing = null; }
    if (again) { again = false; return push(); }
  }

  return {
    strip,
    // page: setLocal(lib) applies a library coming from the server; status(s): 'saved', 'offline', 'too-large'
    // canPull(): whether the page can take a new library now (the editor cannot while a piece is open)
    start(opts) {
      if (setLocal) return pull();
      setLocal = opts.setLocal; onStatus = opts.status || onStatus;
      const canPull = opts.canPull || (() => true);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && canPull()) pull(); });
      return pull();
    },
    // the page saved its setlists in this browser: they follow to the server shortly after
    changed() { clearTimeout(timer); timer = setTimeout(push, 800); },
    pull,
  };
})();
