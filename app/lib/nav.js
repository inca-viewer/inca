// Node renders the page for navigation / tab-state commands:
//   panel address, Path, Sort, Search, View, Reload, More, Pause; tab settings, list, playlist check, page render.
// A handler returns null to let the helper do it: long click (it opens the file / '+' search), right click,
// Path with selected media (MoveFiles), a tab Node has no htm for, or anything it cannot be sure of.
// Replies: 'address|url' new folder, 'reload|' same folder (page reload), 'tab|url' SearchBox (new tab),
//          'html|chunk' More, 'done' Pause / no render, 'toast|not found'.
const fs = require('fs');
const path = require('path');
const popup = require('./popup');
const {
    INCA,
    SERVER,
    PROFILE,
    P,
    toLocal,
    asWin,
    folderFromHeader,
    DATA,
    splitWinPath
} = require('./paths');
const { includesCI, isNumeric, looseEquals, looseEqualsCase, lowerAscii, truthy } = require('./text');
const { deleteFile, readText } = require('./textfile');
const PL = require('./playlist');
const inDataTemp = p => includesCI(asWin(p), asWin(path.join(DATA, 'temp')) + '\\'); // a playlist in data\temp (was cache\temp)
const R = require('./render');
const media = require('./media');
const S = require('./settings');
const pages = require('./pages'); // the tab pages and their lists, held by Node (batch 78: no more html\<folder>.htm / temp\<folder>.txt)
const { pageIdentity } = pages;

const SORT_LIST = 'Shuffle|Alpha|Length|Date|Size|Type|Reverse|Recurse|Video|Image|Audio|Fav|Playlist';
const SORTS = SORT_LIST.split('|');
const COMMANDS = ['Path', 'Search', 'SearchBox', 'View', 'Reload', 'More', 'Pause'].concat(SORTS);

function replaceFirstCI(hay, needle) {
    // StringReplace (first match only)
    hay = String(hay || '');
    const i = lowerAscii(hay).indexOf(lowerAscii(needle));
    return i < 0 ? hay : hay.slice(0, i) + hay.slice(i + String(needle).length);
}
const isDownloads = p => {
    // the profile Downloads folder, however the path is written
    const n = x =>
        String(x || '')
            .replace(/\\/g, '/')
            .replace(/\/+$/, '')
            .toLowerCase();
    return !!PROFILE && n(p) === n(PROFILE + '/Downloads');
};
const exists = p => !!p && fs.existsSync(toLocal(p));
const isDir = p => {
    try {
        return fs.statSync(toLocal(p)).isDirectory();
    } catch (e) {
        return false;
    }
};
const listLines = t =>
    String(t || '')
        .split(/\r?\n/)
        .filter(l => l !== '');
const BAD_NAME = /[\\/:*?"<>|]/;

// Page cache is keyed by the tab/folder name (html/<folder>.htm, temp/<folder>.txt, the URL and the
// tab title). Two playlists or folders with the same bare name (fav\new.m3u and music\new.m3u) would
// share one header — listView, sort, the playlist path. Keep the bare name when it is free or already
// this page; on a clash, disambiguate (e.g. "new (music)"). AHK had the same bare-name key.
function cacheIdentity(folder) {
    const i = pages.info(folder);
    return i ? pageIdentity(i) : null;
}
function parentLabel(st) {
    if (truthy(st.searchTerm)) return 'search';
    const src = asWin(truthy(st.playlist) ? st.playlist : st.path);
    const parts = String(splitWinPath(src).dir || '')
        .replace(/\\+$/, '')
        .split('\\')
        .filter(Boolean);
    let label = parts[parts.length - 1] || '';
    if (label && lowerAscii(label) === lowerAscii(st.folder) && parts.length >= 2) label = parts[parts.length - 2];
    label = String(label)
        .replace(/[\\/:*?"<>|()]/g, '')
        .trim();
    if (/^[a-zA-Z]:$/.test(label)) label = label[0];
    if (!label) label = '2';
    return label;
}
function uniqueFolder(st) {
    const bare = st.folder;
    if (!bare) return bare;
    const want = pageIdentity(st);
    const own = cacheIdentity(bare);
    if (own === null || own === want) return bare;
    const prefix = lowerAscii(bare) + ' (';
    for (const f of pages.names()) {
        if (lowerAscii(f) === lowerAscii(bare)) continue;
        if (lowerAscii(f).indexOf(prefix) !== 0) continue;
        if (cacheIdentity(f) === want) return f;
    }
    const suffix = parentLabel(st);
    let n = 2,
        name = bare + ' (' + suffix + ')';
    while (n < 50) {
        if (!BAD_NAME.test(name)) {
            const id = cacheIdentity(name);
            if (id === null || id === want) return name;
        }
        name = bare + ' (' + suffix + ' ' + n + ')';
        n++;
    }
    return bare + ' (' + suffix + ' ' + Date.now() + ')';
}

const scanFile = path.join(DATA, 'temp', 'scan.txt'); // batch 79: was data\html\scan.txt, so data\html can be deleted
function scanProgress(msg) {
    if (/^\d+$/.test(String(msg)) && Number(msg) <= 32) return;
    const s = String(msg == null ? '' : msg);
    try {
        fs.mkdirSync(path.dirname(scanFile), { recursive: true }); // data\temp may not exist yet
        fs.writeFileSync(scanFile, s, 'utf8');
    } catch (e) {}
    popup.set(s, { sticky: true });
}
function startScan(st) {
    st.onScan = n => scanProgress(n);
}
function endScan(st, keep) {
    // keep the final count on /popup briefly so a fast 2000-item list can still be read after the reply (clearing at once left the page with only 0 or 1)
    if (st && !keep) st.onScan = null; // batch 198: a kept background walk still reports its count
    try {
        fs.unlinkSync(scanFile);
    } catch (e) {}
    if (keep) return; // batch 198: an early page is out, its background walk keeps counting
    const held = (popup.current() || {}).text;
    const t = setTimeout(() => popup.clearIf(held), 500);
    if (t && t.unref) t.unref();
}

// globals('%folder_s%', %wheelDir%, '%mute%', %defPause%, '%sort%', %filt%, %listView%, '%keepSelected%', '%playlist%', %index%, %listSize%)
function globalsOf(html) {
    const j = String(html || '').match(/<script id='incaPage' type='application\/json'>([^<]*)<\/script>/);
    if (j) {
        try {
            const d = JSON.parse(j[1]);
            return { filt: String(d.prefs.filt ?? ''), keepSelected: d.page.keepSelected || '' };
        } catch (e) {
            return null;
        }
    }
    const g = String(html || '').match(/globals\(([^)]*)\)/);
    if (!g) return null;
    const parts = [];
    let cur = '',
        inq = false;
    for (const ch of g[1]) {
        if (ch === "'") {
            inq = !inq;
            continue;
        }
        if (ch === ',' && !inq) {
            parts.push(cur.trim());
            cur = '';
            continue;
        }
        cur += ch;
    }
    parts.push(cur.trim());
    return { filt: parts[5], keepSelected: parts[7] || '' };
}
const lastSearchOf = html => {
    const m = String(html || '').match(/this\.value='([^']*)'; this\.select\(\)/);
    return m ? m[1] : '';
};

// lastSearch lives across tabs: kept in settings.json (global lastSearch), read once after a start
const mem = { lastSearch: '', keepSelected: '', file: '', mtime: 0 };
function syncGlobals() {
    if (mem.file) return; // already recovered; doSearch keeps our copy current
    mem.file = 'settings.json';
    mem.lastSearch = S.getGlobal().lastSearch || '';
}

// List prefs (sort, toggles, listView, defPause, filt) saved for this page in data\settings.json, or null.
function savedListPrefs(st) {
    if (!truthy(st.path) && !truthy(st.playlist) && !truthy(st.searchTerm)) return null; // no identity yet
    const f = S.getFolder(pageIdentity(st));
    return f && S.LIST_KEYS.some(k => k in f) ? f : null;
}
function listPrefs(st) {
    const folder = { at: Date.now() };
    for (const k of S.LIST_KEYS) folder[k] = st[k] === '' || st[k] == null ? (k === 'sort' || k === 'toggles' ? '' : 0) : st[k];
    return folder;
}

// Tab settings: data\settings.json first, then the old htm header (pages from before batch 77), then the defaults.
// The rebuild values (path, playlist, search) come from pages.js (settings.json pages, or the old htm header).
function getTabSettings(st, all) {
    st.listView = 0;
    st.filt = 0;
    st.toggles = '';
    st.defPause = 0;
    st.sort = 'Shuffle';
    if (st.command === 'SearchBox') st.sort = 'Length';
    if (truthy(st.playlist)) st.sort = 'Playlist';
    const known = pages.info(st.folder);
    const header = !!known;
    const tab = known || {};
    if (header) {
        for (const k of S.LIST_KEYS) if (k in tab) st[k] = tab[k];
        if (all) {
            for (const k of ['playlist', 'path', 'searchPath', 'subfolders']) if (k in tab) st[k] = tab[k];
            if ('searchTerm' in tab) {
                st.searchTerm = tab.searchTerm;
                if (truthy(st.searchTerm)) st.folder = st.searchTerm;
            }
        }
    } else if (/music|books|audio|text|pdf/i.test(st.path)) st.listView = 1;
    const saved = savedListPrefs(st);
    if (saved) for (const k of S.LIST_KEYS) if (k in saved) st[k] = String(saved[k]); // strings, as the header gave them
    return { header, hasFilt: 'filt' in tab || !!(saved && 'filt' in saved) };
}

// State of the tab the message came from (folder from the tab, subfolders cleared, settings from its header)
function loadTab(msg, settings) {
    const st = {
        folder: msg.folder,
        path: '',
        playlist: '',
        searchPath: '',
        searchTerm: '',
        subfolders: '',
        sort: 'Shuffle',
        toggles: '',
        filt: 0,
        listView: 0,
        defPause: 0,
        command: msg.command,
        value: msg.value,
        selected: msg.selected || '',
        address: msg.address,
        index: 0,
        reload: '',
        silent: 0,
        transcoding: '',
        start: 0,
        listSize: 0,
        mediaList: '',
        fol: settings.fol,
        fav: settings.fav,
        music: settings.music,
        search: settings.search,
        mediaFolders: settings.mediaFolders,
        config: settings.config
    };
    const saved = st.command;
    st.command = ''; // GetBrowser runs before the message is read
    const t = getTabSettings(st, 1);
    st.command = saved;
    if (!t.hasFilt) st.filt = 0;
    st.known = t.header;
    if (!st.known) st.path = asWin(PROFILE) + '\\Downloads\\'; // as inca.exe start: path = %profile%\downloads\
    return st;
}

// Top panel entries send "subs|n", "fol|n" ... instead of a path
function panelAddress(st) {
    const parts = String(st.address || '').split('|');
    const x = parts[1],
        y = parts[0];
    if (!truthy(x)) return;
    const pick = list => String(list || '').split('|')[Number(x) - 1] || '';
    if (y === 'subs') st.address = pick(st.subfolders);
    else if (y === 'fol') st.address = pick(st.fol);
    else if (y === 'fav') st.address = pick(st.fav);
    else if (y === 'music') st.address = pick(st.music);
    else if (y === 'search') st.address = pick(st.search);
}

// Fol icon: opens FolHome, else %profile%\\Downloads\\; never a list position
function folHomePath() {
    const home = R.loadSettings().folHome;
    return home && isDir(home) ? home : asWin(PROFILE) + '\\Downloads\\';
}

// long click on the Fol icon: the folder being viewed becomes FolHome
function folHomeSet(msg) {
    const fo = require('./fileops');
    const st = loadTab(msg, R.loadSettings());
    if (!st.known || st.playlist || st.searchTerm || !st.path) return 'toast|Fol icon: open a folder first';
    if (!fo.iniWritable()) return 'toast|settings.ini is UTF-16 - cannot save';
    let p = asWin(st.path);
    if (!p.endsWith('\\')) p += '\\';
    const prof = asWin(PROFILE);
    const stored = prof && lowerAscii(p).startsWith(lowerAscii(prof) + '\\') ? '%profile%' + p.slice(prof.length) : p;
    fo.iniWrite('Settings', 'FolHome', stored);
    return 'toast|Default - ' + p.replace(/[\\]+$/, '').split('\\').pop();
}

// Fav / Music icons: open their saved default, else what the icon opened before
function listHomePath(kind) {
    let h = String(R.loadSettings().homes[kind + 'Home'] || '');
    if (h) {
        if (/^%profile%/i.test(h)) h = PROFILE + h.slice(9);
        if (!/[\\/]/.test(h)) h = kind + '\\' + h; // bare name, as Fav / Music store it
        if (!/^([a-z]:|[\\/])/i.test(h)) h = asWin(INCA) + '\\' + h; // fav\\x.m3u, relative to inca
        h = asWin(h);
        if (!/\.m3u$/i.test(h)) h += '.m3u';
        if (exists(h) && !isDir(h)) return h;
    }
    return kind + '|1'; // first entry of the list, as before
}

// long click on a Fav / Music icon: what is being viewed becomes its default
function listHomeSet(msg, kind) {
    const fo = require('./fileops');
    const st = loadTab(msg, R.loadSettings());
    const key = kind[0].toUpperCase() + kind.slice(1) + 'Home';
    let stored, name;
    const pl = asWin(st.playlist || '');
    const dir = asWin(INCA) + '\\' + kind + '\\';
    const fits = st.known && pl && lowerAscii(splitWinPath(pl).dir + '\\').startsWith(lowerAscii(dir));
    if (!fits) return 'toast|Default: open a ' + kind + ' playlist first';
    name = splitWinPath(pl).nameNoExt;
    const prof = asWin(PROFILE);
    if (lowerAscii(splitWinPath(pl).dir + '\\') === lowerAscii(dir)) stored = splitWinPath(pl).name;
    else if (lowerAscii(pl).startsWith(lowerAscii(asWin(INCA)) + '\\')) stored = pl.slice(asWin(INCA).length + 1); // e.g. fav\\sub\\x.m3u
    else stored = prof && lowerAscii(pl).startsWith(lowerAscii(prof) + '\\') ? '%profile%' + pl.slice(prof.length) : pl;
    if (!fo.iniWritable()) return 'toast|settings.ini is UTF-16 - cannot save';
    fo.iniWrite('Settings', key, stored);
    return 'toast|Default - ' + name;
}

// Path: returns false to decline.
function doPath(st) {
    const address = st.address;
    if (!exists(address)) {
        st.toast = 'not found';
        return true;
    }
    st.reload = 3;
    if (includesCI(address, '.m3u')) {
        const sp = splitWinPath(address);
        st.playlist = address;
        st.path = sp.dir + '\\';
        st.folder = sp.nameNoExt;
    } else {
        let dir = String(address);
        if (!isDir(dir)) dir = splitWinPath(dir).dir; // a file: open the folder it is in
        if (!dir.endsWith('\\')) dir += '\\';
        st.playlist = '';
        st.path = dir;
        const str = dir.split('\\');
        st.folder = str[str.length - 2];
    }
    if (!st.folder || BAD_NAME.test(st.folder)) {
        st.toast = 'cannot open ' + (st.folder || 'folder');
        return true;
    }
    st.searchTerm = ''; // leaving a search: name the page as a folder, not "<folder> (search)"
    st.folder = uniqueFolder(st); // same bare name, different path: "new (music)" not the other "new.htm"
    getTabSettings(st, 0);
    st.searchTerm = '';
    st.searchPath = '';
    st.filt = 0;
    st.index = 0;
    return true;
}

// Search
function doSearch(st) {
    st.value = 0;
    st.reload = 3;
    if (st.long || st.command !== 'SearchBox') st.playlist = '';
    let address = st.address;
    if (!truthy(address)) return true;
    address = String(address).replace(/^[ \t]+|[ \t]+$/g, '');
    if (st.command === 'SearchBox') address = st.long ? address.split(' ').join('+') : address.split('+').join(' ');
    address = address.replace(/^\w/, c => c.toUpperCase());
    st.searchTerm = address;
    mem.lastSearch = address;
    if (truthy(st.searchTerm)) {
        if (BAD_NAME.test(st.searchTerm)) {
            st.toast = 'cannot search for ' + st.searchTerm;
            return true;
        }
        st.folder = st.searchTerm;
        st.folder = uniqueFolder(st);
        getTabSettings(st, 0);
        st.searchPath = st.mediaFolders;
        let found = false;
        for (const f of String(st.searchPath).split('|')) if (includesCI(st.path, f)) found = true;
        if (truthy(st.path) && !found) st.searchPath = st.path + '|' + st.searchPath;
        if (!includesCI(SORT_LIST, st.command)) {
            if (st.command === 'SearchBox') {
                st.toggles = '';
                st.listView = 1;
                st.sort = 'Length';
            }
            st.filt = 0;
        }
    }
    return true;
}

// Sort
function doSort(st) {
    let command = st.command;
    let value = st.value;
    if (!isNumeric(value)) value = 0;
    if (looseEqualsCase(value, st.filt) && !looseEquals(st.sort, command)) value = st.filt = 0;
    if (!looseEquals(st.sort, command)) st.filt = 0;
    if (looseEquals(command, 'Type')) {
        command = looseEquals(value, 1)
            ? 'Video'
            : looseEquals(value, 2)
              ? 'Image'
              : looseEquals(value, 3)
                ? 'Audio'
                : looseEquals(value, 4)
                  ? 'Fav'
                  : command;
        if (truthy(value) || !looseEquals(st.sort, 'Type')) st.toggles = '';
        if (truthy(value) && looseEqualsCase(st.sort, 'Type')) st.sort = 'Alpha';
        value = 0;
    } else if (includesCI(SORT_LIST, command) && !looseEquals(st.sort, command)) {
        if (looseEqualsCase(value, st.filt)) st.filt = 0;
        else st.filt = value;
    }
    st.reload = 3;
    if (!looseEquals(st.filt, value) && !looseEquals(value, st.searchTerm)) st.filt = value;
    else if (includesCI(SORT_LIST, command)) {
        const toggleList = 'Reverse Recurse Video Image Audio Fav';
        if (!looseEquals(st.sort, command)) {
            if (!looseEquals(command, 'Reverse') && !includesCI(toggleList, command))
                st.toggles = replaceFirstCI(st.toggles, 'Reverse');
        } else if (!looseEquals(st.sort, 'Shuffle')) command = 'Reverse';
        if (includesCI(toggleList, command)) {
            if (!includesCI(st.toggles, command)) st.toggles = String(st.toggles || '') + command;
            else st.toggles = replaceFirstCI(st.toggles, command);
        } else st.sort = command;
        if (String(st.toggles || '').length < 3) st.toggles = '';
    }
    st.command = command;
    st.value = value;
    if (truthy(st.searchTerm)) return doSearch(st);
    return true;
}

// checkPlaylist: repair entries whose source moved into a media folder
function checkPlaylist(st) {
    const file = toLocal(st.playlist);
    if (!fs.existsSync(file)) return;
    const list = PL.read(file);
    let flag = false;
    const space = String(st.mediaFolders);
    let subs = null; // lowercase file name -> full path, every subfolder under each MediaFolders root
    const indexSubs = () => {
        subs = new Map();
        const walk = (d, top) => {
            let ents;
            try {
                ents = fs.readdirSync(d, { withFileTypes: true });
            } catch (e) {
                return; // unreadable folder: skip it
            }
            for (const x of ents) {
                const full = path.join(d, x.name);
                if (x.isDirectory()) walk(full, false);
                else if (!top && x.isFile() && !subs.has(x.name.toLowerCase()))
                    subs.set(x.name.toLowerCase(), asWin(full));
            }
        };
        for (const f of space.split('|')) if (f) walk(toLocal(f), true);
    };
    for (const e of list) {
        const source = e.path;
        if (exists(source)) continue;
        const sp = splitWinPath(source);
        const name = sp.nameNoExt + '.' + sp.ext;
        for (const f of space.split('|')) {
            const y = f + name;
            const local = f ? toLocal(y) : path.join(INCA, name); // "" -> working dir (inca)
            if (fs.existsSync(local)) {
                flag = true;
                e.path = y;
            }
        }
        if (exists(e.path)) continue;
        if (!subs) indexSubs();
        const hit = subs.get(name.toLowerCase());
        if (hit) {
            flag = true;
            e.path = hit;
        }
    }
    if (flag) PL.write(file, list);
}

// A re-list that is not an explicit Shuffle/Path/Search click (a job that added files, a delete, a move, a return to the page)
// keeps the page's layout. Sorted pages (Alpha, Date, Size, Length, Type, Playlist): the fresh list is already in the page's sort order,
// so new files land where that sort puts them (Date = newest first = top) and entries that are gone just drop out.
// Shuffle: entries that are still there keep the order the page already had, new files go first (top), gone ones drop out.
const isShuffle = st => st.sort === 'Shuffle' || (st.sort === 'Playlist' && !truthy(st.playlist)); // Playlist with no playlist is a shuffle
function keepOrder(fresh, oldList, shuffle) {
    if (!shuffle) return fresh;
    const key = l => String(l.split('/')[1] || '').toLowerCase();
    const news = listLines(fresh),
        olds = listLines(oldList);
    if (!olds.length || !news.length) return fresh;
    const byKey = new Map();
    news.forEach((l, i) => {
        const k = key(l);
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(i);
    });
    const used = new Set(),
        out = [];
    for (const o of olds) {
        const q = byKey.get(key(o));
        if (q && q.length) {
            const i = q.shift();
            used.add(i);
            out.push(news[i]);
        }
    }
    const added = news.filter((l, i) => !used.has(i));
    return added.concat(out).join('\r\n');
}

// batch 199 (no swap): unfiltered Date sort too - the first 32 are sorted by Date among themselves, the rest sorted by Date
// after them when the walk finishes (no page swap, so the first 32 are not necessarily the newest of the whole folder).
// batch 198 (test): Shuffle folder / search - once EARLY_COUNT items are found, the first page goes out with them while the
// walk continues in the background; the rest is appended after those items when it finishes, so More carries on seamlessly.
const EARLY_COUNT = 32; // one full first page (renderPage shows 32)
let bgGen = 0;
let bg = null; // running background walk { gen, id, st, n, scanning, head: [lines on the early page], served }
function stopBackground() {
    bgGen++;
    if (bg) bg.scanning = 0;
    bg = null;
}
function scanStatus(id) {
    // GET /scan?id=: the background walk of scan id (the page's page.scan); scanning 0 once done, replaced or unknown
    if (bg && bg.gen === Number(id)) return { n: bg.n, scanning: bg.scanning ? 1 : 0 };
    return { n: 0, scanning: 0 };
}
// order of an early page / its remainder: Shuffle (or Playlist without a playlist) is shuffled, Date uses sortList
function orderEarly(st, date, list) {
    if (!list) return '';
    return date ? R.sortList(st, list) : R.sortEntries(list, 'Random Z');
}
function finishBackground(b, sorted) {
    if (b.gen !== bgGen) return; // a newer list replaced this one
    const key = l => String(l.split('/')[1] || '').toLowerCase();
    const walk = b.st.early.walk;
    const full = walk == null ? sorted : walk; // walk order; the sorted result only if the walk never went early
    // batch 201: everything handed out so far (the early page, plus chunks More took while scanning) keeps its place;
    // whatever the walk found and nobody got yet is ordered (Shuffle / Date) and follows
    const stored = pages.getList(b.id);
    const cur = stored == null ? b.head.slice() : listLines(stored);
    const handed = new Set(cur.map(key));
    const rest = listLines(full).filter(l => !handed.has(key(l)));
    const tail = listLines(orderEarly(b.st, b.date, rest.join('\r\n')));
    pages.setList(b.id, cur.concat(tail).join('\r\n'));
    b.n = cur.length + tail.length;
    b.scanning = 0;
    scanProgress(b.n);
    const t = setTimeout(() => {
        if (b.gen === bgGen) popup.clearIf(String(b.n));
    }, 1500);
    if (t && t.unref) t.unref();
}

async function createList(st) {
    if (truthy(st.playlist)) checkPlaylist(st);
    if (!truthy(st.searchPath)) st.searchPath = st.path;
    st.allFav = R.readAllFav();
    R._clearWalkCache(); // real render: never use a cached walk
    const id = pageIdentity(st);
    const before = st.keepOrder ? pages.getList(id) : null;
    stopBackground(); // a new list replaces a background walk still running
    const gen = bgGen;
    st.cancelled = () => gen !== bgGen;
    // early page only for a plain Shuffle list that starts at the top (not playlists, keepOrder re-lists, scrolled reloads)
    // batch 199: or an unfiltered Date list (filt = the Date filter, e.g. 1 = 1 month; spool rejects items by it)
    const dateEarly = st.sort === 'Date' && !truthy(st.filt) && !truthy(st.playlist);
    const wantEarly =
        (isShuffle(st) || dateEarly) &&
        !truthy(st.playlist) &&
        !st.keepOrder &&
        !(Number(st.index) > 32) &&
        st.command !== 'More';
    let earlyResolve = null;
    if (wantEarly)
        st.early = {
            count: EARLY_COUNT,
            fire: partial => earlyResolve && earlyResolve(partial)
        };
    const full = R.createListAsync(st);
    full.catch(() => {}); // a cancelled / failed background walk is handled below
    let partial = null;
    if (wantEarly) {
        const earlyP = new Promise(r => (earlyResolve = r));
        partial = await Promise.race([earlyP, full.then(() => null, () => null)]);
    }
    if (partial != null && gen === bgGen) {
        st.list = orderEarly(st, dateEarly, partial.replace(/\r\n$/, ''));
        st.listSize = listLines(st.list).length;
        const b = (bg = {
            gen,
            id,
            st,
            n: st.listSize,
            scanning: 1,
            head: listLines(st.list),
            served: st.listSize,
            date: dateEarly
        });
        st.early.b = b;
        st.onScan = n => {
            if (gen === bgGen) {
                b.n = n;
                scanProgress(n);
            }
        };
        full.then(
            sorted => finishBackground(b, sorted),
            () => {
                if (gen === bgGen) b.scanning = 0;
            }
        );
    } else {
        st.early = null;
        st.list = await full;
    }
    if (before) st.list = keepOrder(st.list, before, isShuffle(st));
    st.changed = before == null || listLines(before).join('\n') !== listLines(st.list).join('\n');
    pages.setList(id, st.list); // held in memory (was data\temp\<folder>.txt)
}

// Page render side effects (History, -history.m3u, Index) then the page itself.
// serve: build it for the browser's GET and return { htm }; otherwise remember the page state and return { url }.
async function renderPage(st, silent, serve) {
    if (!truthy(st.path)) return { skipped: true };
    if (!truthy(st.index)) st.index = 0;
    let list = st.list;
    if (list == null) {
        list = pages.getList(pageIdentity(st));
        if (list == null) {
            // no list in memory (Node restarted, or one of the 50 least recent pages): list the folder afresh
            await createList(st);
            list = st.list;
        }
        st.listSize = listLines(list).length;
    }
    const more = st.command === 'More';
    const lastIndex = more ? (Number(st.value) || 0) - 1 : 0;
    const page = Number(st.index) > 32 ? Number(st.index) : st.folder === 'History' ? 300 : 32;
    const histSrc = asWin(INCA) + '\\cache\\temp\\' + st.folder + '-history.m3u';
    const histFile = toLocal(histSrc);
    const inTemp = includesCI(st.path, '\\cache\\temp\\') || inDataTemp(st.path); // old name (History.m3u) or the real folder
    if (!more && !inTemp) deleteFile(histFile);
    if (list && !includesCI(st.folder, '-history') && !includesCI(st.playlist, 'History.m3u')) {
        const history = readText(P.history); // History
        if (!looseEquals(st.folder, 'History') && !includesCI(history, histSrc) && histSrc.length > 4)
            PL.append(P.history, { path: histSrc });
    }
    let n = 0;
    const toIndex = [];
    const histList = [];
    for (const line of listLines(list)) {
        n++;
        if (!(n > lastIndex && n < lastIndex + page + 1)) continue;
        const item = line.split('/');
        const src = item[1] || '';
        if (looseEquals(item[2] || '', 'video')) toIndex.push(src);
        if (!inTemp) histList.push({ path: src });
    }
    if (histList.length) PL.append(histFile, histList);
    // Index(src, 0, 0) for each video. One at a time made a cold start with several
    // un-indexed videos add up (each ffprobe/poster spawn can take seconds): four at once, same results.
    let next = 0;
    const worker = async () => {
        while (next < toIndex.length) {
            const s = toIndex[next++];
            try {
                await media.index(s, 0, 0);
            } catch (e) {}
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    st.silent = silent;
    st.allFav = R.readAllFav();
    st.lastSearch = mem.lastSearch;
    // kept the selection across a View toggle, but the old global then stuck to every later page
    // (and Node recovered it from the last htm after a restart, so it never cleared). Keep it for View only.
    st.keepSelected = st.command === 'View' ? st.selected || '' : '';
    st.safeTitle = true; // Titles always on (tab title is the folder name, literally)
    // batch 198: an early page whose background walk still runs tells the browser its scan id, so it follows the count
    st.scan = bg && bg.scanning && bg.id === pageIdentity(st) ? bg.gen : 0;
    if (more && bg && bg.id === pageIdentity(st) && list != null) {
        // the background walk may have finished (and stored the full list) while this More was indexing
        const fresh = pages.getList(bg.id);
        if (fresh != null) list = fresh;
    }
    if (more && bg && bg.scanning && bg.id === pageIdentity(st) && list != null) {
        // batch 201: More while scanning - the page has everything handed out so far: take the items the live walk has
        // found and nobody got yet, order them (Shuffle / Date), hand out the next chunk and remember it as handed out.
        // Nothing new found yet -> hand out nothing and keep the page waiting (it asks again)
        let cur = listLines(list);
        if (lastIndex >= cur.length && bg.st.early && bg.st.early.walk != null) {
            const key = l => String(l.split('/')[1] || '').toLowerCase();
            const handed = new Set(cur.map(key));
            const unseen = listLines(bg.st.early.walk).filter(l => !handed.has(key(l)));
            if (unseen.length) {
                const chunk = listLines(orderEarly(bg.st, bg.date, unseen.join('\r\n'))).slice(0, page);
                cur = cur.concat(chunk);
                list = cur.join('\r\n');
                pages.setList(bg.id, list);
            }
        }
        const have = cur.length;
        if (lastIndex >= have) return { more: true, mediaList: '' }; // nothing more found yet: the page asks again
        bg.served = Math.max(bg.served, Math.min(have, lastIndex + page));
    }
    const out = R.renderPage(st, list);
    if (more) return { more: true, mediaList: String(out.mediaList || '').replace(/(?<!\r)\n/g, '\r\n') };
    if (!out.htm) return { skipped: true };
    // Node marks its pages with filt in the header: the tab settings read it and the helper resyncs from it
    const htm = out.htm.replace(
        /^(<!--[^\n]*?) -->/,
        (m, a) => a + '|filt=' + (st.filt === '' || st.filt == null ? 0 : st.filt) + ' -->'
    );
    if (serve) return { htm };
    pages.remember(st, htm, listPrefs(st), mem.lastSearch); // nothing written to data\html any more
    const url = (SERVER + asWin(INCA) + '\\cache\\html\\' + st.folder + '.htm').split('\\').join('/');
    return { url };
}

let chain = Promise.resolve();
let navGen = 0; // bumped when a long-click follow-up arrives
function serial(fn) {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
}

async function run(msg, opts) {
    const settings = R.loadSettings();
    syncGlobals();
    const st = loadTab(msg, settings);
    st.long = !!(opts && opts.long);
    const cmd = st.command;
    if (cmd === 'Path' || cmd === 'Search' || includesCI(SORT_LIST, cmd)) panelAddress(st);
    // inca.exe cannot render any more: a tab with no page state can still navigate, everything else says so
    if (!st.known && cmd !== 'Path' && cmd !== 'Search' && cmd !== 'SearchBox')
        return cmd === 'Rerender' ? '' : 'toast|page out of date - open the folder again';
    let ok = true;
    if (cmd === 'Rerender') {
        // inca.exe changed files (Delete, Rename, Move, ...): Messages() reload
        if (msg.override) Object.assign(st, msg.override); // MoveEntry: sort = Playlist, toggles = (globals)
        st.reload = st.value;
        st.index = truthy(st.address) ? st.address : 0;
        st.keepOrder = 1; // delete / move / rename: what is left keeps its Shuffle order
    } else if (cmd === 'Path') ok = doPath(st);
    else if (SORTS.includes(cmd)) ok = doSort(st);
    else if (cmd === 'Search' || cmd === 'SearchBox') ok = doSearch(st);
    else if (cmd === 'View') {
        st.listView = (Number(st.listView) || 0) ^ 1;
        st.index = st.value;
        st.reload = 1;
    } else if (cmd === 'More') st.reload = 1;
    else if (cmd === 'Reload') {
        if (st.selected) st.index = String(st.selected).split(',')[0];
        st.reload = st.value;
        if (st.address === 'force') {
            // after a job changed files (mp4, mp3, jpg, srt, index): re-list so new files show
            st.reload = 2; // ... but the page keeps its layout (keepOrder), index = first selected or 1
            st.index = st.selected ? String(st.selected).split(',')[0] : 1;
            st.keepOrder = 1;
        } else if (st.address === 'back') {
            // returned from the player to prof\Downloads: re-list so job outputs show; reload only if the list changed
            if (!isDownloads(st.path)) return 'done';
            st.reload = 2;
            st.index = 0;
            st.keepOrder = 1;
            st.onlyIfChanged = 1;
        } else if (truthy(st.reload) && st.sort === 'Shuffle' && !isDownloads(st.path)) st.reload = 1;
    } else if (cmd === 'Pause') {
        st.defPause = st.value;
        await renderPage(st, 1);
    }
    if (!ok) return null;
    if (st.toast) return 'toast|' + st.toast;
    const scanning = looseEqualsCase(st.reload, 2) || looseEqualsCase(st.reload, 3);
    if (scanning) startScan(st);
    try {
        if (scanning) await createList(st);
        if (st.onlyIfChanged && !st.changed) return 'done';
        if (truthy(st.reload)) {
            if (scanning && st.listSize >= 2) scanProgress(st.listSize);
            const r = await renderPage(st, 0);
            if (r.more) return 'html|' + r.mediaList;
            if (r.skipped) return ''; // no path: no page, no reply
            if (opts && opts.open) return 'open|' + st.folder; // inca.exe RenderPage: Node wrote <folder>.htm, Keith's open/F5 code runs it
            if (cmd === 'SearchBox') return 'tab|' + r.url;
            if (st.folder === msg.folder) return 'reload|';
            return 'address|' + r.url;
        }
        return 'done';
    } finally {
        const b = st.early && st.early.b;
        const keep = !!(b && b.scanning && b.gen === bgGen);
        if (scanning) endScan(st, keep);
        // batch 198: the early page is out, the background walk keeps counting on /popup until it finishes
        if (keep) scanProgress(b.n);
    }
}

// GET .../cache/html/<folder>.htm: build the page now (from the last command's state, else from its saved rebuild info).
// null = a page Node does not know.
function serve(folder) {
    return serial(async () => {
        const settings = R.loadSettings();
        syncGlobals();
        const snap = pages.snapshot(folder);
        let st;
        if (snap) {
            st = Object.assign(snap, {
                fol: settings.fol,
                fav: settings.fav,
                music: settings.music,
                search: settings.search,
                mediaFolders: settings.mediaFolders,
                config: settings.config,
                list: undefined
            });
        } else {
            st = loadTab({ folder, command: 'Serve' }, settings);
            if (!st.known) return null;
            st.command = '';
        }
        const r = await renderPage(st, Number(st.silent) || 0, true);
        return r.htm || null;
    });
}

// One entry for all nav commands. req headers come from inca() in java.js.
// inca.exe no longer renders pages, so nothing here declines to it except the two things it still does:
// a long click on a Path (open the folder/file in Explorer) and Path with selected media (move/copy files).
function handle(msg, req) {
    const h = (req && req.headers) || {};
    const cmd = msg.command;
    if (!msg.folder) msg.folder = 'Downloads';
    if (BAD_NAME.test(msg.folder)) return Promise.resolve('toast|bad tab name');
    const long = h['x-inca-long'] === '1'; // missing (old java.js) = short click
    const button = String(h['x-inca-button'] || '');
    const open = h['x-inca-open'] === '1';
    if (button === '3' && (cmd === 'Path' || cmd === 'Search' || includesCI(SORT_LIST, cmd)))
        return Promise.resolve(''); // right click: nothing
    if (cmd === 'Path' && msg.selected) return require('./fileops').pathSelected(msg, req); // MoveFiles (always Node)
    if (cmd === 'Path' && lowerAscii(String(msg.address || '')) === 'folhome') {
        if (long) return Promise.resolve(folHomeSet(msg));
        msg = Object.assign({}, msg, { address: folHomePath() });
    }
    const icon = lowerAscii(String(msg.address || ''));
    if (cmd === 'Path' && (icon === 'favhome' || icon === 'musichome')) {
        const kind = icon.slice(0, -4);
        if (long) return Promise.resolve(listHomeSet(msg, kind));
        msg = Object.assign({}, msg, { address: listHomePath(kind) });
    }
    if (long && (cmd === 'Path' || cmd === 'Search' || cmd === 'SearchBox')) {
        navGen++; // a long follow-up cancels the short render still in flight
        if (cmd === 'Path') return require('./host').pathOpen(msg, module.exports); // Always Node (Explorer / file manager)
    }
    const gen = navGen;
    return serial(() => run(msg, { long, open }).then(reply => (gen !== navGen ? '' : reply))).catch(() => {
        return 'toast|page error';
    });
}

// "render|<reload>|<index>" reply from inca.exe Messages() (arrives in the /ahk/reply body): rebuild this tab like CreateList/RenderPage did
function rerender(msg, out, override) {
    const p = String(out || '')
        .replace(/^\uFEFF/, '')
        .trim()
        .split('|');
    const m = {
        command: 'Rerender',
        value: p[1] || '1',
        address: p[2] || '',
        selected: '',
        folder: msg.folder || '',
        override
    };
    if (!m.folder) return Promise.resolve('');
    return handle(m, { headers: {} });
}

const handlers = { Rerender: handle };
for (const c of COMMANDS) handlers[c] = handle;
const ALWAYS = COMMANDS.concat(['Rerender']); // On regardless of node-cmds.txt

module.exports = {
    handlers,
    rerender,
    COMMANDS,
    ALWAYS,
    SORTS,
    SORT_LIST,
    getTabSettings,
    serve,
    _uniqueFolder: uniqueFolder,
    _pageIdentity: pageIdentity,
    _parentLabel: parentLabel,
    _mem: mem,
    _globalsOf: globalsOf,
    _loadTab: loadTab,
    _panelAddress: panelAddress,
    scanStatus
};
