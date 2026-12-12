// Node as host. Host, PathOpen, Notepad and Settings are always Node (no node-cmds.txt line).
// When inca.exe is NOT running, Node can open the start page itself (`inca.cmd` / --launch, or --host), answers
// what inca.exe used to (Notepad, Settings, long-click Path) and never needs the in/out files. When inca.exe IS running
// it still opens the page (the Compile / main fallback). --launch also starts the input helper.
const fs = require('fs');
const path = require('path');
const { INCA, SERVER, PROFILE, asWin, toLocal, parseTabComment, DATA, LOGS } = require('./paths');
const { firstSelected, truthy } = require('./text');
const { getMedia } = require('./mediainfo');
const R = require('./render');
const platform = require('./platform');

const flagHost = process.argv.includes('--host') || process.env.INCA_HOST === '1';
const noBrowser = process.argv.includes('--no-browser') || process.env.INCA_NO_BROWSER === '1';
let incaAlive = false,
    lastAhk = 0,
    timer = null;
const TRACE = path.join(LOGS, 'node-trace.log');
function log(what, extra) {
    try {
        const d = new Date();
        fs.appendFileSync(
            TRACE,
            d.toLocaleString('sv') +
                '.' +
                String(d.getMilliseconds()).padStart(3, '0') +
                '\thost\t' +
                what +
                '\t0ms\t' +
                JSON.stringify(String(extra || '')) +
                '\r\n'
        );
    } catch (e) {}
}

const hostMode = () => true; // Always on (node-cmds.txt not needed)
function ahkSeen() {
    lastAhk = Date.now();
    incaAlive = true;
} // inca.exe sent X-Inca-Open (its NodePost)
function standalone() {
    const launch = process.argv.includes('--launch') || process.env.INCA_LAUNCH === '1';
    if (!flagHost && !launch) return false; // bare node server.js: relay as if inca.exe may be there
    if (!timer) {
        check();
        timer = setInterval(check, 15000);
        timer.unref();
    } // first use (also if Host is switched on later)
    return !incaAlive;
}
const ALWAYS = ['Notepad', 'Settings', 'PathOpen']; // Always Node, even with inca.exe running
const active = name => ALWAYS.includes(name) || standalone();
function check() {
    incaAlive = platform.incaRunning() || (Date.now() - lastAhk < 30000 && lastAhk > 0);
}

// the tab used last (start page = the active Inca tab, else Downloads): settings.json lastPage, else (before batch 78) the newest htm
function lastTab() {
    try {
        const last = require('./settings').getGlobal().lastPage;
        const t = last && require('./pages').info(last);
        if (t) return t;
    } catch (e) {}
    const dir = path.join(DATA, 'html');
    let best = null;
    try {
        for (const n of fs.readdirSync(dir)) {
            if (!/\.htm$/i.test(n)) continue;
            const t = fs.statSync(path.join(dir, n)).mtimeMs;
            if (!best || t > best.t) best = { n, t };
        }
    } catch (e) {}
    if (!best) return null;
    let line = '';
    try {
        line = fs
            .readFileSync(path.join(dir, best.n), 'utf8')
            .replace(/^\uFEFF/, '')
            .split(/\r?\n/)[0];
    } catch (e) {}
    return line.includes('<!--') ? parseTabComment(line) : null;
}

// main: startPage logic (Downloads, else the last tab's search / playlist / path), rendered by nav, opened by the OS
// URL path of cache/html/<folder>.htm (built by Node on request, no file) so a redirect stays on the host the browser used (127.0.0.1 vs localhost)
function startPath(folder) {
    let p = (asWin(INCA) + '\\cache\\html\\' + folder + '.htm').split('\\').join('/');
    if (!p.startsWith('/')) p = '/' + p;
    return p;
}
function startUrl(folder, origin) {
    const base = String(origin || 'http://127.0.0.1:3000').replace(/\/+$/, '');
    return base + startPath(folder);
}

let startJob = null;
// last folder/search (else Downloads), rendered if needed. Concurrent callers share one render.
function ensureStart(nav) {
    if (startJob) return startJob;
    const job = startPage(nav).finally(() => {
        if (startJob === job) startJob = null;
    });
    startJob = job;
    return job;
}
async function startPage(nav) {
    let msg = {
        command: 'Path',
        value: '',
        selected: '',
        address: asWin(PROFILE) + '\\Downloads\\',
        folder: 'Downloads'
    };
    const t = lastTab();
    if (t) {
        if (truthy(t.searchTerm))
            msg = { command: 'Search', value: '', selected: '', address: t.searchTerm, folder: 'Downloads' };
        else if (truthy(t.playlist) && fs.existsSync(toLocal(t.playlist))) msg.address = t.playlist;
        else if (truthy(t.path) && fs.existsSync(toLocal(t.path))) msg.address = t.path;
    }
    const reply = await nav.handlers.Path(msg, {
        headers: { 'x-inca-open': '1', 'x-inca-long': '0', 'x-inca-button': '1' }
    });
    const m = /^open\|(.*)$/.exec(String(reply || ''));
    if (!m) {
        log('start-failed', reply);
        return null;
    }
    return { folder: m[1], path: startPath(m[1]) };
}

async function openStart(nav) {
    if (require('./setup').needsSetup()) {
        // first run (no settings.ini) or firstRun/1: the setup page comes first
        const url = 'http://127.0.0.1:3000/setup';
        log('setup-page', url);
        if (!noBrowser) platform.openUrl(url);
        return url;
    }
    const st = await ensureStart(nav);
    if (!st) return null;
    const url = startUrl(st.folder, 'http://127.0.0.1:3000'); // listen address: localhost may be IPv6 (::1) and miss the server
    if (noBrowser) {
        log('start-page (no browser)', url);
        return url;
    }
    if (await platform.activateIncaTab(st.folder)) {
        log('activate-tab', url);
        return url;
    }
    log('start-page', url);
    platform.openUrl(url);
    return url;
}

async function onListen(nav) {
    standalone();
    const launch = process.argv.includes('--launch') || process.env.INCA_LAUNCH === '1';
    const wantPage = flagHost || launch; // inca.cmd / --host / --launch; bare node server.js does not open a window
    log(incaAlive ? 'inca.exe running - it opens the page' : wantPage ? 'standalone' : 'server', '');
    if (!incaAlive && wantPage) return openStart(nav);
}

// Notepad: open the cue / json / srt / document in its app
function notepad(msg) {
    if (!active('Notepad')) return null;
    const m = getMedia(msg.folder, firstSelected(msg.selected));
    if (m === undefined) return standalone() ? 'toast|page out of date - open the folder again' : null;
    if (!m) return 'done';
    const f = (dir, ext) => path.join(DATA, dir, m.media + ext);
    if (msg.value === 'myCue') {
        if (fs.existsSync(f('cues', '.txt'))) platform.editFile(f('cues', '.txt'));
        return 'done';
    }
    if (m.type === 'document' || m.type === 'm3u') {
        if (msg.address && fs.existsSync(f('json', '.json'))) platform.editFile(f('json', '.json'));
        else if (fs.existsSync(toLocal(m.src))) platform.editFile(toLocal(m.src));
    } else if (fs.existsSync(f('json', '.json'))) platform.editFile(f('json', '.json'));
    else if (fs.existsSync(f('srt', '.srt'))) platform.editFile(f('srt', '.srt'));
    return 'done';
}

// "Settings" in ProcessMessage: open the Inca folder
function settings() {
    if (!active('Settings')) return null;
    platform.openPath(platform.isWin ? asWin(INCA) + '\\' : INCA);
    return 'done';
}

// Path() long click without selection: Run the folder / file (Explorer, file manager, playlist app)
function pathOpen(msg, nav) {
    if (!active('PathOpen')) return null;
    const st = nav._loadTab(msg, R.loadSettings());
    nav._panelAddress(st);
    if (!st.address || !fs.existsSync(toLocal(st.address))) return 'toast|not found';
    platform.openPath(platform.isWin ? st.address : toLocal(st.address));
    return 'done';
}

const handlers = { Notepad: async msg => notepad(msg), Settings: async () => settings() };
const enabled = cmd => ALWAYS.includes(cmd) || standalone();

module.exports = {
    hostMode,
    standalone,
    ahkSeen,
    onListen,
    openStart,
    pathOpen,
    handlers,
    enabled,
    ALWAYS,
    ensureStart,
    startPath,
    startUrl,
    _check: check
};
