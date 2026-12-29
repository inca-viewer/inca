// Durations of media files, kept in one file: data\durations.json.
//   { "<media path>": [dur, mtimeMs, size], ... }
// The key is the full local path (backslashes -> /, lower case on Windows), so two files with the same name in
// different folders keep their own duration. mtimeMs and size tell when the media changed since it was indexed:
// then the entry is stale and reads report it missing, so it is probed again. 0 / 0 = not known: always accepted.
// Optional 4th element for video containers: 1 = audio only, 2 = zero duration checked (no audio to recover).
// Written debounced (1.5 s) to a .tmp file that is renamed over durations.json; flushSync() writes it at exit.
const fs = require('fs');
const path = require('path');
const { DATA, toLocal } = require('./paths');

const FILE = path.join(DATA, 'durations.json');
const IS_WIN = process.platform === 'win32';
const SAVE_MS = 15000;

let map = null; // key -> [dur, mtimeMs, size]
let early = null; // batch 237: entries read for the first page before the full load
let earlyText = null;
let earlySpent = 0;
let dirty = false;
let anyAudioOnly = false;

function unpack(v) {
    const a = [Number(v[0]), Number(v[1]) || 0, Number(v[2]) || 0];
    if (v[3]) a.push(v[3]);
    if (v[3] === 1) anyAudioOnly = true;
    return a;
}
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
    early = null;
    earlyText = null;
    map = new Map();
    try {
        const obj = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
        if (obj && typeof obj === 'object' && !Array.isArray(obj))
            for (const [k, v] of Object.entries(obj))
                if (valid(v)) map.set(k, unpack(v));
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

// durations.json is written sorted and compact: binary search its text without parsing every entry
function findEarly(s, k) {
    const needle = JSON.stringify(k) + ':';
    let lo = 0,
        hi = s.length;
    while (hi - lo > 4096) {
        const mid = (lo + hi) >>> 1;
        const b = s.indexOf('],"', Math.max(lo, mid - 2));
        if (b < 0 || b + 2 >= hi) {
            hi = mid;
            continue;
        }
        const p = b + 2;
        let i = p + 1;
        while (i < s.length && s.charCodeAt(i) !== 34) i += s.charCodeAt(i) === 92 ? 2 : 1;
        const end = s.indexOf(']', i + 2);
        if (end < 0) throw new Error('unexpected durations format');
        const found = JSON.parse(s.slice(p, i + 1));
        if (found === k) {
            lo = p;
            hi = end + 1;
            break;
        }
        if (found < k) lo = end + 1;
        else hi = p;
    }
    const p = s.indexOf(needle, lo);
    if (p >= 0 && p < hi) {
        const v = JSON.parse(s.slice(p + needle.length, s.indexOf(']', p + needle.length) + 1));
        return valid(v) ? unpack(v) : undefined;
    }
    return undefined;
}

function earlyGet(k) {
    if (early.has(k)) return early.get(k);
    if (earlySpent > 100) return load().get(k); // too many lookups: the full load is cheaper
    const t0 = performance.now();
    try {
        if (earlyText === null) {
            try {
                earlyText = fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '');
            } catch (e) {
                if (e.code !== 'ENOENT') throw e;
                earlyText = '{}';
            }
            if (earlyText !== '{}' && !earlyText.startsWith('{"')) throw new Error('unexpected durations format');
        }
        const t1 = performance.now();
        const v = findEarly(earlyText, k);
        earlySpent += performance.now() - t1;
        early.set(k, v);
        return v;
    } catch (e) {
        return load().get(k);
    }
}

// the entry, or undefined when missing or stale
function entry(mediaPath, mtime, size) {
    const k = keyOf(mediaPath);
    const e = k ? (early && !map ? earlyGet(k) : load().get(k)) : undefined;
    if (!e) return undefined;
    const mt = Math.round(Number(mtime) || 0),
        sz = Number(size) || 0;
    if ((e[1] && mt && e[1] !== mt) || (e[2] && sz && e[2] !== sz)) return undefined;
    if (early && !map) return e; // backfill later on a normal read; never save a partial map
    if ((!e[1] || !e[2]) && (mt || sz)) {
        // stored without mtime/size: remember them now
        if (!e[1] && mt) e[1] = mt;
        if (!e[2] && sz) e[2] = sz;
        schedule();
    }
    return e;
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

function flag(mediaPath) {
    const e = entry(mediaPath);
    return e && e[3] ? e[3] : 0;
}

function audioOnly(mediaPath) {
    if (map && !anyAudioOnly) return false;
    return flag(mediaPath) === 1;
}

function set(mediaPath, dur, mtime, size, mark) {
    const k = keyOf(mediaPath);
    if (!k) return;
    let mt = Math.round(Number(mtime) || 0),
        sz = Number(size) || 0;
    if (!mt && !sz) [mt, sz] = statOf(mediaPath);
    const a = [Number(dur) || 0, mt, sz];
    if (mark) a.push(mark);
    if (mark === 1) anyAudioOnly = true;
    load().set(k, a);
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

function deferLoad() {
    if (!map) {
        early = new Map();
        earlySpent = 0;
    }
}

// every entry (key -> [dur, mtimeMs, size, flag?]), fully loaded: the duplicate finder
const all = () => load();

module.exports = { FILE, all, flag, audioOnly, deferLoad, loadNow: () => { load(); }, get, has, set, remove, rename, copy, orphans, prune, flushSync, _keyOf: keyOf };
