// Batch 8: first-run / settings page, served by Node at /setup (no AHK, works on any OS).
// Opens by itself at launch when there is no settings.ini (and no ini.ini to rename) or config has firstRun/1.
// Owns only: searchFolders, indexFolders, and the config tokens Status Bar, Ambiance, osk, WheelDir, AutoIndex, FontSize, BgHue, BgTint (firstRun is removed
// on save). Every other key and token (Fol, Search, Fav, Music, anything else, even old Mute/Pause) is left as it is, via iniWrite.
const fs = require('fs');
const { toLocal, ensureSettings, SETTINGS, SETTINGS_LEGACY, INCA } = require('./paths');
const R = require('./render');
const theme = require('./theme');

const DEF = { 'Status Bar': '2', Ambiance: '0', osk: '1', WheelDir: '1', AutoIndex: '1', FontSize: '16', BgHue: '40', BgTint: '4' };
const OWN = Object.keys(DEF);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const has = f => { try { return fs.existsSync(f); } catch (e) { return false; } };

function needsSetup() {
    ensureSettings();
    if (!has(SETTINGS) && !has(SETTINGS_LEGACY)) return true;
    return /(^|\|)firstRun\/1(\||$)/i.test(R.loadSettings().config || '');
}

function current(s) {						// token values now, else the defaults
    const map = {};
    for (const t of String(s.config || '').split('|')) { const i = t.indexOf('/'); if (i > 0) map[t.slice(0, i).toLowerCase()] = t.slice(i + 1); }
    const vals = {};
    for (const k of OWN) vals[k] = map[k.toLowerCase()] ?? DEF[k];
    return vals;
}

function mergeConfig(config, vals) {				// replace our tokens in place, keep the rest in order, drop firstRun, add what is missing
    const seen = new Set(), out = [];
    for (const t of String(config || '').split('|').filter(x => x !== '')) {
        const k = t.split('/')[0];
        if (/^firstRun$/i.test(k)) continue;
        const own = OWN.find(o => o.toLowerCase() === k.toLowerCase());
        if (!own) { out.push(t); continue; }
        if (!seen.has(own)) { seen.add(own); out.push(own + '/' + vals[own]); }
    }
    for (const o of OWN) if (!seen.has(o)) out.push(o + '/' + vals[o]);
    return out.join('|');
}

function folder(raw) {						// typed path -> 'D:\Media' (no trailing \), or null when it is not an existing folder
    let p = String(raw || '').trim().replace(/^"(.*)"$/, '$1').replace(/\//g, '\\').replace(/\\+$/, '');
    if (/^[a-z]:$/i.test(p)) p += '\\';				// drive root keeps its separator
    try { if (p && fs.statSync(toLocal(p + '\\')).isDirectory()) return p.replace(/\\$/, ''); } catch (e) {}
    return null;
}

// fields: media, fol (one path per line), terms (one per line), sb, amb, osk, wheel, auto (checkbox present = on), skip. -> { ok } | { errors }
function apply(f) {
    const fo = require('./fileops');
    if (!fo.iniWritable()) return { errors: ['settings.ini is UTF-16 - save it as UTF-8 or ANSI first.'] };
    const fresh = !has(ensureSettings());
    const s = R.loadSettings(), vals = current(s), errors = [];
    let list = null, favs = null;
    if (!f.skip) {
        const paths = raw => { const out = []; for (const line of String(raw || '').split(/\r?\n/)) {
            if (!line.trim()) continue;
            const p = folder(line);
            if (p === null) errors.push('Folder not found: ' + line.trim());
            else if (!out.some(x => x.toLowerCase() === p.toLowerCase())) out.push(p);
        } return out; };
        list = paths(f.media);
        if (!list.length && !errors.length) errors.push('Enter at least one media folder.');
        favs = paths(f.fol);
        const num = (v, max, name) => { const n = String(v ?? '').trim(); if (/^\d+$/.test(n) && +n <= max) return String(+n); errors.push(name + ' must be a number from 0 to ' + max + '.'); return vals[name]; };
        vals['Status Bar'] = num(f.sb, 100, 'Status Bar');
        vals.Ambiance = num(f.amb, 999, 'Ambiance');
        vals.FontSize = String(theme.clamp('FontSize', f.fs)); vals.BgHue = String(theme.clamp('BgHue', f.hue)); vals.BgTint = String(theme.clamp('BgTint', f.tint));
        vals.osk = f.osk ? '1' : '0'; vals.WheelDir = f.wheel ? '1' : '0'; vals.AutoIndex = f.auto ? '1' : '0';
        if (errors.length) return { errors };
    } else if (fresh) Object.assign(vals, DEF);
    const w = (k, v) => fo.iniWrite('Settings', k, v);
    w('config', mergeConfig(s.config, vals));
    if (list) { const t = []; for (const x of String(f.terms || '').split(/\r?\n/)) { const y = x.replace(/\|/g, '').trim(); if (y && !t.some(z => z.toLowerCase() === y.toLowerCase())) t.push(y); } w('Search', t.join('|')); }
    if (list) { const v = list.map(x => x + '\\').join('|'); w('searchFolders', v); w('indexFolders', v); w('Fol', favs.map(x => x + '\\').join('|')); }
    else if (fresh) { w('searchFolders', ''); w('indexFolders', ''); }
    if (fresh) for (const k of ['Fol', 'Search', 'Fav', 'Music']) w(k, '');	// AHK IniRead gives "ERROR" for a missing key
    return { ok: true };
}

const STYLE = `
#setup {position: fixed; left: 50%; transform: translateX(-50%); top: 4vh; bottom: 9.5em; width: min(46em, 92vw); box-sizing: border-box; overflow-y: auto; overflow-x: hidden;
  scrollbar-width: thin; scrollbar-color: #ddc0cb24 transparent; padding: 1.1em 1.8em .8em; border: 1px solid #ffc0cb2a; border-radius: 1em; background: #ffc0cb05;
  -webkit-mask-image: linear-gradient(transparent, #000 1.2em, #000 calc(100% - 1.2em), transparent); mask-image: linear-gradient(transparent, #000 1.2em, #000 calc(100% - 1.2em), transparent)}
#setup h1 {margin: 0 0 .2em; font-size: 1.15em; font-weight: bold; color: pink; letter-spacing: .04em}
#setup .lead {margin: 0 0 .6em; font-size: .92em; color: #826858b0}
#setup h2 {margin: 1.2em 0 .4em; font-size: .72em; font-weight: bold; letter-spacing: .22em; text-transform: uppercase; color: #ffc0cb70}
#setup label.f {display: block; margin: .8em 0 0}
#setup label.f > span, #setup .cell > .l {display: block; font-size: .8em; color: #826858; margin-bottom: .2em}
#setup small {display: block; margin-top: .15em; font-size: .72em; color: #82685870; line-height: 1.35}
#setup textarea, #setup input[type=number] {box-sizing: border-box; width: 100%; background: #ffc0cb05; border: 1px solid #ffc0cb18; border-radius: .6em; color: #d8c8c0;
  font: inherit; padding: .4em .7em; outline: none; user-select: text; transition: .3s}
#setup textarea {resize: vertical; scrollbar-width: thin; scrollbar-color: #ddc0cb24 transparent; line-height: 1.5}
#setup textarea:focus, #setup input[type=number]:focus {border-color: #ffc0cb55; background: #ffc0cb0a}
#setup input[type=number] {width: 4.6em; text-align: center; -moz-appearance: textfield; appearance: textfield}
#setup input[type=number]::-webkit-inner-spin-button {display: none}
#setup .two {display: grid; grid-template-columns: 1fr 1fr; gap: 0 1.4em}
#grid {display: grid; grid-template-columns: repeat(auto-fill, minmax(11.5em, 1fr)); gap: 1em 1.4em; align-items: start}
#setup .cell {min-width: 0}
#setup .toggle {display: inline-flex; align-items: center; cursor: pointer; color: #826858; transition: .3s; user-select: none}
#setup .toggle input {display: none}
#setup .toggle i {display: inline-block; width: 1.9em; height: 1em; border-radius: 1em; border: 1px solid #ffc0cb30; margin-right: .6em; position: relative; transition: .3s}
#setup .toggle i::after {content: ''; position: absolute; top: 2px; left: 2px; width: calc(1em - 6px); height: calc(1em - 6px); border-radius: 50%; background: #826858; transition: .3s}
#setup .toggle input:checked + i {border-color: #ffc0cb88; background: #ffc0cb14}
#setup .toggle input:checked + i::after {left: calc(100% - 1em + 2px); background: pink}
#setup .toggle:hover {color: pink}
.sw {display: inline-flex; align-items: center; gap: .55em; margin-right: 1.1em; cursor: ns-resize; user-select: none; color: #826858; font-size: .85em}
.sw b {display: block; width: 2.3em; height: 1.5em; border-radius: .5em; border: 1px solid #ffc0cb40; transition: border-color .3s}
.sw:hover b {border-color: pink}
.sw:hover {color: pink}
#setup a.reset {margin-left: .3em; font-size: .75em; color: #82685880; cursor: pointer}
#setup a.reset:hover {color: pink}
.err {color: #e55; margin: .4em 0; font-size: .9em}
#setupMenu {position: fixed; left: 0; right: 0; bottom: 0; height: 12em; pointer-events: none}
#setupMenu #myRibbon1 a, #setupMenu #myRibbon2 a {cursor: pointer; pointer-events: auto}
#setupMenu .myPanel {padding-bottom: 0}
`;

const SCRIPT = `
${theme.PURE}
const $ = id => document.getElementById(id), root = document.documentElement, D = ${JSON.stringify(theme.DEF)}, L = ${JSON.stringify(theme.LIM)};
const num = (el, k) => { const n = Math.round(Number(el.value)); return Number.isFinite(n) && el.value !== '' ? Math.max(L[k][0], Math.min(L[k][1], n)) : D[k]; };
function paint() {
  const hue = num($('hue'), 'BgHue'), tint = num($('tint'), 'BgTint'), size = num($('fs'), 'FontSize');
  const v = themeVars(hue, tint, size);
  for (const k in v) root.style.setProperty(k, v[k]);
  const c = hsv(hue, 0.6, 1).map(Math.round);
  $('hueSw').style.background = 'rgb(' + c.join() + ')';
  $('tintSw').style.background = v['--bg'];
  $('hueN').textContent = hue; $('tintN').textContent = tint;
}
function step(id, k, d) { const el = $(id); let n = num(el, k) + d; n = k == 'BgHue' ? (n + 360) % 360 : Math.max(L[k][0], Math.min(L[k][1], n)); el.value = n; paint(); }
$('hueBox').addEventListener('wheel', e => { e.preventDefault(); step('hue', 'BgHue', e.deltaY < 0 ? 5 : -5); }, { passive: false });
$('tintBox').addEventListener('wheel', e => { e.preventDefault(); step('tint', 'BgTint', e.deltaY < 0 ? 1 : -1); }, { passive: false });
$('fs').addEventListener('wheel', e => { if (document.activeElement !== e.target) return; e.preventDefault(); step('fs', 'FontSize', e.deltaY < 0 ? 1 : -1); }, { passive: false });
$('fs').addEventListener('input', paint);
$('reset').addEventListener('click', () => { $('hue').value = D.BgHue; $('tint').value = D.BgTint; $('fs').value = D.FontSize; paint(); });
function go(skip) { const f = $('f'); $('skip').disabled = !skip; if (skip) f.noValidate = true; f.requestSubmit(); }
$('save').addEventListener('mousedown', () => go(0)); $('cancel').addEventListener('mousedown', () => go(1));
$('f').addEventListener('keydown', e => { if (e.key == 'Enter' && e.target.tagName != 'TEXTAREA') { e.preventDefault(); go(0); } });
paint();
`;

function page(v, errors) {
    const chk = k => (v.vals[k] && v.vals[k] !== '0') ? ' checked' : '';
    const css = ('/' + INCA.replace(/\\/g, '/').replace(/^\//, '') + '/css.css').replace(/ /g, '%20');
    const area = (name, label, hint, rows, val, extra) => `<label class="f"><span>${label}</span><textarea name="${name}" rows="${rows}" spellcheck="false"${extra || ''}>${esc(val)}</textarea><small>${hint}</small></label>`;
    const cell = (label, input, hint) => `<div class="cell"><span class="l">${label}</span>${input}<small>${hint}</small></div>`;
    const tog = (name, key, label, hint) => `<div class="cell"><label class="toggle"><input type="checkbox" name="${name}" value="1"${chk(key)}><i></i>${label}</label><small>${hint}</small></div>`;
    const first = v.first;
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Inca - settings</title><meta name="viewport" content="width=device-width, initial-scale=1">'
        + '<link rel="stylesheet" href="' + css + '"><style>' + STYLE + '</style></head>'
        + '<body id="myBody" class="myBody" onload="myBody.style.opacity=1">'
        + '<form id="f" method="post" action="/setup" autocomplete="off"><input type="hidden" name="skip" id="skip" value="1" disabled>'
        + '<div id="setup"><h1>Inca settings</h1><p class="lead">' + (first ? 'Welcome. Tell Inca where your media is. Everything else can wait, and can be changed here any time.' : 'Change what you like, then Save. Other lines in settings.ini are left alone.') + '</p>'
        + (errors || []).map(e => '<div class="err">' + esc(e) + '</div>').join('')
        + '<h2>Folders</h2>'
        + area('media', 'Media folders', 'One full path per line, e.g. D:\\Media. Used for both searching and indexing.', 3, v.media, ' autofocus')
        + '<div class="two">' + area('fol', 'Favorite folders', 'Optional. Opened often, one per line.', 3, v.fol)
        + area('terms', 'Search terms', 'Optional. Searched often, one per line.', 3, v.terms) + '</div>'
        + '<h2>Look and options</h2><div id="grid">'
        + cell('Font size', `<input type="number" id="fs" name="fs" min="${theme.LIM.FontSize[0]}" max="${theme.LIM.FontSize[1]}" value="${esc(v.vals.FontSize)}">`, 'Whole page text. 16 is normal.')
        + cell('Background', `<span class="sw" id="hueBox" title="wheel: colour"><b id="hueSw"></b><em id="hueN" style="font-style:normal"></em></span><span class="sw" id="tintBox" title="wheel: strength"><b id="tintSw"></b><em id="tintN" style="font-style:normal"></em></span><a class="reset" id="reset">reset</a>`
            + `<input type="hidden" id="hue" name="hue" value="${esc(v.vals.BgHue)}"><input type="hidden" id="tint" name="tint" value="${esc(v.vals.BgTint)}">`, 'Wheel over the colour, then over the strength.')
        + cell('Status bar', `<input type="number" name="sb" min="0" max="100" value="${esc(v.vals['Status Bar'])}">`, 'Clock and volume position, % from left.')
        + cell('Ambiance', `<input type="number" name="amb" min="0" max="999" value="${esc(v.vals.Ambiance)}">`, 'Darkens the desktop. 0 = off.')
        + tog('osk', 'osk', 'On-screen keyboard', 'Long-click a text box to open it.')
        + tog('wheel', 'WheelDir', 'Wheel direction', 'Off reverses the wheel.')
        + tog('auto', 'AutoIndex', 'Auto index', 'Index new media in the background.')
        + '</div><p class="lead" style="margin-top:1.4em">Status bar, Ambiance and the keyboard apply the next time Inca starts. Look changes apply when a page is reloaded.</p></div>'
        + '</form>'
        + "<div id='setupMenu'><div id='z1' class='fade'></div><div id='z2' class='fade'></div><div class='myPanel' style='bottom:3.2em'>"
        + "<div id='myRibbon1'><a id='myBack' href='/' title='back to Inca'>&#129028;</a><a style='width:18rem;font-size:.9em;color:pink;text-align:left'>Settings</a></div>"
        + "<div id='myRibbon2' class='ribbon' style='width:100%;background:#ffc0cb06'><a id='save' style='width:6em;color:pink'>" + (first ? 'Start' : 'Save') + "</a><a id='cancel' style='width:8em'>" + (first ? 'Skip (defaults)' : 'Cancel') + "</a></div></div></div>"
        + '<script>' + SCRIPT + '</script></body></html>';
}

function view(fields) {
    const s = R.loadSettings(), vals = current(s), first = !has(SETTINGS) || /(^|\|)firstRun\/1(\||$)/i.test(s.config || '');
    const parts = [];							// every folder from both lines, search first, so saving never drops one
    for (const x of (String(s.searchFolders || '') + '|' + String(s.indexFolders || '')).split('|')) {
        const y = x.trim().replace(/\\+$/, '');
        if (y && !parts.some(z => z.toLowerCase() === y.toLowerCase())) parts.push(y);
    }
    const lines = x => String(x || '').split('|').map(y => y.trim().replace(/\\+$/, '')).filter(Boolean).join('\n');
    const fol = String(s.fol || '').split('|').slice(2).join('|');	// loadSettings puts Pictures and Downloads in front; only the ini's own Fol is edited here
    const v = { vals, first, media: parts.join('\n'), fol: lines(fol), terms: String(s.search || '').split('|').filter(Boolean).join('\n') };
    if (fields) { Object.assign(v, { media: fields.media || '', fol: fields.fol || '', terms: fields.terms || '' });
        vals.FontSize = String(theme.clamp('FontSize', fields.fs)); vals.BgHue = String(theme.clamp('BgHue', fields.hue)); vals.BgTint = String(theme.clamp('BgTint', fields.tint));
        vals['Status Bar'] = fields.sb ?? vals['Status Bar']; vals.Ambiance = fields.amb ?? vals.Ambiance;
        for (const [k, n] of [['osk', 'osk'], ['WheelDir', 'wheel'], ['AutoIndex', 'auto']]) vals[k] = fields[n] ? '1' : '0'; }
    return v;
}

const local = req => /^(localhost|127\.0\.0\.1)$/i.test(String(req.headers.host || '').replace(/:\d+$/, ''))
    && (!req.headers.origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.origin));	// no cross-site writes

// -> true when /setup was answered here
function route(req, res, nav) {
    if (req.url !== '/setup' && !req.url.startsWith('/setup?')) return false;
    const send = (code, body, h) => { res.writeHead(code, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, h)); res.end(body); };
    if (!local(req)) { send(403, 'off'); return true; }
    if (req.method === 'GET') { send(200, page(view())); return true; }
    if (req.method !== 'POST') { send(405, 'no'); return true; }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', c => { body += c; if (body.length > 16384) req.destroy(); });
    req.on('end', async () => {
        const f = Object.fromEntries(new URLSearchParams(body));
        const r = apply(f);
        if (!r.ok) { send(400, page(view(f), r.errors)); return; }
        let st = null;
        try { st = await require('./host').ensureStart(nav); } catch (e) {}
        if (st) send(303, '', { Location: st.path });
        else send(200, '<!DOCTYPE html><meta charset="utf-8"><body style="background:#0a0804;color:pink;font:16px sans-serif;padding:2em">Saved. Open Inca again.</body>');
    });
    return true;
}

module.exports = { needsSetup, apply, route, mergeConfig, current, folder, DEF };
