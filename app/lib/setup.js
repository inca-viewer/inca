// Batch 8: first-run / settings page, served by Node at /setup (no AHK, works on any OS).
// Opens by itself at launch when there is no settings.ini (and no ini.ini to rename) or config has firstRun/1.
// Owns only: searchFolders, indexFolders, and the config tokens Status Bar, Ambiance, osk, WheelDir, AutoIndex (firstRun is removed
// on save). Every other key and token (Fol, Search, Fav, Music, anything else, even old Mute/Pause) is left as it is, via iniWrite.
const fs = require('fs');
const { toLocal, ensureSettings, SETTINGS, SETTINGS_LEGACY } = require('./paths');
const R = require('./render');

const DEF = { 'Status Bar': '2', Ambiance: '0', osk: '1', WheelDir: '1', AutoIndex: '1' };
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

const STYLE = 'html,textarea{scrollbar-width:thin;scrollbar-color:#3a2f30 #0b0b0b}textarea{resize:vertical}body{background:#0b0b0b;color:#826858;font:16px "Segoe UI",system-ui,sans-serif;margin:0;display:flex;justify-content:center}'
    + 'main{max-width:660px;padding:2em 1.2em 4em}h1{color:pink;font-weight:600;margin:.2em 0}h2{color:pink;font-size:1.05em;margin:1.8em 0 .4em}'
    + 'p,label small{color:#826858;font-size:.9em}input[type=text],input[type=number],textarea{background:#161616;border:1px solid #2b2824;color:#d8c8c0;'
    + 'padding:.35em .5em;width:100%;box-sizing:border-box;font:inherit;border-radius:4px;display:block;margin:.3em 0}input[type=number]{width:5em!important;max-width:5em}input[type=checkbox]{width:auto;margin:.3em .4em .3em 0}'
    + '.row{margin:.9em 0}.row label{display:block;color:#b8a090}.err{color:#e55;margin:.3em 0}.note{color:#b8a090}'
    + 'button{background:#1c1c1c;color:pink;border:1px solid #3a2f30;padding:.6em 1.4em;font:inherit;border-radius:4px;cursor:pointer;margin-right:.6em}button:hover{background:#2a1f21}';

function page(v, errors) {
    const chk = k => (v.vals[k] && v.vals[k] !== '0') ? ' checked' : '';
    const row = (name, label, note, input) => `<div class="row"><label>${label}${input}<small>${note}</small></label></div>`;
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Inca - settings</title><style>' + STYLE + '</style></head><body><main>'
        + '<h1>Inca settings</h1><p>' + (v.first ? 'Welcome. Tell Inca where your media is and pick a few options. You can change any of this later from the page menu (settings) or at /setup.' : 'Change what you like and save. Other lines in settings.ini are left alone.') + '</p>'
        + (errors || []).map(e => '<div class="err">' + esc(e) + '</div>').join('')
        + '<form method="post" action="/setup"><h2>1. Folders</h2>'
        + row('media', 'Media folders', 'Where your videos, pictures and music are, one full path per line, e.g. D:\\Media. Used for search and indexing.', `<textarea name="media" rows="4" autofocus>${esc(v.media)}</textarea>`)
        + row('fol', 'Favorite folders (optional)', 'Folders you open often, one per line. They show in the folders list.', `<textarea name="fol" rows="4">${esc(v.fol)}</textarea>`)
        + row('terms', 'Search terms (optional)', 'Words you search for often, one per line. They show in the search list.', `<textarea name="terms" rows="4">${esc(v.terms)}</textarea>`)
        + '<h2>2. Options</h2>'
        + row('sb', 'Status Bar', 'Where the clock and volume sit across the screen, as a percent from the left (0-100).', `<input type="number" name="sb" min="0" max="100" value="${esc(v.vals['Status Bar'])}">`)
        + row('amb', 'Ambiance', 'Darkens the desktop around the browser and tucks the window to the top. 0 = off, 255 = black.', `<input type="number" name="amb" min="0" max="999" value="${esc(v.vals.Ambiance)}">`)
        + row('osk', 'On-screen keyboard', 'Long-click a text box to open the Windows on-screen keyboard.', `<input type="checkbox" name="osk" value="1"${chk('osk')}>`)
        + row('wheel', 'Wheel direction', 'On = the default wheel direction, off = reversed.', `<input type="checkbox" name="wheel" value="1"${chk('WheelDir')}>`)
        + row('auto', 'Auto index', 'Index new videos and audio in the background, and turn Downloads .webm into .mp4.', `<input type="checkbox" name="auto" value="1"${chk('AutoIndex')}>`)
        + '<p>Status Bar, Ambiance and the keyboard take effect the next time Inca starts.</p>'
        + '<button type="submit">Save</button><button type="submit" name="skip" value="1" formnovalidate>' + (v.first ? 'Skip (use defaults)' : 'Cancel without changes') + '</button>'
        + '</form></main></body></html>';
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
        else send(200, '<!DOCTYPE html><meta charset="utf-8"><body style="background:#0b0b0b;color:pink;font:16px sans-serif;padding:2em">Saved. Open Inca again.</body>');
    });
    return true;
}

module.exports = { needsSetup, apply, route, mergeConfig, current, folder, DEF };
