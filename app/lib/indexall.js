// Auto index full scan: walk every ini indexFolders folder, count the media, then index() each file (two at a time).
// index() skips what already exists, so a later run carries on where this one stopped. Runs on the server, so
// it goes on when the setup page is left or the browser is closed. State is in memory: status() feeds the page.
// Started ~20 s after Inca boots when AutoIndex is on, and when that toggle is switched on and saved.
const fs = require('fs');
const path = require('path');
const { toLocal, asWin, DATA, LOGS, splitWinPath } = require('./paths');
const { mediaType } = require('./mediainfo');
const { readText } = require('./textfile');
const R = require('./render');
const media = require('./media');
const popup = require('./popup');
const { ignored, IGNORE } = require('./watch');

const S = { running: false, stop: false, ran: false, total: 0, done: 0, made: 0, failed: 0, current: '' };
const tick = () => new Promise(r => setImmediate(r)); // a real turn of the event loop (await alone only runs microtasks)
function log(what, ms, detail) {
    try {
        const d = new Date();
        const stamp = d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0');
        fs.appendFileSync(
            path.join(LOGS, 'node-trace.log'),
            stamp + '\tindexall\t' + what + '\t' + ms + 'ms\t' + JSON.stringify(String(detail || '')) + '\r\n'
        );
    } catch (e) {}
}
const status = () => ({ ...S, stopping: S.running && S.stop });

async function list() {
    // every video and audio file under the index folders (cache, temp, recycle-bin and dot folders skipped)
    const out = [];
    for (const f of String(R.loadSettings().indexFolders || '').split('|')) {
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

function wantOf(full) {
    const src = asWin(full),
        sp = splitWinPath(src),
        audio = mediaType(sp.ext) === 'audio';
    const want = [['duration', path.join(DATA, 'durations', sp.nameNoExt + '.txt')]];
    if (!audio)
        want.push(
            ['poster', path.join(DATA, 'posters', sp.nameNoExt + '.jpg')],
            ['thumbsheet', path.join(DATA, 'thumbs', sp.nameNoExt + '.jpg')]
        );
    return { src, want, todo: want.filter(w => !fs.existsSync(w[1])), name: sp.nameNoExt };
}

async function one(full) {
    const { src, want, todo, name } = wantOf(full);
    if (todo.length) S.current = 'making ' + todo[0][0] + ' for ' + name;
    try {
        await media.index(src, 0, 1);
    } catch (e) {}
    const zero = fs.existsSync(want[0][1]) && !(Number(readText(want[0][1]).trim()) > 0);
    const missing = want.some(w => !fs.existsSync(w[1]));
    if (zero || (todo.length && missing)) S.failed++;
    else if (todo.some(w => fs.existsSync(w[1]))) S.made++;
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
        log('listed', Date.now() - t0, files.length + ' files');
        const need = [];
        for (let k = 0; k < files.length; k++) {
            if (wantOf(files[k]).todo.length) need.push(files[k]);
            if ((k & 255) === 255) await tick(); // already-indexed files finish without waiting, so yield or the server stalls
        }
        log('counted', Date.now() - t0, need.length + ' to do');
        S.total = files.length;
        if (need.length) popup.set('indexing media - ' + need.length + ' to do', { ms: 3000 });
        let i = 0;
        const worker = async () => {
            while (!S.stop && i < files.length) {
                await one(files[i++]);
                if ((i & 3) === 0) await tick(); // a fully indexed library never waits for ffmpeg: let requests in
            }
        };
        await Promise.all([worker(), worker()]);
        log('done', Date.now() - t0, S.done + ' of ' + S.total + ', ' + S.made + ' made, ' + S.failed + ' failed');
        if (need.length)
            popup.set('indexing media - indexed ' + S.made + (S.failed ? ', ' + S.failed + ' failed' : ''), {
                ms: 3000
            });
    } catch (e) {}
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
