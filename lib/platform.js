// Phase 7: everything that differs between Windows and Linux, in one place.
//   recycle / recycleMany  Recycle Bin (Windows, via lib/recycle.js) | gio trash, trash-put, or the freedesktop Trash folder
//   clipboard.get / set     PowerShell Get/Set-Clipboard | wl-paste/wl-copy, xclip, xsel
//   openPath / openUrl      ShellExecute (Start-Process, like AHK Run) | xdg-open
//   editFile                AHK "Run file.txt" (default app, Notepad) | $VISUAL / $EDITOR, else xdg-open
//   bin(name)               cache\apps\<name>.exe, else <name> on PATH | cache/apps/<name> if executable, else PATH
//   staticFile(rel)         URL path -> file for the static server on Linux (Windows keeps its drive-letter code)
// Test hooks: INCA_CLIPBOARD_FILE (clipboard = that file), INCA_OPEN_LOG (record opens, run nothing).
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { INCA } = require('./paths');
const rc = require('./recycle');

const isWin = process.platform === 'win32';
const whichCache = new Map();
function which(name) {					// first match on PATH, or ''
    if (whichCache.has(name)) return whichCache.get(name);
    let found = '';
    for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
        if (!dir) continue;
        for (const ext of isWin ? ['.exe', '.cmd', ''] : ['']) {
            const f = path.join(dir, name + ext);
            try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) { found = f; break; } } catch (e) {}
        }
        if (found) break;
    }
    whichCache.set(name, found);
    return found;
}

function bin(name) {						// ffmpeg, ffprobe, yt-dlp ...
    const local = path.join(INCA, 'cache', 'apps', name + (isWin ? '.exe' : ''));
    try { if (fs.statSync(local).isFile() && (isWin || (fs.statSync(local).mode & 0o111))) return local; } catch (e) {}
    return name;
}

function run(cmd, args, opts) {					// resolves { code, out }; never rejects
    return new Promise(resolve => {
        let p;
        try { p = spawn(cmd, args, Object.assign({ windowsHide: true }, opts || {})); }
        catch (e) { resolve({ code: -1, out: '' }); return; }
        let out = '';
        const t = setTimeout(() => { try { p.kill(); } catch (e) {} }, (opts && opts.timeout) || 10000);
        if (p.stdout) p.stdout.on('data', d => { out += d; });
        p.on('error', () => { clearTimeout(t); resolve({ code: -1, out: '' }); });
        p.on('close', code => { clearTimeout(t); resolve({ code, out }); });
        if (p.stdin) { if (opts && opts.input !== undefined) p.stdin.end(opts.input); else p.stdin.end(); }
    });
}
function detached(cmd, args, env) {				// fire and forget (GUI apps)
    try {
        const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false, env: Object.assign({}, process.env, env || {}) });
        p.on('error', () => {});
        p.unref();
        return true;
    } catch (e) { return false; }
}
function openLog(kind, target) {
    if (!process.env.INCA_OPEN_LOG) return false;
    fs.appendFileSync(process.env.INCA_OPEN_LOG, kind + '\t' + target + '\n');
    return true;
}

// ---------- Recycle Bin ----------
async function linuxTrash(f) {
    if (which('gio') && (await run('gio', ['trash', f])).code === 0) return true;
    if (which('trash-put') && (await run('trash-put', [f])).code === 0) return true;
    return rc.recycle(f);						// freedesktop Trash folder written by hand
}
async function recycle(file) {
    if (isWin || !file || !fs.existsSync(file)) return rc.recycle(file);
    return linuxTrash(file);
}
async function recycleMany(files) {
    if (isWin) return rc.recycleMany(files);
    for (const f of files || []) { try { if (f && fs.existsSync(f)) await linuxTrash(f); } catch (e) {} }
}

// ---------- clipboard ----------
const clipboard = {
    async get() {
        if (process.env.INCA_CLIPBOARD_FILE) { try { return fs.readFileSync(process.env.INCA_CLIPBOARD_FILE, 'utf8'); } catch (e) { return ''; } }
        if (isWin) {
            const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
                '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $c = Get-Clipboard -Raw; if ($c) { [Console]::Out.Write($c) }'], { timeout: 5000 });
            return r.code === 0 ? r.out : null;
        }
        for (const [c, a] of [['wl-paste', ['--no-newline']], ['xclip', ['-selection', 'clipboard', '-o']], ['xsel', ['--clipboard', '--output']]]) {
            if (!which(c)) continue;
            const r = await run(c, a, { timeout: 3000 });
            if (r.code === 0) return r.out;
            return '';						// tool present, clipboard empty
        }
        return null;
    },
    async set(text) {
        if (process.env.INCA_CLIPBOARD_FILE) { fs.writeFileSync(process.env.INCA_CLIPBOARD_FILE, text, 'utf8'); return true; }
        if (isWin) {
            const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -Value $env:INCA_CLIP'],
                { timeout: 5000, env: Object.assign({}, process.env, { INCA_CLIP: text }) });	// text via env: no console encoding
            return r.code === 0;
        }
        for (const [c, a] of [['wl-copy', []], ['xclip', ['-selection', 'clipboard', '-i']], ['xsel', ['--clipboard', '--input']]]) {
            if (!which(c)) continue;
            return (await run(c, a, { timeout: 3000, input: Buffer.from(text, 'utf8') })).code === 0;
        }
        return false;
    },
};

// ---------- open with the OS ----------
// Windows: Start-Process = ShellExecute, the same as AHK Run (folders open in Explorer, files in their app).
function openPath(p) {
    if (openLog('open', p)) return true;
    if (isWin) return detached('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Start-Process -LiteralPath $env:INCA_OPEN'], { INCA_OPEN: p });
    return which('xdg-open') ? detached('xdg-open', [p]) : false;
}
function openUrl(url) {
    if (openLog('url', url)) return true;
    if (isWin) return detached('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Start-Process $env:INCA_OPEN'], { INCA_OPEN: url });
    return which('xdg-open') ? detached('xdg-open', [url]) : false;
}
function editFile(p) {
    if (openLog('edit', p)) return true;
    if (isWin) return openPath(p);					// AHK: Run, file.txt -> Notepad / default app
    const ed = process.env.VISUAL || process.env.EDITOR;
    if (ed) return detached('sh', ['-c', ed + ' "$INCA_EDIT"'], { INCA_EDIT: p });
    return openPath(p);
}

// ---------- is inca.exe running? (Windows only; Linux never has it) ----------
function incaRunning() {
    if (process.env.INCA_FAKE_INCA_RUNNING !== undefined) return process.env.INCA_FAKE_INCA_RUNNING === '1';
    if (!isWin) return false;
    try {
        const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq inca.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
        return /"inca\.exe"/i.test(r.stdout || '');
    } catch (e) { return false; }
}

// ---------- static server on Linux: URL path -> file ----------
// Page urls are SERVER + path with / (render.js), so a Linux file /home/k/a.mp4 arrives as "/home/k/a.mp4"
// (or "\home\k\a.mp4"); "inca/..." is already mapped to the Inca folder by server.js.
function staticFile(rel) {
    let p = String(rel || '').replace(/\\/g, '/');
    if (/^[a-zA-Z]:\//.test(p)) p = p.slice(2);			// a Windows drive letter means nothing here
    if (!p.startsWith('/')) p = path.join(INCA, p);
    return path.normalize(p);
}

module.exports = { isWin, which, bin, recycle, recycleMany, clipboard, openPath, openUrl, editFile, incaRunning, staticFile };
