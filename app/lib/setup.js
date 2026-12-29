// First-run / settings page, served by Node at /setup (works on any OS).
// Opens by itself at launch when there is no settings.ini (and no ini.ini to rename) or config has firstRun/1.
// Owns only: MediaFolders, and the config tokens Status Bar, Ambiance, MenuBottom, osk, WheelDir, AutoIndex, EdgeAlign, NotepadBack, AudioAwake,
// FontSize, BgHue, BgTint, FgHue, FgTint (firstRun is removed on save). Every other key and token (Fol, Search, Fav, Music, anything
// else, even old Mute/Pause) is left as it is, via iniWrite.
const fs = require('fs');
const { toLocal, ensureSettings, SETTINGS, SETTINGS_LEGACY, INCA } = require('./paths');
const { iniWritable, iniWrite } = require('./textfile');
const R = require('./render');
const theme = require('./theme');

const DEF = {
    'Status Bar': '0',
    Ambiance: '0',
    MenuBottom: '0',
    osk: '0',
    WheelDir: '0',
    AutoIndex: '0',
    EdgeAlign: '0',
    NotepadBack: '0',
    AudioAwake: '0',
    FontSize: '16',
    BgHue: '40',
    BgTint: '4',
    FgHue: '23',
    FgTint: '51'
};
const OWN = Object.keys(DEF);
const NEED_RESTART = ['Status Bar', 'Ambiance', 'osk', 'EdgeAlign', 'NotepadBack', 'AudioAwake'];
const esc = s =>
    String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
const has = f => {
    try {
        return fs.existsSync(f);
    } catch (e) {
        return false;
    }
};

const needsSetup = R.needsSetup;

const ambPct = v => Math.round(Math.min(255, Number(v) || 0) / 2.55); // stored 0-255 -> shown 0-100 %

function current(s) {
    // token values now, else the defaults
    const map = {};
    for (const t of String(s.config || '').split('|')) {
        const i = t.indexOf('/');
        if (i > 0) map[t.slice(0, i).toLowerCase()] = t.slice(i + 1);
    }
    const vals = {};
    for (const k of OWN) vals[k] = map[k.toLowerCase()] ?? DEF[k];
    return vals;
}

function mergeConfig(config, vals) {
    // replace our tokens in place, keep the rest in order, drop firstRun, add what is missing
    const seen = new Set(),
        out = [];
    for (const t of String(config || '')
        .split('|')
        .filter(x => x !== '')) {
        const k = t.split('/')[0];
        if (/^firstRun$/i.test(k)) continue;
        const own = OWN.find(o => o.toLowerCase() === k.toLowerCase());
        if (!own) {
            out.push(t);
            continue;
        }
        if (!seen.has(own)) {
            seen.add(own);
            out.push(own + '/' + vals[own]);
        }
    }
    for (const o of OWN) if (!seen.has(o)) out.push(o + '/' + vals[o]);
    return out.join('|');
}

function folder(raw) {
    // typed path -> 'D:\Media' (no trailing \), or null when it is not an existing folder
    let p = String(raw || '')
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .replace(/\//g, '\\')
        .replace(/\\+$/, '');
    if (/^[a-z]:$/i.test(p)) p += '\\'; // drive root keeps its separator
    try {
        if (p && fs.statSync(toLocal(p + '\\')).isDirectory()) return p.replace(/\\$/, '');
    } catch (e) {}
    return null;
}

// fields: media, fol (one path per line), terms (one per line), sb, amb, bottom, osk, wheel, auto, snap, npback, awake (checkbox present = on), skip. -> { ok } | { errors }
function apply(f) {
    if (!iniWritable()) return { errors: ['settings.ini is UTF-16 - save it as UTF-8 or ANSI first.'] };
    const fresh = !has(ensureSettings());
    const s = R.loadSettings(),
        vals = current(s),
        errors = [];
    const was = {};
    for (const k of NEED_RESTART) was[k] = vals[k];
    const wasAuto = (Number(R.setting(s.config, 'AutoIndex')) || 0) === 1;
    let list = null,
        favs = null;
    if (!f.skip) {
        const paths = raw => {
            const out = [];
            for (const line of String(raw || '').split(/\r?\n/)) {
                if (!line.trim()) continue;
                const p = folder(line);
                if (p === null) errors.push('Folder not found: ' + line.trim());
                else if (!out.some(x => x.toLowerCase() === p.toLowerCase())) out.push(p);
            }
            return out;
        };
        list = paths(f.media);
        if (!list.length && !errors.length) errors.push('Enter at least one media folder.');
        favs = paths(f.fol);
        const num = (v, max, name) => {
            const n = String(v ?? '').trim();
            if (/^\d+$/.test(n) && +n <= max) return String(+n);
            errors.push(name + ' must be a number from 0 to ' + max + '.');
            return vals[name];
        };
        vals['Status Bar'] = num(f.sb, 100, 'Status Bar');
        const amb = String(f.amb ?? '').trim();			// Ambiance is entered as 0-100 %, stored as 0-255 for the helper
        if (/^\d+$/.test(amb)) {
            // unchanged % keeps the stored 0-255 value exactly (the conversion back would round it)
            if (+amb !== ambPct(vals.Ambiance)) vals.Ambiance = String(Math.round(Math.min(100, +amb) * 255 / 100));
        } else errors.push('Ambiance must be a number from 0 to 100.');
        vals.FontSize = String(theme.clamp('FontSize', f.fs));
        vals.BgHue = String(theme.clamp('BgHue', f.hue));
        vals.BgTint = String(theme.clamp('BgTint', f.tint));
        vals.FgHue = String(theme.clamp('FgHue', f.fghue));
        vals.FgTint = String(theme.clamp('FgTint', f.fgtint));
        vals.MenuBottom = f.bottom ? '1' : '0';
        vals.osk = f.osk ? '1' : '0';
        vals.WheelDir = f.wheel ? '1' : '0';
        vals.AutoIndex = f.auto ? '1' : '0';
        vals.EdgeAlign = f.snap ? '1' : '0';
        vals.NotepadBack = f.npback ? '1' : '0';
        vals.AudioAwake = f.awake ? '1' : '0';
        if (errors.length) return { errors };
    } else if (fresh) Object.assign(vals, DEF);
    const w = (k, v) => iniWrite('Settings', k, v);
    w('config', mergeConfig(s.config, vals));
    if (list) {
        const t = [];
        for (const x of String(f.terms || '').split(/\r?\n/)) {
            const y = x.replace(/\|/g, '').trim();
            if (y && !t.some(z => z.toLowerCase() === y.toLowerCase())) t.push(y);
        }
        w('Search', t.join('|'));
    }
    if (list) {
        const v = list.map(x => x + '\\').join('|');
        w('MediaFolders', v);
        w('Fol', R.folStore(favs.map(x => x + '\\')).join('|'));
    } else if (fresh) {
        w('MediaFolders', '');
    }
    if (fresh) for (const k of ['Fol', 'Search', 'Fav', 'Music']) w(k, ''); // a missing key would read as "ERROR" in the helper
    if (!f.skip) {
        if (vals.AutoIndex === '1' && !wasAuto) require('./indexall').start();
        else if (vals.AutoIndex !== '1' && wasAuto) require('./indexall').stop();
    }
    const restart = !f.skip && NEED_RESTART.some(k => String(vals[k]) !== String(was[k]));
    return { ok: true, restart };
}

const STYLE = `
html, body.myBody.setup {height: 100%; overflow: hidden}		/* panel + one button row are fixed; the panel scrolls */
body.myBody.setup, #setupBar {font-family: 'Calibri Light', 'Segoe UI', system-ui, sans-serif}	/* Yu Gothic draws U+005C as yen; Calibri Light is Inca's existing Western face */
body.myBody.setup {--bar-h: 0px; font-size: 0.935em}		/* no 50mm thumb-bar fade covering the form; +10% over the page's 0.85em, whatever FontSize is */
#setup {position: fixed; left: 50%; transform: translateX(-50%); width: min(52em, 94vw); box-sizing: border-box;
  padding: 0.65em 1.15em 0.45em; border: 1px solid #ffc0cb2a; border-radius: 1em; background: #ffc0cb05;
  overflow-y: auto; scrollbar-width: thin; scrollbar-color: #ddc0cb24 transparent}
#setup h1 {margin: 0 0 .1em; font-size: 1.1em; font-weight: bold; color: pink; letter-spacing: .04em}
#setup .lead {margin: 0 0 .35em; font-size: .88em; color: var(--fg-b0)}
#setup h2 {margin: .7em 0 .3em; font-size: .7em; font-weight: bold; letter-spacing: .22em; text-transform: uppercase; color: #ffc0cb70}
#setup label.f {display: block; margin: 0}
#setup label.f > span, #setup .cell > .l {display: block; font-size: .78em; color: var(--fg); margin-bottom: .12em}
#setup small {display: block; margin-top: .1em; font-size: .68em; color: var(--fg-70); line-height: 1.3}
#setup textarea, #setup input[inputmode=numeric] {box-sizing: border-box; width: 100%; background: #ffc0cb05; border: 1px solid #ffc0cb18; border-radius: .5em; color: #d8c8c0;
  font: inherit; padding: .28em .55em; outline: none; user-select: text; transition: .3s}
#setup textarea {resize: vertical; min-height: 2.6em; scrollbar-width: thin; scrollbar-color: #ddc0cb24 transparent; line-height: 1.4}
#setup textarea:focus, #setup input[inputmode=numeric]:focus {border-color: #ffc0cb55; background: #ffc0cb0a}
#setup input[inputmode=numeric] {width: 4.4em; text-align: center; -moz-appearance: textfield; appearance: textfield}
#setup .cols {display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 0.35em 0.9em; align-items: start}
@media (max-width: 36em) {#setup .cols {grid-template-columns: 1fr}}
#grid {display: grid; grid-template-columns: repeat(auto-fill, minmax(10.5em, 1fr)); gap: 0.55em 1.1em; align-items: start}
#setup .cell {min-width: 0}
#setup .toggle {display: inline-flex; align-items: center; cursor: pointer; color: var(--fg); transition: .3s; user-select: none}
#setup .toggle input {display: none}
#setup .toggle i {display: inline-block; width: 1.9em; height: 1em; border-radius: 1em; border: 1px solid #ffc0cb30; margin-right: .55em; position: relative; transition: .3s}
#setup .toggle i::after {content: ''; position: absolute; top: 2px; left: 2px; width: calc(1em - 6px); height: calc(1em - 6px); border-radius: 50%; background: var(--fg); transition: .3s}
#setup .toggle input:checked + i {border-color: #ffc0cb88; background: #ffc0cb14}
#setup .toggle input:checked + i::after {left: calc(100% - 1em + 2px); background: pink}
#setup .toggle:hover {color: pink}
.sw {display: inline-flex; align-items: center; gap: .5em; margin-right: .9em; cursor: ns-resize; user-select: none; color: var(--fg); font-size: .85em}
.sw b {display: block; width: 2.2em; height: 1.35em; border-radius: .45em; border: 1px solid #ffc0cb40; transition: border-color .3s}
.sw:hover b {border-color: pink}
.sw:hover {color: pink}
#setup a.reset {margin-left: .3em; font-size: .75em; color: var(--fg-80); cursor: pointer}
#setup a.reset:hover {color: pink}
#ixBar {display: none; height: 3px; margin-top: .35em; border-radius: 2px; background: #ffc0cb14; overflow: hidden}
#ixBar.on {display: block}
#ixBar b {display: block; height: 100%; width: 0; background: pink; transition: width .4s}
#setup a.act {display: inline-block; color: var(--fg); cursor: pointer; padding: .1em .6em; border: 1px solid #ffc0cb30; border-radius: .5em; transition: .2s}
#setup a.act:hover {color: pink; border-color: #ffc0cb88}
#mList {display: grid; gap: .15em; margin-bottom: .35em}
.mRow {display: grid; grid-template-columns: 1.3em 7.5em minmax(0, 1fr) 4.6em 8.5em; align-items: center; gap: .55em; font-size: .85em; color: var(--fg)}
.mRow input {appearance: none; width: 1.05em; height: 1.05em; margin: 0; cursor: pointer; border: 1px solid #ffc0cb40;
  border-radius: .22em; background: #140d09 center / 0.75em no-repeat} /* dark box, so the tick shows */
.mRow input:checked {background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2 6.5 5 9.5 10 3' fill='none' stroke='pink' stroke-width='2'/%3E%3C/svg%3E")}
.mRow input:disabled {cursor: default; opacity: .7}
.mRow b {font-weight: normal; color: pink}
.mRow .mNote {overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .85em; color: var(--fg-70)}
.mRow .mSize {text-align: right; font-size: .85em; color: var(--fg-b0)}
.mRow .mSt {font-size: .85em; color: var(--fg-70)}
.mRow .mSt.on {color: pink}
.mRow .mSt a {margin-left: .6em; color: var(--fg-80); cursor: pointer}
.mRow .mSt a:hover {color: pink}
#mAct {display: flex; align-items: center; gap: .6em}
#mBar {display: none; height: 3px; margin: .35em 0 .2em; border-radius: 2px; background: #ffc0cb14; overflow: hidden}
#mBar.on {display: block}
#mBar b {display: block; height: 100%; width: 0; background: pink; transition: width .4s}
#ixMsg, #cleanMsg, #mMsg, #gcMsg, #gdMsg {display: block; margin-top: .15em; font-size: .68em; color: var(--fg-70); line-height: 1.3}
.err {color: #e55; margin: .3em 0; font-size: .9em}
#setupBar {position: fixed; left: 50%; transform: translateX(-50%); bottom: 50px; width: min(52em, 94vw);
  display: flex; align-items: center; gap: .35em; box-sizing: border-box; z-index: 20; color: var(--fg)}
#setupBar a {color: inherit; text-decoration: none; cursor: pointer; padding: .28em .75em; border-radius: .5em; white-space: nowrap; transition: .2s}
#setupBar a:hover {color: pink}
#setupBar #myBack {padding-left: 0; font-size: 1.15em}
#setupBar .lbl {color: pink; padding: 0 .35em}
#setupBar .sp {flex: 1}
#setupBar #cancel, #setupBar #default {color: var(--fg-b0)}
#setupBar #save {color: pink}
`;

const SCRIPT = `
${theme.PURE}
const $ = id => document.getElementById(id), root = document.documentElement, D = ${JSON.stringify(theme.DEF)}, L = ${JSON.stringify(theme.LIM)}, DEF = ${JSON.stringify(DEF)};
// long-click a text box: open the page keyboard (osk.js), as on other pages; focus and caret stay in the box
var xPos = 0, yPos = 0, overBlock = 0, blocks = [], captions = 0, gesture = 0, longClick = 0, predictBuffer = '', predictor = { words: {} };
var title = { blur() {} };							// osk.js reads these java.js globals
addEventListener('pointermove', e => { xPos = e.clientX; yPos = e.clientY; }, true);
let oskTimer = 0;
document.addEventListener('pointerdown', e => {
  clearTimeout(oskTimer);
  const f = e.button == 0 && e.target.closest && e.target.closest('textarea, input[inputmode=numeric]');
  if (!f) return;
  xPos = e.clientX; yPos = e.clientY;
  oskTimer = setTimeout(() => { if (document.activeElement != f) f.focus({ preventScroll: true }); if (typeof osk == 'function') osk(); }, 280);
}, true);
document.addEventListener('pointerup', () => clearTimeout(oskTimer), true);
document.addEventListener('pointercancel', () => clearTimeout(oskTimer), true);
// drag the keyboard: a press that starts inside it and moves more than 4px, as java.js does (gesture 3 stops a key firing)
let oskDrag = 0, oskX = 0, oskY = 0;
document.addEventListener('pointerdown', e => {
  const kb = document.getElementById('osk');
  oskDrag = kb && kb.contains(e.target) ? 1 : 0; gesture = 0;
  oskX = e.clientX; oskY = e.clientY;
}, true);
document.addEventListener('pointermove', e => {
  if (!oskDrag || !(e.buttons & 1)) return;
  const dx = e.clientX - oskX, dy = e.clientY - oskY;
  if (!gesture && Math.abs(dx) + Math.abs(dy) <= 4) return;
  gesture = 3;
  const kb = document.getElementById('osk');
  if (kb) {
    kb.style.left = (parseFloat(kb.style.left) || kb.getBoundingClientRect().left) + dx + 'px';
    kb.style.top = (parseFloat(kb.style.top) || kb.getBoundingClientRect().top) + dy + 'px';
  }
  oskX = e.clientX; oskY = e.clientY;
}, true);
document.addEventListener('pointerup', () => { oskDrag = 0; setTimeout(() => (gesture = 0)); }, true);
// back click: close OSK if open, otherwise return to the previous Inca page
function backClick(e) {
  e.preventDefault();
  if (typeof closeOsk == 'function' && closeOsk()) return;
  goBack();
}
document.addEventListener('keydown', e => { if (e.key == 'F24' || e.key == 'BrowserBack' || (e.key == 'Escape' && !e.ctrlKey && !e.repeat)) backClick(e); }, true);
document.addEventListener('mousedown', e => { if (e.button == 3) backClick(e); }, true);
const isHue = k => k == 'BgHue' || k == 'FgHue';
const num = (el, k) => { const n = k == 'FontSize' ? parseFloat(el.value) : Math.round(Number(el.value)); if (!Number.isFinite(n) || el.value === '') return D[k]; const x = Math.max(L[k][0], Math.min(L[k][1], n)); return k == 'FontSize' ? Math.round(x * 10) / 10 : x; };
function paint() {
  const hue = num($('hue'), 'BgHue'), tint = num($('tint'), 'BgTint'), size = num($('fs'), 'FontSize');
  const fh = num($('fghue'), 'FgHue'), ft = num($('fgtint'), 'FgTint');
  const v = themeVars(hue, tint, size, fh, ft);
  for (const k in v) root.style.setProperty(k, v[k]);
  const c = hsv(hue, 0.6, 1).map(Math.round);
  $('hueSw').style.background = 'rgb(' + c.join() + ')';
  $('tintSw').style.background = v['--bg'];
  $('hueN').textContent = hue; $('tintN').textContent = tint;
  $('fgHueSw').style.background = 'rgb(' + fgRgb(fh, 100).join() + ')';
  $('fgTintSw').style.background = v['--fg'];
  $('fgHueN').textContent = fh; $('fgTintN').textContent = ft;
}
function step(id, k, d) { const el = $(id); let n = num(el, k) + d; n = isHue(k) ? (n + 360) % 360 : Math.max(L[k][0], Math.min(L[k][1], n)); el.value = n; paint(); }
function wheelUnits(e) {						// one notch is ~100 units (pixel-mode default)
  if (e.deltaMode === 1) return e.deltaY * (100 / 3);			// lines (Firefox): 3 lines = one notch
  if (e.deltaMode === 2) return e.deltaY * 100;				// pages
  return e.deltaY;
}
function notchWheel(fn) {						// high-res wheels fire many small deltaY; step once per notch
  let acc = 0, accSign = 0, accAt = 0;					// remainder is carried; idle 250ms or a reversal clears it
  return e => {
    e.preventDefault();
    const y = wheelUnits(e), now = Date.now();
    const sign = y < 0 ? -1 : y > 0 ? 1 : accSign;
    if (sign !== accSign || now - accAt > 250) acc = 0;
    accSign = sign; accAt = now;
    acc += y;
    const n = Math.trunc(acc / 100);
    acc -= n * 100;
    if (n) fn(n);
  };
}
$('hueBox').addEventListener('wheel', notchWheel(n => step('hue', 'BgHue', -n * 5)), { passive: false });	// same sign as before: wheel up (deltaY < 0) increases
$('tintBox').addEventListener('wheel', notchWheel(n => step('tint', 'BgTint', -n)), { passive: false });
$('fgHueBox').addEventListener('wheel', notchWheel(n => step('fghue', 'FgHue', -n * 5)), { passive: false });
$('fgTintBox').addEventListener('wheel', notchWheel(n => step('fgtint', 'FgTint', -n * 2)), { passive: false });
$('fs').addEventListener('wheel', e => { e.preventDefault(); $('setup').scrollTop += e.deltaY; }, { passive: false });
const applyFs = () => { $('fs').value = num($('fs'), 'FontSize'); paint(); };
$('fs').addEventListener('change', applyFs);
$('fs').addEventListener('blur', applyFs);
$('reset').addEventListener('click', () => { $('hue').value = D.BgHue; $('tint').value = D.BgTint; $('fs').value = D.FontSize; paint(); });
$('resetFg').addEventListener('click', () => { $('fghue').value = D.FgHue; $('fgtint').value = D.FgTint; paint(); });
$('default').addEventListener('click', () => {
  $('fs').value = DEF.FontSize;
  $('hue').value = DEF.BgHue;
  $('tint').value = DEF.BgTint;
  $('fghue').value = DEF.FgHue;
  $('fgtint').value = DEF.FgTint;
  document.querySelector('[name=sb]').value = DEF['Status Bar'];
  document.querySelector('[name=amb]').value = DEF.Ambiance;
  document.querySelector('[name=bottom]').checked = DEF.MenuBottom === '1';
  document.querySelector('[name=osk]').checked = DEF.osk === '1';
  document.querySelector('[name=wheel]').checked = DEF.WheelDir === '1';
  document.querySelector('[name=auto]').checked = DEF.AutoIndex === '1';
  document.querySelector('[name=snap]').checked = DEF.EdgeAlign === '1';
  document.querySelector('[name=npback]').checked = DEF.NotepadBack === '1';
  document.querySelector('[name=awake]').checked = DEF.AudioAwake === '1';
  paint();
});
let ixTimer;
async function ixPoll() {						// Auto index scan: show progress under the toggle while it runs, and Done when it finishes
  clearTimeout(ixTimer);
  let s; try { s = await (await fetch('/setup/index')).json(); } catch (e) { return; }
  const n = x => x.toLocaleString();
  $('ixBar').classList.toggle('on', s.running && s.total > 0);
  $('ixBar').firstChild.style.width = (s.total ? 100 * s.done / s.total : 0) + '%';
  $('ixMsg').textContent = s.running ? (s.total ? n(s.done) + ' of ' + n(s.total) + ', ' + n(s.made) + ' made' + (s.failed ? ', ' + n(s.failed) + ' failed' : '') + ', now: ' + s.current : s.current + ' ...') : s.ran ? (s.stop ? 'Stopped: ' : 'Done: ') + n(s.made) + ' made' + (s.failed ? ', ' + n(s.failed) + ' failed' : '') : '';
  if (s.running) ixTimer = setTimeout(ixPoll, 1000);
}
ixPoll();
let cleaning = 0;
$('clean').addEventListener('click', async () => {			// Clean cache: look first, ask, then move to the Recycle Bin
  if (cleaning) return;
  cleaning = 1;
  const m = $('cleanMsg');
  try {
    m.textContent = 'Looking ...';
    let r = await (await fetch('/setup/clean?scan', { method: 'POST' })).json();
    m.textContent = r.text;
    if (r.total && confirm(r.text + '.\\n\\nGo ahead? Recycled items can be restored from the Recycle Bin.')) {
      m.textContent = 'Cleaning ...';
      r = await (await fetch('/setup/clean?go', { method: 'POST' })).json();
      m.textContent = r.text;
    }
  } catch (e) { m.textContent = 'Clean cache failed: ' + e.message; }
  cleaning = 0;
});
// temporary GIF to mp4: button toggles start/stop, status polled every second (the poll keeps it alive), leaving Setup stops it
let gcTimer, gcOn = 0;
function gcShow(s) {
  const n = x => Number(x || 0).toLocaleString(), m = $('gcMsg');
  gcOn = s.running ? 1 : 0;
  $('gcGif').textContent = gcOn ? 'Stop converting GIFs' : 'Convert / redo GIFs to mp4';
  const seen = n(s.done + Number(s.deleted || 0) + s.skipped + s.failed) + ' / ' + n(s.total);
  if (s.running) m.textContent = 'Converted ' + n(s.done) + ' · Deleted ' + n(s.deleted) + (s.skipped ? ' · Skipped ' + n(s.skipped) : '') + (s.failed ? ' · Failed ' + n(s.failed) : '') + ' · ' + seen;
  else if (s.ran) m.textContent = (s.stopped ? 'Stopped' : 'Done') + ' — converted ' + n(s.done) + ', deleted ' + n(s.deleted) + (s.skipped ? ', skipped ' + n(s.skipped) : '') + (s.failed ? ', failed ' + n(s.failed) : '') + ' of ' + n(s.total);
}
async function gcPoll() {
  clearTimeout(gcTimer);
  let s; try { s = await (await fetch('/setup/gif2mp4/status', { cache: 'no-store' })).json(); } catch (e) { return; }
  gcShow(s);
  if (s.running) gcTimer = setTimeout(gcPoll, 1000);
}
$('gcGif').addEventListener('click', async () => {
  try { gcShow(await (await fetch(gcOn ? '/setup/gif2mp4/stop' : '/setup/gif2mp4/start', { method: 'POST' })).json()); } catch (e) {}
  gcPoll();
});
function gcLeave() { if (gcOn) navigator.sendBeacon('/setup/gif2mp4/stop'); }
addEventListener('pagehide', gcLeave);
addEventListener('beforeunload', gcLeave);
gcPoll();
// temporary repair of mp4 dates from the inca gifs folder: same toggle, polling and stop-on-leave as above
let gdTimer, gdOn = 0;
function gdShow(s) {
  const n = x => Number(x || 0).toLocaleString(), m = $('gdMsg');
  gdOn = s.running ? 1 : 0;
  $('gdGif').textContent = gdOn ? 'Stop repairing dates' : 'Repair GIF mp4 dates';
  if (s.running || s.ran || s.note) m.textContent = (s.running ? '' : s.stopped ? 'Stopped — ' : 'Done — ') + n(s.repaired) + ' repaired · ' + n(s.unmatched) + ' unmatched · ' + n(s.ambiguous) + ' ambiguous · ' + n(s.failed) + ' failed · ' + n(s.done) + ' / ' + n(s.total) + (s.note ? ' · ' + s.note : '');
}
async function gdPoll() {
  clearTimeout(gdTimer);
  let s; try { s = await (await fetch('/setup/gifdates/status', { cache: 'no-store' })).json(); } catch (e) { return; }
  gdShow(s);
  if (s.running) gdTimer = setTimeout(gdPoll, 1000);
}
$('gdGif').addEventListener('click', async () => {
  try { gdShow(await (await fetch(gdOn ? '/setup/gifdates/stop' : '/setup/gifdates/start', { method: 'POST' })).json()); } catch (e) {}
  gdPoll();
});
function gdLeave() { if (gdOn) navigator.sendBeacon('/setup/gifdates/stop'); }
addEventListener('pagehide', gdLeave);
addEventListener('beforeunload', gdLeave);
gdPoll();
function go(skip) { const f = $('f'); $('skip').disabled = !skip; if (skip) f.noValidate = true; f.requestSubmit(); }
function here() {
  try {
    const u = new URL($('return').value || document.referrer || '', location.href);
    if (u.origin !== location.origin) return '';
    if (u.pathname === '/setup' || u.pathname.startsWith('/setup/')) return '';
    return u.href;
  } catch (e) { return ''; }
}
function goBack() { const u = here(); if (u) location.href = u; else if (history.length > 1) history.back(); else location.href = '/'; }
function placeSetup() {
  const r = $('setupBar'), p = $('setup'); if (!r || !p) return;
  const top = r.getBoundingClientRect().top, gap = 20;
  p.style.bottom = (innerHeight - top + gap) + 'px';
  p.style.maxHeight = Math.max(80, top - gap - 8) + 'px';
}
$('return').value = here();
$('save').addEventListener('mousedown', () => go(0));
$('cancel').addEventListener('mousedown', e => { if (!$('f').dataset.first) { e.preventDefault(); goBack(); return; } go(1); });
$('myBack').addEventListener('mousedown', e => { e.preventDefault(); goBack(); });
$('f').addEventListener('keydown', e => { if (e.key == 'Enter' && e.target.tagName != 'TEXTAREA') { e.preventDefault(); go(0); } });
// voice models: the list from GET /setup/models, polled every second while a download runs
const mText = s => String(s).replace(/[&<"]/g, c => ({ '&': '&amp;', '<': '&lt;', '"': '&quot;' })[c]);
async function mPoll() {
  let s; try { s = await (await fetch('/setup/models', { cache: 'no-store' })).json(); } catch (e) { return; }
  const j = s.job, keep = new Set([...document.querySelectorAll('#mList input:checked')].map(x => x.dataset.id));
  $('mList').innerHTML = s.items.map(m => '<label class="mRow"><input type="checkbox" data-id="' + m.id + '"' +
    (m.installed ? ' checked disabled' : m.why || m.id == 'runtime' || j.running ? ' disabled' : keep.has(m.id) ? ' checked' : '') +
    '><b>' + m.name + '</b><span class="mNote" title="' + mText(m.why || m.note) + '">' + mText(m.why || m.note) + '</span><span class="mSize">' + m.size +
    '</span><span class="mSt' + (m.installed ? ' on' : '') + '">' + (m.installed ? 'installed' : m.why ? 'not available' : 'not installed') +
    (m.installed && m.removable && !j.running ? '<a data-del="' + m.id + '" title="send to the Recycle Bin">remove</a>' : '') + '</span></label>').join('');
  $('mMsg').textContent = j.running ? j.text + ' ' + j.pct + '%' : j.error ? 'stopped: ' + j.error + ' (Download again resumes)' : j.text == 'done' ? 'done' : '';
  $('mBar').className = j.running ? 'on' : ''; $('mBar').firstChild.style.width = j.pct + '%';
  $('mGet').style.display = j.running ? 'none' : '';
  clearTimeout(mPoll.t); if (j.running) mPoll.t = setTimeout(mPoll, 1000);
}
$('mGet').addEventListener('mousedown', async e => {
  e.preventDefault();
  const ids = [...document.querySelectorAll('#mList input:checked:not(:disabled)')].map(x => x.dataset.id);
  if (!ids.length) { $('mMsg').textContent = 'tick a model first'; return; }
  await fetch('/setup/models?get=' + ids.join(','), { method: 'POST' }); mPoll();
});
$('mSkip').addEventListener('mousedown', e => { e.preventDefault(); goBack(); });
$('mList').addEventListener('click', async e => {
  const id = e.target.dataset && e.target.dataset.del; if (!id) return;
  e.preventDefault();
  if (!confirm('Send ' + id + ' to the Recycle Bin? (Setup can download it again)')) return;
  $('mMsg').textContent = 'moving to the Recycle Bin...';
  await fetch('/setup/models?remove=' + id, { method: 'POST' }); mPoll();
});
mPoll();
placeSetup(); addEventListener('resize', placeSetup);
paint();
`;

function page(v, errors) {
    const chk = k => (v.vals[k] && v.vals[k] !== '0' ? ' checked' : '');
    const css = ('/' + INCA.replace(/\\/g, '/').replace(/^\//, '') + '/css.css').replace(/ /g, '%20');
    const area = (name, label, hint, rows, val, extra) =>
        `<label class="f"><span>${label}</span><textarea name="${name}" rows="${rows}" spellcheck="false"${extra || ''}>${esc(val)}</textarea><small>${hint}</small></label>`;
    const cell = (label, input, hint) =>
        `<div class="cell"><span class="l">${label}</span>${input}<small>${hint}</small></div>`;
    const tog = (name, key, label, hint, extra) =>
        `<div class="cell"><label class="toggle"><input type="checkbox" name="${name}" value="1"${chk(key)}><i></i>${label}</label><small>${hint}</small>${extra || ''}</div>`;
    const first = v.first;
    return (
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Inca - settings</title><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<link rel="stylesheet" href="' +
        css +
        '"><style>' +
        STYLE +
        '</style></head>' +
        '<body id="myBody" class="myBody setup" onload="myBody.style.opacity=1">' +
        '<form id="f" method="post" action="/setup" autocomplete="off"' +
        (first ? ' data-first="1"' : '') +
        '><input type="hidden" name="skip" id="skip" value="1" disabled><input type="hidden" name="return" id="return" value="">' +
        '<div id="setup"><h1>Inca settings</h1><p class="lead">' +
        (first
            ? 'Welcome. Tell Inca where your media is. Everything else can wait, and can be changed here any time.'
            : 'Change what you like, then Save. Other lines in settings.ini are left alone.') +
        '</p>' +
        (errors || []).map(e => '<div class="err">' + esc(e) + '</div>').join('') +
        '<h2>Folders</h2><div class="cols">' +
        area(
            'media',
            'Media folders',
            'One full path per line, e.g. D:\\Media. Used for search and indexing.',
            2,
            v.media,
            ' autofocus'
        ) +
        area('fol', 'Favorite folders', 'Optional. Opened often, one per line.', 2, v.fol) +
        area('terms', 'Search terms', 'Optional. Searched often, one per line.', 2, v.terms) +
        '</div>' +
        '<h2>Look and options</h2><div id="grid">' +
        cell(
            'Font size',
            `<input type="text" inputmode="numeric" id="fs" name="fs" min="${theme.LIM.FontSize[0]}" max="${theme.LIM.FontSize[1]}" step="0.1" value="${esc(v.vals.FontSize)}">`,
            'Whole page text. 16 is normal.'
        ) +
        cell(
            'Background',
            `<span class="sw" id="hueBox" title="wheel: colour"><b id="hueSw"></b><em id="hueN" style="font-style:normal"></em></span><span class="sw" id="tintBox" title="wheel: strength"><b id="tintSw"></b><em id="tintN" style="font-style:normal"></em></span><a class="reset" id="reset">reset</a>` +
                `<input type="hidden" id="hue" name="hue" value="${esc(v.vals.BgHue)}"><input type="hidden" id="tint" name="tint" value="${esc(v.vals.BgTint)}">`,
            'Wheel over the colour, then over the strength.'
        ) +
        cell(
            'Text colour',
            `<span class="sw" id="fgHueBox" title="wheel: colour"><b id="fgHueSw"></b><em id="fgHueN" style="font-style:normal"></em></span><span class="sw" id="fgTintBox" title="wheel: strength"><b id="fgTintSw"></b><em id="fgTintN" style="font-style:normal"></em></span><a class="reset" id="resetFg">reset</a>` +
                `<input type="hidden" id="fghue" name="fghue" value="${esc(v.vals.FgHue)}"><input type="hidden" id="fgtint" name="fgtint" value="${esc(v.vals.FgTint)}">`,
            'Wheel over the colour, then over the strength.'
        ) +
        cell(
            'Status bar',
            `<input type="text" inputmode="numeric" name="sb" min="0" max="100" value="${esc(v.vals['Status Bar'])}">`,
            'Clock and volume position, % from left.'
        ) +
        cell(
            'Ambiance',
            `<input type="text" inputmode="numeric" name="amb" value="${esc(v.ambPct ?? ambPct(v.vals.Ambiance))}">`,
            'Darkens the desktop, 0-100 %. 0 = off.'
        ) +
        tog('bottom', 'MenuBottom', 'Menu at bottom', 'Ribbons and panel at the bottom, thumbs above.') +
        tog('osk', 'osk', 'On-screen keyboard', 'Long-click a text box to open it.') +
        tog('wheel', 'WheelDir', 'Wheel direction', 'Off reverses the wheel.') +
        tog(
            'auto',
            'AutoIndex',
            'Auto index',
            'Index all media folders in the background (duration, poster, thumbsheet) and convert finished webm downloads to mp4.',
            '<span id="ixMsg"></span><i id="ixBar"><b></b></i>'
        ) +
        tog('snap', 'EdgeAlign', 'Edge align', 'Snap a nearly full-height browser to the screen edges.') +
        tog('npback', 'NotepadBack', 'Notepad back button', 'Back button saves and closes Notepad.') +
        tog(
            'awake',
            'AudioAwake',
            'Audio awake',
            'Keeps the sound device awake so the volume gesture does not stall.'
        ) +
        cell(
            'Maintenance',
            '<a class="act" id="clean">Clean cache</a><span id="cleanMsg"></span>' +
                // temporary GIF to mp4 / redo (gif2mp4.js): remove this line and #gcMsg later
                '<br><a class="act" id="gcGif">Convert / redo GIFs to mp4</a><span id="gcMsg"></span>' +
                // temporary mp4 date repair (gif2mp4.js): remove this line and #gdMsg later
                '<br><a class="act" id="gdGif">Repair GIF mp4 dates</a><span id="gdMsg"></span>',
            ''
        ) +
        '</div>' +
        '<h2 id="models">Voice models</h2><div id="mList"></div><i id="mBar"><b></b></i>' +
        '<div id="mAct"><a class="act" id="mGet">Download ticked</a><a class="act" id="mSkip">Skip</a><span id="mMsg"></span></div>' +
        '<small>Ticked models download in the background (you can leave this page), resume after a break and are checked before use. ' +
        'Everything stays inside the Inca folder (app\\tools); nothing is installed in Windows. Remove sends a model to the Recycle Bin.</small>' +
        '</div>' +
        '</form>' +
        '<div id="setupBar"><a id="myBack" title="back to Inca">&#129028;</a><span class="lbl">Settings</span><span class="sp"></span>' +
        '<a id="default">Default</a><a id="cancel">' +
        (first ? 'Skip (defaults)' : 'Cancel') +
        '</a><a id="save">' +
        (first ? 'Start' : 'Save') +
        '</a></div>' +
        '<script src="' +
        css.replace(/css\.css$/, 'cache/apps/osk.js') +
        '"></script><script>' +
        SCRIPT +
        '</script></body></html>'
    );
}

function view(fields) {
    const s = R.loadSettings(),
        vals = current(s),
        first = !has(SETTINGS) || /(^|\|)firstRun\/1(\||$)/i.test(s.config || '');
    const lines = x =>
        String(x || '')
            .split('|')
            .map(y => y.trim().replace(/\\+$/, ''))
            .filter(Boolean)
            .join('\n');
    const fol = String(s.fol || ''); // the ini's Fol, Pictures and Downloads included
    const v = {
        vals,
        first,
        media: lines(s.mediaFolders),
        fol: lines(fol),
        terms: String(s.search || '')
            .split('|')
            .filter(Boolean)
            .join('\n')
    };
    if (fields) {
        Object.assign(v, { media: fields.media || '', fol: fields.fol || '', terms: fields.terms || '' });
        vals.FontSize = String(theme.clamp('FontSize', fields.fs));
        vals.BgHue = String(theme.clamp('BgHue', fields.hue));
        vals.BgTint = String(theme.clamp('BgTint', fields.tint));
        vals.FgHue = String(theme.clamp('FgHue', fields.fghue));
        vals.FgTint = String(theme.clamp('FgTint', fields.fgtint));
        vals['Status Bar'] = fields.sb ?? vals['Status Bar'];
        v.ambPct = fields.amb ?? ambPct(vals.Ambiance); // the % as typed
        for (const [k, n] of [
            ['MenuBottom', 'bottom'],
            ['osk', 'osk'],
            ['WheelDir', 'wheel'],
            ['AutoIndex', 'auto'],
            ['EdgeAlign', 'snap'],
            ['NotepadBack', 'npback'],
            ['AudioAwake', 'awake']
        ])
            vals[k] = fields[n] ? '1' : '0';
    }
    return v;
}

const local = req =>
    /^(localhost|127\.0\.0\.1)$/i.test(String(req.headers.host || '').replace(/:\d+$/, '')) &&
    (!req.headers.origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.origin)); // no cross-site writes

function safeReturn(u, req) {
    // same host only, never /setup (no open redirect)
    try {
        const host = String(req.headers.host || 'localhost');
        const x = new URL(String(u || ''), 'http://' + host);
        if (x.host !== host) return '';
        if (/^\/setup(\/|\?|$)/.test(x.pathname)) return '';
        return x.pathname + x.search + x.hash;
    } catch (e) {
        return '';
    }
}

// GET /setup/index: the Index all scan status as json. POST starts it, POST ?stop stops it after the current files.
function indexAll(req, res) {
    const ia = require('./indexall');
    const ok = local(req);
    if (ok && req.method === 'POST') {
        if (req.url.endsWith('?stop')) ia.stop();
        else ia.start();
    }
    res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(ok ? JSON.stringify(ia.status()) : '{}');
    return true;
}

// POST /setup/clean?scan only looks, ?go moves to the Recycle Bin. Both answer { total, text }.
async function cleanCache(req, res) {
    const ok = local(req) && req.method === 'POST';
    let r = {};
    if (ok) r = await require('./cleancache').clean(req.url.endsWith('?go'));
    res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(r));
}

function restartPage(back) {
    const to = JSON.stringify(back || '/');
    return (
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Inca - settings</title>' +
        '<style>body{background:#0a0804;color:pink;font:16px sans-serif;padding:2em}</style></head>' +
        '<body>Restarting Inca...<script>(function(){const to=' +
        to +
        ';const t0=Date.now();function go(){location.href=to;}' +
        'function ping(down){fetch("/ping",{cache:"no-store"}).then(function(){' +
        'if(down) go(); else if(Date.now()-t0>8000) go(); else setTimeout(function(){ping(false);},300);' +
        '}).catch(function(){setTimeout(function(){ping(true);},400);});}' +
        'setTimeout(function(){ping(false);},400);})();</script></body></html>'
    );
}

// GET /setup/models: the voice model list as json. POST ?get=a,b starts a background download, POST ?remove=id recycles.
async function models(req, res) {
    const m = require('./models');
    const ok = local(req);
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (ok && req.method === 'POST') {
        if (q.get('get')) m.install(q.get('get').split(','));
        if (q.get('remove')) await m.remove(q.get('remove'));
    }
    res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(ok ? JSON.stringify(m.status()) : '{}');
}

// -> true when /setup was answered here
function route(req, res, nav) {
    if (req.url === '/setup/models' || req.url.startsWith('/setup/models?')) {
        models(req, res);
        return true;
    }
    if (req.url === '/setup/index' || req.url === '/setup/index?stop') return indexAll(req, res);
    // temporary GIF to mp4: POST start / stop, GET status (each status poll is the heartbeat)
    const gc = /^\/setup\/gif2mp4\/(start|stop|status)$/.exec(req.url);
    if (gc) {
        const t = require('./gif2mp4');
        const ok = local(req) && (gc[1] === 'status' ? req.method === 'GET' : req.method === 'POST');
        if (ok && gc[1] !== 'status') t[gc[1]]();
        res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(ok ? JSON.stringify(t.status()) : '{}');
        return true;
    }
    // temporary mp4 date repair: POST start / stop, GET status (each status poll is the heartbeat)
    const gd = /^\/setup\/gifdates\/(start|stop|status)$/.exec(req.url);
    if (gd) {
        const t = require('./gif2mp4').dates;
        const ok = local(req) && (gd[1] === 'status' ? req.method === 'GET' : req.method === 'POST');
        if (ok && gd[1] !== 'status') t[gd[1]]();
        res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(ok ? JSON.stringify(t.status()) : '{}');
        return true;
    }
    if (req.url === '/setup/clean?scan' || req.url === '/setup/clean?go') {
        cleanCache(req, res);
        return true;
    }
    if (req.url !== '/setup' && !req.url.startsWith('/setup?')) return false;
    const send = (code, body, h) => {
        res.writeHead(
            code,
            Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, h)
        );
        res.end(body);
    };
    if (!local(req)) {
        send(403, 'off');
        return true;
    }
    if (req.method === 'GET') {
        send(200, page(view()));
        return true;
    }
    if (req.method !== 'POST') {
        send(405, 'no');
        return true;
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', c => {
        body += c;
        if (body.length > 16384) req.destroy();
    });
    req.on('end', async () => {
        const f = Object.fromEntries(new URLSearchParams(body));
        const r = apply(f);
        if (!r.ok) {
            send(400, page(view(f), r.errors));
            return;
        }
        const back = safeReturn(f.return, req);
        if (r.restart) {
            let to = back;
            if (!to) {
                try {
                    const st = await require('./host').ensureStart(nav);
                    if (st) to = st.path;
                } catch (e) {}
            }
            send(200, restartPage(to || '/'));
            setTimeout(() => {
                require('./ahklink')
                    .send('#Restart###')
                    .catch(() => {});
            }, 300);
            return;
        }
        if (back) {
            send(303, '', { Location: back });
            return;
        }
        let st = null;
        try {
            st = await require('./host').ensureStart(nav);
        } catch (e) {}
        if (st) send(303, '', { Location: st.path });
        else
            send(
                200,
                '<!DOCTYPE html><meta charset="utf-8"><body style="background:#0a0804;color:pink;font:16px sans-serif;padding:2em">Saved. Open Inca again.</body>'
            );
    });
    return true;
}

module.exports = { needsSetup, apply, route, mergeConfig, current, folder, DEF };
