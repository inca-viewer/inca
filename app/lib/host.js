// Node as host. Host, PathOpen, Notepad and Settings are always Node (no node-cmds.txt line).
// When inca.exe is NOT running, Node can open the start page itself (`inca.cmd` / --launch, or --host), answers
// what inca.exe used to (Notepad, Settings, long-click Path) and never needs the in/out files. When inca.exe IS running
// it still opens the page (the Compile / main fallback). --launch also starts the input helper.
const fs = require('fs');
const path = require('path');
const { INCA, SERVER, PROFILE, asWin, toLocal, DATA } = require('./paths');
const { firstSelected, truthy } = require('./text');
const { getMedia } = require('./mediainfo');
const R = require('./render');
const platform = require('./platform');
const startupTiming = require('./starttiming'); // temporary startup timing

const flagHost = process.argv.includes('--host') || process.env.INCA_HOST === '1';
const noBrowser = process.argv.includes('--no-browser') || process.env.INCA_NO_BROWSER === '1';
let incaAlive = false,
    lastAhk = 0,
    timer = null;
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

// the tab used last (start page = the active Inca tab, else Downloads): settings.json lastPage
function lastTab() {
    try {
        const last = require('./settings').getGlobal().lastPage;
        const t = last && require('./pages').info(last);
        if (t) return t;
    } catch (e) {}
    return null;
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
        return null;
    }
    return { folder: m[1], path: startPath(m[1]) };
}

// batch 236: the start page's folder without rendering it. startPage() opens the last page again (Path / Search), which
// names the page as it was named before (uniqueFolder keeps a known name), so the saved lastPage is that folder.
// null = not sure (nothing saved yet, last folder / playlist gone): the caller renders first, as before.
function quickStartFolder() {
    try {
        const last = require('./settings').getGlobal().lastPage;
        const t = last && require('./pages').info(last);
        if (!t) return null;
        if (truthy(t.searchTerm)) return last;
        if (truthy(t.playlist)) return fs.existsSync(toLocal(t.playlist)) ? last : null;
        if (truthy(t.path) && fs.existsSync(toLocal(t.path))) return last;
        return null;
    } catch (e) {
        return null;
    }
}
const noTabCheck = process.argv.includes('--no-tab-check'); // inca.exe saw no Inca Chrome window: no tab to reuse

async function openStart(nav) {
    const first = R.needsSetup(); // first run (no settings.ini) or firstRun/1
    const noModels = require('./models').firstUse(); // no voice model installed yet: once, then Skip sticks
    if (first || noModels) {
        // the setup page comes first (scrolled to Voice models when that is the only reason)
        const url = 'http://127.0.0.1:3000/setup' + (first ? '' : '#models');
        if (!noBrowser) platform.openUrl(url);
        return url;
    }
    // batch 236: open the browser first; the page request builds the page (serve), as it always did afterwards
    let folder = quickStartFolder();
    let st = null;
    if (folder) {
        startupTiming.log('openStart: start folder from settings: ' + folder + ' (no render before the browser)'); // temporary startup timing
        // Opening the start page with Path / Search always cleared its saved filter; keep that behaviour.
        const S = require('./settings');
        const pages = require('./pages');
        const t = pages.info(folder);
        const id = t && pages.pageIdentity(t);
        const prefs = id && S.getFolder(id);
        if (prefs && truthy(prefs.filt)) S.update({ id, folder: { filt: 0 } });
    }
    else {
        startupTiming.log('openStart: rendering start page'); // temporary startup timing
        const stT0 = Date.now();
        st = await ensureStart(nav);
        const stMs = Date.now() - stT0;
        startupTiming.log('openStart: start page rendered in ' + stMs + ' ms: ' + (st ? st.folder + ', ' + startupTiming.listCount(st.folder) + ' files in list' : '(none)'));
        if (!st) return null;
        folder = st.folder;
    }
    const url = startUrl(folder, 'http://127.0.0.1:3000'); // listen address: localhost may be IPv6 (::1) and miss the server
    if (noBrowser) {
        startupTiming.log('openStart: --no-browser, not opening');
    } else if (noTabCheck) {
        startupTiming.log('openStart: --no-tab-check, PowerShell tab check skipped'); // temporary startup timing
        platform.openUrl(url);
        startupTiming.log('openStart: browser open spawned (explorer.exe url)');
    } else {
        startupTiming.log('openStart: activateIncaTab (PowerShell) start'); // temporary startup timing
        const stT1 = Date.now();
        const active = await platform.activateIncaTab(folder);
        startupTiming.log('openStart: activateIncaTab (PowerShell) end ' + (Date.now() - stT1) + ' ms, ' + (active ? 'existing tab activated' : 'no tab'));
        if (!active) {
            platform.openUrl(url);
            startupTiming.log('openStart: browser open spawned (explorer.exe url)');
        }
    }
    // no second render here: it would hold nav's queue ahead of the browser's page request. The request builds the
    // page from its saved info (data\settings.json "pages"), and that build keeps the page state.
    return url;
}

async function onListen(nav) {
    standalone();
    const launch = process.argv.includes('--launch') || process.env.INCA_LAUNCH === '1';
    const wantPage = flagHost || launch; // inca.cmd / --host / --launch; bare node server.js does not open a window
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
