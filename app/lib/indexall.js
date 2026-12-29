// Auto index full scan: walk every ini MediaFolders folder, count the media, then index() each file (two at a time).
// index() skips what already exists, so a later run carries on where this one stopped. Runs on the server, so
// it goes on when the setup page is left or the browser is closed. State is in memory: status() feeds the page.
// Started ~20 s after Inca boots when AutoIndex is on, and when that toggle is switched on and saved.
const fs = require('fs');
const path = require('path');
const { toLocal, asWin, INCA, DATA, splitWinPath } = require('./paths');
const { mediaType } = require('./mediainfo');
const durations = require('./durations');
const R = require('./render');
const media = require('./media');
const popup = require('./popup');
const { ignored, IGNORE } = require('./watch');

const S = { running: false, stop: false, ran: false, total: 0, done: 0, made: 0, failed: 0, current: '' };
const tick = () => new Promise(r => setImmediate(r)); // a real turn of the event loop (await alone only runs microtasks)
const status = () => ({ ...S, stopping: S.running && S.stop });

async function list() {
    // every video and audio file under the media folders (cache, temp, recycle-bin and dot folders skipped)
    const out = [];
    for (const f of String(R.loadSettings().mediaFolders || '').split('|')) {
        const root = toLocal(f).replace(/[\\/]+$/, '');
        const stack = f ? [root] : [];
        while (stack.length && !S.stop) {
            const d = stack.pop();
            let names = [];
            try {
                names = fs.readdirSync(d, { withFileTypes: true });
            } catch (e) {}
            for (const x of names) {
                const full = path.join(d, x.name);
                if (x.isDirectory()) {
                    if (
                        !x.name.startsWith('.') &&
                        !IGNORE.has(x.name.toLowerCase()) &&
                        !ignored(root, path.join(full, 'x'))
                    )
                        stack.push(full);
                } else if (/^(video|audio)$/.test(mediaType(splitWinPath(x.name).ext))) out.push(full);
            }
            await new Promise(r => setImmediate(r)); // never block the server
        }
    }
    return out;
}

// the posters and thumbs folders read once per scan: lower-case file names (Windows names ignore case)
function dirSet(sub) {
    try {
        return new Set(fs.readdirSync(path.join(DATA, sub)).map(n => n.toLowerCase()));
    } catch (e) {
        return new Set();
    }
}
const FAILED_FILE = path.join(INCA, 'index-failed.txt');
let failedSet = null;

function loadFailed() {
    const set = new Set();
    try {
        for (const raw of fs.readFileSync(FAILED_FILE, 'utf8').split(/\r?\n/)) {
            const line = raw.trim();
            if (!line || line.startsWith('#')) continue;
            const src = line.split('\t')[0].trim();
            if (src) set.add(src.toLowerCase());
        }
    } catch (e) {}
    return set;
}

function recordFailed(src, kinds) {
    const key = src.toLowerCase();
    if (!failedSet) failedSet = loadFailed();
    if (failedSet.has(key)) return;
    failedSet.add(key);
    try {
        const line = src + (kinds && kinds.length ? '\tmissing: ' + kinds.join(', ') : '') + '\r\n';
        fs.appendFileSync(FAILED_FILE, line, 'utf8');
    } catch (e) {}
}

let have = null; // { posters, thumbs } while a scan runs; null = ask the disk (one())

function wantOf(full) {
    const src = asWin(full),
        sp = splitWinPath(src),
        audio = mediaType(sp.ext) === 'audio' || durations.audioOnly(src);
    const want = []; // poster and thumbsheet files (audio has none)
    if (!audio)
        want.push(
            ['poster', path.join(DATA, 'posters', sp.nameNoExt + '.jpg')],
            ['thumbsheet', path.join(DATA, 'thumbs', sp.nameNoExt + '.jpg')]
        );
    const exists = w =>
        have ? have[path.basename(path.dirname(w))].has(path.basename(w).toLowerCase()) : fs.existsSync(w);
    const hasDur = durations.has(src); // data\durations.json, keyed by the full path
    const todo = want.filter(w => !exists(w[1]));
    const retry = !audio && hasDur && !(durations.get(src) > 0) && !durations.flag(src);
    if (!hasDur || retry) todo.unshift(['duration']);
    // a duration of 0 = broken or empty, which index() remembers and skips: done, not failed
    const zero = !audio && !retry && todo.length > 0 && hasDur && !(durations.get(src) > 0);
    return { src, want, todo, zero, hasDur, name: sp.nameNoExt };
}

async function one(full) {
    const { src, todo, hasDur, name } = wantOf(full);
    if (todo.length) S.current = 'making ' + todo[0][0] + ' for ' + name;
    try {
        await media.index(src, 0, 1);
    } catch (e) {}
    const want = durations.audioOnly(src) ? [] : wantOf(full).want;
    const missing = !durations.has(src) || want.some(w => !fs.existsSync(w[1]));
    const zero = durations.has(src) && !(durations.get(src) > 0); // broken: done, not made
    if (!zero) {
        // a broken file (duration 0) is done: not made, not failed
        if (todo.length && missing) {
            S.failed++;
            const kinds = (durations.has(src) ? [] : ['duration']).concat(
                want.filter(w => !fs.existsSync(w[1])).map(w => w[0])
            );
            recordFailed(src, kinds);
        } else if (todo.some(w => (w[0] === 'duration' ? (!hasDur || durations.audioOnly(src)) && durations.has(src) : fs.existsSync(w[1]))))
            S.made++;
    }
    S.done++;
}

async function start() {
    if (S.running) return; // a second start while a scan is running is ignored
    Object.assign(S, {
        running: true,
        stop: false,
        ran: true,
        total: 0,
        done: 0,
        made: 0,
        failed: 0,
        current: 'counting files'
    });
    try {
        const t0 = Date.now();
        const files = await list();
        have = { posters: dirSet('posters'), thumbs: dirSet('thumbs') };
        failedSet = loadFailed();
        const need = [];
        for (let k = 0; k < files.length; k++) {
            if (failedSet.has(asWin(files[k]).toLowerCase())) continue;
            const w = wantOf(files[k]);
            if (w.todo.length && !w.zero) need.push(files[k]);
            if ((k & 255) === 255) await tick(); // already-indexed files finish without waiting, so yield or the server stalls
        }
        S.total = need.length; // the setup page shows done of total: the files this run works on
        if (need.length) popup.set('indexing media - ' + need.length + ' to do', { ms: 3000 });
        let i = 0;
        const worker = async () => {
            while (!S.stop && i < need.length) {
                await one(need[i++]);
                await tick(); // a file that fails at once never waits for ffmpeg: let requests in
            }
        };
        await Promise.all([worker(), worker()]);
        if (need.length)
            popup.set('indexing media - indexed ' + S.made + (S.failed ? ', ' + S.failed + ' failed' : ''), {
                ms: 3000
            });
    } catch (e) {}
    have = null;
    failedSet = null;
    Object.assign(S, { running: false, current: '' });
}

let scheduled = false;
function schedule() {
    // one delayed boot start per process, and only if no scan has run yet (Save off->on can start earlier)
    if (scheduled) return;
    scheduled = true;
    const ms = Number(process.env.INCA_INDEXALL_DELAY_MS);
    const t = setTimeout(
        () => {
            if (!S.ran && (Number(R.setting(R.loadSettings().config, 'AutoIndex')) || 0)) start();
        },
        Number.isFinite(ms) && ms >= 0 ? ms : 20000
    );
    t.unref && t.unref();
}

module.exports = { start, stop: () => (S.stop = true), status, schedule };
