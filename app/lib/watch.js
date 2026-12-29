// Node watches the media folders.
//   Downloads: a new mp3 not in History -> append the path to fav\History.m3u + Index(path, 1)
//                             a finished .webm (folder quiet 20 s) with AutoIndex on -> Index + Transcode myMp4
//   Downloads + ini MediaFolders: any new/changed video or audio file -> Index(src) (durations, poster, thumb sheet)
//     the same way Thumb/Index already do in Node (lib/media.js). Files that were there before the watcher
//     started are left alone (no surprise re-index of a whole library).
// fs.watch per folder (top level), debounced; a slow poll (mtime/size listing) covers drives where fs.watch is silent.
// Index folders are watched with their subfolders (fs.watch recursive, one debounce per file). Only files
// created / copied / moved in after the watcher started count as new (newest of mtime, ctime, birthtime), so no
// listing of the whole library is kept. cache, temp, recycle-bin and dot folders (and the Inca cache) are ignored.
// The fallback poll stats folders only and lists just the ones whose mtime changed (every 30 s if fs.watch failed,
// else every 5 min).
const fs = require('fs');
const path = require('path');
const { INCA, P, toLocal, asWin, DATA, APP, splitWinPath } = require('./paths');
const { includesCI } = require('./text');
const { readText } = require('./textfile');
const { mediaType } = require('./mediainfo');
const PL = require('./playlist');
const R = require('./render');
const media = require('./media');
const popup = require('./popup');
const fswatch = require('./fswatch');

const QUIET = Number(process.env.INCA_WATCH_QUIET_MS) || 3000; // folder quiet for 3 s
const SETTLE = Number(process.env.INCA_WATCH_SETTLE_MS) || 20000; // quiet for 20 s = finished downloading
const POLL = Number(process.env.INCA_WATCH_POLL_MS) || 30000;
const CHECK = Number(process.env.INCA_WATCH_SWITCH_MS) || 5000; // how often the Watch line is re-read
const POLL_OK = Number(process.env.INCA_WATCH_POLL_OK_MS) || 300000; // recursive poll when fs.watch works
const MAXDIRS = Number(process.env.INCA_WATCH_MAX_DIRS) || 50000; // folder walk limit per index folder
const IGNORE = new Set(['cache', 'temp', '$recycle.bin', 'system volume information', 'node_modules', 'lost+found']);
let running = false,
    switchTimer = null,
    pollTimer = null;
const watchers = new Map(); // dir -> { w, timer, sig, downloads }
const baseline = new Map(); // file -> "mtime/size" seen when the watcher started (left alone)
const done = new Map(); // file -> "mtime/size" already handled
let chain = Promise.resolve();
const serial = fn => (chain = chain.then(fn, fn).catch(e => {}));
const yieldTick = () => new Promise(resolve => setImmediate(resolve));

function folders() {
    const dl = P.downloads();
    const list = [{ dir: dl, downloads: true }];
    for (const f of String(R.loadSettings().mediaFolders || '').split('|')) {
        if (!f) continue;
        const d = toLocal(f).replace(/[\\/]+$/, '');
        if (path.resolve(d) !== path.resolve(dl)) list.push({ dir: d, downloads: false });
    }
    return list.filter(x => {
        try {
            return fs.statSync(x.dir).isDirectory();
        } catch (e) {
            return false;
        }
    });
}
function listing(dir) {
    const out = [];
    let names = [];
    try {
        names = fs.readdirSync(dir);
    } catch (e) {
        return out;
    }
    for (const n of names) {
        const full = path.join(dir, n);
        let st;
        try {
            st = fs.statSync(full);
        } catch (e) {
            continue;
        }
        if (st.isFile()) out.push({ full, name: n, mtime: st.mtimeMs, key: st.mtimeMs + '/' + st.size });
    }
    return out;
}

// date-only repair: not a changed media file, so do not index it again
const repairedDates = new Map(); // file -> mtime/size/ctime after the repair
function dateRepaired(full, st) {
    full = path.resolve(full);
    const key = st.mtimeMs + '/' + st.size;
    done.set(full, key);
    repairedDates.set(full, key + '/' + st.ctimeMs);
}
function dateOnly(full) {
    const k = path.resolve(full),
        sig = repairedDates.get(k);
    if (!sig) return false;
    try {
        const st = fs.statSync(k);
        if (sig === st.mtimeMs + '/' + st.size + '/' + st.ctimeMs) return true;
    } catch (e) {}
    repairedDates.delete(k);
    return false;
}

const signature = dir =>
    listing(dir)
        .map(f => f.name + ':' + f.key)
        .sort()
        .join('|');

function schedule(entry, ms) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => serial(() => scan(entry)), ms ?? QUIET);
    entry.timer.unref && entry.timer.unref();
}

async function scan(entry) {
    if (!running) return;
    let again = false;
    const settings = R.loadSettings();
    const autoIndex = Number(R.setting(settings.config, 'AutoIndex')) || 0;
    const files = listing(entry.dir);
    if (entry.downloads) {
        // a file that left Downloads (deleted, moved) is forgotten, so restoring it from the recycle bin counts as new
        const here = new Set(files.map(f => f.full));
        const dir = path.dirname(path.join(entry.dir, 'x'));
        for (const m of [done, baseline])
            for (const k of [...m.keys()]) if (path.dirname(k) === dir && !here.has(k)) m.delete(k);
    }
    let n = 0;
    for (const f of files) {
        if ((++n & 31) === 0) await yieldTick(); // many files that need no work must not hold the loop
        const src = asWin(f.full); // backslash path (Index, History); no change on Windows
        if (baseline.get(f.full) === f.key || done.get(f.full) === f.key) continue;
        const ext = path.extname(f.name).slice(1).toLowerCase();
        const type = mediaType(ext);
        const age = Date.now() - f.mtime;
        if (entry.downloads && ext === 'mp3') {
            // SlowTimer: voice mp3 -> History + duration
            const history = readText(P.history);
            if (!includesCI(history, f.name)) {
                PL.append(P.history, { path: src });
                await media.index(src, 1);
            }
            done.set(f.full, f.key);
            continue;
        }
        if (age < SETTLE) {
            again = true;
            continue;
        } // still downloading / copying
        if (ext === 'gif') {
            await require('./gif2mp4').convert(f.full); // gif -> mp4 beside it, gif to the Recycle Bin
            done.set(f.full, f.key);
            continue;
        }
        if (entry.downloads && ext === 'webm') {
            if (autoIndex) {
                await media.index(src, 1);
                const msgWebm = 'converting webm to mp4 - ' + splitWinPath(src).nameNoExt;
                popup.set(msgWebm, { sticky: true });
                const out = await media.transcode('myMp4', src, 0, 0);
                popup.clearIf(msgWebm);
                if (out) popup.set('converted to mp4 - ' + splitWinPath(src).nameNoExt, { ms: 2500 }); // labelled so the popup clips the name
            }
            done.set(f.full, f.key);
            continue;
        }
        if (type === 'video' || type === 'audio') {
            await media.index(src, 0);
        }
        done.set(f.full, f.key);
    }
    entry.sig = signature(entry.dir);
    if (again) schedule(entry, SETTLE);
}

function ignored(root, full) {
    for (const own of [DATA, APP, path.join(INCA, 'cache'), path.join(INCA, 'gifs')])
        if (full === own || full.startsWith(own + path.sep)) return true; // Inca's own data / program folders
    const rel = path.relative(root, full);
    if (!rel || rel.startsWith('..')) return false;
    return rel
        .split(/[\\/]/)
        .slice(0, -1)
        .some(s => s.startsWith('.') || IGNORE.has(s.toLowerCase()));
}
const newest = st => Math.max(st.mtimeMs, st.ctimeMs, st.birthtimeMs || 0);

async function walk(entry, fn) {
    // every folder under entry.dir (not ignored), fn(dir, mtime)
    const stack = [entry.dir];
    let n = 0;
    while (stack.length) {
        const d = stack.pop();
        let st;
        try {
            st = fs.statSync(d);
        } catch (e) {
            continue;
        }
        if (++n > MAXDIRS) {
            if (!entry.capped) {
                entry.capped = true;
            }
            break;
        }
        fn(d, st.mtimeMs);
        let names = [];
        try {
            names = fs.readdirSync(d, { withFileTypes: true });
        } catch (e) {
            continue;
        }
        for (const x of names) {
            if (!x.isDirectory()) continue;
            const sub = path.join(d, x.name);
            if (x.name.startsWith('.') || IGNORE.has(x.name.toLowerCase()) || ignored(entry.dir, path.join(sub, 'x')))
                continue;
            stack.push(sub);
        }
        if ((n & 7) === 7) await yieldTick(); // never block listen / the first render
    }
}

function queueFile(entry, full, ms) {
    // one debounce per file
    if (!running || ignored(entry.dir, full)) return;
    if (repairedDates.size && dateOnly(full)) {
        clearTimeout(entry.pending.get(full));
        entry.pending.delete(full);
        return;
    }
    clearTimeout(entry.pending.get(full));
    const t = setTimeout(() => {
        entry.pending.delete(full);
        serial(() => checkPath(entry, full));
    }, ms ?? QUIET);
    t.unref && t.unref();
    entry.pending.set(full, t);
}

async function checkPath(entry, full) {
    if (!running) return;
    let st;
    try {
        st = fs.statSync(full);
    } catch (e) {
        return;
    }
    if (st.isDirectory()) {
        // a folder copied / moved in: its new files
        await walk({ dir: full, capped: true }, d => {
            for (const f of listing(d)) queueFile(entry, f.full, 0);
        });
        return;
    }
    if (!st.isFile() || newest(st) < entry.since) return;
    const key = st.mtimeMs + '/' + st.size;
    if (done.get(full) === key) return;
    const ext = path.extname(full).slice(1).toLowerCase();
    const type = mediaType(ext);
    if (type !== 'video' && type !== 'audio' && ext !== 'gif') {
        done.set(full, key);
        return;
    }
    if (Date.now() - newest(st) < SETTLE) {
        queueFile(entry, full, SETTLE);
        return;
    } // still copying
    if (ext === 'gif') {
        await require('./gif2mp4').convert(full); // gif -> mp4 beside it, gif to the Recycle Bin
        done.set(full, key);
        return;
    }
    await media.index(asWin(full), 0);
    done.set(full, key);
}

async function pollTree(entry) {
    // folders whose mtime changed -> their files
    await walk(entry, (d, m) => {
        const was = entry.dirs.get(d);
        entry.dirs.set(d, m);
        if (was !== m && (was !== undefined || entry.walked)) for (const f of listing(d)) queueFile(entry, f.full, 0);
    });
    entry.walked = true;
}

async function start() {
    if (running) return;
    running = true;
    const list = folders();
    await yieldTick();
    for (const x of list) {
        if (!running) return;
        const entry = {
            dir: x.dir,
            downloads: x.downloads,
            timer: null,
            sig: '',
            w: null,
            recursive: !x.downloads,
            since: Date.now() - 1000,
            dirs: new Map(),
            pending: new Map(),
            walked: false,
            capped: false,
            watchOk: false
        };
        if (entry.recursive) {
            await pollTree(entry); // remember folder mtimes (no file listing)
            const sub = fswatch.subscribe(
                x.dir,
                { recursive: true },
                (ev, name) => {
                    if (name) queueFile(entry, path.join(x.dir, String(name)));
                    else serial(() => pollTree(entry));
                },
                () => {
                    entry.watchOk = false;
                }
            );
            if (sub.ok) {
                entry.w = sub;
                entry.watchOk = true;
            }
            watchers.set(x.dir, entry);
            await yieldTick();
            continue;
        }
        for (const f of listing(x.dir)) baseline.set(f.full, f.key);
        entry.sig = signature(x.dir);
        const sub = fswatch.subscribe(x.dir, { recursive: false }, (ev, name) => {
            if (name && dateOnly(path.join(x.dir, String(name)))) return;
            schedule(entry);
        });
        if (sub.ok) entry.w = sub;
        watchers.set(x.dir, entry);
        await yieldTick();
    }
    let last = Date.now();
    pollTimer = setInterval(() => {
        for (const e of watchers.values()) {
            if (!e.recursive) {
                if (signature(e.dir) !== e.sig) schedule(e, 0);
                continue;
            }
            if (e.watchOk && Date.now() - (e.polled || last) < POLL_OK) continue;
            e.polled = Date.now();
            serial(() => pollTree(e));
        }
    }, POLL);
    pollTimer.unref();
}
function stop() {
    if (!running) return;
    running = false;
    clearInterval(pollTimer);
    for (const e of watchers.values()) {
        clearTimeout(e.timer);
        if (e.pending) for (const t of e.pending.values()) clearTimeout(t);
        try {
            e.w && e.w.close();
        } catch (er) {}
    }
    watchers.clear();
    baseline.clear();
}
function init() {
    // Always on (inca.exe no longer watches Downloads)
    start().catch(e => {}); // async tree walk; must not block listen
}

module.exports = { init, start, stop, ignored, IGNORE, dateRepaired, _running: () => running };
