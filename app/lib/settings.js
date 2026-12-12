// Page prefs in one server file: data\settings.json (data is the old cache folder). Before batch 76 the browser kept them (localStorage).
//   { "global": { "mute": 0, "pageWidth": 792, "migrated": 1 },
//     "folders": { "<page identity>": { "view": 10, "defRate": 1, "pitch": 0, "pageWidth": 1200,
//                                       "sort": "Alpha", "toggles": "Reverse", "listView": 1, "defPause": 0, "filt": 0, "at": 1765500000000 } } }
// The page identity is nav.js pageIdentity(): dir:<path> | pl:<playlist> | q:<search term>, so two folders with the same name never share.
// Robust by design: a missing, unreadable or damaged file (or a damaged value) is never an error. Every value is checked and
// clamped when it is read; anything missing or bad falls back to the page default, and the damage is logged once
// (data\logs\node-settings.log). A damaged file is copied to settings.bad.json before the next save replaces it.
// Saves are atomic: the whole file goes to settings.json.tmp, then is renamed over settings.json.
// Batch 78 adds "pages": { "<lower-case folder name>": { name, path, playlist, searchPath, searchTerm, subfolders, at } }
// (how to rebuild each tab page) and global lastPage (start page) and lastSearch.
const fs = require('fs');
const path = require('path');
const { DATA, LOGS } = require('./paths');

const FILE = path.join(DATA, 'settings.json');
let warned = '';

function log(msg) {
    try {
        fs.appendFileSync(path.join(LOGS, 'node-settings.log'), new Date().toLocaleString('sv') + '\t' + msg + '\r\n');
    } catch (e) {}
}

const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (min, max) => v => {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return undefined;
    const n = Number(v);
    return isFinite(n) ? Math.max(min, Math.min(max, n)) : undefined;
};
const bit = v => (v === undefined || v === null || v === '' ? undefined : Number(v) === 1 ? 1 : 0);

// The values a page may use, each with its check. Anything else in the file is kept but never handed to a page.
const str = max => v => (typeof v === 'string' && v.length <= max ? v : undefined);
const MODELS = ['chatterbox', 'kitten', 'qwen', 'zonos', 'elevenlabs']; // voice models (java.js MODELS)
const GLOBAL = {
    mute: bit,
    pageWidth: num(40, 20000),
    migrated: bit,
    lastPage: str(500),
    lastSearch: str(500),
    voiceModel: v => (MODELS.includes(v) ? v : undefined)
};
// pages (batch 78): how to rebuild each tab page, by lower-case folder name (was the first line of data\html\<folder>.htm)
const PAGE = {
    name: str(500),
    path: str(5000),
    playlist: str(5000),
    searchPath: str(100000),
    searchTerm: str(500),
    subfolders: str(100000),
    at: num(0, 1e15)
};
const PAGES_MAX = 500;
const lower = s => String(s || '').replace(/[A-Z]/g, c => c.toLowerCase());
const SORTS = 'Shuffle|Alpha|Length|Date|Size|Type|Reverse|Recurse|Video|Image|Audio|Fav|Playlist'.split('|');
const FOLDER = {
    view: num(8, 300),
    defRate: num(0.2, 5),
    pitch: bit,
    pageWidth: num(40, 20000),
    copied: bit, // the browser's old values for this page were copied here (java.js, once)
    // list prefs (batch 77, were only in the page's htm header): written by nav.js each time the page is built
    sort: v => (SORTS.includes(v) ? v : undefined),
    toggles: v => (typeof v === 'string' && /^[A-Za-z]{0,80}$/.test(v) ? v : undefined),
    listView: bit,
    defPause: bit,
    filt: num(-1e9, 1e9),
    at: num(0, 1e15) // when nav.js saved them (ms): a page header written later (by an older batch) wins
};
const LIST_KEYS = ['sort', 'toggles', 'listView', 'defPause', 'filt'];

function clean(o, rules) {
    const out = {};
    if (!isObj(o)) return out;
    for (const k of Object.keys(rules)) {
        const v = rules[k](o[k]);
        if (v !== undefined) out[k] = v;
    }
    return out;
}

// The whole file, never throws: { global, folders, damaged }
function read() {
    let text;
    try {
        text = fs.readFileSync(FILE, 'utf8');
    } catch (e) {
        if (e.code !== 'ENOENT' && warned !== e.message) log('cannot read settings.json, using defaults: ' + (warned = e.message));
        return { global: {}, folders: {}, pages: {}, damaged: e.code !== 'ENOENT' };
    }
    try {
        const d = JSON.parse(text.replace(/^\uFEFF/, ''));
        if (!isObj(d)) throw new Error('not a settings object');
        warned = '';
        return {
            global: isObj(d.global) ? d.global : {},
            folders: isObj(d.folders) ? d.folders : {},
            pages: isObj(d.pages) ? d.pages : {},
            damaged: false
        };
    } catch (e) {
        if (warned !== e.message) log('settings.json is damaged, using defaults: ' + (warned = e.message));
        return { global: {}, folders: {}, pages: {}, damaged: true };
    }
}

// Checked values: global prefs, and one page's prefs (null when the page has no entry yet: java.js then moves its browser values here)
function getGlobal() {
    return clean(read().global, GLOBAL);
}
function getFolder(id) {
    if (!id) return null;
    const f = read().folders[id];
    return isObj(f) ? clean(f, FOLDER) : null;
}

// a page's rebuild info { path, playlist, searchPath, searchTerm, subfolders } or null; the page names
function getPage(folder) {
    const p = clean(read().pages[lower(folder)], PAGE);
    return p.path || p.playlist || p.searchTerm ? p : null;
}
function pageNames() {
    return Object.values(read().pages)
        .map(p => clean(p, PAGE).name)
        .filter(Boolean);
}

function write(d) {
    const tmp = FILE + '.tmp';
    try {
        fs.mkdirSync(DATA, { recursive: true });
        fs.writeFileSync(tmp, JSON.stringify({ global: d.global, folders: d.folders, pages: d.pages }, null, 1), 'utf8');
        fs.renameSync(tmp, FILE);
        return true;
    } catch (e) {
        log('cannot save settings.json: ' + e.message);
        try {
            fs.unlinkSync(tmp);
        } catch (e2) {}
        return false;
    }
}

// Merge { id, global: {...}, folder: {...} } (only known, valid values) and save. Returns true when saved.
function update(patch) {
    if (!isObj(patch)) return false;
    const d = read();
    if (d.damaged)
        try {
            fs.copyFileSync(FILE, path.join(DATA, 'settings.bad.json')); // keep the damaged file for a look
        } catch (e) {}
    const g = clean(patch.global, GLOBAL),
        f = clean(patch.folder, FOLDER);
    const id = typeof patch.id === 'string' ? patch.id : '';
    if (Object.keys(g).length) d.global = Object.assign({}, d.global, g);
    if (id && isObj(patch.folder)) d.folders[id] = Object.assign({}, isObj(d.folders[id]) ? d.folders[id] : {}, f);
    const p = clean(patch.page, PAGE);
    if (p.name) {
        p.at = Date.now();
        delete d.pages[lower(p.name)];
        d.pages[lower(p.name)] = p; // last used last
        const keys = Object.keys(d.pages);
        for (const k of keys.slice(0, Math.max(0, keys.length - PAGES_MAX))) delete d.pages[k];
    }
    return write(d);
}

// Remove page prefs (folder ids) and page rebuild infos (page keys) that clean cache found dead. Never on a damaged file.
// Returns true when saved.
function prune(ids, names) {
    const d = read();
    if (d.damaged) return false;
    for (const id of ids) delete d.folders[id];
    for (const k of names) delete d.pages[k];
    return write(d);
}

// JSON for a <script type='application/json'>: '<' escaped so no value can end the script early
function jsonScript(o) {
    return JSON.stringify(o)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

module.exports = { FILE, read, getGlobal, getFolder, getPage, pageNames, update, prune, clean, jsonScript, GLOBAL, FOLDER, LIST_KEYS };
