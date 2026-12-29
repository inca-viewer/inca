// Durations of media files, kept in one file: data\durations.json.
//   { "<media path>": [dur, mtimeMs, size], ... }
// The key is the full local path (backslashes -> /, lower case on Windows), so two files with the same name in
// different folders keep their own duration. mtimeMs and size tell when the media changed since it was indexed:
// then the entry is stale and reads report it missing, so it is probed again. 0 / 0 = not known: always accepted.
// Written debounced (1.5 s) to a .tmp file that is renamed over durations.json; flushSync() writes it at exit.
const fs = require('fs');
const path = require('path');
const { DATA, toLocal } = require('./paths');

const FILE = path.join(DATA, 'durations.json');
const IS_WIN = process.platform === 'win32';
const SAVE_MS = 15000;

let map = null; // key -> [dur, mtimeMs, size]
let dirty = false;
let timer = null;
let writing = Promise.resolve(); // async writes run one after another
let syncWrites = 0;

function keyOf(mediaPath) {
    let p = String(mediaPath || '');
    if (!p) return '';
    p = path.resolve(toLocal(p)).replace(/\\/g, '/');
    return IS_WIN ? p.toLowerCase() : p;
}

function valid(v) {
    return Array.isArray(v) && v.length >= 1 && Number.isFinite(Number(v[0]));
}

function load() {
    if (map) return map;
    map = new Map();
    try {
        const obj = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
        if (obj && typeof obj === 'object' && !Array.isArray(obj))
            for (const [k, v] of Object.entries(obj))
                if (valid(v)) map.set(k, [Number(v[0]), Number(v[1]) || 0, Number(v[2]) || 0]);
    } catch (e) {} // missing or corrupt: start empty
    return map;
}

function serialize() {
    const obj = {};
    for (const k of [...map.keys()].sort()) obj[k] = map.get(k);
    return JSON.stringify(obj);
}

function schedule() {
    dirty = true;
    if (timer) return;
    timer = setTimeout(() => {
        timer = null;
        saveAsync();
    }, SAVE_MS);
    if (timer.unref) timer.unref();
}

function saveAsync() {
    writing = writing.then(async () => {
        if (!dirty) return;
        dirty = false;
        const syncAt = syncWrites;
        const text = serialize();
        const tmp = FILE + '.tmp.' + process.pid;
        try {
            await fs.promises.mkdir(DATA, { recursive: true });
            await fs.promises.writeFile(tmp, text, 'utf8');
            if (syncWrites !== syncAt) {
                // flushSync() wrote a newer state meanwhile
                await fs.promises.unlink(tmp).catch(() => {});
                return;
            }
            await fs.promises.rename(tmp, FILE);
        } catch (e) {
            dirty = true;
        }
    });
    return writing;
}

// write now, if anything changed (server exit)
function flushSync() {
    if (timer) {
        clearTimeout(timer);
        timer = null;
    }
    if (!dirty || !map) return;
    dirty = false;
    syncWrites++;
    const tmp = FILE + '.tmp.' + process.pid;
    try {
        fs.mkdirSync(DATA, { recursive: true });
        fs.writeFileSync(tmp, serialize(), 'utf8');
        fs.renameSync(tmp, FILE);
    } catch (e) {
        dirty = true;
    }
}

function statOf(mediaPath) {
    try {
        const st = fs.statSync(toLocal(mediaPath));
        return [Math.round(st.mtimeMs), st.size];
    } catch (e) {
        return [0, 0];
    }
}

// the entry, or undefined when missing or stale
function entry(mediaPath, mtime, size) {
    const k = keyOf(mediaPath);
    const e = k ? load().get(k) : undefined;
    if (!e) return undefined;
    const mt = Math.round(Number(mtime) || 0),
        sz = Number(size) || 0;
    if ((e[1] && mt && e[1] !== mt) || (e[2] && sz && e[2] !== sz)) return undefined;
    if ((!e[1] || !e[2]) && (mt || sz)) {
        // stored without mtime/size: remember them now
        if (!e[1] && mt) e[1] = mt;
        if (!e[2] && sz) e[2] = sz;
        schedule();
    }
    return e;
}

// only the file date was repaired: keep a duration that matched the previous date, leave stale ones stale
function retime(mediaPath, before, after) {
    const e = load().get(keyOf(mediaPath));
    if (!e) return;
    if ((e[1] && e[1] !== Math.round(before.mtimeMs)) || (e[2] && e[2] !== before.size)) return;
    if (e[1] !== Math.round(after.mtimeMs) && e[1]) {
        e[1] = Math.round(after.mtimeMs);
        schedule();
    }
}

// -> duration (number), 0 when missing, stale or broken
function get(mediaPath, mtime, size) {
    const e = entry(mediaPath, mtime, size);
    return e ? e[0] : 0;
}

// a duration is stored (0 = broken or empty file, which counts as indexed)
function has(mediaPath, mtime, size) {
    return !!entry(mediaPath, mtime, size);
}

function set(mediaPath, dur, mtime, size) {
    const k = keyOf(mediaPath);
    if (!k) return;
    let mt = Math.round(Number(mtime) || 0),
        sz = Number(size) || 0;
    if (!mt && !sz) [mt, sz] = statOf(mediaPath);
    load().set(k, [Number(dur) || 0, mt, sz]);
    schedule();
}

function remove(mediaPath) {
    const k = keyOf(mediaPath);
    if (k && load().delete(k)) schedule();
}

// the media moved or was renamed: its duration goes with it
function rename(oldPath, newPath) {
    const a = keyOf(oldPath),
        b = keyOf(newPath);
    const m = load();
    if (!a || !b || a === b || !m.has(a)) return;
    m.set(b, m.get(a));
    m.delete(a);
    schedule();
}

// the media was copied: the copy starts with the same duration
function copy(oldPath, newPath) {
    const a = keyOf(oldPath),
        b = keyOf(newPath);
    const m = load();
    if (!a || !b || a === b || !m.has(a)) return;
    m.set(b, m.get(a).slice());
    schedule();
}

// entries whose media is gone while its drive (or share) can be reached
function orphans() {
    const out = [];
    for (const k of load().keys()) {
        try {
            if (fs.existsSync(k)) continue;
            const root = path.parse(k).root;
            if (root && fs.existsSync(root)) out.push(k);
        } catch (e) {}
    }
    return out;
}

function prune(keys) {
    const m = load();
    let n = 0;
    for (const k of keys || orphans()) if (m.delete(k)) n++;
    if (n) schedule();
    return n;
}

module.exports = { FILE, get, has, set, retime, remove, rename, copy, orphans, prune, flushSync, _keyOf: keyOf };
