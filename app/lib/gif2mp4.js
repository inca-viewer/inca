// GIF -> mp4: a .gif becomes an .mp4 beside it (same base name), then the gif goes to the Recycle Bin.
// mp4 has no transparency (transparent pixels keep the colour the gif stored for them, often white) and odd sizes
// are rounded down to even. Frame timing is kept. Static (one frame) gifs are converted too, so every gif plays as a video.
// If <name>.mp4 already exists, <name> (gif).mp4, <name> (gif 2).mp4 ... is used instead; nothing is overwritten.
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
                    '+faststart',
                    '-pix_fmt',
                    'yuv420p',
                    '-vf',
                    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                    '-c:v',
                    'libx264',
                    '-crf',
                    '18',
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

// one gif -> 'done' | 'failed' | 'skipped' | 'stopped'
async function convert(gif, kids, stopped) {
    gif = path.resolve(gif);
    if (!isGif(gif) || busy.has(gif)) return 'skipped';
    const st = exists(gif);
    if (!st || !st.isFile() || !st.size) return 'skipped';
    busy.add(gif);
    const tmp = path.join(path.dirname(gif), '.' + path.basename(gif) + '.gif2mp4.part');
    try {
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
        let out = freeName(gif);
        try {
            fs.renameSync(tmp, out);
        } catch (e) {
            drop(tmp);
            return 'failed';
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
const S = { running: false, ran: false, stopped: false, done: 0, skipped: 0, failed: 0, total: 0 };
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
        if (st && Date.now() - st.mtimeMs >= SETTLE_MS) r = await convert(g, kids, () => id !== run || !S.running);
        if (id !== run) return;
        if (r === 'done') S.done++;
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
    Object.assign(S, { running: true, ran: true, stopped: false, done: 0, skipped: 0, failed: 0, total: 0 });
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
