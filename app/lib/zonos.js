// Zonos voice (ZONOS3-Mini, Zyphra, Apache-2.0): starts its voice server on first use.
//   app\tools\models\zonos3-mini   the model, about 2.4 GB, downloaded from Setup (Voice models; lib/models.js)
//   app\tools\ai\zonos.py          the server: ai\ai-env.bat ai\zonos.py, port 8007, log data\temp\zonos.log
// It runs on the voice runtime Python (torch, transformers, soundfile). Nothing goes outside the Inca folder.
// Not installed: the menu click only says so and points to Setup. The server is left running (stopped by Quit).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { DATA, TOOLS } = require('./paths');
const popup = require('./popup');
const ai = require('./ai');

const PORT = 8007;
const START_MS = 300000; // model load + warm-up

function start() {
    const logFile = path.join(DATA, 'temp', 'zonos.log');
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    if (process.platform === 'win32')
        ai.spawnHiddenWin(
            'cmd.exe /c cd /d "' + TOOLS + '" && ai\\ai-env.bat ai\\zonos.py > "' + logFile + '" 2>&1',
            TOOLS,
            'zonos-run.vbs'
        );
    else {
        const out = fs.openSync(logFile, 'w');
        spawn(process.env.INCA_AI_PYTHON || 'python3', [path.join(TOOLS, 'ai', 'zonos.py')], {
            cwd: TOOLS,
            detached: true,
            stdio: ['ignore', out, out]
        }).unref();
    }
}

async function run() {
    if (await ai.portOpen(PORT)) return { ok: true };
    if (!require('./models').installed('zonos'))
        return { ok: false, message: 'Zonos is not installed - download it in Setup, Voice models' };
    popup.set('starting Zonos...', { sticky: true });
    start();
    for (const t0 = Date.now(); Date.now() - t0 < START_MS; await new Promise(r => setTimeout(r, 500)))
        if (await ai.portOpen(PORT)) return (popup.clear(), { ok: true });
    popup.clear();
    return { ok: false, message: 'Zonos did not start (see data\\temp\\zonos.log)' };
}

let busy = null; // one start at a time
function ensure() {
    return busy || (busy = run().finally(() => (busy = null)));
}

module.exports = { ensure, PORT };
