// Zonos voice (ZONOS3-Mini, Zyphra, Apache-2.0): first-use download, then starting its voice server.
//   app\tools\models\zonos3-mini   the model, about 2.4 GB (Zyphra/ZONOS3-Mini-hf at a pinned revision)
//   app\tools\ai\zonos.py          the server: ai\ai-env.bat ai\zonos.py, port 8007, log data\temp\zonos.log
// It runs on the voice tools Python that Chatterbox installed (torch, transformers, soundfile), so nothing new is
// installed and nothing goes outside the Inca folder. When the voice tools are missing their own question comes first.
// The first Zonos request asks "one-time download of about 2.4 GB ... Download now?" (No writes zonos3-mini\declined).
// Each file goes to *.part (a broken download resumes on the next try), is size + sha256 checked, then renamed.
// The server is started on first use and left running (stopped by Quit). Remove: delete models\zonos3-mini.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { DATA, TOOLS } = require('./paths');
const popup = require('./popup');
const ai = require('./ai');

const PORT = 8007;
const START_MS = 300000; // model load + warm-up
const DIR = () => path.join(TOOLS, 'models', 'zonos3-mini');
const BASE = 'https://huggingface.co/Zyphra/ZONOS3-Mini-hf/resolve/e39d30df560125d9c434acd5cb0e83e4c2d64e0d/';
const FILES = [
    ['config.json', 6717, '8240d4ec52fa0403e1685c700df17e01d707888d962fcfa401edde0a62ac569b'],
    ['configuration_zonos3.py', 5452, 'a2f068eee6e4d4b85afdc219f3e74511026f5d804e5fb5d67223a7add656c0b0'],
    ['modeling_zonos3.py', 73199, 'ef938e3338d3d379ec62cbf3fb5d7d9f3eca5413eac4038d881b342e94c9f812'],
    ['special_tokens_map.json', 131, 'b500bca2c6aea722aed62e446af2a230c6a92c1d05f92a53a2a43f9a327b954b'],
    ['tokenizer.json', 561504, '065373b77939d79e27d86300c7c9112da8dcd7f36bd949fa658a7550ffdbfed0'],
    ['tokenizer_config.json', 1355, '69bcf7601b2687e22a4f5519e32c5f89550f176fe69fb489f3d51b9a73b20411'],
    ['voices.json', 3064, 'e38c9517b995a3ac952adaef462a18271cacd359448ed57d9a9a6ee22b1e8174'],
    ['voices.safetensors', 239960, 'da2377fb4c530dda80ae7aba71be99f032fa33377b447cbac706e376ce972c0b'],
    ['model.safetensors', 2393730512, '2d84a7b35c8e8bd4e962de84616285cf46ced398df016d7391f8cd2324985cb3']
];
const TOTAL = FILES.reduce((a, f) => a + f[1], 0);
const MESSAGE =
    'Zonos voice needs a one-time download of about 2.4 GB (the ZONOS3-Mini model). ' +
    'It stays inside the Inca folder (app\\tools\\models\\zonos3-mini).\n\nDownload now?';
const size = f => {
    try {
        return fs.statSync(f).size;
    } catch (e) {
        return -1;
    }
};
const ready = () => FILES.every(([f, n]) => size(path.join(DIR(), f)) === n);

async function getFile([name, want, sha]) {
    const dest = path.join(DIR(), name);
    const part = dest + '.part';
    if (size(dest) === want) return;
    for (let tries = 1; size(part) !== want; tries++) {
        let have = Math.max(0, size(part));
        if (have > want) fs.rmSync(part), (have = 0);
        try {
            const res = await fetch(BASE + name, { headers: have ? { Range: 'bytes=' + have + '-' } : {} });
            if (res.status === 200) have = 0; // the server did not resume: start the file again
            else if (res.status !== 206) throw new Error('http ' + res.status);
            await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part, { flags: have ? 'a' : 'w' }));
        } catch (e) {
            if (tries >= 5) throw new Error(name + ': ' + e.message);
            await new Promise(r => setTimeout(r, 5000));
        }
    }
    const h = crypto.createHash('sha256');
    for await (const c of fs.createReadStream(part)) h.update(c);
    if (h.digest('hex') !== sha) {
        fs.rmSync(part);
        throw new Error(name + ' failed its sha256 check');
    }
    fs.renameSync(part, dest);
}

async function download() {
    fs.mkdirSync(DIR(), { recursive: true });
    let base = 0;
    let part = '';
    const show = () =>
        popup.set('downloading Zonos ' + Math.floor(((base + Math.max(0, size(part))) / TOTAL) * 100) + '%', {
            sticky: true
        });
    const timer = setInterval(show, 1000);
    try {
        for (const f of FILES) {
            part = path.join(DIR(), f[0]) + '.part';
            await getFile(f);
            base += f[1];
        }
    } finally {
        clearInterval(timer);
        popup.clear();
    }
}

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
    const tools = await ai.ensureInstalled(); // the voice tools Python (asks once when missing)
    if (!tools.ok) return tools;
    if (!ready()) {
        if (size(path.join(DIR(), 'declined')) >= 0)
            return { ok: false, message: 'Zonos was declined - delete app\\tools\\models\\zonos3-mini to be asked again' };
        const yes = await ai.confirm(MESSAGE);
        if (!yes) {
            if (yes === false) {
                fs.mkdirSync(DIR(), { recursive: true });
                fs.writeFileSync(path.join(DIR(), 'declined'), '');
            }
            return { ok: false, message: 'Zonos download declined' };
        }
        try {
            await download();
        } catch (e) {
            popup.clear();
            return { ok: false, message: 'Zonos download stopped (' + e.message + ') - try again to resume' };
        }
    }
    popup.set('starting Zonos...', { sticky: true });
    start();
    for (const t0 = Date.now(); Date.now() - t0 < START_MS; await new Promise(r => setTimeout(r, 500)))
        if (await ai.portOpen(PORT)) return popup.clear(), { ok: true };
    popup.clear();
    return { ok: false, message: 'Zonos did not start (see data\\temp\\zonos.log)' };
}

let busy = null; // one download / start at a time
function ensure() {
    return busy || (busy = run().finally(() => (busy = null)));
}

module.exports = { ensure, ready, PORT };
