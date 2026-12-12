// AI tools: starting Chatterbox. Models are downloaded and installed from Setup (Voice models, lib/models.js).
// The AI tools (Python, Chatterbox, Parakeet) live in app\tools\ai, app\tools\python and app\tools\models.
//   installed -> Chatterbox is started once at Inca launch (inca.vbs --launch), hidden, and left running
//   missing   -> a Chatterbox voice or caption request only says so and points to Setup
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
const ready = () => require('./models').installed('runtime') && require('./models').installed('chatterbox');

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

// ---------- installed? (Setup installs; a missing model only says so) ----------
function ensureInstalled(need) {
    const m = require('./models');
    const id = need === 'srt' ? 'parakeet' : 'chatterbox';
    if (m.installed('runtime') && m.installed(id)) return Promise.resolve({ ok: true });
    const name = need === 'srt' ? 'Parakeet (captions)' : 'Chatterbox';
    return Promise.resolve({
        ok: false,
        why: 'not-installed',
        message: name + ' is not installed - download it in Setup, Voice models'
    });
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

// Qwen and Kitten: their servers (inca_ai.py serve --engine X) start on first use once Setup has installed them
const ENGINES = { qwen: ['Qwen', 8005], kitten: ['Kitten', 8006] };
const engines = {};
function ensureEngine(id) {
    if (engines[id]) return engines[id];
    engines[id] = (async () => {
        const [name, port] = ENGINES[id];
        if (await portOpen(port)) return { ok: true };
        const m = require('./models');
        if (!m.installed('runtime') || !m.installed(id))
            return { ok: false, message: name + ' is not installed - download it in Setup, Voice models' };
        const logFile = path.join(DATA, 'temp', id + '.log');
        const args = ['serve', '--engine', id];
        popup.set('starting ' + name + '...', { sticky: true });
        try {
            fs.mkdirSync(path.dirname(logFile), { recursive: true });
            if (isWin) {
                const inner =
                    'cmd.exe /c cd /d "' +
                    TOOLS +
                    '" && ai\\ai-env.bat ai\\inca_ai.py ' +
                    args.join(' ') +
                    ' > "' +
                    logFile +
                    '" 2>&1';
                spawnHiddenWin(inner, TOOLS, id + '-run.vbs');
            } else {
                const out = fs.openSync(logFile, 'a');
                const child = spawn(process.env.INCA_AI_PYTHON || 'python3', [path.join(AI(), 'inca_ai.py'), ...args], {
                    cwd: TOOLS,
                    detached: true,
                    stdio: ['ignore', out, out],
                    env: process.env
                });
                child.on('error', e => log(id + '-spawn-failed', 0, e && e.message));
                child.unref();
            }
        } catch (e) {
            popup.clear();
            log(id + '-spawn-failed', 0, e && e.message);
            return { ok: false, message: 'could not start ' + name };
        }
        const t0 = Date.now();
        while (Date.now() - t0 < START_MS) {
            if (await portOpen(port)) {
                popup.clear();
                log(id + '-start', Date.now() - t0, 'port ' + port);
                return { ok: true };
            }
            await new Promise(r => setTimeout(r, 500));
        }
        popup.clear();
        return { ok: false, message: name + ' did not start (see data\\temp\\' + id + '.log)' };
    })().finally(() => {
        delete engines[id];
    });
    return engines[id];
}

// inca.vbs --launch: start Chatterbox now (hidden, in the background) only if the tools are already installed.
// Do not prompt here. After a Setup install, ensure('tts') starts it on first use and leaves it running.
function startAtLaunch() {
    if (!ready()) {
        log('launch-skip', 0, 'not installed');
        return Promise.resolve({ ok: false, why: 'not-ready' });
    }
    log('launch', 0, 'Chatterbox (installed)');
    return ensureServer();
}

// need: 'tts' (install + Chatterbox server) or 'srt' (install only: captions run inca_ai.py srt one-shot)
async function ensure(need) {
    const r = await ensureInstalled(need);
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
    ensureEngine,
    startAtLaunch,
    ready,
    route,
    answer,
    confirm,
    portOpen,
    spawnHiddenWin,
    PORT
};
