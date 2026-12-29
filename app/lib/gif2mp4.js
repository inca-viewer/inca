// GIF -> mp4: a .gif becomes an .mp4 beside it (same base name), then the gif goes to the Recycle Bin.
// mp4 has no transparency (transparent pixels keep the colour the gif stored for them, often white) and odd sizes
// are rounded down to even. Frame timing is kept. Auto-convert also converts static (one frame) gifs.
// Auto-convert: if <name>.mp4 already exists, <name> (gif).mp4, <name> (gif 2).mp4 ... is used instead; nothing is overwritten.
// Setup button: redoes the previous conversion (the highest-numbered (gif N) variant, else <name>.mp4); the old mp4 goes to the Recycle Bin.
// Setup button also recycles gifs under 1 s or with 3 or fewer frames, together with their previous conversion.
// The output goes to a hidden .part file that is renamed only when ffmpeg succeeded, so a failure or stop leaves the gif.
// Favourites / music playlists that list the gif are pointed at the new mp4, then the mp4 is indexed (duration, poster, thumbsheet).
// Temporary: the Setup button (Maintenance) converts every gif under the media folders, 4 at a time, and can be stopped.
// The Setup page polls status() every second; 2 min without a poll stops the run. New gifs are converted by watch.js.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { P, toLocal, asWin } = require('./paths');
const ffmpeg = require('./ffmpeg');
const { recycle } = require('./recycle');
const PL = require('./playlist');
const { INCA } = require('./paths');

const CONCURRENCY = 4;
const IDLE_MS = 120000;
const SETTLE_MS = 20000; // a gif changed in the last 20 s may still be copied: left for the watcher

const busy = new Set(); // gifs being converted (button and watcher share this)
const exists = p => {
    try {
        return fs.statSync(p);
    } catch (e) {
        return null;
    }
};
const drop = p => {
    try {
        fs.unlinkSync(p);
    } catch (e) {}
};
const isGif = p => /\.gif$/i.test(p);

// <name>.mp4, else <name> (gif).mp4, <name> (gif 2).mp4 ...
function freeName(gif) {
    const base = gif.replace(/\.gif$/i, '');
    let out = base + '.mp4';
    for (let n = 1; exists(out); n++) out = base + ' (gif' + (n > 1 ? ' ' + n : '') + ').mp4';
    return out;
}

const variantDirs = new Map(); // folder -> clash conversions, read once per Setup run

// Setup button only: the highest (gif N) variant is the latest clash conversion; the unrelated <name>.mp4 beside it is kept
function redoName(gif) {
    const base = gif.replace(/\.gif$/i, '');
    let found = base + '.mp4',
        top = 0;
    const map = variantDirs.get(path.dirname(base));
    for (const v of (map && map.get(base.toLowerCase())) || [])
        if (v.n > top && exists(v.file)) {
            found = v.file;
            top = v.n;
        }
    for (let n = 1; ; n++) {
        const p = base + ' (gif' + (n > 1 ? ' ' + n : '') + ').mp4';
        if (!exists(p)) break;
        if (n > top) {
            found = p;
            top = n;
        }
    }
    return found;
}

// uncertain probe results are converted as usual, never recycled
async function isShort(gif) {
    try {
        const r = await ffmpeg.probe([
            '-v',
            'error',
            '-count_frames',
            '-select_streams',
            'v:0',
            '-show_entries',
            'stream=nb_read_frames,duration:format=duration',
            '-of',
            'json',
            gif
        ]);
        if (r.code || String(r.err || '').trim()) return false;
        const j = JSON.parse(r.stdout || '{}');
        const v = (j.streams || [])[0];
        if (!v) return false;
        const frames = Number(v.nb_read_frames);
        let dur = Number(v.duration);
        if (!(dur > 0)) dur = Number(j.format && j.format.duration);
        if (!Number.isInteger(frames) || frames < 1 || !Number.isFinite(dur) || !(dur > 0)) return false;
        return dur < 1 || frames <= 3;
    } catch (e) {
        return false;
    }
}

async function recycleGone(file) {
    try {
        await recycle(file);
    } catch (e) {}
    return !exists(file); // Windows recycle can return without removing a locked file
}

// short gif: recycle its previous mp4 first (keep the gif if that fails), then the gif
async function removeShort(gif) {
    const out = redoName(gif),
        old = exists(out);
    if (old) {
        if (!old.isFile() || !(await recycleGone(out))) return 'failed';
        try {
            require('./catalog').notifyRemove(out);
            require('./durations').remove(out);
        } catch (e) {}
    }
    if (!(await recycleGone(gif))) return 'failed';
    return 'deleted';
}

function encode(gif, tmp, kids) {
    return new Promise(resolve => {
        let child;
        try {
            child = spawn(
                ffmpeg.bin(),
                [
                    '-nostdin',
                    '-v',
                    'error',
                    '-i',
                    gif,
                    '-movflags',
                    '+faststart+separate_moof',
                    '-pix_fmt',
                    'yuv420p',
                    '-vf',
                    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                    '-c:v',
                    'libx264',
                    '-crf',
                    '18',
                    // time decides the keyframes: a large GOP keeps frame-count keyframes from landing in between
                    '-force_key_frames',
                    'expr:gte(t,n_forced*1)',
                    '-sc_threshold',
                    '0',
                    '-g',
                    '1000000',
                    '-keyint_min',
                    '1',
                    '-metadata:s:v:0',
                    'handler_name=Inca',
                    '-an',
                    '-f',
                    'mp4',
                    '-y',
                    tmp
                ],
                { windowsHide: true, stdio: 'ignore' }
            );
        } catch (e) {
            return resolve(-1);
        }
        if (kids) kids.add(child);
        child.on('error', () => {
            if (kids) kids.delete(child);
            resolve(-1);
        });
        child.on('close', code => {
            if (kids) kids.delete(child);
            resolve(code);
        });
    });
}

// fav\ and music\ playlists: entries of the gif now point at the mp4
function relist(gifWin, mp4Win) {
    const low = s => String(s).toLowerCase();
    for (const dir of [path.join(INCA, 'fav'), path.join(INCA, 'music')]) {
        const stack = [dir];
        while (stack.length) {
            const d = stack.pop();
            let names = [];
            try {
                names = fs.readdirSync(d, { withFileTypes: true });
            } catch (e) {
                continue;
            }
            for (const x of names) {
                const f = path.join(d, x.name);
                if (x.isDirectory()) stack.push(f);
                else if (/\.m3u$/i.test(x.name)) {
                    try {
                        const list = PL.read(f);
                        let changed = false;
                        for (const e of list)
                            if (low(asWin(e.path)) === low(gifWin)) {
                                e.path = mp4Win;
                                changed = true;
                            }
                        if (changed) PL.write(f, list);
                    } catch (e) {}
                }
            }
        }
    }
}

// one gif -> 'done' | 'deleted' | 'failed' | 'skipped' | 'stopped'
// redo: Setup button only
async function convert(gif, kids, stopped, redo = false) {
    gif = path.resolve(gif);
    if (!isGif(gif) || busy.has(gif)) return 'skipped';
    const st = exists(gif);
    if (!st || !st.isFile() || !st.size) return 'skipped';
    busy.add(gif);
    const tmp = path.join(path.dirname(gif), '.' + path.basename(gif) + '.gif2mp4.part');
    try {
        if (redo && (await isShort(gif))) {
            if (stopped && stopped()) return 'stopped';
            return await removeShort(gif);
        }
        if (stopped && stopped()) return 'stopped';
        const code = await encode(gif, tmp, kids);
        const made = exists(tmp);
        if (stopped && stopped()) {
            drop(tmp);
            return 'stopped';
        }
        if (code !== 0 || !made || !made.size) {
            drop(tmp);
            return 'failed';
        }
        let out = redo ? redoName(gif) : freeName(gif);
        const old = redo && exists(out);
        const backup = tmp + '.old'; // restores the old mp4 if the new one cannot be renamed into place
        let saved = false;
        try {
            if (old) {
                if (!old.isFile()) throw new Error('target is not a file');
                drop(backup);
                try {
                    fs.linkSync(out, backup);
                } catch (e) {
                    fs.copyFileSync(out, backup);
                    fs.utimesSync(backup, old.atime, old.mtime);
                }
                saved = true;
                if (!(await recycleGone(out))) throw new Error('recycle failed');
            }
            fs.renameSync(tmp, out);
        } catch (e) {
            if (saved && !exists(out)) {
                try {
                    fs.renameSync(backup, out);
                    saved = false;
                } catch (e2) {}
            }
            drop(tmp);
            return 'failed';
        } finally {
            if (saved && exists(out)) drop(backup);
        }
        const gifWin = asWin(gif),
            mp4Win = asWin(out);
        relist(gifWin, mp4Win);
        try {
            await recycle(gif);
        } catch (e) {}
        try {
            await require('./media').index(mp4Win, 1, 1, undefined, 1); // force: small mp4s (under 100 KB) are indexed too
        } catch (e) {}
        return 'done';
    } finally {
        busy.delete(gif);
    }
}

// ---------- temporary Setup button ----------
const S = { running: false, ran: false, stopped: false, done: 0, deleted: 0, skipped: 0, failed: 0, total: 0 };
const kids = new Set();
let queue = [],
    next = 0,
    active = 0,
    run = 0,
    lastSeen = 0,
    watch = null;

async function gifs() {
    const { ignored, IGNORE } = require('./watch');
    const roots = [];
    for (const f of String(require('./render').loadSettings().mediaFolders || '').split('|'))
        if (f.trim()) roots.push(toLocal(f.trim()).replace(/[\\/]+$/, ''));
    roots.push(P.downloads());
    const out = [],
        seen = new Set();
    variantDirs.clear();
    for (const root of roots) {
        const stack = [root];
        while (stack.length) {
            const d = stack.pop();
            let names = [];
            try {
                names = fs.readdirSync(d, { withFileTypes: true });
            } catch (e) {
                continue;
            }
            for (const x of names) {
                const full = path.join(d, x.name);
                if (x.isDirectory()) {
                    if (!x.name.startsWith('.') && !IGNORE.has(x.name.toLowerCase()) && !ignored(root, path.join(full, 'x')))
                        stack.push(full);
                } else if (isGif(x.name) && !seen.has(full)) {
                    seen.add(full);
                    out.push(full);
                } else {
                    const m = /^(.*) \(gif(?: ([2-9]|[1-9]\d+))?\)\.mp4$/i.exec(x.name);
                    if (m && x.isFile()) {
                        if (!variantDirs.has(d)) variantDirs.set(d, new Map());
                        const map = variantDirs.get(d);
                        const k = full.slice(0, full.length - x.name.length + m[1].length).toLowerCase();
                        if (!map.has(k)) map.set(k, []);
                        map.get(k).push({ n: m[2] ? Number(m[2]) : 1, file: full });
                    }
                }
            }
            await new Promise(r => setImmediate(r));
        }
    }
    return out;
}

async function worker(id) {
    while (S.running && id === run && next < queue.length) {
        const g = queue[next++];
        const st = exists(g);
        let r = 'skipped';
        if (st && Date.now() - st.mtimeMs >= SETTLE_MS)
            r = await convert(g, kids, () => id !== run || !S.running, true);
        if (id !== run) return;
        if (r === 'done') S.done++;
        else if (r === 'deleted') S.deleted++;
        else if (r === 'failed') S.failed++;
        else if (r === 'skipped') S.skipped++;
    }
    if (id !== run) return;
    if (--active === 0 && S.running) end(false);
}

function end(stopped) {
    S.running = false;
    S.stopped = stopped;
    if (watch) clearInterval(watch);
    watch = null;
    if (stopped) for (const c of kids) try { c.kill(); } catch (e) {}
}

async function start() {
    lastSeen = Date.now();
    if (S.running) return;
    run++;
    const id = run;
    queue = [];
    next = 0;
    Object.assign(S, {
        running: true,
        ran: true,
        stopped: false,
        done: 0,
        deleted: 0,
        skipped: 0,
        failed: 0,
        total: 0
    });
    watch = setInterval(() => {
        if (S.running && Date.now() - lastSeen > IDLE_MS) end(true); // Setup page gone
    }, 1000);
    if (watch.unref) watch.unref();
    const list = await gifs();
    if (id !== run || !S.running) return;
    queue = list;
    S.total = list.length;
    active = Math.min(CONCURRENCY, queue.length);
    if (!active) return end(false);
    for (let i = 0; i < active; i++) worker(id);
}

function stop() {
    if (S.running) {
        run++; // late results of this run are ignored
        end(true);
    }
}

function status() {
    lastSeen = Date.now();
    return { ...S };
}

module.exports = { convert, start, stop, status, _freeName: freeName };
