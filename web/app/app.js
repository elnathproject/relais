/*
 * Relais: the app itself (setlists, editor, player). The same file runs in the Android app
 * (as an asset, see app/build.gradle.kts) and in the web version for ensembles, where it is the
 * conductor's editor of setlists (web/app/, opened from director.html).
 * Copyright (c) 2026 Elnath Project (Alessandro Ciccarelli)
 * Released under the GNU General Public License, version 3 or later: see the LICENSE file.
 */
(() => {
  const $ = id => document.getElementById(id);
  const body = document.body;

  // ---- conductor mode: in the web version this page is the conductor's editor of setlists ----
  // director.html opens it with ?conductor, and the mode lasts for that browser tab. There ▶ and
  // Start do not open the local player: they hand the piece over to the conductor's page, which
  // sends its title to every display. Never in the Android app.
  const CONDUCTOR = (() => {
    if (window.Android) return false;
    try {
      if (new URLSearchParams(location.search).has('conductor')) sessionStorage.setItem('relais.conductor', '1');
      return sessionStorage.getItem('relais.conductor') === '1';
    } catch (e) { return false; }
  })();
  function handOver(f, asList) {
    try { localStorage.setItem('relais.conductor.play', JSON.stringify({ li: lib.setlists.indexOf(f.l), i: f.i, list: !!asList, at: Date.now() })); } catch (e) {}
    location.href = '../director.html';
  }

  // ================= Data =================
  // library = { setlists: [ { id, name, pieces: [ { id, name, segments: [ section… ] } ] } ] }
  // A section is a countdown {s, bg, fg} or a timer {t: 'timer', bg, fg}: a timer counts up from 0:00
  // and has no end of its own; the performer moves on to the next section (right pedal held 2 s).
  // In the player a setlist is played in order: at the end of a piece the title of the next one appears.
  // (Until 0.4.1 setlists and pieces were called worklists and works.)
  // s = length in seconds; bg, fg = background and digit colours (#rrggbb).
  const STORE = 'relais-library-v1';
  const FORMAT = 'relais-setlists';
  const MAX_S = 999 * 60 + 59, MAX_SEGS = 99, MAX_NAME = 60;
  // background / digit pairs offered in the editor; new countdowns take them in turn so they differ at a glance
  // (consecutive pairs never share the background)
  const PAIRS = [
    ['#0d0f10', '#f2a541'], ['#0b1a33', '#6fb7ff'], ['#3a0d12', '#f3efe6'], ['#14301f', '#4cff7a'],
    ['#2a0f33', '#ff6ad5'], ['#f3efe6', '#111111'], ['#ffe45c', '#111111'], ['#9fe3d6', '#08201c'],
    ['#0d0f10', '#9fe3d6'], ['#2b1608', '#ff4d3d']
  ];
  const HEX = /^#[0-9a-f]{6}$/i;
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const seg = (s, i) => ({ s, bg: PAIRS[i % PAIRS.length][0], fg: PAIRS[i % PAIRS.length][1] });
  const mkPiece = (name, secs) => ({ id: uid(), name, segments: secs.map(seg) });
  const example = () => ({ setlists: [
    { id: uid(), name: 'Setlist 1', pieces: [mkPiece('Piece 1', [450, 300, 900, 224]), mkPiece('Piece 2', [276, 416, 194])] },
    { id: uid(), name: 'Setlist 2', pieces: [] }
  ] });

  // anything that comes from storage or from a file is cleaned before use
  const clean = {
    name: (v, d) => (typeof v === 'string' ? v : d).slice(0, MAX_NAME),
    color: (v, d) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d),
    secs: v => Math.max(1, Math.min(MAX_S, Math.round(+v) || 1)),
    piece(w, i) {
      if (!w || typeof w !== 'object') return null;
      const segs = (Array.isArray(w.segments) ? w.segments : []).slice(0, MAX_SEGS).map((s, k) => {
        if (!s || typeof s !== 'object') return null;
        const bg = clean.color(s.bg, PAIRS[k % PAIRS.length][0]), fg = clean.color(s.fg, PAIRS[k % PAIRS.length][1]);
        return s.t === 'timer' ? { t: 'timer', bg, fg } : { s: clean.secs(s.s), bg, fg };
      }).filter(Boolean);
      if (!segs.length) segs.push(seg(60, 0));
      return { id: uid(), name: clean.name(w.name, `Piece ${i + 1}`), segments: segs };
    },
    setlist(l, i) {
      if (!l || typeof l !== 'object') return null;
      return { id: uid(), name: clean.name(l.name, `Setlist ${i + 1}`),
               pieces: (Array.isArray(l.pieces) ? l.pieces : []).map(clean.piece).filter(Boolean) };
    },
    library(x) {
      const wls = x && Array.isArray(x.setlists) ? x.setlists : null;
      return wls ? { setlists: wls.map(clean.setlist).filter(Boolean) } : null;
    }
  };
  let lib = null;
  try { lib = clean.library(JSON.parse(localStorage.getItem(STORE) || 'null')); } catch (e) {}
  if (!lib) lib = example();
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(lib)); } catch (e) {}
    if (CONDUCTOR && window.RelaisLib) RelaisLib.changed(); // web version: the setlists follow to the server
  }
  try { localStorage.setItem(STORE, JSON.stringify(lib)); } catch (e) {}

  const fmtDur = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60, p = n => String(n).padStart(2, '0');
                        return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`; };
  // sections: countdowns have a length, timers have none
  const isTimer = s => s.t === 'timer';
  const total = w => w.segments.reduce((a, s) => a + (isTimer(s) ? 0 : s.s), 0); // seconds of the countdowns
  const hasTimer = w => w.segments.some(isTimer);
  const durText = s => isTimer(s) ? '∞' : fmtDur(s.s);
  const totalText = w => fmtDur(total(w)) + (hasTimer(w) ? ' + ∞' : '');
  // width of a timer in the coloured bars, as if it lasted this many seconds
  const timerWeight = w => Math.max(20, Math.round(total(w) * 0.12));
  const findPiece = id => { for (const l of lib.setlists) { const i = l.pieces.findIndex(w => w.id === id); if (i >= 0) return { l, i, w: l.pieces[i] }; } return null; };
  const move = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };

  // small DOM helper: h('button', { className, onclick }, 'text', child…)
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const k in props || {}) { if (k === 'style') Object.assign(e.style, props[k]); else if (k.startsWith('aria') || k === 'role') e.setAttribute(k.replace(/^aria/, 'aria-').toLowerCase(), props[k]); else e[k] = props[k]; }
    kids.flat().forEach(c => e.append(c));
    return e;
  }
  // the coloured bar of a piece: one section per countdown, proportional to its length; a timer is
  // striped, since it has no length of its own. bar = true: the seek bar of the title, in digit colours.
  function strip(box, w, bar) {
    box.textContent = '';
    const tw = timerWeight(w);
    w.segments.forEach(s => {
      const flex = (isTimer(s) ? tw : s.s) + ' 1 0';
      const bgc = bar ? s.fg : s.bg;
      const background = isTimer(s) ? `repeating-linear-gradient(135deg, ${s.fg} 0 3px, ${bar ? 'rgba(0,0,0,.45)' : s.bg} 3px 7px)` : bgc;
      box.append(h('span', { className: isTimer(s) ? 'timer' : '', style: bar ? { flex, background, borderBottomWidth: '0' } : { flex, background, borderBottomColor: s.fg } }));
    });
  }
  // a delete button that asks for a second tap within three seconds
  function twoTap(btn, label, act) {
    let t = 0;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      if (btn.classList.contains('armed')) { clearTimeout(t); act(); return; }
      btn.classList.add('armed'); btn.textContent = 'Sure?';
      t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = label; }, 3000);
    });
  }
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600); }

  // ================= Views =================
  let view = 'library';
  function go(v) {
    view = v;
    ['library', 'editor', 'player'].forEach(x => { $(x).hidden = x !== v; });
    if (v === 'library') renderLibrary();
  }

  // ================= Library =================
  function renderLibrary() {
    const box = $('libList'); box.textContent = '';
    lib.setlists.forEach((l, li) => {
      const name = h('input', { className: 'name', value: l.name, maxLength: MAX_NAME, ariaLabel: 'Setlist name' });
      name.addEventListener('input', () => { l.name = name.value; save(); });
      const up = h('button', { className: 'mini', textContent: '▲', disabled: li === 0, ariaLabel: 'Move setlist up', onclick: () => { move(lib.setlists, li, -1); save(); renderLibrary(); } });
      const dn = h('button', { className: 'mini', textContent: '▼', disabled: li === lib.setlists.length - 1, ariaLabel: 'Move setlist down', onclick: () => { move(lib.setlists, li, 1); save(); renderLibrary(); } });
      const pieces = h('div', { className: 'pieces' });
      if (!l.pieces.length) pieces.append(h('div', { className: 'empty', textContent: 'No pieces yet.' }));
      l.pieces.forEach((w, wi) => {
        const st = h('div', { className: 'strip' }); strip(st, w);
        const card = h('button', { className: 'piecebody', ariaLabel: `Edit ${w.name}`, onclick: () => openEditor(w.id) },
          h('div', { className: 'row1' }, h('span', { className: 'wname', textContent: w.name }), h('span', { className: 'total', textContent: totalText(w) })),
          st,
          h('div', { className: 'durs', textContent: w.segments.map(durText).join(' · ') }));
        pieces.append(h('div', { className: 'piece' }, card,
          h('button', { className: 'mini', textContent: '▲', disabled: wi === 0, ariaLabel: 'Move piece up', onclick: () => { move(l.pieces, wi, -1); save(); renderLibrary(); } }),
          h('button', { className: 'mini', textContent: '▼', disabled: wi === l.pieces.length - 1, ariaLabel: 'Move piece down', onclick: () => { move(l.pieces, wi, 1); save(); renderLibrary(); } }),
          h('button', { className: 'mini go pcstart', textContent: '▶', ariaLabel: `Start ${w.name} alone`, onclick: () => openPlayer(w.id, false) })));
      });
      const del = h('button', { className: 'btn danger' });
      twoTap(del, 'Delete', () => { lib.setlists.splice(li, 1); save(); renderLibrary(); });
      box.append(h('div', { className: 'sl' },
        h('div', { className: 'slhead' }, name, up, dn,
          h('button', { className: 'btn primary slstart', textContent: '▶ Start', disabled: !l.pieces.length, ariaLabel: `Start the setlist ${l.name}`,
                        onclick: () => openPlayer(l.pieces[0].id, true) })),
        pieces,
        h('div', { className: 'slfoot' },
          h('button', { className: 'btn', textContent: '+ Piece', onclick: () => {
            const w = mkPiece(`Piece ${l.pieces.length + 1}`, [300]); l.pieces.push(w); save(); openEditor(w.id);
          } }),
          h('div', {}, h('button', { className: 'btn', textContent: 'Export', onclick: () => exportJson({ setlists: [l] }, l.name) }), del))));
    });
    if (!lib.setlists.length) box.append(h('div', { className: 'empty', textContent: 'No setlists. Create one, or import a file.' }));
  }
  $('newSl').addEventListener('click', () => {
    lib.setlists.push({ id: uid(), name: `Setlist ${lib.setlists.length + 1}`, pieces: [] }); save(); renderLibrary();
    const s = $('libList'); s.scrollTop = s.scrollHeight;
  });

  // ---- import / export: a JSON file with one or more setlists ----
  // In the browser: download and file picker. In the Android app the page hands the file to the app
  // (window.Android.saveFile / openFile), which uses the system file picker.
  function exportJson(data, name) {
    const out = { format: FORMAT, version: 1, exported: new Date().toISOString(),
                  setlists: data.setlists.map(l => ({ name: l.name, pieces: l.pieces.map(w => ({ name: w.name, segments: w.segments })) })) };
    const text = JSON.stringify(out, null, 2);
    const file = (name || 'setlists').replace(/[^\w.-]+/g, '_').slice(0, 40) + '.json';
    if (window.Android && Android.saveFile) { Android.saveFile(file, text); return; }
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: file });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function importText(text) {
    let x = null;
    try { x = clean.library(JSON.parse(text)); } catch (e) {}
    if (!x || !x.setlists.length) { toast('This file holds no setlists.'); return; }
    lib.setlists.push(...x.setlists); save(); renderLibrary();
    const n = x.setlists.length, m = x.setlists.reduce((a, l) => a + l.pieces.length, 0);
    toast(`Imported ${n} setlist${n > 1 ? 's' : ''}, ${m} piece${m === 1 ? '' : 's'}.`);
  }
  window.relaisImport = importText; // entry point for the Android app
  $('exportAll').addEventListener('click', () => exportJson(lib, 'setlists'));
  $('importBtn').addEventListener('click', () => { if (window.Android && Android.openFile) Android.openFile(); else $('importFile').click(); });
  $('importFile').addEventListener('change', e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 1e6) { toast('File too large.'); return; }
    f.text().then(importText);
  });

  // ================= Editor =================
  let edId = null;
  function openEditor(id) { edId = id; renderEditor(); go('editor'); $('editor').querySelector('.scroll').scrollTop = 0; }
  function colorPick(label, value, onchange) {
    const inp = h('input', { type: 'color', value });
    const tag = h('span', { textContent: label });
    const box = h('label', { className: 'pick', style: { background: value } }, inp, tag);
    tag.style.color = ink(value);
    inp.addEventListener('input', () => { box.style.background = inp.value; tag.style.color = ink(inp.value); onchange(inp.value); });
    return box;
  }
  function renderEditor() {
    const f = findPiece(edId); if (!f) { go('library'); return; }
    const w = f.w;
    $('edName').value = w.name;
    $('edWhere').textContent = f.l.name;
    $('edTotal').textContent = '· ' + totalText(w);
    const box = $('segs'); box.textContent = '';
    w.segments.forEach((s, i) => {
      const row = h('div', { className: 'seg', style: { background: s.bg, color: s.fg } });
      const mi = h('input', { inputMode: 'numeric', maxLength: 3, value: Math.floor(s.s / 60), ariaLabel: `Minutes of countdown ${i + 1}` });
      const se = h('input', { inputMode: 'numeric', maxLength: 2, value: String(s.s % 60).padStart(2, '0'), ariaLabel: `Seconds of countdown ${i + 1}` });
      const upd = () => {
        mi.value = mi.value.replace(/\D/g, ''); se.value = se.value.replace(/\D/g, '');
        s.s = clean.secs(Math.min(999, +mi.value || 0) * 60 + Math.min(59, +se.value || 0)); save();
        $('edTotal').textContent = '· ' + totalText(w);
      };
      mi.addEventListener('input', upd); se.addEventListener('input', upd);
      se.addEventListener('blur', () => { se.value = String(s.s % 60).padStart(2, '0'); mi.value = Math.floor(s.s / 60); });
      const recolor = () => { row.style.background = s.bg; row.style.color = s.fg; save(); };
      const pairs = h('div', { className: 'pairs' }, PAIRS.map(([bg, fg]) => h('button', {
        className: 'pair', ariaLabel: 'Colour pair', style: { background: `linear-gradient(135deg, ${bg} 50%, ${fg} 50%)` },
        onclick: () => { s.bg = bg; s.fg = fg; save(); renderEditor(); } })));
      row.append(
        h('div', { className: 'segtop' },
          h('span', { className: 'segnum', textContent: String(i + 1).padStart(2, '0') }),
          isTimer(s) ? h('div', { className: 'dur' }, h('b', { textContent: '∞' }), h('span', { className: 'tnote', textContent: 'Timer: counts up until you move on' }))
                     : h('div', { className: 'dur' }, mi, h('b', { textContent: ':' }), se),
          h('button', { className: 'mini', textContent: '▲', disabled: i === 0, ariaLabel: 'Move up', style: { color: s.fg }, onclick: () => { move(w.segments, i, -1); save(); renderEditor(); } }),
          h('button', { className: 'mini', textContent: '▼', disabled: i === w.segments.length - 1, ariaLabel: 'Move down', style: { color: s.fg }, onclick: () => { move(w.segments, i, 1); save(); renderEditor(); } }),
          h('button', { className: 'mini', textContent: '⧉', ariaLabel: 'Duplicate', disabled: w.segments.length >= MAX_SEGS, style: { color: s.fg }, onclick: () => { w.segments.splice(i + 1, 0, { ...s }); save(); renderEditor(); } }),
          h('button', { className: 'mini', textContent: '✕', ariaLabel: 'Remove', disabled: w.segments.length === 1, style: { color: s.fg }, onclick: () => { w.segments.splice(i, 1); save(); renderEditor(); } })),
        h('div', { className: 'segcol' },
          colorPick('BG', s.bg, v => { s.bg = v; recolor(); }),
          colorPick('123', s.fg, v => { s.fg = v; recolor(); }),
          pairs));
      box.append(row);
    });
    $('addSeg').disabled = $('addTimer').disabled = w.segments.length >= MAX_SEGS;
  }
  $('edName').addEventListener('input', () => { const f = findPiece(edId); if (f) { f.w.name = $('edName').value; save(); } });
  function addSection(timer) {
    const f = findPiece(edId); if (!f) return;
    const s = seg(60, f.w.segments.length);
    f.w.segments.push(timer ? { t: 'timer', bg: s.bg, fg: s.fg } : s); save(); renderEditor();
    const sc = $('editor').querySelector('.scroll'); sc.scrollTop = sc.scrollHeight;
  }
  $('addSeg').addEventListener('click', () => addSection(false));
  $('addTimer').addEventListener('click', () => addSection(true));
  $('edBack').addEventListener('click', () => go('library'));
  $('edPlay').addEventListener('click', () => openPlayer(edId, false));
  $('edDup').addEventListener('click', () => {
    const f = findPiece(edId); if (!f) return;
    const c = JSON.parse(JSON.stringify(f.w)); c.id = uid(); c.name = (f.w.name + ' copy').slice(0, MAX_NAME);
    f.l.pieces.splice(f.i + 1, 0, c); save(); openEditor(c.id); toast('Duplicated.');
  });
  twoTap($('edDelete'), 'Delete', () => { const f = findPiece(edId); if (f) { f.l.pieces.splice(f.i, 1); save(); } go('library'); });

  // ================= Seven-segment digits (Élan's drawing) =================
  const SEG = { 0:'abcdef', 1:'bc', 2:'abged', 3:'abgcd', 4:'fgbc', 5:'afgcd', 6:'afgedc', 7:'abc', 8:'abcdefg', 9:'abcdfg' };
  const DW = 0.58, GAP = 0.13, CW = 0.30, ROWGAP = 0.16, SKEW = 0.07; // proportions of the digit height
  const rowUnits = s => [...s].reduce((u, ch, i) => u + (ch === ':' ? CW : DW) + (i ? GAP : 0), 0) + SKEW;
  function drawDigit(ctx, x, y, h, d, on, off) {
    const w = DW * h, t = 0.13 * h, g = t * 0.14;
    const L = x + t / 2, R = x + w - t / 2, T = y + t / 2, M = y + h / 2, B = y + h - t / 2;
    const hz = (x0, x1, yy) => [[x0 + g, yy], [x0 + g + t / 2, yy - t / 2], [x1 - g - t / 2, yy - t / 2], [x1 - g, yy], [x1 - g - t / 2, yy + t / 2], [x0 + g + t / 2, yy + t / 2]];
    const vt = (xx, y0, y1) => [[xx, y0 + g], [xx + t / 2, y0 + g + t / 2], [xx + t / 2, y1 - g - t / 2], [xx, y1 - g], [xx - t / 2, y1 - g - t / 2], [xx - t / 2, y0 + g + t / 2]];
    const segs = { a: hz(L, R, T), g: hz(L, R, M), d: hz(L, R, B), f: vt(L, T, M), b: vt(R, T, M), e: vt(L, M, B), c: vt(R, M, B) };
    const lit = SEG[d] || '';
    for (const k in segs) {
      ctx.fillStyle = lit.includes(k) ? on : off;
      ctx.beginPath();
      segs[k].forEach(([px, py], i) => { const sx = px + (y + h - py) * SKEW; i ? ctx.lineTo(sx, py) : ctx.moveTo(sx, py); });
      ctx.closePath(); ctx.fill();
    }
  }
  function drawColon(ctx, x, y, h, on) {
    const s = 0.13 * h, cx = x + CW * h / 2 - s / 2;
    ctx.fillStyle = on;
    [0.3, 0.7].forEach(p => { const py = y + h * p - s / 2; ctx.fillRect(cx + (y + h - py - s / 2) * SKEW, py, s, s); });
  }
  // unlit segments: the digit colour, faint, so they show on dark and light backgrounds alike
  const ghost = hex => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},0.07)`; };
  function ink(hex) {
    const n = parseInt(hex.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5 ? '#111111' : '#f5f5f5';
  }
  const digits = $('digits'), fitBox = $('fit');
  let cur = { text: '00:00', fg: '#f2a541', lit: true };
  function draw() {
    const W = fitBox.clientWidth, H = fitBox.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (digits.width !== Math.round(W * dpr) || digits.height !== Math.round(H * dpr)) { digits.width = Math.round(W * dpr); digits.height = Math.round(H * dpr); }
    const ctx = digits.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const text = cur.text, MINSX = 0.55;
    const layout = rows => {
      const n = rows.length, u = Math.max(...rows.map(rowUnits));
      let hh = H * 0.96 / (n + (n - 1) * ROWGAP), sx = Math.min(1, W * 0.97 / (u * hh));
      if (sx < MINSX) { sx = MINSX; hh = W * 0.97 / (u * MINSX); }
      return { rows, h: hh, sx, score: hh * Math.sqrt(sx) };
    };
    const A = layout([text]), Bl = layout(text.split(':').length === 2 ? text.split(':') : [text]);
    const { rows, h: hh, sx } = Bl.score > A.score * 1.1 ? Bl : A;
    // blinking: the lit segments go dark for a moment, the unlit ones stay
    const off = ghost(cur.fg), on = cur.lit ? cur.fg : off;
    let y = (H - (rows.length * hh + (rows.length - 1) * ROWGAP * hh)) / 2;
    for (const r of rows) {
      ctx.save(); ctx.translate((W - rowUnits(r) * hh * sx) / 2, 0); ctx.scale(sx, 1);
      let x = 0;
      [...r].forEach((ch, i) => {
        if (i) x += GAP * hh;
        if (ch === ':') { drawColon(ctx, x, y, hh, on); x += CW * hh; } else { drawDigit(ctx, x, y, hh, +ch, on, off); x += DW * hh; }
      });
      ctx.restore(); y += hh * (1 + ROWGAP);
    }
  }
  new ResizeObserver(() => { draw(); fitTitle(); }).observe(fitBox);
  window.addEventListener('orientationchange', () => setTimeout(draw, 250));

  // ================= Player =================
  // Time is always computed from the system clock: elapsed = now - startAt, minus the pauses.
  // The current countdown is found from the elapsed time and the cumulative lengths, so a frame
  // that comes late, or a phone that slows the page down, never shifts the sequence.
  const pl = $('player'), mainB = $('main'), label = $('phaseLabel'), hint = $('hint');
  // Blinking in time: for the first BLINK_BEATS seconds of a new countdown the digits are lit in the
  // first part of every second and dark in the rest. Every new value appears lit at the instant it
  // changes, so the count is never hidden (the earlier 160 ms flicker masked the change of second).
  const BLINK_BEATS = 3, BLINK_ON = 550;
  const blinkLit = since => !(since >= 0 && since < BLINK_BEATS * 1000 && since % 1000 >= BLINK_ON);
  let P = null, raf = 0, sound = false, audio = null, wake = null, hideTimer = 0;
  const fmt = t => { const hh = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60, p = n => String(n).padStart(2, '0');
                     return hh ? `${hh}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`; };

  // Two ways to play, both opening on the title of a piece, static until the pedal starts it.
  // A setlist (its own Start) is played in order: when the last section of a piece ends, the
  // title of the next piece appears, and after the last piece a closing screen.
  // A single piece (its own Start) stops at 00:00 when its last section ends.
  // Modes: 'title' (name of the piece), 'run' (sections), 'done' (single piece over, 00:00),
  // 'end' (end of the setlist).
  //
  // Time model. A run is a chain of sections that follow one another by themselves: it starts at
  // section P.base, P.off ms into it, at instant P.startAt (moved forward by every pause), and goes on
  // through the countdowns until it meets a timer, where it stays. Moving on from a timer starts a new
  // chain at the next section. Everything on screen is computed from the clock and these three values.
  // P.spent is the overall time of the piece when the chain began: the countdowns before the start
  // position, then, at every move on from a timer, the time really elapsed, timers included.
  // The start position chosen on the title is P.seek = {k: section, ms: into it; 0 for a timer}.
  function openPlayer(id, asList) {
    const f = findPiece(id); if (!f) return;
    if (CONDUCTOR) { handOver(f, asList); return; }
    P = { l: f.l, list: !!asList, seq: asList ? f.l.pieces : [f.w], i: asList ? f.i : 0,
          mode: 'title', base: 0, off: 0, spent: 0, startAt: 0, pausedAt: null, fresh: false, idx: 0, doneAt: 0 };
    pl.dataset.list = asList ? '1' : '0';
    go('player'); keepAwake(); toTitle(P.i, false);
  }
  function load(i) { P.i = i; P.w = JSON.parse(JSON.stringify(P.seq[i])); }
  function setMode(m) { P.mode = m; pl.dataset.mode = m; }
  function stopClock() {
    cancelAnimationFrame(raf); clearTimeout(hideTimer); holdCancel();
    P.pausedAt = null; P.idx = 0; pl.classList.remove('paused', 'timer');
  }
  function colors(bg, fg) {
    const ps = pl.style;
    ps.setProperty('--seg-bg', bg); ps.setProperty('--seg-fg', fg); ps.setProperty('--seg-ink', ink(bg));
  }
  // the title as large as the box allows, on more lines if needed; a word is never split
  function fitTitle() {
    const box = $('ttlBox'), el = $('ttl'), W = box.clientWidth, H = box.clientHeight;
    if (!W || !H || !el.textContent) return;
    let lo = 10, hi = Math.max(10, Math.min(W, H) * 1.2);
    for (let k = 0; k < 16; k++) {
      const mid = (lo + hi) / 2; el.style.fontSize = mid + 'px';
      // fits when no word sticks out of the line (scrollWidth) and the lines fit the height
      if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= H * 0.9) lo = mid; else hi = mid;
    }
    el.style.fontSize = Math.floor(lo) + 'px';
  }
  function setTitle(text, blink) {
    const el = $('ttl');
    el.textContent = text; fitTitle();
    el.classList.remove('blink');
    if (blink) { void el.offsetWidth; el.classList.add('blink'); }
  }
  // keepSeek: Reset brings back the title with the start position chosen before (to rehearse from
  // the same point); a different piece, or the next one in a setlist, starts from the beginning.
  function toTitle(i, blink, keepSeek) {
    stopClock(); load(i); setMode('title');
    if (!keepSeek) P.seek = { k: 0, ms: 0 };
    const n = P.seq.length;
    setTitle(P.w.name, blink);
    strip($('plStrip'), P.w, true);
    setSeek(P.seek);
    $('plDurs').textContent = P.w.segments.map(durText).join(' · ') + ' = ' + totalText(P.w);
    label.textContent = P.list ? `${i + 1}/${n} · ${P.l.name}` : 'Ready';
    $('reset').textContent = '‹ Prev'; $('reset').disabled = i === 0;
    $('nextPiece').textContent = 'Next ›'; $('nextPiece').disabled = i === n - 1;
    mainB.textContent = 'Start'; mainB.disabled = false;
    immerse();
  }
  function toEnd() {
    stopClock(); setMode('end');
    colors('#0d0f10', '#f2a541');
    setTitle('End', true);
    const n = P.seq.length;
    $('plStrip').textContent = '';
    $('plDurs').textContent = `${n} piece${n > 1 ? 's' : ''} · ${fmtDur(P.seq.reduce((a, w) => a + total(w), 0))}${P.seq.some(hasTimer) ? ' + ∞' : ''}`;
    label.textContent = `End · ${P.l.name}`;
    $('reset').textContent = '‹ Back'; $('reset').disabled = false;
    mainB.textContent = 'End'; mainB.disabled = true;
    immerse();
  }
  const now = () => P.pausedAt ?? Date.now();
  // where the chain is after `el` ms: section k, ms into it; or over (all sections done), with the
  // ms elapsed since the end. A timer stops the chain: it lasts until the performer moves on.
  function chainAt(el) {
    const segs = P.w.segments, n = segs.length;
    let k = P.base, ms = el + P.off;
    while (k < n) {
      if (isTimer(segs[k])) return { k, ms };
      const len = segs[k].s * 1000;
      if (ms < len) return { k, ms };
      ms -= len; k++;
    }
    return { k: n, over: true, ms };
  }
  // the moment the piece is over: next title in a setlist, 00:00 for a single piece
  function finish(overMs) {
    signal();
    if (P.list) { if (P.i + 1 < P.seq.length) toTitle(P.i + 1, true); else toEnd(); return; }
    // a single piece stops at 00:00, blinking in time like any change
    setMode('done'); P.doneAt = now() - overMs; pl.classList.remove('timer');
    mainB.textContent = 'End'; mainB.disabled = true; immerse(); loop();
  }
  // the small box above the digits: time elapsed in the whole piece / its length
  function overall(ms) {
    const a = fmt(Math.floor(ms / 1000)), b = ` / ${fmt(total(P.w))}${hasTimer(P.w) ? ' + ∞' : ''}`;
    if ($('overallNow').textContent !== a) $('overallNow').textContent = a;
    if ($('overallLen').textContent !== b) $('overallLen').textContent = b;
  }
  function render() {
    const t = now(), segs = P.w.segments, n = segs.length;
    let text, g, lit;
    if (P.mode === 'run') {
      const c = chainAt(t - P.startAt);
      if (c.over) { finish(c.ms); return; }
      if (c.k !== P.idx) { if (c.k > P.idx) signal(); P.idx = c.k; } // a new section while watching: tone / vibration if Sound is on
      g = segs[c.k];
      overall(P.spent + t - P.startAt);
      const timer = isTimer(g);
      pl.classList.toggle('timer', timer);
      // a countdown shows the time left, a timer the time elapsed; both blink in time for three
      // seconds when they begin, except the section the run starts from with Start
      text = timer ? fmt(Math.floor(c.ms / 1000)) : fmt(Math.ceil((g.s * 1000 - c.ms) / 1000));
      lit = (c.k > P.base || P.fresh) ? blinkLit(c.ms - (c.k === P.base ? P.off : 0)) : true;
      label.textContent = P.pausedAt !== null ? `Paused · ${c.k + 1}/${n}` : `${c.k + 1}/${n} · ${P.w.name}${timer ? ' · timer' : ''}`;
      if (timer && $('nextPiece').textContent !== 'Next ›') $('nextPiece').textContent = 'Next ›';
      $('nextPiece').disabled = !timer;
    } else if (P.mode === 'done') {
      g = segs[n - 1]; text = fmt(0); lit = blinkLit(t - P.doneAt);
      overall(P.spent + P.doneAt - P.startAt);
      label.textContent = `End · ${P.w.name}`;
    } else return;
    colors(g.bg, g.fg);
    if (cur.text !== text || cur.fg !== g.fg || cur.lit !== lit) {
      cur = { text, fg: g.fg, lit }; digits.setAttribute('aria-label', text); draw();
    }
  }
  function loop() {
    cancelAnimationFrame(raf);
    render();
    const blinking = P.mode === 'done' && now() - P.doneAt < BLINK_BEATS * 1000 + 100;
    if ((P.mode === 'run' && P.pausedAt === null) || blinking) raf = requestAnimationFrame(loop);
  }

  function signal() {
    if (!sound) return;
    beep();
    try { if (window.Android && Android.vibrate) Android.vibrate(200); else if (navigator.vibrate) navigator.vibrate([200, 80, 200]); } catch (e) {}
  }
  function unlockAudio() {
    try { if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { audio = null; }
  }
  function beep() {
    if (!sound || !audio) return;
    const t0 = audio.currentTime;
    [0, .28].forEach((d, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = i ? 1320 : 880;
      g.gain.setValueAtTime(0, t0 + d); g.gain.linearRampToValueAtTime(.4, t0 + d + .01); g.gain.exponentialRampToValueAtTime(.0001, t0 + d + .45);
      o.connect(g).connect(audio.destination); o.start(t0 + d); o.stop(t0 + d + .5);
    });
  }
  // the screen stays on for as long as the player is open, titles included
  async function keepAwake() { try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && view === 'player') keepAwake(); });

  // controls hidden while time runs; a tap brings them back for four seconds
  function immerse() {
    clearTimeout(hideTimer);
    if (!P || P.mode !== 'run' || P.pausedAt !== null) { pl.classList.remove('immersive'); hint.hidden = true; draw(); fitTitle(); return; }
    pl.classList.add('immersive'); hint.hidden = false;
    setTimeout(() => { hint.hidden = true; }, 2500);
    draw();
  }
  function revealControls() { pl.classList.remove('immersive'); hint.hidden = true; draw(); clearTimeout(hideTimer); hideTimer = setTimeout(immerse, 4000); }

  function start() {
    unlockAudio(); stopClock();
    // from the position of the seek bar: a chain starting there, as if that much of the section had run
    setMode('run'); P.base = P.seek.k; P.off = P.seek.ms; P.spent = P.w.segments.slice(0, P.base).reduce((a, s) => a + (isTimer(s) ? 0 : s.s * 1000), 0) + P.off; P.startAt = Date.now(); P.fresh = false; P.idx = P.seek.k;
    mainB.textContent = 'Pause'; $('reset').textContent = 'Reset'; $('reset').disabled = false;
    cur = { text: '', fg: '', lit: true };
    keepAwake(); loop(); immerse(); goFull();
  }
  function pause() { P.pausedAt = Date.now(); pl.classList.add('paused'); mainB.textContent = 'Resume'; cancelAnimationFrame(raf); render(); immerse(); }
  function resume() {
    unlockAudio(); const d = Date.now() - P.pausedAt;
    P.startAt += d; P.pausedAt = null;
    pl.classList.remove('paused'); mainB.textContent = 'Pause'; loop(); immerse();
  }
  // moving on from a timer: a new chain at the next section, which blinks as it begins; after the
  // last section the piece is over. Works from a paused timer too, and resumes.
  function advance() {
    if (!P || P.mode !== 'run') return;
    const el = now() - P.startAt, c = chainAt(el);
    if (c.over || !isTimer(P.w.segments[c.k])) return;
    const paused = P.pausedAt !== null;
    P.pausedAt = null; pl.classList.remove('paused'); mainB.textContent = 'Pause';
    P.spent += el; P.base = c.k + 1; P.off = 0; P.startAt = Date.now(); P.fresh = true;
    if (P.base >= P.w.segments.length) { finish(0); return; }
    loop(); if (paused) immerse();
  }

  // ---- seek bar: start position, {k: section, ms: into it} in whole seconds; a timer starts from its beginning ----
  const secLen = k => isTimer(P.w.segments[k]) ? 0 : P.w.segments[k].s * 1000;
  function lastPos() { const n = P.w.segments.length, L = secLen(n - 1); return { k: n - 1, ms: L ? L - 1000 : 0 }; }
  function setSeek(pos) {
    const n = P.w.segments.length;
    let k = Math.max(0, Math.min(n - 1, pos.k | 0)), L = secLen(k);
    let ms = L ? Math.max(0, Math.min(L - 1000, Math.round(pos.ms / 1000) * 1000)) : 0;
    P.seek = { k, ms };
    const g = P.w.segments[k], last = lastPos();
    placeHead();
    // the absolute time is shown only when no timer comes before: after a timer it is not known
    const before = P.w.segments.slice(0, k), abs = before.some(isTimer) ? null : before.reduce((a, s) => a + s.s, 0) * 1000 + ms;
    const what = isTimer(g) ? 'timer' : `${fmt(Math.ceil((L - ms) / 1000))} left`;
    $('seekPos').textContent = (k === 0 && ms === 0) ? 'From the beginning'
      : abs !== null ? `From ${fmtDur(abs / 1000)} · ${k + 1}/${n} · ${what}` : `From ${k + 1}/${n} · ${what}`;
    $('seekHome').disabled = $('seekMinus').disabled = k === 0 && ms === 0;
    $('seekPlus').disabled = k === last.k && ms >= last.ms;
    $('scrub').setAttribute('aria-valuetext', $('seekPos').textContent);
    colors(g.bg, g.fg); // the title takes the colours of the section it will start from
  }
  // one second earlier or later; across sections, a timer counts as a single position
  function stepSeek(d) {
    let { k, ms } = P.seek;
    if (d > 0) { if (secLen(k) && ms + 1000 < secLen(k)) ms += 1000; else if (k + 1 < P.w.segments.length) { k++; ms = 0; } }
    else { if (ms >= 1000) ms -= 1000; else if (k > 0) { k--; ms = secLen(k) ? secLen(k) - 1000 : 0; } }
    setSeek({ k, ms });
  }
  // Time and position are mapped on the coloured sections themselves, not on the whole bar:
  // the gaps between sections would otherwise shift the head away from the colours.
  function placeHead() {
    const spans = $('plStrip').children, k = P.seek.k;
    if (!spans[k]) return;
    const bar = $('scrub').getBoundingClientRect(), r = spans[k].getBoundingClientRect();
    const L = secLen(k), x = r.left - bar.left + (L ? P.seek.ms / L : 0) * r.width;
    $('head').style.left = x + 'px'; $('past').style.width = (k || P.seek.ms ? x : 0) + 'px';
  }
  new ResizeObserver(() => { if (P && P.mode === 'title') placeHead(); }).observe($('scrub'));
  const seekFromPointer = e => {
    const spans = [...$('plStrip').children], x = e.clientX;
    let k = spans.findIndex(sp => x < sp.getBoundingClientRect().right);
    if (k < 0) { setSeek(lastPos()); return; }
    const r = spans[k].getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (x - r.left) / r.width)); // in a gap: start of the next section
    setSeek({ k, ms: f * secLen(k) });
  };
  $('scrub').addEventListener('pointerdown', e => {
    if (!P || P.mode !== 'title') return;
    $('scrub').setPointerCapture(e.pointerId); seekFromPointer(e);
  });
  $('scrub').addEventListener('pointermove', e => { if ($('scrub').hasPointerCapture(e.pointerId)) seekFromPointer(e); });
  // − and +: one second per tap; held down, they repeat
  function stepper(btn, d) {
    let t = 0, iv = 0;
    const stop = () => { clearTimeout(t); clearInterval(iv); };
    btn.addEventListener('pointerdown', e => {
      if (!P || P.mode !== 'title') return;
      e.preventDefault(); stepSeek(d);
      t = setTimeout(() => { iv = setInterval(() => stepSeek(d), 70); }, 400);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(k => btn.addEventListener(k, stop));
  }
  stepper($('seekMinus'), -1); stepper($('seekPlus'), 1);
  $('seekHome').addEventListener('click', () => { if (P && P.mode === 'title') setSeek({ k: 0, ms: 0 }); });

  // the two pedals, and the buttons that mirror them
  const inTimer = () => P && P.mode === 'run' && pl.classList.contains('timer');
  function mainAction() {
    if (!P) return;
    if (P.mode === 'title') start();
    else if (P.mode === 'run') P.pausedAt !== null ? resume() : pause();
    // single piece over, or end of the setlist: forward does nothing
  }
  // the left button: previous piece on a title of a setlist, otherwise the same as the left pedal
  function backButton() {
    if (P && P.mode === 'title') { if (P.list && P.i > 0) toTitle(P.i - 1, false); }
    else backAction();
  }
  // the left pedal: nothing on a title (a stray press on stage must not change the piece)
  function backAction() {
    if (!P) return;
    if (P.mode === 'title') return;
    else if (P.mode === 'run' || P.mode === 'done') toTitle(P.i, false, true); // reset: back to the title of this piece
    else toTitle(P.seq.length - 1, false);                                    // from the end of the list: last piece
  }
  mainB.addEventListener('click', mainAction);
  $('reset').addEventListener('click', backButton);
  // Next ›: on a title, the next piece of the setlist; on a timer, the next section
  $('nextPiece').addEventListener('click', () => {
    if (!P) return;
    if (P.mode === 'title') { if (P.list && P.i + 1 < P.seq.length) toTitle(P.i + 1, false); }
    else if (inTimer()) advance();
  });
  $('plBack').addEventListener('click', () => {
    if (P) stopClock();
    try { wake && wake.release(); } catch (e) {} wake = null;
    exitFull(); go('library');
  });
  $('stage').addEventListener('click', () => {
    if (!P || P.mode !== 'run' || P.pausedAt !== null) return;
    if (pl.classList.contains('immersive')) revealControls(); else immerse();
  });
  $('sound').addEventListener('click', e => { sound = !sound; e.currentTarget.setAttribute('aria-pressed', sound); if (sound) { unlockAudio(); beep(); } });

  // ---- right pedal held on a timer: the next section after HOLD_MS, a ring filling meanwhile ----
  // On a timer the right pedal acts when released (Pause / Resume), or after HOLD_MS if still held
  // (next section), so a hold never pauses first. Elsewhere it acts at once, as before.
  const HOLD_MS = 2000;
  let hold = null;
  function holdStart() {
    holdCancel();
    // the ring is an SVG element: it has no `hidden` property, so the attribute is toggled
    const ring = $('hold'); ring.removeAttribute('hidden'); ring.classList.remove('fill'); ring.getBoundingClientRect(); ring.classList.add('fill');
    hold = { done: false, t: setTimeout(() => { hold.done = true; ring.setAttribute('hidden', ''); advance(); }, HOLD_MS) };
  }
  function holdCancel() { if (hold) clearTimeout(hold.t); hold = null; const ring = $('hold'); if (ring) { ring.setAttribute('hidden', ''); ring.classList.remove('fill'); } }

  // Bluetooth page-turner pedal, as in Élan. Right (forward): Start on a title, Pause and Resume on
  // a countdown; on a timer, Pause and Resume when released, next section when held 2 s.
  // Left (back): Reset to the title of the piece; nothing on a title. Only in the player.
  const PEDAL_MAIN = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'];
  const PEDAL_BACK = ['ArrowLeft', 'ArrowUp', 'PageUp'];
  const pedalOn = () => view === 'player' && $('about').hidden;
  document.addEventListener('keydown', e => {
    if (!pedalOn() || e.ctrlKey || e.altKey || e.metaKey) return;
    const toMain = PEDAL_MAIN.includes(e.key), toBack = PEDAL_BACK.includes(e.key);
    if (!toMain && !toBack) return;
    e.preventDefault();
    if (e.repeat) return;
    if (document.activeElement && document.activeElement !== body) document.activeElement.blur();
    if (toMain && inTimer()) { holdStart(); return; }
    toMain ? mainAction() : backAction();
  }, true);
  document.addEventListener('keyup', e => {
    if (!pedalOn()) return;
    if (e.key === ' ') e.preventDefault();
    if (PEDAL_MAIN.includes(e.key) && hold) { const done = hold.done; holdCancel(); if (!done) mainAction(); }
  }, true);

  // full screen: on Start, or from the button (inside the Android app the app handles it)
  const isFull = () => document.fullscreenElement || document.webkitFullscreenElement;
  function goFull() {
    if (window.Android || isFull()) return;
    const el = document.documentElement;
    try { const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen && el.webkitRequestFullscreen(); p && p.catch && p.catch(() => {}); } catch (e) {}
  }
  function exitFull() { try { if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {} }
  $('full').addEventListener('click', () => { isFull() ? exitFull() : goFull(); });
  document.addEventListener('fullscreenchange', () => { $('full').textContent = isFull() ? 'Exit' : 'Full screen'; setTimeout(draw, 150); });
  if (window.Android) $('full').hidden = true;

  // About
  // the panel opens from the top: focusing Close must not scroll it to the bottom
  $('infoBtn').addEventListener('click', () => { $('about').hidden = false; $('about').scrollTop = 0; $('abClose').focus({ preventScroll: true }); });
  $('abClose').addEventListener('click', () => { $('about').hidden = true; });
  $('about').addEventListener('click', e => { if (e.target.id === 'about') $('about').hidden = true; });

  // the Android back button: player → library, editor → library
  window.relaisBack = () => { if (view === 'player') { $('plBack').click(); return true; } if (view === 'editor') { go('library'); return true; } return false; };

  if (CONDUCTOR) {
    $('toConductor').hidden = false;
    $('toConductor').addEventListener('click', () => { location.href = '../director.html'; });
    // the conductor's setlists are kept on the server too (libsync.js): the same in every browser
    if (window.RelaisLib) {
      let told = '';
      RelaisLib.start({
        setLocal: x => {
          lib = clean.library(x) || { setlists: [] };
          try { localStorage.setItem(STORE, JSON.stringify(lib)); } catch (e) {}
          if (view === 'library') renderLibrary();
        },
        canPull: () => view === 'library',
        status: st => {
          if (st === told) return; told = st;
          if (st === 'offline') toast('Setlists not saved on the server: kept in this browser for now.');
          if (st === 'too-large') toast('Too many setlists to save on the server: kept in this browser.');
        },
      });
    }
  }
  go('library');
})();
