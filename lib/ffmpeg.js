// ffmpeg / ffprobe runner. Uses cache\apps\ffmpeg.exe (or ffprobe.exe) when
// present (AHK's path), otherwise the same name on PATH.
// _setRun() lets tests intercept the command without a real ffmpeg.
// INCA_FFMPEG_LOG: record {bin,args} as JSON lines and touch the -y output.
// INCA_FFPROBE_STDOUT: returned as stdout for mocked probe calls.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { INCA } = require('./paths');

let runFn;

function binFor(name) {					// Phase 7: lib/platform.js (cache\apps\<name>.exe on Windows, cache/apps/<name> or PATH on Linux)
    return require('./platform').bin(name);
}

function bin() { return binFor('ffmpeg'); }
function probeBin() { return binFor('ffprobe'); }

function touchDashY(args) {
    const y = args.lastIndexOf('-y');
    if (y >= 0 && args[y + 1]) {
        const out = String(args[y + 1]).replace(/^file:/, '');
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, 'mock');
        return;
    }
    // some AHK commands put -y later, or use the last arg as output (concat, jpg)
    const last = args[args.length - 1];
    if (last && !String(last).startsWith('-') && args.includes('-y')) {
        const out = String(last).replace(/^file:/, '');
        try {
            fs.mkdirSync(path.dirname(out), { recursive: true });
            fs.writeFileSync(out, 'mock');
        } catch (e) {}
    }
}

function runCapture(exe, args, opts) {
    if (runFn) return runFn(exe, args, opts);
    if (process.env.INCA_FFMPEG_LOG) {
        fs.appendFileSync(process.env.INCA_FFMPEG_LOG, JSON.stringify({ bin: exe, args }) + String.fromCharCode(10));
        touchDashY(args);
        return Promise.resolve({ code: 0, err: '', stdout: process.env.INCA_FFPROBE_STDOUT || '' });
    }
    return new Promise((resolve, reject) => {
        // AHK RunWait does not pipe stdin to ffmpeg. A piped stdin can make CUDA/NVENC fail
        // (Node then falls back to libx264 CRF 23 — a larger file, poorer seeking).
        const o = Object.assign({ windowsHide: true, cwd: INCA, stdio: ['ignore', 'pipe', 'pipe'] }, opts || {});
        const p = spawn(exe, args, o);
        let err = '', stdout = '';
        if (p.stderr) p.stderr.on('data', d => { err += d; });
        if (p.stdout) p.stdout.on('data', d => { stdout += d; });
        p.on('error', reject);
        p.on('close', code => resolve({ code, err, stdout }));
    });
}

function run(args) { return runCapture(bin(), args); }
function probe(args) { return runCapture(probeBin(), args); }

function _setRun(fn) { runFn = fn; }

module.exports = { bin, probeBin, run, probe, runCapture, _setRun };
