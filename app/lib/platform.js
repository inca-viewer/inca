// Everything that differs between Windows and Linux, in one place.
//   recycle / recycleMany  Recycle Bin (Windows, via lib/recycle.js) | gio trash, trash-put, or the freedesktop Trash folder
//   clipboard.get / set     PowerShell Get/Set-Clipboard | wl-paste/wl-copy, xclip, xsel
//   openPath / openUrl      explorer.exe (folders/URLs), cmd start (files) | xdg-open
//   editFile                cmd start (default app) | $VISUAL / $EDITOR, else xdg-open
//   bin(name)               app\tools\<name>.exe, else <name> on PATH | app/tools/<name> if executable, else PATH
//   staticFile(rel)         URL path -> file for the static server on Linux (Windows keeps its drive-letter code)
// Test hooks: INCA_CLIPBOARD_FILE (clipboard = that file), INCA_OPEN_LOG (record opens, run nothing).
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { INCA, TOOLS, physical } = require('./paths');
const rc = require('./recycle');

const isWin = process.platform === 'win32';
const whichCache = new Map();
function which(name) {
    // first match on PATH, or ''
    if (whichCache.has(name)) return whichCache.get(name);
    let found = '';
    for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
        if (!dir) continue;
        for (const ext of isWin ? ['.exe', '.cmd', ''] : ['']) {
            const f = path.join(dir, name + ext);
            try {
                fs.accessSync(f, fs.constants.X_OK);
                if (fs.statSync(f).isFile()) {
                    found = f;
                    break;
                }
            } catch (e) {}
        }
        if (found) break;
    }
    whichCache.set(name, found);
    return found;
}

function bin(name) {
    // ffmpeg, ffprobe, yt-dlp ...
    const local = path.join(TOOLS, name + (isWin ? '.exe' : ''));
    try {
        if (fs.statSync(local).isFile() && (isWin || fs.statSync(local).mode & 0o111)) return local;
    } catch (e) {}
    return name;
}

function run(cmd, args, opts) {
    // resolves { code, out }; never rejects
    return new Promise(resolve => {
        let p;
        try {
            p = spawn(cmd, args, Object.assign({ windowsHide: true }, opts || {}));
        } catch (e) {
            resolve({ code: -1, out: '' });
            return;
        }
        let out = '';
        const t = setTimeout(
            () => {
                try {
                    p.kill();
                } catch (e) {}
            },
            (opts && opts.timeout) || 10000
        );
        if (p.stdout)
            p.stdout.on('data', d => {
                out += d;
            });
        p.on('error', () => {
            clearTimeout(t);
            resolve({ code: -1, out: '' });
        });
        p.on('close', code => {
            clearTimeout(t);
            resolve({ code, out });
        });
        if (p.stdin) {
            if (opts && opts.input !== undefined) p.stdin.end(opts.input);
            else p.stdin.end();
        }
    });
}
function detached(cmd, args, opts) {
    // fire and forget (GUI apps). Never wait: explorer.exe often exits 1 even when it worked.
    try {
        const o = { detached: true, stdio: 'ignore', windowsHide: !!(opts && opts.windowsHide) };
        if (opts && opts.cwd) o.cwd = opts.cwd;
        if (opts && opts.env) o.env = Object.assign({}, process.env, opts.env);
        const p = spawn(cmd, args, o);
        p.on('error', () => {});
        p.unref();
        return true;
    } catch (e) {
        return false;
    }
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
    return rc.recycle(f); // freedesktop Trash folder written by hand
}
async function recycle(file) {
    if (isWin || !file || !fs.existsSync(file)) return rc.recycle(file);
    return linuxTrash(file);
}
async function recycleMany(files) {
    if (isWin) return rc.recycleMany(files);
    for (const f of files || []) {
        try {
            if (f && fs.existsSync(f)) await linuxTrash(f);
        } catch (e) {}
    }
}

// ---------- clipboard ----------
const clipboard = {
    async get() {
        if (process.env.INCA_CLIPBOARD_FILE) {
            try {
                return fs.readFileSync(process.env.INCA_CLIPBOARD_FILE, 'utf8');
            } catch (e) {
                return '';
            }
        }
        if (isWin) {
            const r = await run(
                'powershell.exe',
                [
                    '-NoProfile',
                    '-NonInteractive',
                    '-Command',
                    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $c = Get-Clipboard -Raw; if ($c) { [Console]::Out.Write($c) }'
                ],
                { timeout: 5000 }
            );
            return r.code === 0 ? r.out : null;
        }
        for (const [c, a] of [
            ['wl-paste', ['--no-newline']],
            ['xclip', ['-selection', 'clipboard', '-o']],
            ['xsel', ['--clipboard', '--output']]
        ]) {
            if (!which(c)) continue;
            const r = await run(c, a, { timeout: 3000 });
            if (r.code === 0) return r.out;
            return ''; // tool present, clipboard empty
        }
        return null;
    },
    async set(text) {
        if (process.env.INCA_CLIPBOARD_FILE) {
            fs.writeFileSync(process.env.INCA_CLIPBOARD_FILE, text, 'utf8');
            return true;
        }
        if (isWin) {
            const r = await run(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -Value $env:INCA_CLIP'],
                { timeout: 5000, env: Object.assign({}, process.env, { INCA_CLIP: text }) }
            ); // text via env: no console encoding
            return r.code === 0;
        }
        for (const [c, a] of [
            ['wl-copy', []],
            ['xclip', ['-selection', 'clipboard', '-i']],
            ['xsel', ['--clipboard', '--input']]
        ]) {
            if (!which(c)) continue;
            return (await run(c, a, { timeout: 3000, input: Buffer.from(text, 'utf8') })).code === 0;
        }
        return false;
    }
};

// ---------- open with the OS ----------
// Windows folders (Settings, long-click Path): spawn explorer.exe directly with the path as one argument
// (spaces are safe, no quoting). Detached, stdio ignored, unref. Do not use PowerShell Start-Process:
// a detached hidden PowerShell often exits without a visible Explorer window, and a trailing \ in a
// quoted path can break the command. Do not wait on explorer.exe (it often exits 1 even when it worked).
// Windows files (Notepad, a Path to an m3u): cmd /c start "" file (the file's default app).
function explorerExe() {
    return path.win32.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'explorer.exe');
}
function winNorm(p) {
    return String(p || '').replace(/\//g, '\\');
}
function winStripSlash(p) {
    // explorer.exe: drop a trailing \ ; keep "C:\"
    p = winNorm(p);
    if (/^[a-zA-Z]:\\?$/.test(p)) return p.slice(0, 2) + '\\';
    return p.replace(/\\+$/, '');
}
function winIsDir(p) {
    if (/[\\\/]$/.test(String(p || ''))) return true; // "C:\Inca\" (a folder)
    if (/^[a-zA-Z]:\\*$/.test(winNorm(p))) return true;
    try {
        return fs.statSync(p).isDirectory();
    } catch (e) {
        return false;
    }
}
// kind: 'open' (folder or file), 'edit' (always a file), 'url'. Exported so tests can check the Windows plan on Linux.
function winOpenPlan(target, kind) {
    const explorer = explorerExe();
    const sys = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    if (kind === 'url') return { cmd: explorer, args: [String(target || '')], cwd: sys };
    const raw = winNorm(target);
    const asDir = kind !== 'edit' && winIsDir(target);
    const cleaned = winStripSlash(raw);
    const cwd = path.win32.dirname(cleaned) || sys;
    if (asDir) return { cmd: explorer, args: [cleaned], cwd: cwd };
    return { cmd: process.env.ComSpec || 'cmd.exe', args: ['/c', 'start', '', cleaned], cwd: cwd, windowsHide: true };
}
function openPath(p) {
    if (openLog('open', p)) return true;
    if (isWin) {
        const plan = winOpenPlan(p, 'open');
        return detached(plan.cmd, plan.args, plan);
    }
    return which('xdg-open') ? detached('xdg-open', [p]) : false;
}
function openUrl(url) {
    if (openLog('url', url)) return true;
    if (isWin) {
        const plan = winOpenPlan(url, 'url');
        return detached(plan.cmd, plan.args, plan);
    }
    return which('xdg-open') ? detached('xdg-open', [url]) : false;
}
function editFile(p) {
    if (openLog('edit', p)) return true;
    if (isWin) {
        const plan = winOpenPlan(p, 'edit');
        return detached(plan.cmd, plan.args, plan);
    } // file.txt -> Notepad / default app
    const ed = process.env.VISUAL || process.env.EDITOR;
    if (ed) return detached('sh', ['-c', ed + ' "$INCA_EDIT"'], { env: { INCA_EDIT: p } });
    return openPath(p);
}

// ---------- is inca.exe running? (Windows only; Linux never has it) ----------
function incaRunning() {
    if (process.env.INCA_FAKE_INCA_RUNNING !== undefined) return process.env.INCA_FAKE_INCA_RUNNING === '1';
    if (!isWin) return false;
    try {
        const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq inca.exe', '/FO', 'CSV', '/NH'], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 3000
        });
        return /"inca\.exe"/i.test(r.stdout || '');
    } catch (e) {
        return false;
    }
}

// ---------- static server on Linux: URL path -> file ----------
// Page urls are SERVER + path with / (render.js), so a Linux file /home/k/a.mp4 arrives as "/home/k/a.mp4"
// (or "\home\k\a.mp4"); "inca/..." is already mapped to the Inca folder by server.js.
function staticFile(rel) {
    let p = String(rel || '').replace(/\\/g, '/');
    if (/^[a-zA-Z]:\//.test(p)) p = p.slice(2); // a Windows drive letter means nothing here
    if (!p.startsWith('/')) p = path.join(INCA, p);
    return physical(path.normalize(p)); // old names (cache\..., java.js in the root) -> app\web, data\, app\tools
}

// ---------- /quit: AI servers by port, inca.exe ----------
function portPids(port) {
    // pids listening on 127.0.0.1:<port> (AI servers started by inca.exe)
    const out = new Set();
    try {
        if (isWin) {
            const r = spawnSync('netstat', ['-ano', '-p', 'TCP'], {
                encoding: 'utf8',
                windowsHide: true,
                timeout: 5000
            });
            const re = new RegExp(':' + port + '\\s+\\S+\\s+LISTENING\\s+(\\d+)', 'i');
            for (const line of String(r.stdout || '').split(/\r?\n/)) {
                const m = re.exec(line);
                if (m && m[1] !== '0') out.add(Number(m[1]));
            }
        } else if (which('ss')) {
            const r = spawnSync('ss', ['-ltnpH', 'sport = :' + port], { encoding: 'utf8', timeout: 5000 });
            for (const m of String(r.stdout || '').matchAll(/pid=(\d+)/g)) out.add(Number(m[1]));
        }
    } catch (e) {}
    out.delete(process.pid);
    return [...out].filter(isAiProcess);
}
// only the AI servers (python); never some other program that happens to use the port
function isAiProcess(pid) {
    const names = new RegExp('^(' + (process.env.INCA_QUIT_AI_NAMES || 'python[0-9.]*|pythonw') + ')(\\.exe)?$', 'i');
    let name = '';
    try {
        if (isWin) {
            const r = spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], {
                encoding: 'utf8',
                windowsHide: true,
                timeout: 3000
            });
            name = (/^"([^"]+)"/.exec(String(r.stdout || '').trim()) || [])[1] || '';
        } else name = path.basename(fs.readlinkSync('/proc/' + pid + '/exe')); // comm can be a thread name
    } catch (e) {}
    return names.test(name);
}
function killPid(pid) {
    try {
        if (isWin)
            return (
                spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 })
                    .status === 0
            );
        process.kill(pid, 'SIGTERM');
        return true;
    } catch (e) {
        return false;
    }
}
function closeInca() {
    // WM_CLOSE (no /F): inca.exe exits as with ^Esc
    if (!isWin) return false;
    try {
        return spawnSync('taskkill', ['/IM', 'inca.exe'], { windowsHide: true, timeout: 5000 }).status === 0;
    } catch (e) {
        return false;
    }
}

// Reuse an existing Inca tab (window title "Inca - <folder>") instead of opening a new one.
// Windows: WScript.Shell AppActivate. Linux: wmctrl if present.
async function activateIncaTab(folder) {
    const title = 'Inca - ' + String(folder || '').trim();
    if (process.env.INCA_OPEN_LOG) {
        // tests: do not touch real windows
        if (process.env.INCA_ACTIVATE_TAB === '1') {
            try {
                fs.appendFileSync(process.env.INCA_OPEN_LOG, 'activate\t' + title + '\n');
            } catch (e) {}
            return true;
        }
        return false; // fall through to openUrl (existing tests)
    }
    if (isWin) {
        const q = title.replace(/'/g, "''");
        const r = await run(
            'powershell.exe',
            [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                "if ((New-Object -ComObject WScript.Shell).AppActivate('" + q + "')) { exit 0 } else { exit 1 }"
            ],
            { timeout: 3000 }
        );
        return r.code === 0;
    }
    if (which('wmctrl')) {
        const r = await run('wmctrl', ['-a', title], { timeout: 2000 });
        return r.code === 0;
    }
    return false;
}

module.exports = {
    isWin,
    which,
    bin,
    recycle,
    recycleMany,
    clipboard,
    openPath,
    openUrl,
    editFile,
    incaRunning,
    staticFile,
    winOpenPlan,
    portPids,
    killPid,
    closeInca,
    activateIncaTab
};
