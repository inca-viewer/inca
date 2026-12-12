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
const DELETE_LIST =
    "Add-Type -AssemblyName Microsoft.VisualBasic; $fs = [Microsoft.VisualBasic.FileIO.FileSystem]; foreach ($f in $env:INCA_FILES -split [char]10) { try { if (Test-Path -LiteralPath $f -PathType Container) { $fs::DeleteDirectory($f, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { $fs::DeleteFile($f, 'OnlyErrorDialogs', 'SendToRecycleBin') } } catch {} }";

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
        try {
            await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', DELETE_LIST], 120000, {
                INCA_FILES: files.slice(i, i + n).join('\n')
            });
        } catch (e) {}
        i += n;
    }
}

function recycleWindows(file) {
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
