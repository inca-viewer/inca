// Recycle Bin / Trash. Windows uses the shell Recycle Bin.
// Linux uses the freedesktop Trash in $XDG_DATA_HOME/Trash or ~/.local/share/Trash.
// The Windows runner can be mocked in tests (_setSpawn); we can't call PowerShell here.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

let platform = process.platform;
let spawnFn = spawn;
let trashHome; // override for tests (the folder that contains Trash/)

function _setPlatform(p) {
    platform = p;
}
function _setSpawn(fn) {
    spawnFn = fn;
}
function _setTrashHome(dir) {
    trashHome = dir;
}

function exists(file) {
    try {
        fs.lstatSync(file);
        return true;
    } catch (e) {
        // include broken links
        if (e.code === 'ENOENT') return false;
        throw e;
    }
}

// The paths go in the INCA_FILES environment variable (one per line), never inside the command text, so a name with
// & ' $ ( ) or a quote cannot change the command.
// A folder goes as one Recycle Bin item (clean cache sends whole folders).
const ADD = "Add-Type -AssemblyName Microsoft.VisualBasic; $fs = [Microsoft.VisualBasic.FileIO.FileSystem]; ";
const LOOP =
    "foreach ($f in $list) { try { if (Test-Path -LiteralPath $f -PathType Container) { $fs::DeleteDirectory($f, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { $fs::DeleteFile($f, 'OnlyErrorDialogs', 'SendToRecycleBin') } } catch {} }";
const DELETE_LIST = ADD + '$list = $env:INCA_FILES -split [char]10; ' + LOOP;

// One PowerShell is kept running (starting one and loading Add-Type costs about a second per delete). Each job is a
// line on its stdin: the paths as base64 (no quoting problems), answered by INCA_DONE. It stops after a minute idle.
// If it does not answer, or cannot start, we fall back to a PowerShell per call.
let worker = null;
let workerBad = false;
let workerChain = Promise.resolve();

function startWorker() {
    const p = spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], { windowsHide: true });
    if (!p.stdin || !p.stdout) throw new Error('no pipes');
    const w = { p, buf: '', done: null, used: false, timer: null };
    const end = ok => {
        if (worker === w) worker = null;
        clearTimeout(w.timer);
        if (w.done) w.done(ok);
        w.done = null;
    };
    p.stdout.on('data', d => {
        w.buf += d;
        if (w.buf.includes('INCA_DONE')) {
            w.used = true;
            if (w.done) w.done(true);
            w.done = null;
        }
    });
    p.on('error', () => end(false));
    p.on('close', () => end(false));
    p.stdin.on('error', () => {});
    p.stdin.write(ADD + '\n');
    if (p.unref) p.unref();
    w.kill = () => {
        try {
            p.kill();
        } catch (e) {}
        end(false);
    };
    return w;
}

function viaWorker(files) {
    const job = async () => {
        if (workerBad || platform !== 'win32') return false;
        let w;
        try {
            w = worker || (worker = startWorker());
        } catch (e) {
            workerBad = true;
            return false;
        }
        clearTimeout(w.timer);
        w.buf = '';
        const b64 = Buffer.from(files.join('\n'), 'utf8').toString('base64');
        const ok = await new Promise(resolve => {
            const t = setTimeout(() => w.kill(), w.used ? 120000 : 15000); // a new one must answer quickly
            w.done = ok => {
                clearTimeout(t);
                resolve(ok);
            };
            const get = "[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64 + "'))";
            w.p.stdin.write('$list = ' + get + ' -split [char]10; ' + LOOP + "; 'INCA_DONE'\n");
        });
        if (!ok && !w.used) workerBad = true;
        if (ok) w.timer = setTimeout(() => w.kill(), 60000);
        return ok;
    };
    const run = workerChain.then(job, job);
    workerChain = run.catch(() => {});
    return run;
}

// A missing file is a no-op.
async function recycle(file) {
    if (!file || !exists(file)) return false;
    if (platform === 'win32') return recycleWindows(file);
    return recycleFreedesktop(file);
}

// Many files, one PowerShell (Add-Type costs most of the time). Missing files are skipped.
// Result per file = whether it is gone afterwards (the caller checks).
async function recycleMany(files) {
    files = (files || []).filter(f => f && exists(f));
    if (platform !== 'win32') {
        for (const f of files) {
            try {
                await recycleFreedesktop(f);
            } catch (e) {}
        }
        return;
    }
    // one PowerShell per ~20000 characters of paths (an environment variable holds at most 32767)
    for (let i = 0; i < files.length; ) {
        let n = 0,
            len = 0;
        while (i + n < files.length && (n === 0 || len + files[i + n].length < 20000)) len += files[i + n++].length + 1;
        const part = files.slice(i, i + n);
        try {
            if (!(await viaWorker(part)))
                await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', DELETE_LIST], 120000, {
                    INCA_FILES: part.join('\n')
                });
        } catch (e) {}
        i += n;
    }
}

async function recycleWindows(file) {
    if (await viaWorker([String(file)])) return true;
    return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', DELETE_LIST], 0, {
        INCA_FILES: String(file)
    });
}

async function recycleFreedesktop(file) {
    const home = trashHome || process.env.XDG_DATA_HOME || path.join(process.env.HOME || '', '.local', 'share');
    const filesDir = path.join(home, 'Trash', 'files');
    const infoDir = path.join(home, 'Trash', 'info');
    fs.mkdirSync(filesDir, { recursive: true });
    fs.mkdirSync(infoDir, { recursive: true });
    const base = path.basename(file);
    let name = base,
        n = 1;
    while (exists(path.join(filesDir, name)) || exists(path.join(infoDir, name + '.trashinfo'))) {
        n += 1;
        const d = base.lastIndexOf('.');
        name = d > 0 ? base.slice(0, d) + '.' + n + base.slice(d) : base + '.' + n;
    }
    const abs = path.resolve(file);
    const d = new Date();
    const stamp =
        d.getFullYear() +
        '-' +
        pad(d.getMonth() + 1) +
        '-' +
        pad(d.getDate()) +
        'T' +
        pad(d.getHours()) +
        ':' +
        pad(d.getMinutes()) +
        ':' +
        pad(d.getSeconds());
    // Path is a URI-encoded absolute path per the freedesktop trash spec
    const info = '[Trash Info]\nPath=' + encodeURI(abs) + '\nDeletionDate=' + stamp + '\n';
    fs.writeFileSync(path.join(infoDir, name + '.trashinfo'), info);
    fs.renameSync(abs, path.join(filesDir, name));
    return true;
}

function pad(n) {
    return String(n).padStart(2, '0');
}

function run(cmd, args, timeoutMs, env) {
    return new Promise((resolve, reject) => {
        const p = spawnFn(cmd, args, { windowsHide: true, env: env ? { ...process.env, ...env } : process.env });
        if (timeoutMs) {
            const t = setTimeout(() => {
                try {
                    p.kill();
                } catch (e) {}
            }, timeoutMs);
            p.on('close', () => clearTimeout(t));
        }
        let err = '';
        if (p.stderr)
            p.stderr.on('data', d => {
                err += d;
            });
        p.on('error', reject);
        p.on('close', code => (code === 0 ? resolve(true) : reject(new Error(err.trim() || cmd + ' exit ' + code))));
    });
}

module.exports = { recycle, recycleMany, _setPlatform, _setSpawn, _setTrashHome };
