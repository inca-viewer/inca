// Phase 9: Node is the launcher. After listen, it opens or reuses the start page, then starts
// the input helper (mouse hooks, gestures, F22-F24, wheel). Prefer the already-compiled
// inca.exe or ahk.exe with a `helper` argument (Keith may have no AutoHotkey.exe). Compile()
// only locates cache\apps\Ahk2Exe.exe. AutoHotkeyU64.exe / AutoHotkey.exe remain a fallback,
// searched next to Ahk2Exe, in the usual install folders, then on PATH.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { INCA } = require('./paths');
const platform = require('./platform');
const host = require('./host');

const TRACE = path.join(INCA, 'cache', 'apps', 'node-trace.log');
const PID_FILE = path.join(INCA, 'cache', 'apps', 'ahk-helper.pid');
const flagLaunch = process.argv.includes('--launch') || process.env.INCA_LAUNCH === '1';
const noHelper = process.argv.includes('--no-helper') || process.env.INCA_NO_HELPER === '1';
const HELPER_IMAGES = ['inca.exe', 'ahk.exe', 'AutoHotkey.exe', 'AutoHotkeyU64.exe', 'AutoHotkey64.exe', 'AutoHotkeyU32.exe', 'AutoHotkeyA32.exe'];

let launchDone = false;						// afterListen once per process (listen retry must not open the page twice)

function log(what, extra) {
    try {
        const d = new Date();
        fs.appendFileSync(TRACE, d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0')
            + '\tlaunch\t' + what + '\t0ms\t' + JSON.stringify(String(extra || '')) + '\r\n');
    } catch (e) {}
}

function ahk2exe() {							// same path Compile() uses
    return path.join(INCA, 'cache', 'apps', 'Ahk2Exe.exe');
}

function compiledCandidates() {					// Compile() writes ahk.exe then copies it to inca.exe in the Inca folder
    return [path.join(INCA, 'inca.exe'), path.join(INCA, 'ahk.exe')];
}

function isCompiledHelper(exe) {
    const n = path.basename(exe || '').toLowerCase();
    return n === 'inca.exe' || n === 'ahk.exe';
}

function candidates() {
    const apps = path.join(INCA, 'cache', 'apps');
    const names = ['AutoHotkeyU64.exe', 'AutoHotkey64.exe', 'AutoHotkey.exe', 'AutoHotkeyU32.exe', 'AutoHotkeyA32.exe'];
    const dirs = [apps, path.join(apps, 'AutoHotkey'), path.dirname(ahk2exe())];
    const out = [];
    if (process.env.INCA_AUTOHOTKEY) out.push(process.env.INCA_AUTOHOTKEY);
    for (const f of compiledCandidates()) out.push(f);
    for (const d of dirs) for (const n of names) out.push(path.join(d, n));
    if (process.platform === 'win32') {
        const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
        const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        const local = process.env['LOCALAPPDATA'] || '';
        for (const d of [path.join(pf, 'AutoHotkey'), path.join(pf86, 'AutoHotkey'), path.join(pf, 'AutoHotkey', 'v1.1'), path.join(pf86, 'AutoHotkey', 'v1.1'), local ? path.join(local, 'Programs', 'AutoHotkey') : '']) {
            if (!d) continue;
            for (const n of names) out.push(path.join(d, n));
        }
    }
    for (const n of ['AutoHotkeyU64', 'AutoHotkey64', 'AutoHotkey', 'AutoHotkeyU32']) {
        const w = platform.which(n);
        if (w) out.push(w);
    }
    return out;
}

function existsFile(f) {
    try { return fs.statSync(f).isFile(); } catch (e) { return false; }
}

function rankAhk(f) {						// only used among AutoHotkey*.exe; compiled inca.exe / ahk.exe are chosen first
    const n = path.basename(f).toLowerCase();
    if (n === 'autohotkeyu64.exe' || n === 'autohotkey64.exe') return 0;
    if (n === 'autohotkey.exe') return 1;
    if (n === 'autohotkeyu32.exe') return 2;
    if (n === 'autohotkeya32.exe') return 3;
    return 4;
}

function findAutoHotkey() {
    const override = process.env.INCA_AUTOHOTKEY;
    if (override && existsFile(override)) return override;
    for (const f of compiledCandidates()) if (existsFile(f)) return f;
    const found = [], seen = new Set();
    for (const f of candidates()) {
        if (!f) continue;
        const k = f.toLowerCase();
        if (seen.has(k) || !existsFile(f) || isCompiledHelper(f)) continue;
        seen.add(k);
        found.push(f);
    }
    found.sort((a, b) => rankAhk(a) - rankAhk(b));
    return found[0] || '';
}

function helperRunning() {
    try {
        const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
        if (!pid) return false;
        process.kill(pid, 0);
        return true;
    } catch (e) { return false; }
}

function closeStaleHelpers() {					// a leftover inca.exe / AutoHotkey can keep the mouse hooks
    const killed = [];
    try {
        const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
        if (pid && pid !== process.pid) {
            try {
                if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, timeout: 5000 });
                else process.kill(pid, 'SIGTERM');
                killed.push('pid:' + pid);
            } catch (e) {}
        }
    } catch (e) {}
    try { fs.unlinkSync(PID_FILE); } catch (e) {}
    if (process.platform === 'win32') {
        for (const name of HELPER_IMAGES) {
            const r = spawnSync('taskkill', ['/IM', name, '/F'], { windowsHide: true, timeout: 5000, encoding: 'utf8' });
            if (r && r.status === 0) killed.push(name);
        }
    }
    if (killed.length) log('helper-closed-stale', killed.join(','));
}

function startHelper() {
    if (noHelper) { log('helper-skip', 'no-helper'); return { ok: false, why: 'no-helper' }; }
    closeStaleHelpers();
    const ahk = path.join(INCA, 'ahk.ahk');
    const exe = findAutoHotkey();
    if (!exe) { log('helper-no-autohotkey', 'looked for inca.exe / ahk.exe in ' + INCA + ' and AutoHotkey next to ' + ahk2exe()); return { ok: false, why: 'no-autohotkey' }; }
    const compiled = isCompiledHelper(exe);
    if (!compiled && !/\.js$/i.test(exe) && !existsFile(ahk)) { log('helper-missing', ahk); return { ok: false, why: 'no-ahk.ahk' }; }
    try {
        const isJs = /\.js$/i.test(exe);
        const cmd = isJs ? process.execPath : exe;
        const args = isJs ? [exe, ahk, 'helper'] : compiled ? ['helper'] : [ahk, 'helper'];
        const p = spawn(cmd, args, { cwd: INCA, detached: true, stdio: 'ignore', windowsHide: false });	// like inca.exe: hooks need an interactive process; Node itself is hidden by inca.vbs
        p.on('error', e => log('helper-spawn-failed', e.message));
        p.unref();
        if (p.pid) try { fs.writeFileSync(PID_FILE, String(p.pid)); } catch (e) {}
        log('helper-start', compiled ? (exe + ' helper pid=' + p.pid) : (exe + ' ' + ahk + ' helper pid=' + p.pid));
        return { ok: true, why: 'started', exe, pid: p.pid, compiled, args };
    } catch (e) {
        log('helper-spawn-failed', e && e.message);
        return { ok: false, why: 'spawn-failed' };
    }
}

async function afterListen(nav) {					// inca.cmd / inca.vbs pass --launch; bare `node server.js` stays a server
    if (!flagLaunch) return null;
    if (launchDone) { log('launch-skip', 'already'); return { skipped: true }; }
    launchDone = true;
    const url = await host.openStart(nav);
    const helper = startHelper();
    return { url, helper };
}

module.exports = { afterListen, startHelper, findAutoHotkey, ahk2exe, candidates, compiledCandidates, isCompiledHelper, closeStaleHelpers, helperRunning, flagLaunch: () => flagLaunch };
