// Voice models for Setup: one downloader + installer for Chatterbox, Qwen3, Kitten, Zonos3 and Parakeet.
// It does what ai\setup.bat, setup-qwen.bat and setup-kitten.bat did, from the same manifests into the same folders:
//   app\tools\ai\manifest*.json   every file's url, size and sha256 (pinned versions)
//   app\tools\ai\downloads        python, pip, torch and wheels (kept, as setup.bat did: a reinstall downloads nothing)
//   app\tools\python              the private Python 3.11 + PyTorch: the shared runtime, installed with the first model
//   app\tools\models\<dir>        each model's files
//   app\tools\ai\qwen-site, kitten-site   Qwen / Kitten packages (overlays only their own processes use)
// Each file goes to *.part (a break resumes), is size + sha256 checked, then renamed. Nothing is installed in Windows.
// One job at a time, in the background; Setup polls status(). Remove sends a model's folders to the Recycle Bin.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { TOOLS } = require('./paths');
const popup = require('./popup');

const isWin = process.platform === 'win32';
const AI = path.join(TOOLS, 'ai');
const MODELS = path.join(TOOLS, 'models');
const DL = path.join(AI, 'downloads');
const PY = isWin ? path.join(TOOLS, 'python', 'python.exe') : process.env.INCA_AI_PYTHON || 'python3';
const LOG = path.join(AI, 'setup-models.log');
const GB = n => (n / 1e9).toFixed(n < 1e9 ? 2 : 1) + ' GB';
const size = f => {
    try {
        return fs.statSync(f).size;
    } catch (e) {
        return -1;
    }
};
const has = f => size(f) >= 0;
const man = name => {
    try {
        return JSON.parse(fs.readFileSync(path.join(AI, name), 'utf8'));
    } catch (e) {
        return null;
    }
};
const at = (list, dir) => (list || []).map(item => ({ item, dir }));
const stamp = () => new Date().toISOString().slice(0, 19);
const mark = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, stamp() + ' ' + text + '\r\n');
};
const state = name => path.join(AI, 'state', name + '.done');
// torch build: the one already installed, else CUDA when an NVIDIA driver is present
const variant = () => {
    try {
        return fs.readFileSync(state('torch'), 'utf8').trim().split(' ').pop() === 'cpu' ? 'cpu' : 'cuda';
    } catch (e) {}
    return has(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe')) ? 'cuda' : 'cpu';
};

// ---------- one shared downloader ----------
async function getFile({ item, dir }) {
    const dest = path.join(dir, item.file);
    const part = dest + '.part';
    if (size(dest) === item.size) return;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    for (let tries = 1; size(part) !== item.size; tries++) {
        let have = Math.max(0, size(part));
        if (have > item.size) (fs.rmSync(part), (have = 0));
        try {
            const res = await fetch(item.url, { headers: have ? { Range: 'bytes=' + have + '-' } : {} });
            if (res.status === 200)
                have = 0; // the server did not resume: start the file again
            else if (res.status !== 206) throw new Error('http ' + res.status);
            await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part, { flags: have ? 'a' : 'w' }));
        } catch (e) {
            if (tries >= 5) throw new Error(item.file + ': ' + e.message);
            await new Promise(r => setTimeout(r, 5000));
        }
    }
    const h = crypto.createHash('sha256');
    for await (const c of fs.createReadStream(part)) h.update(c);
    if (h.digest('hex') !== item.sha256) {
        fs.rmSync(part);
        throw new Error(item.file + ' failed its sha256 check');
    }
    fs.renameSync(part, dest);
}

// python / pip / powershell, hidden, output to ai\setup-models.log
function run(cmd, args, cwd, extra) {
    return new Promise((resolve, reject) => {
        const env = { ...process.env, ...extra, PYTHONNOUSERSITE: '1', PIP_CONFIG_FILE: isWin ? 'NUL' : '/dev/null' };
        env.PIP_DISABLE_PIP_VERSION_CHECK = env.PIP_NO_INPUT = '1';
        env.TMP = env.TEMP = path.join(AI, 'tmp');
        for (const k of ['PYTHONPATH', 'PYTHONHOME', 'VIRTUAL_ENV', 'CONDA_PREFIX', 'PIP_USER']) delete env[k];
        fs.mkdirSync(env.TMP, { recursive: true });
        fs.appendFileSync(LOG, '> ' + [cmd, ...args].join(' ') + '\r\n');
        const out = fs.openSync(LOG, 'a');
        const p = spawn(cmd, args, { cwd: cwd || AI, env, windowsHide: true, stdio: ['ignore', out, out] });
        p.on('error', reject);
        p.on(
            'exit',
            code => (
                fs.closeSync(out),
                code ? reject(new Error(path.basename(cmd) + ' failed (see ai\\setup-models.log)')) : resolve()
            )
        );
    });
}
const pipLocal = (wheels, dir, extra) => {
    const req = path.join(AI, 'tmp', 'wheels.txt');
    fs.mkdirSync(path.dirname(req), { recursive: true });
    fs.writeFileSync(req, wheels.map(w => './' + w.file).join('\n'));
    return run(
        PY,
        ['-m', 'pip', 'install', '--no-index', '--no-deps', '--no-cache-dir', ...(extra || []), '-r', req],
        dir
    );
};
async function overlay(site, wheels, dir, check) {
    const staging = site + '.new';
    fs.rmSync(staging, { recursive: true, force: true });
    await pipLocal(wheels, dir, ['--target', staging]);
    if (check) check(staging);
    fs.rmSync(site, { recursive: true, force: true }); // an old half-install; a working one is never reinstalled
    fs.renameSync(staging, site);
}

// ---------- the models ----------
const M = {
    base: man('manifest.json'),
    qwen: man('manifest-qwen.json'),
    kitten: man('manifest-kitten.json'),
    zonos: man('manifest-zonos.json')
};
const filesOk = list => list.length > 0 && list.every(({ item, dir }) => size(path.join(dir, item.file)) === item.size);
const modelFiles = (m, key) =>
    m ? at((key ? m.models[key] : m.model).files, path.join(MODELS, (key ? m.models[key] : m.model).dir)) : [];
const kittenFiles = () => {
    const k = M.kitten;
    if (!k) return [];
    const dir = path.join(MODELS, k.model.dir);
    const packed = k.model.packed_weights;
    if (size(path.join(dir, packed.file)) !== packed.size) return at(k.model.files, dir);
    return at(k.model.files.filter(f => !/emb4/.test(f.file)).concat(packed), dir); // a -Packed install stays packed
};

const ITEMS = {
    runtime: {
        name: 'Voice runtime',
        note: 'Python 3.11 + PyTorch, shared by all models (installed with the first one)',
        files: () =>
            M.base
                ? at([M.base.python, M.base.pip].concat(M.base.torch[variant()]), DL).concat(
                      at(M.base.wheels, path.join(DL, 'wheels'))
                  )
                : [],
        installed: () => !isWin || (has(PY) && has(path.join(AI, 'ready'))),
        async install() {
            const pyDir = path.dirname(PY);
            if (!has(PY)) {
                fs.rmSync(pyDir, { recursive: true, force: true }); // half-extracted leftovers only (no python.exe)
                const zip = path.join(DL, M.base.python.file);
                await run(
                    'powershell.exe',
                    [
                        '-NoProfile',
                        '-NonInteractive',
                        '-Command',
                        'Expand-Archive -LiteralPath $env:Z -DestinationPath $env:D -Force'
                    ],
                    AI,
                    { Z: zip, D: pyDir }
                );
                fs.mkdirSync(path.join(pyDir, 'Lib', 'site-packages'), { recursive: true });
                const pth = fs.readdirSync(pyDir).find(f => /^python3.*\._pth$/.test(f));
                fs.writeFileSync(
                    path.join(pyDir, pth),
                    [pth.replace('._pth', '.zip'), '.', 'Lib\\site-packages', '..\\ai', 'import site', ''].join('\r\n')
                );
                mark(state('python'), 'ok');
            }
            if (!has(state('pip')) || !has(path.join(pyDir, 'Lib', 'site-packages', 'pip'))) {
                const whl = path.join(DL, M.base.pip.file); // pip runs from its own wheel to install itself (no PyPI)
                const boot =
                    "import sys, runpy; w = sys.argv[1]; sys.path.insert(0, w); sys.argv = [sys.argv[0]] + sys.argv[2:]; runpy.run_module('pip', run_name='__main__', alter_sys=True)";
                await run(PY, [
                    '-c',
                    boot,
                    whl,
                    'install',
                    '--no-index',
                    '--no-deps',
                    '--no-cache-dir',
                    '--force-reinstall',
                    whl
                ]);
                mark(state('pip'), 'ok');
            }
            const v = variant();
            if (!has(state('torch')) || fs.readFileSync(state('torch'), 'utf8').trim().split(' ').pop() !== v) {
                const whls = M.base.torch[v].map(t => path.join(DL, t.file));
                await run(PY, [
                    '-m',
                    'pip',
                    'install',
                    '--no-index',
                    '--no-deps',
                    '--no-cache-dir',
                    '--force-reinstall',
                    ...whls
                ]);
                mark(state('torch'), v);
            }
            if (!has(state('packages'))) {
                await pipLocal(M.base.wheels, path.join(DL, 'wheels'));
                await run(PY, ['-c', 'import torch, torchaudio, chatterbox.tts_turbo, onnx_asr, perth']);
                mark(state('packages'), 'ok');
            }
            mark(path.join(AI, 'ready'), v + ' torch-' + M.base.torch_version);
        }
    },
    chatterbox: {
        name: 'Chatterbox',
        note: 'Chatterbox Turbo: voice cloning, the main voice (English)',
        port: 8004,
        files: () => modelFiles(M.base, 'chatterbox'),
        installed() {
            return filesOk(this.files());
        },
        install: () => mark(state('models-chatterbox'), 'ok'),
        remove: () => [path.join(MODELS, 'chatterbox-turbo'), state('models-chatterbox')]
    },
    qwen: {
        name: 'Qwen3',
        note: 'Qwen3-TTS 0.6B: voice cloning, 10 languages',
        port: 8005,
        files: () => (M.qwen ? at(M.qwen.wheels, path.join(DL, 'qwen', 'wheels')).concat(modelFiles(M.qwen)) : []),
        installed() {
            return has(path.join(AI, 'qwen-site', 'qwen_tts')) && filesOk(modelFiles(M.qwen));
        },
        async install() {
            if (!has(path.join(AI, 'qwen-site', 'qwen_tts')))
                await overlay(path.join(AI, 'qwen-site'), M.qwen.wheels, path.join(DL, 'qwen', 'wheels'), staging =>
                    fs.copyFileSync(path.join(AI, 'qwen_sox_stub.py'), path.join(staging, 'sox.py'))
                );
            mark(state('qwen-packages'), 'ok');
            mark(state('qwen-model'), 'ok');
            mark(path.join(AI, 'qwen-ready'), 'qwen-tts 0.1.1 ' + M.qwen.model.repo);
        },
        remove: () => [
            path.join(AI, 'qwen-site'),
            path.join(MODELS, M.qwen.model.dir),
            path.join(AI, 'qwen-ready'),
            state('qwen-packages'),
            state('qwen-model')
        ]
    },
    kitten: {
        name: 'Kitten',
        note: 'Kitten TTS 2: voice cloning; uses part of Chatterbox, so it comes with it',
        port: 8006,
        needs: ['chatterbox'],
        files: () => (M.kitten ? at(M.kitten.wheels, path.join(DL, 'kitten', 'wheels')).concat(kittenFiles()) : []),
        installed() {
            return has(path.join(AI, 'kitten-site', 'kittenml')) && filesOk(kittenFiles());
        },
        async install() {
            if (!has(path.join(AI, 'kitten-site', 'kittenml')))
                await overlay(path.join(AI, 'kitten-site'), M.kitten.wheels, path.join(DL, 'kitten', 'wheels'));
            mark(state('kitten-packages'), 'ok');
            mark(path.join(AI, 'kitten-ready'), 'kittenml 0.9.8 ' + M.kitten.model.repo + ' emb4');
        },
        remove: () => [
            path.join(AI, 'kitten-site'),
            path.join(MODELS, M.kitten.model.dir),
            path.join(AI, 'kitten-ready'),
            state('kitten-packages'),
            state('kitten-model-emb4'),
            state('kitten-model-packed')
        ]
    },
    zonos: {
        name: 'Zonos3',
        note: 'ZONOS3-Mini: voice cloning, 43 languages, 44 kHz',
        port: 8007,
        files: () => modelFiles(M.zonos),
        installed() {
            return filesOk(this.files());
        },
        remove: () => [path.join(MODELS, M.zonos.model.dir)]
    },
    parakeet: {
        name: 'Parakeet',
        note: 'Parakeet TDT 0.6B v3: speech to text for captions',
        files: () => modelFiles(M.base, 'parakeet'),
        installed() {
            return filesOk(this.files());
        },
        install: () => mark(state('models-parakeet'), 'ok'),
        remove: () => [path.join(MODELS, 'parakeet-tdt-0.6b-v3-int8'), state('models-parakeet')]
    }
};
for (const k in ITEMS) if (k !== 'runtime') ITEMS[k].needs = ['runtime'].concat(ITEMS[k].needs || []);
const MAN = { runtime: 'base', chatterbox: 'base', parakeet: 'base', qwen: 'qwen', kitten: 'kitten', zonos: 'zonos' };
const installed = id => !!(M[MAN[id]] && ITEMS[id].installed());
const anyInstalled = () => Object.keys(ITEMS).some(id => id !== 'runtime' && installed(id));
const left = id =>
    ITEMS[id].files().reduce((a, x) => a + (size(path.join(x.dir, x.item.file)) === x.item.size ? 0 : x.item.size), 0);

// ---------- the background job ----------
const job = { running: false, text: '', done: 0, total: 0, error: '' };
let part = '';
function plan(ids) {
    const out = [];
    const add = id => {
        if (!ITEMS[id] || out.includes(id) || installed(id)) return;
        for (const n of ITEMS[id].needs || []) add(n);
        out.push(id);
    };
    ids.forEach(add);
    return out;
}
function install(ids) {
    if (job.running) return false;
    const todo = plan(ids).filter(id => M[MAN[id]]);
    if (!todo.length) return false;
    Object.assign(job, { running: true, error: '', pct: 0, done: 0, total: todo.reduce((a, id) => a + left(id), 0) });
    const show = () => {
        const pct = job.total ? Math.floor(((job.done + Math.max(0, size(part))) / job.total) * 100) : 100;
        job.pct = Math.min(pct, 100);
        popup.set('voice models ' + job.pct + '% (' + job.text + ')', { sticky: true });
    };
    const timer = setInterval(show, 1000);
    (async () => {
        fs.appendFileSync(LOG, '\r\n===== ' + stamp() + ' install ' + todo.join(' ') + '\r\n');
        for (const id of todo) {
            const it = ITEMS[id];
            job.text = 'downloading ' + it.name;
            for (const f of it.files()) {
                part = path.join(f.dir, f.item.file) + '.part';
                const had = size(path.join(f.dir, f.item.file)) === f.item.size;
                await getFile(f);
                if (!had) job.done += f.item.size;
                part = '';
            }
            job.text = 'installing ' + it.name;
            if (it.install) await it.install();
        }
    })()
        .then(() => ((job.text = 'done'), (job.pct = 100), popup.set('voice models ready', { ms: 3000 })))
        .catch(e => ((job.error = e.message), popup.set('voice models: ' + e.message, { ms: 8000 })))
        .finally(
            () => (
                clearInterval(timer),
                (job.running = false),
                fs.appendFileSync(LOG, stamp() + ' ' + (job.error || 'ok') + '\r\n')
            )
        );
    return true;
}

// remove: stop its server, then its folders and markers to the Recycle Bin
async function remove(id) {
    const it = ITEMS[id];
    if (!it || !it.remove || job.running || !M[MAN[id]]) return false;
    const platform = require('./platform');
    for (const pid of it.port ? platform.portPids(it.port) : []) platform.killPid(pid);
    if (id === 'chatterbox' && installed('kitten')) await remove('kitten'); // Kitten needs Chatterbox's decoder
    await require('./recycle').recycleMany(it.remove());
    return !installed(id);
}

function status() {
    return {
        items: Object.keys(ITEMS).map(id => {
            const ok = !!M[MAN[id]];
            const total = ok ? ITEMS[id].files().reduce((a, x) => a + x.item.size, 0) : 0;
            return {
                id,
                name: ITEMS[id].name,
                note: ITEMS[id].note,
                size: total ? GB(total) : '',
                installed: installed(id),
                removable: !!ITEMS[id].remove,
                why: ok
                    ? ''
                    : 'manifest missing (app\\tools\\ai\\manifest' +
                      (MAN[id] === 'base' ? '' : '-' + MAN[id]) +
                      '.json)'
            };
        }),
        job: { running: job.running, text: job.text, pct: job.pct || 0, error: job.error }
    };
}

// first use: Setup opens by itself once when no model is installed (the marker remembers it was shown, so Skip sticks)
function firstUse() {
    const asked = path.join(MODELS, 'asked');
    if (anyInstalled() || has(asked)) return false;
    mark(asked, 'setup shown');
    return true;
}

module.exports = { status, install, remove, installed, firstUse, getFile, ITEMS };
