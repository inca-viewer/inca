// Phase 7: switch `Watch` - Node watches the media folders and replaces the Downloads part of SlowTimer (ahk.ahk).
// With the line on, inca.exe skips its own Downloads loop (it reads node-cmds.txt), so nothing runs twice.
//   Downloads (as SlowTimer): a new mp3 not in History -> append "path|0.0" to fav\History.m3u + Index(path, 1)
//                             a finished .webm (folder quiet 20 s) with AutoIndex on -> Index + Transcode myMp4
//   Downloads + ini indexFolders: any new/changed video or audio file -> Index(src) (durations, poster, thumb sheet)
//     the same way Thumb/Index already do in Node (lib/media.js). Files that were there before the watcher
//     started are left alone (no surprise re-index of a whole library).
// fs.watch per folder (top level), debounced; a slow poll (mtime/size listing) covers drives where fs.watch is silent.
const fs = require('fs');
const path = require('path');
const { INCA, P, toLocal, asWin } = require('./paths');
const A = require('./ahk');
const R = require('./render');
const media = require('./media');
const switches = require('./switches');

const QUIET = Number(process.env.INCA_WATCH_QUIET_MS) || 3000;		// AHK: A_Now - downloads > 3
const SETTLE = Number(process.env.INCA_WATCH_SETTLE_MS) || 20000;	// AHK: > 20 s = finished downloading
const POLL = Number(process.env.INCA_WATCH_POLL_MS) || 30000;
const CHECK = Number(process.env.INCA_WATCH_SWITCH_MS) || 5000;		// how often the Watch line is re-read
const TRACE = path.join(INCA, 'cache', 'apps', 'node-trace.log');
function log(what, extra) {
    try {
        const d = new Date();
        fs.appendFileSync(TRACE, d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0')
            + '\twatch\t' + what + '\t0ms\t' + JSON.stringify(String(extra || '')) + '\r\n');
    } catch (e) {}
}

let running = false, switchTimer = null, pollTimer = null;
const watchers = new Map();		// dir -> { w, timer, sig, downloads }
const baseline = new Map();		// file -> "mtime/size" seen when the watcher started (left alone)
const done = new Map();			// file -> "mtime/size" already handled
let chain = Promise.resolve();
const serial = fn => (chain = chain.then(fn, fn).catch(e => log('error', e && e.stack || e)));

function folders() {
    const dl = P.downloads();
    const list = [{ dir: dl, downloads: true }];
    for (const f of String(R.loadSettings().indexFolders || '').split('|')) {
        if (!f) continue;
        const d = toLocal(f).replace(/[\\/]+$/, '');
        if (path.resolve(d) !== path.resolve(dl)) list.push({ dir: d, downloads: false });
    }
    return list.filter(x => { try { return fs.statSync(x.dir).isDirectory(); } catch (e) { return false; } });
}
function listing(dir) {
    const out = [];
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return out; }
    for (const n of names) {
        const full = path.join(dir, n);
        let st; try { st = fs.statSync(full); } catch (e) { continue; }
        if (st.isFile()) out.push({ full, name: n, mtime: st.mtimeMs, key: st.mtimeMs + '/' + st.size });
    }
    return out;
}
const signature = dir => listing(dir).map(f => f.name + ':' + f.key).sort().join('|');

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
    for (const f of listing(entry.dir)) {
        const src = asWin(f.full);					// AHK-style path (Index, History); no change on Windows
        if (baseline.get(f.full) === f.key || done.get(f.full) === f.key) continue;
        const ext = path.extname(f.name).slice(1).toLowerCase();
        const type = A.decodeExt(ext);
        const age = Date.now() - f.mtime;
        if (entry.downloads && ext === 'mp3') {				// SlowTimer: voice mp3 -> History + duration
            const history = A.fileRead(P.history);
            if (!A.inStr(history, f.name)) {
                A.fileAppend(P.history, src + '|0.0\r\n');
                await media.index(src, 1);
                log('history+index', f.full);
            }
            done.set(f.full, f.key);
            continue;
        }
        if (age < SETTLE) { again = true; continue; }			// still downloading / copying
        if (entry.downloads && ext === 'webm') {
            if (autoIndex) {
                await media.index(src, 1);
                const out = await media.transcode('myMp4', src, 0, 0);
                log('webm->mp4', f.full + ' -> ' + (out || 'failed'));
            }
            done.set(f.full, f.key);
            continue;
        }
        if (type === 'video' || type === 'audio') {
            await media.index(src, 0);
            log('index', f.full);
        }
        done.set(f.full, f.key);
    }
    entry.sig = signature(entry.dir);
    if (again) schedule(entry, SETTLE);
}

function start() {
    if (running) return;
    running = true;
    for (const x of folders()) {
        const entry = { dir: x.dir, downloads: x.downloads, timer: null, sig: '', w: null };
        for (const f of listing(x.dir)) baseline.set(f.full, f.key);
        entry.sig = signature(x.dir);
        try {
            entry.w = fs.watch(x.dir, { persistent: false }, () => schedule(entry));
            entry.w.on('error', () => {});
        } catch (e) { log('fs.watch failed, polling', x.dir); }
        watchers.set(x.dir, entry);
    }
    pollTimer = setInterval(() => {
        for (const e of watchers.values()) if (signature(e.dir) !== e.sig) schedule(e, 0);
    }, POLL);
    pollTimer.unref();
    log('on', [...watchers.keys()].join(' | '));
}
function stop() {
    if (!running) return;
    running = false;
    clearInterval(pollTimer);
    for (const e of watchers.values()) { clearTimeout(e.timer); try { e.w && e.w.close(); } catch (er) {} }
    watchers.clear(); baseline.clear();
    log('off', '');
}
function init() {				// follow the Watch line (no restart needed)
    const sync = () => { if (switches.has('Watch')) start(); else stop(); };
    sync();
    switchTimer = setInterval(sync, CHECK);
    switchTimer.unref();
}

module.exports = { init, start, stop, _running: () => running };
