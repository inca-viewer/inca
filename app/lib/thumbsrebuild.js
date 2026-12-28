// Temporary: parallel thumbsheet rebuild, started from the Setup page (Maintenance). Remove this file, its routes
// and the Setup button/status line when the rebuild is no longer needed.
// Up to 8 ffmpeg workers remake data\thumbs\<name>.jpg for every video in data\durations.json, with the same
// timestamps and args as media.js index(). A thumbsheet younger than 7 days is skipped, so a stopped run resumes
// where it left off. Output goes to a temp file that is renamed only on success, so a stop never leaves a partial jpg.
// The Setup page polls status() every second; 6 s without a poll stops the run.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { DATA, toLocal, asWin, splitWinPath } = require('./paths');
const { mediaType } = require('./mediainfo');
const ffmpeg = require('./ffmpeg');
const durations = require('./durations');

const CONCURRENCY = 8;
const FRESH_MS = 7 * 86400 * 1000;
const IDLE_MS = 120000;
const WINDOW_MS = 20000;

const S = { running: false, ran: false, stopped: false, done: 0, skipped: 0, failed: 0, total: 0, current: '' };
const kids = new Set();
let queue = [],
    next = 0,
    active = 0,
    run = 0, // run id: late exits of a stopped run are ignored
    seq = 0,
    lastSeen = 0,
    startedAt = 0,
    marks = [], // times of finished rebuilds, for the rolling rate
    watch = null;

// videos with a known duration: [{ src, dur, filen }]
function videos() {
    let obj = {};
    try {
        obj = JSON.parse(fs.readFileSync(durations.FILE, 'utf8').replace(/^\uFEFF/, '')) || {};
    } catch (e) {}
    const out = [];
    for (const [k, v] of Object.entries(obj)) {
        const dur = Array.isArray(v) ? Number(v[0]) : 0;
        if (!(dur > 0)) continue;
        const src = asWin(k),
            sp = splitWinPath(src);
        if (mediaType(sp.ext) !== 'video') continue;
        out.push({ src: k, dur, filen: sp.nameNoExt });
    }
    return out;
}

// the thumbsheet args of media.js index(), writing to out
function thumbArgs(src, dur, out) {
    let t = dur > 61 ? 20 : 0;
    dur -= t;
    const rRate = 40 / dur;
    t += dur / 50;
    if (dur < 200) t = 0;
    if (dur < 300)
        return [
            '-ss',
            String(t),
            '-i',
            toLocal(src),
            '-an',
            '-filter_complex',
            'setpts=PTS-STARTPTS,fps=' + rRate + ':round=up,scale=480:480/dar,tile=6x6',
            '-frames:v',
            '1',
            '-update',
            '1',
            '-y',
            out
        ];
    const args = [];
    let fc = '',
        cat = '';
    for (let n = 0; n < 36; n++) {
        const ts = t + (n * dur) / 40;
        args.push('-ss', String(ts), '-t', '0.05', '-i', toLocal(src));
        fc += '[' + n + ':v]scale=480:480/dar,trim=end_frame=1,setpts=PTS-STARTPTS[v' + n + '];';
        cat += '[v' + n + ']';
    }
    args.push('-an', '-filter_complex', fc + cat + 'concat=n=36:v=1:a=0,tile=6x6', '-frames:v', '1', '-update', '1', '-y', out);
    return args;
}

const isFile = p => {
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

// one video: 'skipped' | 'done' | 'failed' | 'stopped'
function one(v, id) {
    return new Promise(resolve => {
        if (!isFile(toLocal(v.src))) return resolve('skipped'); // gone from disk
        const thumb = toLocal(path.join(DATA, 'thumbs', v.filen + '.jpg'));
        const old = isFile(thumb);
        if (old && old.mtimeMs >= Date.now() - FRESH_MS) return resolve('skipped'); // made in the last 7 days
        S.current = v.filen;
        const tmp = thumb + '.tmp.' + process.pid + '.' + ++seq + '.jpg';
        let child;
        try {
            fs.mkdirSync(path.dirname(thumb), { recursive: true });
            child = spawn(ffmpeg.bin(), thumbArgs(v.src, v.dur, tmp), { windowsHide: true, stdio: 'ignore' });
        } catch (e) {
            drop(tmp);
            return resolve('failed');
        }
        kids.add(child);
        let ended = false;
        const finish = code => {
            if (ended) return;
            ended = true;
            kids.delete(child);
            const made = isFile(tmp);
            if (id === run && S.running && code === 0 && made && made.size > 0) {
                try {
                    fs.renameSync(tmp, thumb);
                    return resolve('done');
                } catch (e) {}
            }
            drop(tmp);
            resolve(id === run && S.running ? 'failed' : 'stopped');
        };
        child.on('error', () => finish(-1));
        child.on('close', finish);
    });
}

async function worker(id) {
    while (S.running && id === run && next < queue.length) {
        const v = queue[next++];
        const r = await one(v, id);
        if (id !== run) return;
        if (r === 'done') {
            S.done++;
            marks.push(Date.now());
        } else if (r === 'skipped') S.skipped++;
        else if (r === 'failed') S.failed++;
    }
    if (id !== run) return;
    if (--active === 0 && S.running) end(false);
}

function end(stopped) {
    S.running = false;
    S.stopped = stopped;
    S.current = '';
    if (watch) clearInterval(watch);
    watch = null;
    if (stopped) for (const c of kids) try { c.kill(); } catch (e) {}
}

function start() {
    lastSeen = Date.now();
    if (S.running) return;
    run++;
    queue = videos();
    next = 0;
    marks = [];
    startedAt = Date.now();
    Object.assign(S, { running: true, ran: true, stopped: false, done: 0, skipped: 0, failed: 0, total: queue.length, current: '' });
    watch = setInterval(() => {
        if (S.running && Date.now() - lastSeen > IDLE_MS) end(true); // Setup page gone
    }, 1000);
    if (watch.unref) watch.unref();
    active = Math.min(CONCURRENCY, queue.length);
    if (!active) return end(false);
    for (let i = 0; i < active; i++) worker(run);
}

function stop() {
    if (S.running) end(true);
}

function status() {
    lastSeen = Date.now();
    const now = Date.now();
    marks = marks.filter(t => now - t >= 0 && now - t <= WINDOW_MS);
    let rate = 0;
    const span = Math.min(WINDOW_MS, now - startedAt) / 1000;
    if (marks.length && span > 0.5) rate = marks.length / span;
    else if (S.done && now > startedAt) rate = S.done / ((now - startedAt) / 1000);
    const left = S.total - S.done - S.skipped - S.failed;
    return {
        running: S.running,
        ran: S.ran,
        stopped: S.stopped,
        done: S.done,
        skipped: S.skipped,
        failed: S.failed,
        total: S.total,
        workers: kids.size,
        rate: Math.round(rate * 100) / 100,
        etaSec: S.running && rate > 0 && left > 0 ? Math.round(left / rate) : null,
        current: S.current
    };
}

module.exports = { start, stop, status, _thumbArgs: thumbArgs };
