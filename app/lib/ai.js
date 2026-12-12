// AI tools: first-run download, then starting Chatterbox.
// The AI tools (Python, Chatterbox, Parakeet) live in cache\apps\ai.
//   cache\apps\ai\ready exists    -> Chatterbox is started once at Inca launch (inca.vbs --launch), hidden, and left running
//   cache\apps\ai\declined exists -> no (delete that file to be asked again)
//   otherwise, the first Chatterbox voice or caption request asks "one-time download of about 7 GB ... Download now?"
//   as an in-page confirm (lib/popup.js -> java.js window.confirm -> POST /ai/answer).
//   No: write the 'declined' file. Yes: run ai\setup.bat -Yes in its own console, wait, then start Chatterbox and keep it.
// Chatterbox is `ai-env.bat inca_ai.py serve` (log cache\temp\chatterbox.log, port 8004), started the same way the old
// helper did: a hidden console the Python process inherits, so no DOS box.
// Node's windowsHide/CREATE_NO_WINDOW is deliberately not used for that spawn - a console-subsystem python.exe
// would then open a *new visible* console, which is what Keith saw, and the process often died after the request.
// Before starting, port 8004 is checked and reused if it already answers. The process is never stopped per request.
// Kitten and Qwen are NOT started here (they stay as they are: off). Zonos has its own loader (lib/zonos.js).
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { INCA, DATA, TOOLS, LOGS } = require('./paths');
const popup = require('./popup');

const AI = () => path.join(TOOLS, 'ai');
const PORT = () => Number(process.env.INCA_AI_PORT) || 8004;
const ANSWER_MS = Number(process.env.INCA_AI_ANSWER_MS) || 10 * 60 * 1000; // nobody answers the confirm: treated as No (not remembered)
const START_MS = Number(process.env.INCA_AI_START_MS) || 180000; // model load can take a while
const TRACE = path.join(LOGS, 'node-trace.log');
const isWin = process.platform === 'win32';
const MESSAGE =
    'Captions and voice cloning need a one-time download of about 7 GB (Python, Chatterbox and Parakeet). ' +
    'Everything stays inside the Inca folder.\n\nDownload now?';

function log(what, ms, extra) {
    try {
        const d = new Date();
        fs.appendFileSync(
            TRACE,
            d.toLocaleString('sv') +
                '.' +
                String(d.getMilliseconds()).padStart(3, '0') +
                '\tai\t' +
                what +
                '\t' +
                (ms || 0) +
                'ms\t' +
                JSON.stringify(String(extra || '')) +
                '\r\n'
        );
    } catch (e) {}
}
const exists = f => {
    try {
        return fs.existsSync(f);
    } catch (e) {
        return false;
    }
};
const ready = () => exists(path.join(AI(), 'ready'));

// ---------- the in-page Yes / No ----------
let pending = null; // { id, resolve, timer }
let nextId = 1;
function confirm(text) {
    return new Promise(resolve => {
        const id = nextId++;
        const timer = setTimeout(() => {
            if (pending && pending.id === id) {
                pending = null;
                popup.clearConfirm();
                resolve(null);
            }
        }, ANSWER_MS);
        pending = { id, resolve, timer };
        popup.askConfirm(id, text);
    });
}
function answer(id, yes) {
    // POST /ai/answer?id=N&yes=0|1
    if (!pending || pending.id !== Number(id)) return false;
    const p = pending;
    pending = null;
    clearTimeout(p.timer);
    popup.clearConfirm();
    p.resolve(!!yes);
    return true;
}

// ---------- install (AiReady) ----------
let installing = null;
async function runSetup() {
    const ai = AI();
    const cwd = path.join(TOOLS);
    return new Promise(resolve => {
        let p;
        try {
            if (isWin) {
                // own visible console: `start /wait` returns when setup.bat is finished
                const comspec = process.env.ComSpec || 'cmd.exe';
                p = spawn(
                    comspec,
                    ['/d', '/c', 'start "Inca voice tools" /wait "' + path.join(ai, 'setup.bat') + '" -Yes'],
                    { cwd, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: true }
                );
            } else p = spawn('sh', [path.join(ai, 'setup.sh'), '-Yes'], { cwd, stdio: 'ignore' });
        } catch (e) {
            log('setup-spawn-failed', 0, e && e.message);
            return resolve(false);
        }
        p.on('error', e => {
            log('setup-spawn-failed', 0, e && e.message);
            resolve(false);
        });
        p.on('exit', code => resolve(code));
    });
}

function ensureInstalled() {
    if (ready()) return Promise.resolve({ ok: true });
    if (installing) return installing;
    installing = (async () => {
        const ai = AI();
        if (exists(path.join(ai, 'declined')))
            return {
                ok: false,
                why: 'declined',
                message: 'voice tools were declined - delete app\\tools\\ai\\declined to be asked again'
            };
        const setup = path.join(ai, isWin ? 'setup.bat' : 'setup.sh');
        if (!exists(setup)) return { ok: false, why: 'no-ai-folder', message: 'AI tools not found (app\\tools\\ai)' };
        const yes = await confirm(MESSAGE);
        log('confirm', 0, yes === null ? 'no answer' : yes ? 'yes' : 'no');
        if (yes === null)
            return { ok: false, why: 'no-answer', message: 'voice tools: no answer to the download question' };
        if (!yes) {
            try {
                fs.writeFileSync(path.join(ai, 'declined'), '');
            } catch (e) {}
            return { ok: false, why: 'declined', message: 'voice tools declined' };
        }
        popup.set('installing voice tools (about 7 GB) - see the setup window', { sticky: true });
        const t0 = Date.now();
        const code = await runSetup();
        popup.clear();
        log('setup-done', Date.now() - t0, 'exit ' + code);
        if (!ready())
            return {
                ok: false,
                why: 'setup-failed',
                message: 'voice tools setup did not finish (no app\\tools\\ai\\ready)'
            };
        popup.set('voice tools ready', { ms: 2500 });
        return { ok: true };
    })().finally(() => {
        installing = null;
    });
    return installing;
}

// ---------- Chatterbox server ----------
function portOpen(port) {
    return new Promise(resolve => {
        const s = net.connect({ port, host: '127.0.0.1' });
        let done = false;
        const fin = r => {
            if (done) return;
            done = true;
            try {
                s.destroy();
            } catch (e) {}
            resolve(r);
        };
        s.setTimeout(800, () => fin(false));
        s.on('connect', () => fin(true));
        s.on('error', () => fin(false));
    });
}

// Same idea as inca.vbs: WshShell.Run with window style 0 (SW_HIDE).
// The child inherits a hidden console, so python.exe does not open a new visible DOS box.
// (Node's windowsHide flag is CREATE_NO_WINDOW, which leaves the child with no console - python then creates a visible one.)
function spawnHiddenWin(cmd, cwd, name) {
    const dir = path.join(DATA, 'temp');
    try {
        fs.mkdirSync(dir, { recursive: true });
    } catch (e) {}
    const vbs = path.join(dir, name || 'chatterbox-run.vbs');
    const quoted = '"' + String(cmd).replace(/"/g, '""') + '"';
    fs.writeFileSync(vbs, 'CreateObject("WScript.Shell").Run ' + quoted + ', 0, False\r\n');
    const child = spawn('wscript.exe', ['//nologo', vbs], { cwd, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return child;
}

let starting = null; // in-flight start, so two requests share one spawn
function ensureServer() {
    if (starting) return starting;
    starting = (async () => {
        const port = PORT();
        if (await portOpen(port)) {
            log('already-running', 0, 'port ' + port);
            return { ok: true, why: 'running' };
        }
        const cwd = path.join(TOOLS);
        const logFile = path.join(DATA, 'temp', 'chatterbox.log');
        try {
            fs.mkdirSync(path.dirname(logFile), { recursive: true });
        } catch (e) {}
        popup.set('starting the voice server...', { sticky: true });
        const t0 = Date.now();
        try {
            if (isWin) {
                // cmd /c cd /d ...\cache\apps && ai\ai-env.bat ai\inca_ai.py serve > log 2>&1, hidden
                const inner =
                    'cmd.exe /c cd /d "' + cwd + '" && ai\\ai-env.bat ai\\inca_ai.py serve > "' + logFile + '" 2>&1';
                spawnHiddenWin(inner, cwd);
            } else {
                const out = fs.openSync(logFile, 'a');
                const child = spawn(process.env.INCA_AI_PYTHON || 'python3', [path.join(AI(), 'inca_ai.py'), 'serve'], {
                    cwd,
                    detached: true,
                    stdio: ['ignore', out, out],
                    env: process.env
                });
                child.on('error', e => log('server-spawn-failed', 0, e && e.message));
                child.unref();
            }
        } catch (e) {
            popup.clear();
            log('server-spawn-failed', 0, e && e.message);
            return { ok: false, why: 'spawn-failed', message: 'could not start the voice server' };
        }
        while (Date.now() - t0 < START_MS) {
            if (await portOpen(port)) {
                popup.clear();
                log('server-start', Date.now() - t0, 'port ' + port);
                return { ok: true, why: 'started' };
            }
            await new Promise(r => setTimeout(r, 500));
        }
        popup.clear();
        log('server-timeout', Date.now() - t0, 'port ' + port);
        return { ok: false, why: 'timeout', message: 'voice server did not start (see data\\temp\\chatterbox.log)' };
    })().finally(() => {
        starting = null;
    });
    return starting;
}

// inca.vbs --launch: start Chatterbox now (hidden, in the background) only if the tools are already installed.
// Do not prompt here. After a first-time Yes install, ensure('tts') starts it and leaves it running.
function startAtLaunch() {
    if (!ready()) {
        log('launch-skip', 0, 'no ready file');
        return Promise.resolve({ ok: false, why: 'not-ready' });
    }
    log('launch', 0, 'Chatterbox (ready file present)');
    return ensureServer();
}

// need: 'tts' (install + Chatterbox server) or 'srt' (install only: captions run inca_ai.py srt one-shot)
async function ensure(need) {
    const r = await ensureInstalled();
    if (!r.ok) return r;
    if (need === 'tts') return ensureServer();
    return r;
}

// POST /ai/answer?id=N&yes=0|1  (X-Inca-Local header) -> true when answered here
function route(req, res) {
    if (!req.url.startsWith('/ai/')) return false;
    const u = new URL(req.url, 'http://127.0.0.1');
    const send = (code, text) => {
        res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(text);
    };
    if (req.method !== 'POST' || req.headers['x-inca-local'] !== '1') {
        send(403, 'off');
        return true;
    }
    if (u.pathname === '/ai/answer') {
        req.resume();
        send(200, answer(u.searchParams.get('id'), u.searchParams.get('yes') === '1') ? 'ok' : 'late');
        return true;
    }
    send(404, 'no');
    return true;
}

module.exports = {
    ensure,
    ensureInstalled,
    ensureServer,
    startAtLaunch,
    ready,
    route,
    answer,
    confirm,
    portOpen,
    spawnHiddenWin,
    MESSAGE,
    PORT
};
