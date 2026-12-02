// Phase 5: Node renders the page for navigation / tab-state commands (same steps as ahk.ahk).
//   Messages() L343 panel address, Path() L612, Sort() L673, Search() L722, View L249, Reload L269,
//   More L218, Pause L284, GetTabSettings() L1222, CreateList() L969, checkPlaylist() L1759, RenderPage() L2036.
// A handler returns null to let AHK do it: long click (AHK opens the file / '+' search), right click,
// Path with selected media (MoveFiles), a tab Node has no htm for, or anything it cannot be sure of.
// Replies: 'address|url' new folder, 'reload|' same folder (AHK pressed F5), 'tab|url' SearchBox (AHK ran a new tab),
//          'html|chunk' More, 'done' Pause / no render, 'toast|not found'.
const fs = require('fs');
const path = require('path');
const { INCA, SERVER, P, toLocal, asWin, parseTabComment, folderFromHeader } = require('./paths');
const A = require('./ahk');
const R = require('./render');
const media = require('./media');

const SORT_LIST = 'Shuffle|Alpha|Length|Date|Size|Type|Reverse|Recurse|Video|Image|Audio|Fav|Playlist';
const SORTS = SORT_LIST.split('|');
const COMMANDS = ['Path', 'Search', 'SearchBox', 'View', 'Reload', 'More', 'Pause'].concat(SORTS);

const ahkTrue = R.ahkTrue;
const eqCS = (a, b) => (A.isNum(a) && A.isNum(b)) ? A.num(a) === A.num(b) : String(a) === String(b);	// AHK ==
const eq = A.eq;										// AHK = and !=
function replaceFirstCI(hay, needle) {							// StringReplace (first match only)
    hay = String(hay || '');
    const i = A.lowerAZ(hay).indexOf(A.lowerAZ(needle));
    return i < 0 ? hay : hay.slice(0, i) + hay.slice(i + String(needle).length);
}
const htmFile = f => path.join(INCA, 'cache', 'html', f + '.htm');
const listFile = f => path.join(INCA, 'cache', 'temp', f + '.txt');
function readText(p) {
    try { return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
const firstLine = t => t == null ? '' : (String(t).split(/\r?\n/)[0] || '');
const exists = p => !!p && fs.existsSync(toLocal(p));
const isDir = p => { try { return fs.statSync(toLocal(p)).isDirectory(); } catch (e) { return false; } };
const listLines = t => String(t || '').split(/\r?\n/).filter(l => l !== '');
const BAD_NAME = /[\\/:*?"<>|]/;

// globals('%folder_s%', %wheelDir%, '%mute%', %defPause%, '%sort%', %filt%, %listView%, '%keepSelected%', '%playlist%', %index%, %listSize%)
function globalsOf(html) {
    const g = String(html || '').match(/globals\(([^)]*)\)/);
    if (!g) return null;
    const parts = [];
    let cur = '', inq = false;
    for (const ch of g[1]) {
        if (ch === "'") { inq = !inq; continue; }
        if (ch === ',' && !inq) { parts.push(cur.trim()); cur = ''; continue; }
        cur += ch;
    }
    parts.push(cur.trim());
    return { filt: parts[5], keepSelected: parts[7] || '' };
}
const lastSearchOf = html => { const m = String(html || '').match(/this\.value='([^']*)'; this\.select\(\)/); return m ? m[1] : ''; };

// AHK globals that live across tabs (lastSearch, keepSelected): take them from the page written last,
// unless that was our own write (then our copy is current).
const mem = { lastSearch: '', keepSelected: '', file: '', mtime: 0 };
function syncGlobals() {
    let newest = null;
    try {
        const dir = path.join(INCA, 'cache', 'html');
        for (const name of fs.readdirSync(dir)) {
            if (!/\.htm$/i.test(name)) continue;
            let t; try { t = fs.statSync(path.join(dir, name)).mtimeMs; } catch (e) { continue; }
            if (!newest || t > newest.t) newest = { f: path.join(dir, name), t };
        }
    } catch (e) { return; }
    if (!newest) return;
    const html = readText(newest.f);
    // Pages Node wrote carry |filt= in the header: our own copy is current, no timestamp compare needed.
    // Only an AHK page (no filt) is newer information; after a restart (empty copy) read whatever is newest.
    if (/\|filt=[^|]*-->/.test(firstLine(html)) && mem.file) return;
    if (newest.f === mem.file && newest.t === mem.mtime) return;
    mem.file = newest.f; mem.mtime = newest.t;
    const g = globalsOf(html);
    if (g) mem.keepSelected = g.keepSelected;
    mem.lastSearch = lastSearchOf(html);
}

// GetTabSettings(all) L1222 (plus filt, which Node adds to the header)
function getTabSettings(st, all) {
    st.listView = 0; st.filt = 0; st.toggles = ''; st.defPause = 0; st.sort = 'Shuffle';
    if (st.command === 'SearchBox') st.sort = 'Length';
    if (ahkTrue(st.playlist)) st.sort = 'Playlist';
    const html = readText(htmFile(st.folder));
    const line = firstLine(html);
    if (line && line.includes('<!--')) {
        const tab = parseTabComment(line);
        for (const k of ['sort', 'toggles', 'listView', 'defPause', 'filt']) if (k in tab) st[k] = tab[k];
        if (all) {
            for (const k of ['playlist', 'path', 'searchPath', 'subfolders']) if (k in tab) st[k] = tab[k];
            if ('searchTerm' in tab) { st.searchTerm = tab.searchTerm; if (ahkTrue(st.searchTerm)) st.folder = st.searchTerm; }
        }
        return { html, header: true, hasFilt: 'filt' in tab };
    }
    if (/music|books|audio|text|pdf/i.test(st.path)) st.listView = 1;
    return { html, header: false, hasFilt: false };
}

// State AHK holds for the tab the message came from (GetBrowser: folder := incaTab, subfolders := "", GetTabSettings(1))
function loadTab(msg, settings) {
    const st = {
        folder: msg.folder, path: '', playlist: '', searchPath: '', searchTerm: '', subfolders: '',
        sort: 'Shuffle', toggles: '', filt: 0, listView: 0, defPause: 0,
        command: msg.command, value: msg.value, selected: msg.selected || '', address: msg.address, index: 0,
        reload: '', silent: 0, transcoding: '', start: 0, listSize: 0, mediaList: '',
        fol: settings.fol, fav: settings.fav, music: settings.music, search: settings.search,
        searchFolders: settings.searchFolders, indexFolders: settings.indexFolders, config: settings.config,
    };
    const saved = st.command;
    st.command = '';								// GetBrowser runs before the message is read
    const t = getTabSettings(st, 1);
    st.command = saved;
    if (!t.hasFilt) { const g = globalsOf(t.html); st.filt = g && g.filt !== undefined && g.filt !== '' ? g.filt : 0; }
    st.known = t.header;
    return st;
}

// Messages() L343: top panel entries send "subs|n", "fol|n" ... instead of a path
function panelAddress(st) {
    const parts = String(st.address || '').split('|');
    const x = parts[1], y = parts[0];
    if (!ahkTrue(x)) return;
    const pick = list => String(list || '').split('|')[Number(x) - 1] || '';
    if (y === 'subs') st.address = pick(st.subfolders);
    else if (y === 'fol') st.address = pick(st.fol);
    else if (y === 'fav') st.address = pick(st.fav);
    else if (y === 'music') st.address = pick(st.music);
    else if (y === 'search') st.address = pick(st.search);
}

// Path() L612. Returns false to decline.
function doPath(st) {
    const address = st.address;
    if (!exists(address)) { st.toast = 'not found'; return true; }
    st.reload = 3;
    if (A.inStr(address, '.m3u')) {
        const sp = A.splitPath(address);
        st.playlist = address;
        st.path = sp.dir + '\\';
        st.folder = sp.nameNoExt;
    } else {
        if (!String(address).endsWith('\\') || !isDir(address)) return false;	// a file: AHK would make an odd tab
        st.playlist = '';
        st.path = address;
        const str = address.split('\\');
        st.folder = str[str.length - 2];
    }
    if (!st.folder || BAD_NAME.test(st.folder)) return false;
    getTabSettings(st, 0);
    st.searchTerm = ''; st.searchPath = ''; st.filt = 0; st.index = 0;
    return true;
}

// Search() L722
function doSearch(st) {
    st.value = 0;
    st.reload = 3;
    if (st.command !== 'SearchBox') st.playlist = '';			// longClick is declined before we get here
    let address = st.address;
    if (!ahkTrue(address)) return true;
    address = String(address).replace(/^[ \t]+|[ \t]+$/g, '');
    if (st.command === 'SearchBox') address = address.split('+').join(' ');
    address = address.replace(/^\w/, c => c.toUpperCase());
    st.searchTerm = address;
    mem.lastSearch = address;
    if (ahkTrue(st.searchTerm)) {
        if (BAD_NAME.test(st.searchTerm)) return false;
        st.folder = st.searchTerm;
        getTabSettings(st, 0);
        st.searchPath = st.searchFolders;
        let found = false;
        for (const f of String(st.searchPath).split('|')) if (A.inStr(st.path, f)) found = true;
        if (ahkTrue(st.path) && !found) st.searchPath = st.path + '|' + st.searchPath;
        if (!A.inStr(SORT_LIST, st.command)) {
            if (st.command === 'SearchBox') { st.toggles = ''; st.listView = 1; st.sort = 'Length'; }
            st.filt = 0;
        }
    }
    return true;
}

// Sort() L673
function doSort(st) {
    let command = st.command;
    let value = st.value;
    if (!A.isNum(value)) value = 0;
    if (eqCS(value, st.filt) && !eq(st.sort, command)) value = st.filt = 0;
    if (!eq(st.sort, command)) st.filt = 0;
    if (eq(command, 'Type')) {
        command = eq(value, 1) ? 'Video' : eq(value, 2) ? 'Image' : eq(value, 3) ? 'Audio' : eq(value, 4) ? 'Fav' : command;
        if (ahkTrue(value) || !eq(st.sort, 'Type')) st.toggles = '';
        if (ahkTrue(value) && eqCS(st.sort, 'Type')) st.sort = 'Alpha';
        value = 0;
    } else if (A.inStr(SORT_LIST, command) && !eq(st.sort, command)) {
        if (eqCS(value, st.filt)) st.filt = 0;
        else st.filt = value;
    }
    st.reload = 3;
    if (!eq(st.filt, value) && !eq(value, st.searchTerm)) st.filt = value;
    else if (A.inStr(SORT_LIST, command)) {
        const toggleList = 'Reverse Recurse Video Image Audio Fav';
        if (!eq(st.sort, command)) {
            if (!eq(command, 'Reverse') && !A.inStr(toggleList, command)) st.toggles = replaceFirstCI(st.toggles, 'Reverse');
        } else if (!eq(st.sort, 'Shuffle')) command = 'Reverse';
        if (A.inStr(toggleList, command)) {
            if (!A.inStr(st.toggles, command)) st.toggles = String(st.toggles || '') + command;
            else st.toggles = replaceFirstCI(st.toggles, command);
        } else st.sort = command;
        if (String(st.toggles || '').length < 3) st.toggles = '';
    }
    st.command = command;
    st.value = value;
    if (ahkTrue(st.searchTerm)) return doSearch(st);
    return true;
}

// checkPlaylist() L1759: repair entries whose source moved into a search/index folder
function checkPlaylist(st) {
    const file = toLocal(st.playlist);
    let str = readText(file);
    if (str == null) return;
    let flag = false;
    const space = String(st.searchFolders) + '|' + String(st.indexFolders);
    for (const line of str.split(/\r?\n/)) {
        if (!line) continue;
        const source = line.split('|')[0];
        if (exists(source)) continue;
        const sp = A.splitPath(source);
        for (const f of space.split('|')) {
            const y = f + sp.nameNoExt + '.' + sp.ext;
            const local = f ? toLocal(y) : path.join(INCA, sp.nameNoExt + '.' + sp.ext);	// "" -> working dir (inca)
            if (fs.existsSync(local)) {
                flag = true;
                str = require('./paths').replaceAllCI(str, source, y);
            }
        }
    }
    if (flag) R.writeUtf8Bom(file, str);
}

async function createList(st) {
    if (ahkTrue(st.playlist)) checkPlaylist(st);
    if (!ahkTrue(st.searchPath)) st.searchPath = st.path;
    R._clearWalkCache();							// real render: never use a cached walk
    st.list = await R.createListAsync(st);
    R.writeUtf8Bom(listFile(st.folder), st.list);
}

// RenderPage() L2036 side effects (History, -history.m3u, Index) then the page itself
async function renderPage(st, silent) {
    if (!ahkTrue(st.path)) return { skipped: true };
    if (!ahkTrue(st.index)) st.index = 0;
    let list = st.list;
    if (list == null) {
        list = readText(listFile(st.folder)) || '';
        st.listSize = listLines(list).length;
    }
    const more = st.command === 'More';
    const lastIndex = more ? (Number(st.value) || 0) - 1 : 0;
    const page = Number(st.index) > 32 ? Number(st.index) : st.folder === 'History' ? 300 : 32;
    const histSrc = asWin(INCA) + '\\cache\\temp\\' + st.folder + '-history.m3u';
    const histFile = toLocal(histSrc);
    const inTemp = A.inStr(st.path, '\\cache\\temp\\');
    if (!more && !inTemp) A.fileDelete(histFile);
    if (list && !A.inStr(st.folder, '-history') && !A.inStr(st.playlist, 'History.m3u')) {
        const history = A.fileRead(P.history);					// History() L382
        if (!eq(st.folder, 'History') && !A.inStr(history, histSrc) && histSrc.length > 4)
            A.fileAppend(P.history, histSrc + '|0.0\r\n');
    }
    let n = 0;
    for (const line of listLines(list)) {
        n++;
        if (!(n > lastIndex && n < lastIndex + page + 1)) continue;
        const item = line.split('/');
        const src = item[1] || '';
        if (eq(item[2] || '', 'video')) { try { await media.index(src, 0, 0); } catch (e) {} }
        if (!inTemp) A.fileAppend(histFile, src + '|0.0\r\n');
    }
    st.silent = silent;
    st.allFav = R.readAllFav();
    st.lastSearch = mem.lastSearch;
    if (st.command === 'View') mem.keepSelected = st.selected;		// L2174
    st.keepSelected = mem.keepSelected;
    const out = R.renderPage(st, list);
    if (more) return { more: true, mediaList: String(out.mediaList || '').replace(/(?<!\r)\n/g, '\r\n') };
    if (!out.htm) return { skipped: true };
    // Node marks its pages with filt in the header: GetTabSettings reads it, AHK resyncs from it (Messages)
    const htm = out.htm.replace(/^(<!--[^\n]*?) -->/, (m, a) => a + '|filt=' + (st.filt === '' || st.filt == null ? 0 : st.filt) + ' -->');
    const file = htmFile(st.folder);
    R.writeUtf8Bom(file, htm);
    try { mem.file = file; mem.mtime = fs.statSync(file).mtimeMs; } catch (e) {}
    const url = (SERVER + asWin(INCA) + '\\cache\\html\\' + st.folder + '.htm').split('\\').join('/');
    return { url };
}

let chain = Promise.resolve();
function serial(fn) {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
}

async function run(msg) {
    const settings = R.loadSettings();
    syncGlobals();
    const st = loadTab(msg, settings);
    const cmd = st.command;
    if (cmd === 'Path' || cmd === 'Search' || A.inStr(SORT_LIST, cmd)) panelAddress(st);
    if (!st.known && (cmd !== 'Path' || /^subs\|/.test(msg.address))) return null;	// AHK knows this tab, we don't
    let ok = true;
    if (cmd === 'Path') ok = doPath(st);
    else if (SORTS.includes(cmd)) ok = doSort(st);
    else if (cmd === 'Search' || cmd === 'SearchBox') ok = doSearch(st);
    else if (cmd === 'View') { st.listView = (Number(st.listView) || 0) ^ 1; st.index = st.value; st.reload = 1; }
    else if (cmd === 'More') st.reload = 1;
    else if (cmd === 'Reload') {
        if (st.selected) st.index = String(st.selected).split(',')[0];
        st.reload = st.value;
        if (ahkTrue(st.reload) && st.sort === 'Shuffle') st.reload = 1;
    } else if (cmd === 'Pause') {
        st.defPause = st.value;
        await renderPage(st, 1);
    }
    if (!ok) return null;
    if (st.toast) return 'toast|' + st.toast;
    if (eqCS(st.reload, 2) || eqCS(st.reload, 3)) await createList(st);
    if (ahkTrue(st.reload)) {
        const r = await renderPage(st, 0);
        if (r.more) return 'html|' + r.mediaList;
        if (r.skipped) return '';						// AHK: RenderPage returns at !path, no reply
        if (cmd === 'SearchBox') return 'tab|' + r.url;
        if (st.folder === msg.folder) return 'reload|';
        return 'address|' + r.url;
    }
    return 'done';
}

// One entry for all nav commands. req headers come from inca() in java.js.
function handle(msg, req) {
    const h = (req && req.headers) || {};
    const cmd = msg.command;
    if (!msg.folder || BAD_NAME.test(msg.folder)) return null;
    const long = h['x-inca-long'];
    const button = String(h['x-inca-button'] || '');
    if (cmd === 'Path' || cmd === 'Search' || cmd === 'SearchBox') {
        if (long !== '0') return null;						// long click (or old java.js): AHK
        if (msg.selected && cmd === 'Path') return null;			// MoveFiles
    }
    if (button === '3' && (cmd === 'Path' || cmd === 'Search' || A.inStr(SORT_LIST, cmd))) return null;	// AHK ignores RClick
    return serial(() => run(msg)).catch(err => {
        try {
            fs.appendFileSync(path.join(INCA, 'cache', 'apps', 'node-nav-error.log'),
                new Date().toLocaleString('sv') + '\t' + cmd + '\t' + String((err && err.stack) || err).replace(/\r?\n/g, ' | ') + '\r\n');
        } catch (e) {}
        return null;							// let AHK do it
    });
}

const handlers = {};
for (const c of COMMANDS) handlers[c] = handle;

module.exports = { handlers, COMMANDS, SORTS, SORT_LIST, getTabSettings, _mem: mem, _globalsOf: globalsOf };
