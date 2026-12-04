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

function winQuote(s) {						// cmd.exe / start quoting
    return '"' + String(s).replace(/"/g, '""') + '"';
}

function findImagePids(image) {					// tasklist after a ShellExecute start
    const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq ' + image, '/FO', 'CSV', '/NH'],
        { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const pids = [];
    const want = String(image || '').toLowerCase();
    for (const line of String(r.stdout || '').split(/\r?\n/)) {
        const m = /^"([^"]+)","(\d+)"/.exec(line.trim());
        if (m && m[1].toLowerCase() === want) pids.push(Number(m[2]));
    }
    return pids;
}

function waitForImagePid(image, ms) {
    const t0 = Date.now();
    return new Promise(resolve => {
        const poll = () => {
            const pids = findImagePids(image);
            if (pids.length) return resolve(pids[0]);
            if (Date.now() - t0 >= ms) return resolve(0);
            setTimeout(poll, 200);
        };
        setTimeout(poll, 150);
    });
}

function startViaShell(exe, args) {				// ShellExecute via `cmd /c start`, like a double-click (handles UAC / elevation)
    return new Promise(resolve => {
        const comspec = process.env.ComSpec || 'cmd.exe';
        const line = ['start', '""', winQuote(exe)].concat(args.map(a => /[\s&<>^|"]/.test(a) ? winQuote(a) : a)).join(' ');
        let settled = false;
        const done = r => { if (!settled) { settled = true; resolve(r); } };
        let p;
        try {
            p = spawn(comspec, ['/d', '/c', line], { cwd: INCA, detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
        } catch (e) {
            return done({ ok: false, why: 'spawn-failed', error: e && e.message });
        }
        p.on('error', e => done({ ok: false, why: 'spawn-failed', error: e && e.message }));
        if (p.pid) p.unref();
        else {
            setTimeout(() => { if (!settled) done({ ok: false, why: 'spawn-failed', error: 'cmd start no pid' }); }, 250);
            return;
        }
        waitForImagePid(path.basename(exe), 10000).then(pid => {
            if (pid) done({ ok: true, pid, how: 'shell-start' });
            else done({ ok: false, why: 'no-pid', how: 'shell-start' });
        });
    });
}

function spawnDirect(cmd, args) {				// tests / non-Windows: Node spawn (CreateProcess)
    return new Promise(resolve => {
        let settled = false;
        const done = r => { if (!settled) { settled = true; resolve(r); } };
        let p;
        try {
            p = spawn(cmd, args, { cwd: INCA, detached: true, stdio: 'ignore', windowsHide: false });
        } catch (e) {
            return done({ ok: false, why: 'spawn-failed', error: e && e.message });
        }
        p.on('error', e => done({ ok: false, why: 'spawn-failed', error: e && e.message }));
        if (p.pid) { p.unref(); done({ ok: true, pid: p.pid, how: 'spawn' }); }
        else setTimeout(() => { if (!settled) done({ ok: false, why: 'spawn-failed', error: 'no pid' }); }, 200);
    });
}

async function startHelper() {
    if (noHelper) { log('helper-skip', 'no-helper'); return { ok: false, why: 'no-helper' }; }
    closeStaleHelpers();
    const ahk = path.join(INCA, 'ahk.ahk');
    const exe = findAutoHotkey();
    if (!exe) { log('helper-no-autohotkey', 'looked for inca.exe / ahk.exe in ' + INCA + ' and AutoHotkey next to ' + ahk2exe()); return { ok: false, why: 'no-autohotkey' }; }
    const compiled = isCompiledHelper(exe);
    if (!compiled && !/\.js$/i.test(exe) && !existsFile(ahk)) { log('helper-missing', ahk); return { ok: false, why: 'no-ahk.ahk' }; }
    const isJs = /\.js$/i.test(exe);
    const args = isJs ? [exe, ahk, 'helper'] : compiled ? ['helper'] : [ahk, 'helper'];
    const r = (process.platform === 'win32' && !isJs)
        ? await startViaShell(exe, args)
        : await spawnDirect(isJs ? process.execPath : exe, isJs ? args : args);
    if (!r.ok) {
        log('helper-spawn-failed', (r.how === 'shell-start' && r.why === 'no-pid')
            ? ('start issued but ' + path.basename(exe) + ' not seen in tasklist')
            : (r.error || r.why || 'spawn-failed'));
        return { ok: false, why: r.why || 'spawn-failed', exe };
    }
    if (!r.pid) { log('helper-spawn-failed', 'no pid'); return { ok: false, why: 'spawn-failed', exe }; }
    try { fs.writeFileSync(PID_FILE, String(r.pid)); } catch (e) {}
    log('helper-start', compiled ? (exe + ' helper pid=' + r.pid) : (exe + ' ' + ahk + ' helper pid=' + r.pid));
    return { ok: true, why: 'started', exe, pid: r.pid, compiled, args, how: r.how };
}

// Phase 12: the elevated OSK helper (inca-osk.exe) is started by the scheduled task "Inca OSK" that osk-setup.cmd creates
// (at logon, and from here). Only when Setting("osk") is on, the task exists and the helper is not already running.
// Never prompts (the task already runs with highest privileges); every error is ignored.
function oskEnabled() {
    try {
        const R = require('./render');
        const v = String(R.setting(R.loadSettings().config, 'osk') || '').trim();
        return v !== '' && v !== '0';
    } catch (e) { return false; }
}
function startOskHelper() {
    try {
        const fake = process.env.INCA_FAKE_SCHTASKS;			// tests: log the schtasks calls instead of running them
        if (process.platform !== 'win32' && !fake) return { ok: false, why: 'not-windows' };
        if (!oskEnabled()) { log('osk-skip', 'Setting osk is off'); return { ok: false, why: 'osk-off' }; }
        const run = (cmd, args) => {
            if (fake) { fs.appendFileSync(fake, cmd + ' ' + args.join(' ') + '\n'); return { status: 0, stdout: process.env.INCA_FAKE_OSK_RUNNING === '1' ? '"inca-osk.exe","1234"' : '' }; }
            return spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 5000 });
        };
        if (/"inca-osk\.exe"/i.test(String(run('tasklist', ['/FI', 'IMAGENAME eq inca-osk.exe', '/FO', 'CSV', '/NH']).stdout || ''))) {
            log('osk-helper', 'already running');
            return { ok: true, why: 'running' };
        }
        const q = run('schtasks', ['/query', '/tn', 'Inca OSK']);
        if (q.status !== 0) { log('osk-skip', 'no task "Inca OSK" (run osk-setup.cmd as administrator once)'); return { ok: false, why: 'no-task' }; }
        const r = run('schtasks', ['/run', '/tn', 'Inca OSK']);
        log('osk-task-run', 'exit ' + r.status);
        return { ok: r.status === 0, why: 'task-run' };
    } catch (e) { log('osk-error', e && e.message); return { ok: false, why: 'error' }; }
}

async function afterListen(nav) {					// inca.cmd / inca.vbs pass --launch; bare `node server.js` stays a server
    if (!flagLaunch) return null;
    if (launchDone) { log('launch-skip', 'already'); return { skipped: true }; }
    launchDone = true;
    const url = await host.openStart(nav);
    const helper = await startHelper();
    const osk = null;						// OSK helper dropped: inca.exe runs as administrator again
    try { require('./ai').startAtLaunch(); } catch (e) { log('chatterbox-launch', e && e.message); }	// ready file only; do not wait (model load)
    return { url, helper, osk };
}

module.exports = { afterListen, startHelper, startOskHelper, oskEnabled, findAutoHotkey, ahk2exe, candidates, compiledCandidates, isCompiledHelper, closeStaleHelpers, helperRunning, flagLaunch: () => flagLaunch };
