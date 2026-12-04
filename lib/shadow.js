// Shadow-mode compare: rebuild list + htm under cache/shadow/ and diff against AHK's
// cache/temp and cache/html. Read-only towards AHK files. Toggled by a "shadow" line
// in node-cmds.txt. Runs after the HTTP reply so it must not delay the page.

const fs = require('fs');
const path = require('path');
const { INCA, toLocal, parseTabSettings, asWin } = require('./paths');
const A = require('./ahk');
const R = require('./render');

const SHADOW_ROOT = path.join(INCA, 'cache', 'shadow');
const LOG = path.join(INCA, 'cache', 'apps', 'node-shadow.log');
const LOG_MAX = 5 * 1024 * 1024;

function stamp() {
    const d = new Date();
    return d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

function logLine(text) {
    try {
        fs.mkdirSync(path.dirname(LOG), { recursive: true });
        let size = 0;
        try { size = fs.statSync(LOG).size; } catch (e) {}
        if (size > LOG_MAX) fs.renameSync(LOG, path.join(path.dirname(LOG), 'node-shadow.old.log'));
        fs.appendFileSync(LOG, stamp() + '\t' + text + '\r\n', 'utf8');
    } catch (e) {}
}

function stripBom(s) { return String(s ?? '').replace(/^\uFEFF/, ''); }
function normNl(s) { return stripBom(s).replace(/\r\n/g, '\n').replace(/\r/g, '\n'); }

function readIf(p) {
    try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; }
}

function listLines(text) {
    return normNl(text || '').split('\n').filter(l => l !== '');
}

// Shuffle assigns a walk-order listId, then Sort Random shuffles whole lines, so
// the first field is not a stable identity. Compare the pre-shuffle candidate
// (path/type/start/fold) as a bag.
function listPayload(line) {
    const i = String(line).indexOf('/');
    return i < 0 ? String(line) : String(line).slice(i + 1);
}

function listPath(line) {
    const i = String(line).indexOf('/');
    if (i < 0) return '';
    const rest = String(line).slice(i + 1);		// path/type/start/fold
    const j = rest.indexOf('/');
    return j < 0 ? rest : rest.slice(0, j);
}

function bagDiff(aKeys, nKeys, limit) {
    const Aset = new Map(), Nset = new Map();
    for (const k of aKeys) Aset.set(k, (Aset.get(k) || 0) + 1);
    for (const k of nKeys) Nset.set(k, (Nset.get(k) || 0) + 1);
    let onlyA = 0, onlyN = 0;
    const samples = [];
    const cap = limit || 10;
    for (const [k, c] of Aset) {
        const d = c - (Nset.get(k) || 0);
        if (d > 0) { onlyA += d; if (samples.length < cap) samples.push('AHK-only:' + String(k).slice(0, 120)); }
    }
    for (const [k, c] of Nset) {
        const d = c - (Aset.get(k) || 0);
        if (d > 0) { onlyN += d; if (samples.length < cap) samples.push('Node-only:' + String(k).slice(0, 120)); }
    }
    return { onlyA, onlyN, samples };
}

function diffList(ahk, node, sort) {
    const a = listLines(ahk), n = listLines(node);
    const paths = bagDiff(a.map(listPath), n.map(listPath), 10);
    const pathBit = (!paths.onlyA && !paths.onlyN)
        ? 'path-set=match'
        : 'path-set onlyAHK:' + paths.onlyA + ' onlyNode:' + paths.onlyN
            + (paths.samples.length ? ' | ' + paths.samples.join(' ; ') : '');

    if (sort === 'Shuffle') {
        const pay = bagDiff(a.map(listPayload), n.map(listPayload), 10);
        if (!pay.onlyA && !pay.onlyN && a.length === n.length)
            return { ok: true, summary: 'list=match (shuffle candidates, ' + a.length + ' entries)' };
        return { ok: false, summary: 'list=mismatch shuffle-set onlyAHK:' + pay.onlyA + ' onlyNode:' + pay.onlyN + ' ahkN:' + a.length + ' nodeN:' + n.length + ' | ' + pathBit };
    }
    if (a.length === n.length && a.every((l, i) => l === n[i]))
        return { ok: true, summary: 'list=match (' + a.length + ' entries)' };
    let first = -1, diffs = 0;
    const max = Math.max(a.length, n.length);
    for (let i = 0; i < max; i++) {
        if (a[i] !== n[i]) { diffs++; if (first < 0) first = i; }
    }
    const show = i => (a[i] === undefined ? '<missing>' : n[i] === undefined ? '<extra>' : ('AHK=' + a[i].slice(0, 70) + ' Node=' + n[i].slice(0, 70)));
    return { ok: false, summary: 'list=mismatch ' + diffs + '/' + max + ' lines, first@' + (first + 1) + ' ' + show(first) + ' | ' + pathBit };
}

// Show the first differing character with context, not only the first 90 chars
// (which can be identical on a long line, e.g. <body> … listSize).
function firstDiffSnippet(a, b, pad) {
    a = a == null ? '<eof>' : String(a);
    b = b == null ? '<eof>' : String(b);
    let i = 0;
    const n = Math.min(a.length, b.length);
    while (i < n && a[i] === b[i]) i++;
    const w = pad || 48;
    const clip = (s) => {
        const lo = Math.max(0, i - w), hi = Math.min(s.length, i + w);
        return (lo > 0 ? '…' : '') + s.slice(lo, hi) + (hi < s.length ? '…' : '');
    };
    return 'at' + i + ' AHK:' + JSON.stringify(clip(a)) + ' Node:' + JSON.stringify(clip(b));
}

function firstHunks(ahk, node, limit) {
    const a = normNl(ahk).split('\n'), n = normNl(node).split('\n');
    const hunks = [];
    const max = Math.max(a.length, n.length);
    for (let i = 0; i < max && hunks.length < (limit || 3); i++) {
        if (a[i] === n[i]) continue;
        hunks.push('L' + (i + 1) + ' ' + firstDiffSnippet(a[i], n[i]));
    }
    let diffs = 0;
    for (let i = 0; i < max; i++) if (a[i] !== n[i]) diffs++;
    return { diffs, linesA: a.length, linesN: n.length, hunks };
}

function stripEntryIds(html) {
    return html.replace(/((?:id=['"](?:entry|thumb|vid|title|myFavicon|cues|dat))\s*)\d+/g, '$1#')
        .replace(/Param\(\d+\)/g, 'Param(#)')
        .replace(/sel\(\d+\)/g, 'sel(#)')
        .replace(/thumb\d+/g, 'thumb#');
}

function splitView(html) {
    const t = normNl(html);
    const i = t.indexOf("id='myView'") >= 0 ? t.indexOf("id='myView'") : t.indexOf('id="myView"');
    if (i < 0) return { chrome: t, view: '' };
    const j = t.indexOf('</div></div>', i);
    return { chrome: t.slice(0, i) + (j < 0 ? '' : t.slice(j)), view: j < 0 ? t.slice(i) : t.slice(i, j) };
}

function diffHtm(ahk, node, sort) {
    const A = normNl(ahk), N = normNl(node);
    if (A === N) return { ok: true, summary: 'htm=match (' + A.split('\n').length + ' lines)' };
    if (sort === 'Shuffle') {
        const va = splitView(A), vn = splitView(N);
        const chromeOk = va.chrome === vn.chrome;
        const setA = new Set(stripEntryIds(va.view).split(/\n(?=<div id=['"]entry#)/).map(s => s.trim()).filter(Boolean));
        const setN = new Set(stripEntryIds(vn.view).split(/\n(?=<div id=['"]entry#)/).map(s => s.trim()).filter(Boolean));
        let onlyA = 0, onlyN = 0;
        for (const x of setA) if (!setN.has(x)) onlyA++;
        for (const x of setN) if (!setA.has(x)) onlyN++;
        if (chromeOk && !onlyA && !onlyN)
            return { ok: true, summary: 'htm=match (shuffle entries as set, chrome match)' };
        const hunks = firstHunks(A, N, 2);
        return { ok: false, summary: 'htm=mismatch shuffle chrome=' + (chromeOk ? 'ok' : 'differ') + ' entries onlyAHK:' + onlyA + ' onlyNode:' + onlyN + (hunks.hunks[0] ? ' | ' + hunks.hunks[0] : '') };
    }
    const h = firstHunks(A, N, 3);
    return { ok: false, summary: 'htm=mismatch ' + h.diffs + ' lines (AHK ' + h.linesA + '/Node ' + h.linesN + ') ' + h.hunks.join(' | ') };
}

// Search() sets folder := searchTerm, not the previous tab (msg.folder).
// Panel Search (same page): address is "search|<1-based index>" into ini Search=
// (Messages L343-356). SearchBox (new tab): typed term, non-longClick '+' -> ' '.
// Both then trim and uppercase the first word character (Firefox title bug).
function searchTermFromMsg(msg, searchList) {
    const cmd = (msg && msg.command) || '';
    let address = String((msg && msg.address) || '').trim();
    if (cmd === 'Search') {
        const m = address.match(/^search\|(\d+)$/i);
        if (m) {
            if (searchList == null) {
                try { searchList = (R.loadSettings() || {}).search || ''; } catch (e) { searchList = ''; }
            }
            const words = String(searchList || '').split('|');
            const idx = parseInt(m[1], 10);
            address = (idx >= 1 && words[idx - 1]) ? words[idx - 1] : '';
        }
    }
    if (!address) return '';
    if (cmd === 'SearchBox') address = address.split('+').join(' ');
    return address.replace(/^\w/, ch => ch.toUpperCase());
}

function folderForCompare(reply, msg) {
    const fromReply = folderFromReply(reply, '');
    const cmd = (msg && msg.command) || '';
    const term = (cmd === 'Search' || cmd === 'SearchBox') ? searchTermFromMsg(msg) : '';
    let folder = fromReply || term || (msg && msg.folder) || '';
    if (term && folder !== term) {
        const termHtm = path.join(INCA, 'cache', 'html', term + '.htm');
        if (fs.existsSync(termHtm) || !fromReply) folder = term;
    }
    return folder;
}

function folderFromReply(reply, fallback) {
    const r = stripBom(reply || '');
    const m = r.match(/^address\|(.*)$/m);
    if (m) {
        let u = m[1].replace(/\\/g, '/');
        const i = u.toLowerCase().lastIndexOf('/cache/html/');
        if (i >= 0) {
            let name = u.slice(i + '/cache/html/'.length);
            name = name.replace(/\.htm$/i, '');
            try { name = decodeURIComponent(name); } catch (e) {}
            if (name && !/[\\/]/.test(name)) return name;
        }
    }
    return fallback;
}

function recoverFromAhkHtm(html) {
    const t = stripBom(html || '');
    const first = t.split(/\r?\n/)[0] || '';
    const rec = {};
    const g = t.match(/globals\(([^)]*)\)/);
    if (g) {
        // globals('%folder_s%', %wheelDir%, '%mute%', %defPause%, '%sort%', %filt%, %listView%, '%keepSelected%', '%playlist%', %index%, %listSize%)
        const parts = [];
        let cur = '', inq = false;
        for (const ch of g[1]) {
            if (ch === "'" && !inq) { inq = true; continue; }
            if (ch === "'" && inq) { inq = false; continue; }
            if (ch === ',' && !inq) { parts.push(cur.trim()); cur = ''; continue; }
            cur += ch;
        }
        if (cur || parts.length) parts.push(cur.trim());
        rec.keepSelected = (parts[7] || '').replace(/^'|'$/g, '');
        rec.index = parts[9];
        rec.ahkListSize = parts[10];
    }
    const ls = t.match(/this\.value='([^']*)'; this\.select\(\)/);
    if (ls) rec.lastSearch = ls[1];
    rec.header = first;
    return rec;
}

function buildState(folder, msg, rec, settings) {
    const tab = parseTabSettings(folder) || {};
    const state = {
        folder,
        path: tab.path || '',
        playlist: tab.playlist || '',
        searchPath: tab.searchPath || '',
        searchTerm: tab.searchTerm || '',
        sort: tab.sort || 'Shuffle',
        toggles: tab.toggles || '',
        filt: tab.filt || 0,			// filt is not in the header! It's in globals()
        listView: tab.listView || 0,
        defPause: tab.defPause || 0,
        subfolders: tab.subfolders || '',
        selected: (msg && msg.selected) || '',
        index: rec.index != null ? rec.index : 0,
        command: (msg && msg.command) || '',
        value: (msg && msg.value) || '',
        silent: 0,
        transcoding: '',
        allFav: R.readAllFav(),
        fol: settings.fol, fav: settings.fav, music: settings.music,
        search: settings.search, searchFolders: settings.searchFolders,
        indexFolders: settings.indexFolders, config: settings.config,
        lastSearch: rec.lastSearch || '',
        keepSelected: rec.keepSelected || '',
        start: 0,
        listSize: 0,
        mediaList: '',
    };
    // filt lives in globals(), not the header. Recover from AHK htm when we can.
    if (rec && rec.ahkListSize !== undefined) {
        // re-parse filt from globals — buildState already has index; add filt from caller
    }
    return state;
}

// parseTabSettings doesn't include filt (not in header). recover filt from globals.
function filtFromHtm(html) {
    const g = String(html || '').match(/globals\(([^)]*)\)/);
    if (!g) return 0;
    const parts = [];
    let cur = '', inq = false;
    for (const ch of g[1]) {
        if (ch === "'" && !inq) { inq = true; continue; }
        if (ch === "'" && inq) { inq = false; continue; }
        if (ch === ',' && !inq) { parts.push(cur.trim()); cur = ''; continue; }
        cur += ch;
    }
    parts.push(cur.trim());
    return parts[5] || 0;
}

let running = false;
let pending = null;

function _resetQueue() { running = false; pending = null; inflight.clear(); }
function _isRunning() { return running; }

// Public entry: skip More (cheap and frequent), never overlap a walk, keep only the latest snap.
function logCompareError(where, err, snap) {
    const text = (err && (err.stack || err.message)) || String(err);
    const ms = snap ? '\tms=' + (Date.now() - ((snap.t0) || Date.now())) : '';
    logLine('error\t' + (where || 'compare') + '\t' + String(text).replace(/\r?\n/g, ' | ') + ms);
}

function elapsed(snap) { return Date.now() - ((snap && snap.t0) || Date.now()); }

function line(kind, cols, snap) {
    logLine([kind].concat(cols.filter(c => c != null && c !== '')).concat(['ms=' + elapsed(snap)]).join('\t'));
}

let compareBudgetMs = 15000;
let htmPollMs = 5000;
const inflight = new Set();
function _setCompareBudget(ms) { compareBudgetMs = ms > 0 ? Number(ms) : 15000; }
function _setHtmPollMs(ms) { htmPollMs = ms > 0 ? Number(ms) : 5000; }

function searchKey(msg, term) {
    return ((msg && msg.command) || '') + '\t' + (term || '');
}

// For Search / SearchBox: do not wait on inca.exe's reply (F5 and run %htm% leave it empty,
// and the browser may abort the HTTP request). Poll until AHK's <term>.htm is newer
// than the request, up to htmPollMs, then compare. One start line per search.
async function watchAndCompare(snap) {
    const msg = (snap && snap.msg) || {};
    if (!snap.t0) snap.t0 = Date.now();
    const cmd = msg.command || '';
    const route = (snap && snap.route) || 'search-poll';
    const term = searchTermFromMsg(msg);
    const key = searchKey(msg, term);
    const addr = String(msg.address || '').replace(/[\t\r\n]/g, ' ');
    if (inflight.has(key)) {
        line('skip', ['dupe', 'cmd=' + cmd, 'route=' + route, 'folder=' + (term || ''), addr ? 'address=' + addr : ''], snap);
        return { skipped: 'dupe' };
    }
    inflight.add(key);
    snap._key = key;
    snap._loggedStart = true;
    try {
        line('start', ['cmd=' + cmd, 'route=' + route, 'folder=' + (term || ''), addr ? 'address=' + addr : ''], snap);
        if (!term) {
            line('skip', ['no-term', 'cmd=' + cmd, addr ? 'address=' + addr : ''], snap);
            return { skipped: 'no-term' };
        }
        const htm = path.join(INCA, 'cache', 'html', term + '.htm');
        const deadline = Date.now() + htmPollMs;
        let found = false;
        while (Date.now() < deadline) {
            try {
                if (fs.statSync(htm).mtimeMs >= (snap.t0 - 50)) { found = true; break; }
            } catch (e) {}
            await new Promise(r => setTimeout(r, 50));
        }
        if (!found) {
            line('skip', ['wait-htm', 'folder=' + term, 'cmd=' + cmd], snap);
            return { skipped: 'wait-htm' };
        }
        return await compare(Object.assign({}, snap, { reply: (snap && snap.reply) || 'new-tab', route: route, _loggedStart: true, _key: key }));
    } finally {
        inflight.delete(key);
    }
}

function compare(snap) {
    const msg = (snap && snap.msg) || {};
    if (!snap) snap = {};
    if (!snap.t0) snap.t0 = Date.now();
    const route = (snap && snap.route) || ((snap && snap.reply) === 'new-tab' ? 'new-tab' : 'reply');
    if (msg.command === 'More') {
        line('skip', ['more', 'cmd=More', 'route=' + route], snap);
        return Promise.resolve({ skipped: 'more' });
    }
    const folderHint = folderForCompare(snap.reply, msg) || msg.folder || '';
    if (!snap._loggedStart) {
        line('start', ['cmd=' + (msg.command || ''), 'route=' + route, 'folder=' + folderHint], snap);
    }
    if (running) {
        const same = snap._key && inflight.has(snap._key);
        pending = same ? pending : snap;
        line('skip', [same ? 'dupe' : 'busy', 'cmd=' + (msg.command || ''), 'route=' + route, 'folder=' + folderHint], snap);
        return Promise.resolve({ skipped: same ? 'dupe' : 'busy' });
    }
    running = true;
    const cancelled = { on: false };
    snap.cancelled = () => cancelled.on;
    const budget = compareBudgetMs;
    const work = compareNow(snap).catch(err => {
        if (cancelled.on || (err && err.code === 'SHADOW_CANCELLED')) return { skipped: 'timeout', _fromCancel: true };
        throw err;
    });
    let timerId;
    const timer = new Promise(resolve => {
        timerId = setTimeout(() => {
            cancelled.on = true;
            resolve({ _timeout: true });
        }, budget);
    });
    return Promise.race([work, timer]).then(res => {
        if (timerId) clearTimeout(timerId);
        if (res && res._timeout) {
            line('timeout', ['after=' + Math.round(budget / 1000) + 's', 'cmd=' + (msg.command || ''), 'folder=' + folderHint], snap);
            return { skipped: 'timeout' };
        }
        return res;
    }).catch(err => {
        if (timerId) clearTimeout(timerId);
        if (cancelled.on || (err && err.code === 'SHADOW_CANCELLED')) {
            if (cancelled.on) line('timeout', ['after=' + Math.round(budget / 1000) + 's', 'cmd=' + (msg.command || ''), 'folder=' + folderHint], snap);
            return { skipped: 'timeout' };
        }
        logCompareError('compare', err, snap);
        throw err;
    }).finally(() => {
        cancelled.on = true;			// stop a late walk after we have moved on
        running = false;
        if (snap._key) inflight.delete(snap._key);
        if (pending) {
            const next = pending;
            pending = null;
            compare(next).catch(() => {});
        }
    });
}

async function compareNow(snap) {
    const msg = (snap && snap.msg) || {};
    const reply = snap && snap.reply;
    let folder = folderForCompare(reply, msg);
    if (snap.cancelled && snap.cancelled()) return { skipped: 'timeout' };
    if (!folder) { line('skip', ['no-folder', 'cmd=' + (msg.command || '')], snap); return { skipped: 'no-folder' }; }
    if (/[\\/]|^\.\.?$/.test(folder)) { line('skip', ['bad-folder', folder], snap); return { skipped: 'bad-folder' }; }

    const ahkHtmPath = path.join(INCA, 'cache', 'html', folder + '.htm');
    const ahkListPath = path.join(INCA, 'cache', 'temp', folder + '.txt');
    const ahkHtm = readIf(ahkHtmPath);
    const ahkList = readIf(ahkListPath);

    if (ahkHtm == null) { line('skip', ['no-ahk-htm', 'folder=' + folder, 'cmd=' + (msg.command || '')], snap); return { skipped: 'no-htm' }; }

    const settings = R.loadSettings();
    const rec = recoverFromAhkHtm(ahkHtm);
    rec.filt = filtFromHtm(ahkHtm);
    const state = buildState(folder, msg, rec, settings);
    state.filt = rec.filt;
    if (tabHasNoPath(state) && !state.playlist && !state.searchTerm) {
        line('skip', ['no-path', 'folder=' + folder, 'cmd=' + (msg.command || '')], snap);
        return { skipped: 'no-path' };
    }

    state.cancelled = snap.cancelled;
    let nodeList;
    try {
        nodeList = await R.createListAsync(state);
    } catch (err) {
        if ((snap.cancelled && snap.cancelled()) || (err && err.code === 'SHADOW_CANCELLED')) return { skipped: 'timeout' };
        throw err;
    }
    if (snap.cancelled && snap.cancelled()) return { skipped: 'timeout' };
    const outList = path.join(SHADOW_ROOT, 'temp', folder + '.txt');
    const outHtm = path.join(SHADOW_ROOT, 'html', folder + '.htm');
    R.writeUtf8Bom(outList, nodeList);
    const rendered = R.renderPage(state, nodeList);
    if (rendered.htm) R.writeUtf8Bom(outHtm, rendered.htm);

    const listDiff = diffList(ahkList || '', nodeList, state.sort);
    const htmDiff = rendered.htm ? diffHtm(ahkHtm, rendered.htm, state.sort) : { ok: true, summary: 'htm=skipped' };
    const ok = listDiff.ok && htmDiff.ok;
    const bits = [
        ok ? 'match' : 'mismatch',
        'folder=' + folder,
        'cmd=' + (msg.command || ''),
        'sort=' + (state.sort || ''),
        'view=' + (ahkTrueView(state.listView) ? 'list' : 'thumbs'),
        'nAHK=' + listLines(ahkList || '').length,
        'nNode=' + listLines(nodeList).length,
        listDiff.summary,
        htmDiff.summary,
    ];
    // If the list differs, also render from AHK's list to isolate template issues
    if (!listDiff.ok && ahkList != null && rendered.htm) {
        const state2 = Object.assign({}, state, { listSize: listLines(ahkList).length, mediaList: '' });
        const fromAhkList = R.renderPage(state2, stripBom(ahkList).replace(/\n/g, '\n').replace(/\r\n/g, '\r\n') ? stripBom(ahkList) : ahkList);
        const iso = fromAhkList.htm ? diffHtm(ahkHtm, fromAhkList.htm, state.sort) : null;
        if (iso) bits.push('htm-from-AHK-list:' + iso.summary);
        if (fromAhkList.htm) R.writeUtf8Bom(path.join(SHADOW_ROOT, 'html', folder + '.from-ahk-list.htm'), fromAhkList.htm);
    }
    bits.push('ms=' + elapsed(snap));
    logLine(bits.join('\t'));
    return { ok, folder, list: listDiff, htm: htmDiff };
}

function ahkTrueView(v) { return R.ahkTrue(v); }

function tabHasNoPath(state) {
    return !state.path && !state.playlist;
}

async function compareMore(snap, folder, reply) {
    const ahkList = readIf(path.join(INCA, 'cache', 'temp', folder + '.txt'));
    const ahkHtm = readIf(path.join(INCA, 'cache', 'html', folder + '.htm'));
    if (ahkList == null) { line('skip', ['more-no-list', 'folder=' + folder], snap); return { skipped: 'no-list' }; }
    const settings = R.loadSettings();
    const rec = recoverFromAhkHtm(ahkHtm || '');
    rec.filt = filtFromHtm(ahkHtm || '');
    const state = buildState(folder, snap.msg, rec, settings);
    state.filt = rec.filt;
    state.command = 'More';
    state.listSize = listLines(ahkList).length;
    const rendered = R.renderPage(state, stripBom(ahkList));
    const nodeChunk = rendered.mediaList || '';
    R.writeUtf8Bom(path.join(SHADOW_ROOT, 'html', folder + '.more.htm'), nodeChunk);
    const ahkChunk = stripBom(reply || '').replace(/^html\|/, '');
    const d = diffHtm('x\n' + ahkChunk, 'x\n' + nodeChunk, state.sort);
    line(d.ok ? 'match' : 'mismatch', ['folder=' + folder, 'cmd=More', d.summary], snap);
    return { ok: d.ok, folder, more: d };
}

module.exports = { compare, watchAndCompare, logCompareError, diffList, diffHtm, folderFromReply, folderForCompare, searchTermFromMsg, SHADOW_ROOT, LOG, _resetQueue, _isRunning, _setCompareBudget, _setHtmPollMs };
