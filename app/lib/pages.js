// The tab pages, held by Node (batch 78). Before, each page was a file: data\html\<folder>.htm (its first-line header said which
// folder / playlist / search it was) and its list data\temp\<folder>.txt. Now a page is built when the browser asks for
// .../cache/html/<folder>.htm (same URL, same tab title) and nothing is written there.
//   info   folder name -> how to rebuild it { path, playlist, searchPath, searchTerm, subfolders }: kept in data\settings.json
//          ("pages", last 500), so F5 or back still works after Node restarts. Pages from before batch 78: read from the old
//          htm header (left on disk, never written or deleted).
//   state  folder name -> the last command's page state (scroll index, kept selection ...), in memory
//   lists  page identity -> the page's list (the old .txt), in memory, last 50 pages. After a restart a page lists afresh.
// Folder names compare without case (A-Z), as the old file names did on Windows.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const S = require('./settings');
const { DATA, asWin, parseTabSettings } = require('./paths');
const { lowerAscii, truthy } = require('./text');

const STATE_MAX = 200,
    LIST_MAX = 50;
const state = new Map(); // key -> st snapshot
const lists = new Map(); // identity -> list text (Map order = least recently used first)
const key = folder => lowerAscii(String(folder || ''));
const INFO_KEYS = ['path', 'playlist', 'searchPath', 'searchTerm', 'subfolders'];

// Same-name pages (fav\new.m3u, music\new.m3u) are told apart by this identity: pl:<playlist> | q:<term> | dir:<path>
function normIdPath(p) {
    return lowerAscii(asWin(String(p || '')).replace(/[\\/]+/g, '\\')).replace(/\\+$/, '');
}
function pageIdentity(st) {
    // a search from a playlist tab keeps the playlist (it searches in it): its own identity, not the playlist's
    if (truthy(st.searchTerm))
        return 'q:' + lowerAscii(String(st.searchTerm).trim()) + (truthy(st.playlist) ? '|pl:' + normIdPath(st.playlist) : '');
    if (truthy(st.playlist)) return 'pl:' + normIdPath(st.playlist);
    return 'dir:' + normIdPath(st.path);
}

function trim(m, max) {
    while (m.size > max) m.delete(m.keys().next().value);
}

// rebuild info of a page, or null (unknown page). Old pages also give their header prefs (sort, listView ...).
function info(folder) {
    if (!folder) return null;
    const s = state.get(key(folder));
    if (s) {
        const o = {};
        for (const k of INFO_KEYS) o[k] = s[k] || '';
        return o;
    }
    const p = S.getPage(folder);
    if (p) return p;
    let old = null;
    try {
        old = parseTabSettings(folder); // htm from before batch 78
    } catch (e) {}
    return old && (truthy(old.path) || truthy(old.playlist) || truthy(old.searchTerm)) ? old : null;
}

// every page name Node knows (for the "new (B)" name clash check)
function names() {
    const out = new Map();
    for (const s of state.values()) out.set(key(s.folder), s.folder);
    for (const n of S.pageNames()) if (!out.has(key(n))) out.set(key(n), n);
    try {
        for (const f of fs.readdirSync(path.join(DATA, 'html')))
            if (/\.htm$/i.test(f) && !out.has(key(f.slice(0, -4)))) out.set(key(f.slice(0, -4)), f.slice(0, -4));
    } catch (e) {}
    return [...out.values()];
}

function getList(id) {
    if (!lists.has(id)) return null;
    const l = lists.get(id);
    lists.delete(id);
    lists.set(id, l);
    return l;
}
function setList(id, text) {
    lists.delete(id);
    lists.set(id, String(text ?? ''));
    trim(lists, LIST_MAX);
}
// the list a page was built from (lines "sortKey/src/type/start/fold"), or null when Node has none (unknown page, or after a restart)
function listOf(folder) {
    const i = info(folder);
    return i ? getList(pageIdentity(i)) : null;
}

const BIG = ['list', 'mediaList', 'allFav', 'fol', 'fav', 'music', 'search', 'mediaFolders', 'config', 'onScan'];
// after a command built the page: keep its state, and remember it (with its list prefs) in settings.json
function remember(st, htm, listPrefs, lastSearch) {
    const snap = {};
    for (const k of Object.keys(st)) if (!BIG.includes(k)) snap[k] = st[k];
    snap.hash = hash(htm);
    state.delete(key(st.folder));
    state.set(key(st.folder), snap);
    trim(state, STATE_MAX);
    const page = { name: st.folder };
    for (const k of INFO_KEYS) page[k] = String(st[k] ?? '');
    S.update({
        id: pageIdentity(st),
        folder: listPrefs,
        page,
        global: { lastPage: st.folder, lastSearch: String(lastSearch || '') }
    });
}
const snapshot = folder => {
    const s = state.get(key(folder));
    return s ? Object.assign({}, s) : null;
};
// a fingerprint of a built page without its scroll index (the "page unchanged, no reload" check after a file change)
function hash(htm) {
    return crypto
        .createHash('md5')
        .update(String(htm || '').replace(/"index":[^,}]*/, ''))
        .digest('hex');
}
const hashOf = folder => (state.get(key(folder)) || {}).hash || null;

module.exports = { pageIdentity, info, names, getList, setList, listOf, remember, snapshot, hash, hashOf };
