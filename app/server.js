const http = require('http');
const fs = require('fs');
const fsPromises = require('fs').promises;
const path = require('path');
const SCRIPT_DIR = path.dirname(__filename);
const LAYOUT = require('./lib/paths'); // inca root, app\tools, data, data\logs
const DRIVE_ROOT = LAYOUT.INCA; // /inca/... urls and the default drive letter

// ====================== Router + trace ======================
// Every /generate-html message is "#command#value#selected#address" (see inca() in java.js).
// A command is handled here in Node only if BOTH:
//   1. it is listed in data/node-cmds.txt (one name per line, ; or # starts a comment), and
//   2. a handler for it is registered in `handlers` below.
// A line like Ffmpeg:myJpg enables only that Ffmpeg sub-job; the Ffmpeg handler
// still runs, then returns null (left to the helper) if the sub-job is not enabled. voiceNorm is not a
// browser command — it only switches /generate-voice's loudnorm off execSync.
// Every command with a Node handler is always on. data/node-cmds.txt is optional:
// if it is missing, nothing changes; if it is present, only `voiceNorm` is still read from it.
// inca.exe (the input helper) only keeps input hooks and text keystrokes.

try {
    fs.mkdirSync(LAYOUT.LOGS, { recursive: true });
} catch (e) {} // fresh install: data\logs may not exist yet
for (const d of ['fav', 'music']) {
    try {
        fs.mkdirSync(path.join(LAYOUT.INCA, d), { recursive: true });
    } catch (e) {}
} // fresh install / folder deleted: inca\fav and inca\music must exist
const NODE_CMDS_FILE = path.join(LAYOUT.DATA, 'node-cmds.txt');
const TRACE_FILE = path.join(LAYOUT.LOGS, 'node-trace.log'); // not data/temp - inca.exe wipes that on start
const BOOT_FILE = path.join(LAYOUT.LOGS, 'node-boot.log'); // written first, never a file the helper also writes
const TRACE_MAX_BYTES = 5 * 1024 * 1024; // then rotated to node-trace.old.log
const READY_FILE = path.join(LAYOUT.DATA, 'node-ready.txt');

function stamp() {
    const d = new Date();
    return d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0');
}
function bootLine(step, detail) {
    // sync, own file: must not share node-trace.log with inca.exe
    try {
        const text = JSON.stringify(String(detail ?? '').slice(0, 400));
        fs.appendFileSync(
            BOOT_FILE,
            `${stamp()}\tnode\tstartup\t${step}\t${Math.round(process.uptime() * 1000)}ms\t${text}\r\n`
        );
    } catch (e) {}
}
let traceChain = Promise.resolve();
function writeTraceLine(route, command, ms, result) {
    // may be sync inside the chain; never called on the listen path before ready
    try {
        let size = 0;
        try {
            size = fs.statSync(TRACE_FILE).size;
        } catch (e) {}
        if (size > TRACE_MAX_BYTES) fs.renameSync(TRACE_FILE, path.join(LAYOUT.LOGS, 'node-trace.old.log'));
        const text = JSON.stringify(
            String(result ?? '')
                .replace(/^\uFEFF/, '')
                .slice(0, 200)
        );
        fs.appendFileSync(TRACE_FILE, `${stamp()}\t${route}\t${command}\t${ms}ms\t${text}\r\n`);
    } catch (e) {}
}
function trace(route, command, ms, result) {
    // queue: a stuck/locked node-trace.log must not delay listen or node-ready
    const r = route,
        c = command,
        m = ms,
        d = result;
    traceChain = traceChain.then(() => writeTraceLine(r, c, m, d)).catch(() => {});
}

let httpOpen = 0;
function shortUrl(u) {
    const s = String(u || '').split('?')[0];
    if (!s || s === '/' || s.toLowerCase() === '/null') return '/';
    if (/css\.css$/i.test(s)) return 'css.css';
    return s.length > 80 ? s.slice(0, 80) + '…' : s;
}
const STATIC =
    /\.(mp4|webm|mkv|mov|m4v|avi|mp3|m4a|wav|ogg|flac|jpe?g|png|gif|webp|svg|ico|js|woff2?|ttf|vtt|srt|txt|json|pdf)$/i;
function isQuiet(url) {
    // not logged on arrival: the helper's long-poll, the page's /popup poll, the job-status poll, and plain asset files
    const s = String(url || '').split('?')[0];
    return s === '/ahk/poll' || s === '/popup' || s.startsWith('/ahk/') || s === '/job-status' || STATIC.test(s);
}
// Tab pages keep their old URL, <inca>/cache/html/<folder>.htm (inca.exe's highlight search opens it too), but since batch 78
// there is no file: Node builds the page on each request with the current settings.ini (MenuBottom, WheelDir), so setup
// changes show on the next reload without rewriting anything.
const TAB_PAGES = (path.join(LAYOUT.DATA, 'html') + path.sep).toLowerCase();
function isTabPage(filePath) {
    const f = String(filePath || '').toLowerCase();
    return f.startsWith(TAB_PAGES) && f.endsWith('.htm') && !/[\\/]/.test(f.slice(TAB_PAGES.length));
}
// Page prefs from data\settings.json (lib/settings.js) go into each tab page as it is served, so an F5 or a
// return to the page always shows the latest zoom, width, speed, pitch and mute. Any problem: the page is served without them
// (java.js then uses the browser's old values), never an error page.
function withPrefs(body) {
    if (!body.includes("<body id='myBody'")) return body;
    body = body.replace(/^\uFEFF/, '');
    const line = body.split(/\r?\n/)[0];
    // the header comment is only for Node (page identity); the browser never needs it
    if (line.startsWith('<!--')) body = body.slice(line.length).replace(/^\r?\n/, '');
    try {
        const S = require('./lib/settings');
        const id = line.startsWith('<!--') ? require('./lib/nav')._pageIdentity(LAYOUT.parseTabComment(line)) : '';
        const data = { id, global: S.getGlobal(), folder: S.getFolder(id) };
        const tag = "<script id='incaPrefs' type='application/json'>" + S.jsonScript(data) + '</script>\n';
        const i = body.lastIndexOf('</body>');
        return i < 0 ? body : body.slice(0, i) + tag + body.slice(i);
    } catch (e) {
        logError('settings inject', e);
        return body;
    }
}
function attachHttpTrace(req, res) {
    const t0 = Date.now();
    httpOpen++;
    const method = req.method || '';
    const url = req.url || '';
    const quiet = isQuiet(url);
    const dest = String((req.headers && req.headers['sec-fetch-dest']) || '');
    if (!quiet)
        trace('http', 'arrive', 0, method + ' ' + shortUrl(url) + ' dest=' + (dest || '-') + ' open=' + httpOpen);
    let done = false;
    const end = () => {
        if (done) return;
        done = true;
        httpOpen--;
        const ms = Date.now() - t0;
        if (ms > (quiet ? 2000 : 200) && !['/ahk/poll', '/job-status'].includes(String(url).split('?')[0]))
            trace(
                'http',
                'slow',
                ms,
                method +
                    ' ' +
                    shortUrl(url) +
                    ' status=' +
                    (res.statusCode || 0) +
                    ' dest=' +
                    (dest || '-') +
                    ' open=' +
                    httpOpen
            );
    };
    res.on('finish', end);
    res.on('close', end);
}
function watchEventLoop() {
    let last = Date.now();
    const iv = setInterval(() => {
        const now = Date.now();
        const lag = now - last - 1000;
        if (lag > 500) trace('loop', 'lag', lag, 'open=' + httpOpen);
        last = now;
    }, 1000);
    iv.unref();
}

bootLine(
    'process-start',
    'pid=' +
        process.pid +
        ' cwd=' +
        process.cwd() +
        ' script=' +
        __filename +
        ' node=' +
        process.version +
        ' argv=' +
        process.argv.join(' ')
);
trace(
    'startup',
    'process-start',
    Math.round(process.uptime() * 1000),
    'pid=' + process.pid + ' cwd=' + process.cwd() + ' script=' + __filename + ' node=' + process.version
);

let handlers, nav, fileops, host, platform, folderFromHeader, queue, ffmpegLib, ahkLink, lifecycle, popup, ai;
try {
    handlers = require('./lib/handlers'); // command -> async (msg, req) => reply text, or null = let the helper do it
    nav = require('./lib/nav'); // Page rendering
    Object.assign(handlers, nav.handlers);
    fileops = require('./lib/fileops');
    Object.assign(handlers, fileops.handlers); // File operations (always on)
    host = require('./lib/host'); // Standalone host (switch Host), Notepad / Settings / PathOpen
    Object.assign(handlers, host.handlers);
    platform = require('./lib/platform'); // Windows / Linux differences
    folderFromHeader = require('./lib/paths').folderFromHeader;
    queue = require('./lib/queue');
    popup = require('./lib/popup');
    ffmpegLib = require('./lib/ffmpeg');
    ahkLink = require('./lib/ahklink'); // AhkLink - inca.exe over http (no in.txt / out.txt files)
    ai = require('./lib/ai'); // AiReady in Node (first Chatterbox / caption use)
    lifecycle = require('./lib/lifecycle'); // /yt-dlp, /quit
    require('./lib/launch'); // --launch starts the input helper after listen
    bootLine('modules-loaded', 'uptime=' + Math.round(process.uptime() * 1000) + 'ms');
    trace('startup', 'modules-loaded', Math.round(process.uptime() * 1000), 'ok');
} catch (e) {
    bootLine('require-failed', (e && (e.stack || e.message)) || String(e));
    try {
        writeTraceLine(
            'startup',
            'require-failed',
            Math.round(process.uptime() * 1000),
            (e && (e.stack || e.message)) || String(e)
        );
    } catch (x) {}
    throw e;
}

process.on('uncaughtException', err => {
    bootLine('uncaughtException', (err && (err.stack || err.message)) || String(err));
    try {
        writeTraceLine(
            'startup',
            'uncaughtException',
            Math.round(process.uptime() * 1000),
            (err && (err.stack || err.message)) || String(err)
        );
    } catch (e) {}
    process.exit(1);
});
process.on('unhandledRejection', err => {
    bootLine('unhandledRejection', (err && (err.stack || err.message)) || String(err));
    try {
        writeTraceLine(
            'startup',
            'unhandledRejection',
            Math.round(process.uptime() * 1000),
            (err && (err.stack || err.message)) || String(err)
        );
    } catch (e) {}
});

function logError(where, err) {
    trace('error', where, 0, (err && (err.stack || err.message)) || String(err));
}

let cmdsCache = { mtimeMs: undefined, set: new Set() };

function loadNodeCmds() {
    try {
        const st = fs.statSync(NODE_CMDS_FILE);
        if (cmdsCache.mtimeMs === st.mtimeMs) return cmdsCache.set;
        const lines = fs
            .readFileSync(NODE_CMDS_FILE, 'utf8')
            .replace(/^\uFEFF/, '')
            .split(/\r?\n/);
        const set = new Set(lines.map(l => l.trim()).filter(l => l && !l.startsWith(';') && !l.startsWith('#')));
        cmdsCache = { mtimeMs: st.mtimeMs, set };
        return set;
    } catch (e) {
        if (e.code !== 'ENOENT') logError('node-cmds.txt', e);
        cmdsCache = { mtimeMs: undefined, set: new Set() };
        return cmdsCache.set; // missing file = nothing enabled
    }
}

function parseMessage(body) {
    // same split as the helper uses
    const raw = String(body ?? '')
        .replace(/^\uFEFF/, '')
        .replace(/\s+$/, '');
    const a = raw.split('#');
    if (a.length < 5 || a[0] !== '') return null; // anything unusual goes to the helper untouched
    return {
        command: String(a[1] || '').trim(),
        value: a[2].replace(/\u{1D307}/gu, '#'),
        selected: a[3],
        address: a.slice(4).join('#').trim()
    };
}

function sendReply(res, content, fromNode) {
    // fromNode: X-Inca-Node so java.js can arm a long-click follow-up
    const h = {};
    if (fromNode) h['X-Inca-Node'] = '1';
    let reply = String(content || '').replace(/^\uFEFF/, '');
    if (reply.startsWith('toast|page out of date')) {
        // never shown to the user (Keith); logged for diagnosis
        try {
            trace('stale-page', '', 0, reply);
        } catch (e) {}
        content = reply = '';
    }
    if (popup && reply.startsWith('toast|')) popup.set(reply.slice(6), { ms: 2000 });
    if (!content.trim()) {
        res.writeHead(200, h);
        res.end();
        return;
    }
    h['Content-Type'] = 'application/text; charset=utf-8';
    res.writeHead(200, h);
    res.end(content);
}

let ELEVENLABS_API_KEY = null;
let ELEVEN_MODEL = 'eleven_v3';
let VENICE_API_KEY = null;
let VENICE_MODEL = 'elevenlabs-tts-v3';
const voiceMap = new Map();

const keyFilePath = path.join(LAYOUT.DATA, 'elevenLabs_api.txt');

try {
    const content = fs.readFileSync(keyFilePath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let line of lines) {
        line = line.trim();
        if (!line || line.startsWith(';') || line.startsWith('#')) continue;
        const [key, value] = line.split('=').map(s => s.trim());
        if (!key || !value) continue;
        const k = key.toLowerCase();
        if (k === 'api') {
            ELEVENLABS_API_KEY = value;
        } else if (k === 'venice') {
            VENICE_API_KEY = value;
        } else if (k === 'model') {
            ELEVEN_MODEL = value; // eg eleven_V3
        } else {
            voiceMap.set(k, value); // e.g. Sarah, Tracy, Rachel → voice ID
        }
    }
} catch (e) {
    if (e.code !== 'ENOENT') logError('elevenLabs_api.txt', e);
}

process.on('uncaughtException', err => {
    logError('uncaughtException', err);
});
process.on('unhandledRejection', err => {
    logError('unhandledRejection', err);
});

// Pages and java.js bake in http://localhost:3000 ; the server listens on 127.0.0.1 only, and localhost
// may resolve to ::1. When the browser used 127.0.0.1 (or any other Host), rewrite so assets and POSTs match.
function requestOrigin(req) {
    const raw = String((req && req.headers && req.headers.host) || '').trim();
    if (!/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(raw)) return 'http://127.0.0.1:3000';
    return 'http://' + raw;
}
function rewriteLocalOrigin(text, req) {
    const origin = requestOrigin(req);
    return String(text).replace(/http:\/\/localhost:3000/gi, origin);
}

const server = http.createServer(async (req, res) => {
    attachHttpTrace(req, res);
    try {
        if (req.url === '/ahk/poll' || req.url.startsWith('/ahk/reply?')) {
            // Inca.exe only (custom header = no web page)
            if (req.headers['x-inca-local'] !== '1') {
                res.writeHead(403);
                res.end();
                return;
            }
            host.ahkSeen();
            if (req.method === 'GET' && req.url === '/ahk/poll') {
                ahkLink.poll(req, res);
                return;
            }
            if (req.method === 'POST') {
                let body = '';
                req.setEncoding('utf8');
                req.on('data', c => (body += c));
                req.on('end', () => {
                    const id = new URL(req.url, 'http://127.0.0.1').searchParams.get('id');
                    const ok = ahkLink.reply(id, body);
                    trace(ok ? 'ahk-reply' : 'ahk-reply-late', 'link', 0, body);
                    res.writeHead(200);
                    res.end(ok ? 'ok' : 'late');
                });
                return;
            }
            res.writeHead(405);
            res.end();
            return;
        }
        if (require('./lib/favicon').route(req, res)) return; // /favicon.ico + /favicon.png from data\icons (built-in icon if missing)
        if (ai.route(req, res)) return; // /ai/answer (in-page Yes / No)
        if (require('./lib/setup').route(req, res, nav)) return; // /setup (first run + settings)
        if (lifecycle.route(req, res, server)) return; // /yt-dlp, /quit (switches YtDlp, Quit)
        if (req.method === 'POST' && req.url === '/generate-voice') {
            let body = '';
            req.setEncoding('utf8');
            req.on('data', chunk => {
                body += chunk;
            });
            req.on('end', async () => {
                try {
                    const data = JSON.parse(body);
                    let { voiceName, text, provider, title: mediaTitle } = data;

                    if (!text) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: 'text is required' }));
                        return;
                    }
                    let buffer;
                    let finalVoiceName = voiceName;
                    if (['chatterbox', 'qwen', 'kitten', 'zonos'].includes(provider) && text) {
                        text = text
                            .replace(/\n+/g, '. ') // newlines → sentence break
                            .replace(/\s+/g, ' ') // normalize spaces
                            .replace(/\.\s*\./g, '.') // clean ".."
                            .trim();
                    }

                    // added reference_audio_path, format and max_reference_duration_sec to config.yaml
                    // chatterbox only uses wav, server.py commented out "import webbrowser"

                    if (['chatterbox', 'qwen', 'kitten', 'zonos'].includes(provider)) {
                        const refFilename = (voiceName || 'Clone') + '.mp3';
                        const voicePath = path.join(LAYOUT.DATA, 'voices', refFilename);
                        const fileBuffer = await fsPromises.readFile(voicePath);
                        const uploadForm = new FormData();
                        uploadForm.append('files', new Blob([fileBuffer], { type: 'audio/mpeg' }), refFilename);

                        if (!require('fs').existsSync(voicePath)) throw new Error(`voice not found: ${voicePath}`);
                        if (provider === 'chatterbox') {
                            // AiReady on demand (install question, then start the server)
                            const a = await ai.ensure('tts');
                            if (!a.ok) {
                                res.writeHead(503, { 'Content-Type': 'application/json' });
                                res.end(JSON.stringify({ error: a.message || 'voice server not available' }));
                                return;
                            }
                        }
                        if (provider === 'qwen' || provider === 'kitten') {
                            // installed in Setup, started on first use
                            const a = await ai.ensureEngine(provider);
                            if (!a.ok) {
                                res.writeHead(503, { 'Content-Type': 'application/json' });
                                res.end(JSON.stringify({ error: a.message || 'voice server not available' }));
                                return;
                            }
                        }
                        if (provider === 'zonos') {
                            // first use: download question (about 2.4 GB), then start the Zonos server
                            const z = await require('./lib/zonos').ensure();
                            if (!z.ok) {
                                res.writeHead(503, { 'Content-Type': 'application/json' });
                                res.end(JSON.stringify({ error: z.message || 'Zonos not available' }));
                                return;
                            }
                        }
                        const ttsRes = await fetch(
                            `http://127.0.0.1:${{ qwen: 8005, kitten: 8006, zonos: 8007 }[provider] || (ai && ai.PORT()) || 8004}/tts`,
                            {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ text, voice: voicePath })
                            }
                        );

                        if (!ttsRes.ok) {
                            const errText = await ttsRes.text();
                            throw new Error(`${provider} ${ttsRes.status}: ${errText}`);
                        }
                        buffer = Buffer.from(await ttsRes.arrayBuffer());
                    } else if (provider === 'elevenlabs' && ELEVENLABS_API_KEY) {
                        const voiceId = voiceMap.get(voiceName?.toLowerCase());
                        if (!voiceId) {
                            res.writeHead(400, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ error: `Voice "${voiceName}" not found in map` }));
                            return;
                        }

                        const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
                            method: 'POST',
                            headers: {
                                'xi-api-key': ELEVENLABS_API_KEY,
                                'Content-Type': 'application/json'
                            },
                            body: JSON.stringify({
                                text: text,
                                model_id: ELEVEN_MODEL,
                                output_format: 'mp3_44100_128'
                            })
                        });

                        if (!response.ok) throw new Error(`ElevenLabs ${response.status}: ${await response.text()}`);
                        buffer = Buffer.from(await response.arrayBuffer());
                    }

                    // ====================== Save file ======================

                    const clean = str => str.replace(/[\\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ');
                    const safeVoice = clean(finalVoiceName).slice(0, 20).trim();
                    let textSize = 36 - safeVoice.length;
                    const safeText = clean(text + ' QQQ')
                        .slice(0, textSize)
                        .replace(/\s+\S*$/, '')
                        .replace(/[.,;—…]+$/, '')
                        .trim();
                    const timestamp = new Date().toLocaleString('sv').replace(/:/g, '.');
                    const filename = `${safeVoice} - ${safeText} - ${timestamp}.mp3`;
                    const fullDir = path.join(LAYOUT.DATA, 'speech', mediaTitle.trim());
                    await fsPromises.mkdir(fullDir, { recursive: true });

                    if (['chatterbox', 'qwen', 'kitten', 'zonos'].includes(provider)) {
                        const tmp = path.join(fullDir, '_tmp.wav');
                        const norm = path.join(fullDir, '_norm.mp3');
                        await fsPromises.writeFile(tmp, buffer);
                        if (loadNodeCmds().has('voiceNorm')) {
                            // Async, same args, does not block other requests
                            const r = await ffmpegLib.run([
                                '-y',
                                '-i',
                                tmp,
                                '-af',
                                'loudnorm=I=-24:TP=-3:LRA=7:linear=true',
                                norm
                            ]);
                            if (r.code) throw new Error('voiceNorm ffmpeg failed');
                            buffer = await fsPromises.readFile(norm);
                        } else {
                            const ffmpeg = path.join(LAYOUT.TOOLS, 'ffmpeg.exe');
                            require('child_process').execSync(
                                `"${ffmpeg}" -y -i "${tmp}" -af "loudnorm=I=-24:TP=-3:LRA=7:linear=true" "${norm}"`
                            );
                            buffer = await fsPromises.readFile(norm);
                        }
                        fsPromises.unlink(tmp).catch(() => {});
                        fsPromises.unlink(norm).catch(() => {});
                    }

                    const filepath = path.join(fullDir, filename);
                    await fsPromises.writeFile(filepath, buffer);
                    const publicPath = mediaTitle
                        ? `/inca/cache/speech/${mediaTitle}/${filename}`
                        : `/inca/cache/speech/${filename}`;
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ path: publicPath, voiceName: finalVoiceName, filename }));
                } catch (err) {
                    logError('generate-voice', err);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: err.message }));
                }
            });
            return;
        }

        // ====================== ORIGINAL CODE ======================
        res.setHeader('Access-Control-Allow-Origin', '*');

        if (req.method === 'GET' && (req.url === '/job-status' || req.url.startsWith('/job-status?'))) {
            const u = new URL(req.url, 'http://127.0.0.1');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(queue.status(u.searchParams.get('id'))));
            return;
        }
        if (req.method === 'GET' && (req.url === '/media-probe' || req.url.startsWith('/media-probe?'))) {
            const u = new URL(req.url, 'http://127.0.0.1');
            const folder = folderFromHeader(req.headers['x-inca-folder']);
            const id = u.searchParams.get('id');
            let tags = { inca: false, loudnorm: false };
            try {
                tags = await require('./lib/media').probeMenuTags(folder, id);
            } catch (err) {
                logError('media-probe', err);
            }
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(tags));
            return;
        }
        if (req.method === 'GET' && (req.url === '/popup' || req.url.startsWith('/popup?'))) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify((popup || require('./lib/popup')).current()));
            return;
        }

        if (req.method === 'POST' && req.url === '/settings') {
            // a page pref changed: {"id":"dir:...","folder":{"view":12}} or {"global":{"mute":1}} (lib/settings.js checks every value)
            let body = '';
            req.setEncoding('utf8');
            req.on('data', chunk => {
                if (body.length < 100000) body += chunk;
            });
            req.on('end', () => {
                let ok = false;
                try {
                    ok = require('./lib/settings').update(JSON.parse(body));
                } catch (err) {
                    logError('settings', err);
                }
                res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
                res.end(ok ? 'ok' : 'not saved');
            });
            return;
        }

        if (req.method === 'POST' && req.url === '/generate-html') {
            let body = '';
            req.setEncoding('utf8');
            req.on('data', chunk => (body += chunk));
            req.on('end', async () => {
                try {
                    const t0 = Date.now();
                    const msg = parseMessage(body);
                    if (!server._firstRequest) {
                        // startup pin: first POST, after ready
                        server._firstRequest = true;
                        const det = (msg ? msg.command : '(unparsed)') + ' ' + String(body || '').slice(0, 80);
                        bootLine('first-request', det);
                        trace('startup', 'first-request', Math.round(process.uptime() * 1000), det);
                    }
                    if (msg) msg.folder = folderFromHeader(req.headers['x-inca-folder']); // tab's folder, from java.js
                    if (req.headers['x-inca-open'] !== undefined) host.ahkSeen(); // only inca.exe's NodePost sends it
                    const cmd = msg ? msg.command : '(unparsed)';
                    const enabled = loadNodeCmds(); // optional file: only voiceNorm still cares
                    if (msg) msg.enabled = enabled;
                    const cmdEnabled = Object.hasOwn(handlers, cmd) || (nav.SORTS && nav.SORTS.includes(cmd)); // Every handler is always on
                    if (msg && cmdEnabled && Object.hasOwn(handlers, cmd)) {
                        let reply;
                        try {
                            reply = await handlers[cmd](msg, req);
                        } catch (err) {
                            logError('handler ' + cmd, err);
                            trace('node-error', cmd, Date.now() - t0, err && err.message);
                            res.end(); // same as a helper timeout: empty reply
                            return;
                        }
                        if (reply !== null && reply !== undefined) {
                            sendReply(res, reply, true); // Node handled it (helper replies do not get this header)
                            trace('node', cmd, Date.now() - t0, reply);
                            return;
                        }
                        trace('node-declined', cmd, Date.now() - t0, ''); // handler passed it on to the helper
                    }
                    if (host.standalone()) {
                        // No inca.exe - say so at once
                        const r =
                            cmd === 'CutCopyPaste'
                                ? 'toast|use Ctrl+X / Ctrl+C / Ctrl+V'
                                : 'toast|' + cmd + ' needs inca.exe';
                        sendReply(res, r, true);
                        trace('standalone', cmd, Date.now() - t0, r);
                        return;
                    }
                    const route = msg && cmdEnabled && !Object.hasOwn(handlers, cmd) ? 'ahk(no-handler)' : 'ahk';
                    if (!ahkLink.active()) {
                        // no inca.exe polling: there is no file fallback any more
                        const r = 'toast|' + cmd + ' needs inca.exe';
                        sendReply(res, r, true);
                        trace(route + '-no-link', cmd, Date.now() - t0, r);
                        return;
                    }
                    const link = await ahkLink.send(body); // AhkLink: over http to inca.exe, reply comes back in the POST body
                    if (link.fallback) {
                        // inca.exe never picked it up
                        const r = 'toast|' + cmd + ' needs inca.exe';
                        sendReply(res, r, true);
                        trace(route + '-no-link', cmd, Date.now() - t0, 'inca.exe did not pick it up: ' + r);
                        return;
                    }
                    const ahkOut = String(link.out || '').replace(/^\uFEFF/, '');
                    if (!ahkOut.trim() || ahkOut.trim() === 'working') {
                        try {
                            res.end();
                        } catch (e) {}
                        trace(route + (link.out === null ? '-link-timeout' : '-link'), cmd, Date.now() - t0, '');
                        return;
                    }
                    if (msg && ahkOut.startsWith('render|')) {
                        // inca.exe changed files, Node rebuilds the page
                        let reply = '';
                        try {
                            reply = await nav.rerender(msg, ahkOut);
                        } catch (e) {
                            logError('rerender', e);
                        }
                        sendReply(res, reply || '', true);
                        trace(route + '-link+render', cmd, Date.now() - t0, reply);
                        return;
                    }
                    res.writeHead(200, { 'Content-Type': 'application/text; charset=utf-8' });
                    res.end(ahkOut);
                    trace(route + '-link', cmd, Date.now() - t0, ahkOut);
                } catch (err) {
                    logError('generate-html', err);
                    try {
                        res.end();
                    } catch (e) {}
                }
            });
            return;
        }

        let relativePath = decodeURIComponent(req.url.slice(1)).replace(/%20/g, ' ');
        if (/^inca[\\/]/i.test(relativePath)) relativePath = path.join(DRIVE_ROOT, relativePath.slice(5));

        if (!relativePath || relativePath === '/' || relativePath.toLowerCase() === 'null') {
            const dest = String((req.headers && req.headers['sec-fetch-dest']) || '');
            if (dest && dest !== 'document') {
                // poster="" and other subresources used to hit GET / and trigger a full re-render
                res.writeHead(204, { 'Cache-Control': 'no-store' });
                res.end();
                return;
            }
            if (host.hostMode()) {
                // GET / in host mode -> last folder/search, else Downloads
                try {
                    const st = await host.ensureStart(nav);
                    if (st && st.path) {
                        res.writeHead(302, { Location: st.path, 'Cache-Control': 'no-store' });
                        res.end();
                        return;
                    }
                } catch (e) {
                    logError('GET /', e);
                }
            }
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            res.end();
            return;
        }

        let filePath;
        if (process.platform !== 'win32') {
            // Restore the leading / that req.url.slice(1) removed, so /home and /workspace resolve
            const abs = relativePath.startsWith('/') ? relativePath : '/' + relativePath;
            filePath = platform.staticFile(abs);
        } else {
            let driveLetter = DRIVE_ROOT[0];
            if (/^[a-zA-Z]:/.test(relativePath)) {
                driveLetter = relativePath[0].toUpperCase();
                relativePath = relativePath.slice(2);
                relativePath = relativePath.replace(/^[\\/]/, '');
            }
            relativePath = relativePath.replace(/\//g, '\\');
            filePath = path.join(`${driveLetter}:\\`, relativePath);
            filePath = path.normalize(filePath).replace(/^(\.\.[\\\/])+/, '');

            if (!filePath.startsWith(`${driveLetter}:\\`)) {
                res.writeHead(400, { 'Content-Type': 'text/plain' });
                res.end('Invalid file path');
                return;
            }
            filePath = LAYOUT.physical(filePath); // old names: <inca>\cache\... -> data, java.js -> app\web, cache\apps -> app\tools
        }

        if (isTabPage(filePath)) {
            // .../cache/html/<folder>.htm: Node builds the page now (batch 78: no file is written or read)
            const dest = String((req.headers && req.headers['sec-fetch-dest']) || '');
            if (dest && dest !== 'document') {
                res.writeHead(204, { 'Cache-Control': 'no-store' }); // an empty poster/src resolving to the page URL
                res.end();
                return;
            }
            let body = null;
            const t0 = Date.now();
            try {
                body = await nav.serve(path.basename(filePath).slice(0, -4));
            } catch (e) {
                logError('page ' + req.url, e);
            }
            if (body == null) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end('Inca does not know this page any more - open the folder again');
                return;
            }
            const buf = Buffer.from(withPrefs(rewriteLocalOrigin(body, req)), 'utf8');
            res.writeHead(200, {
                'Content-Type': 'text/html',
                'Cache-Control': 'no-cache, no-store',
                'Content-Length': buf.length
            });
            res.end(buf);
            trace('page', 'built', Date.now() - t0, path.basename(filePath));
            return;
        }

        let stats = await fsPromises.stat(filePath);
        if (stats.isDirectory()) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Directory listing not allowed');
            return;
        }

        await fsPromises.access(filePath, fs.constants.R_OK);

        const fileSize = stats.size;
        const ext = path.extname(filePath).toLowerCase();
        const dest = String((req.headers && req.headers['sec-fetch-dest']) || '');
        if ((ext === '.htm' || ext === '.html') && dest && dest !== 'document') {
            // empty poster/src used to resolve to this page URL and GET the .htm as an image
            res.writeHead(204, { 'Cache-Control': 'no-store' });
            res.end();
            return;
        }

        const mimeTypes = {
            '.ico': 'image/x-icon',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.webp': 'image/webp',
            '.gif': 'image/gif',
            '.mp4': 'video/mp4',
            '.mov': 'video/quicktime',
            '.webm': 'video/webm',
            '.m4v': 'video/x-m4v',
            '.mvb': 'video/x-mvb',
            '.mp3': 'audio/mpeg',
            '.m4a': 'audio/mp4',
            '.pdf': 'application/pdf',
            '.txt': 'text/plain',
            '.rtf': 'application/rtf',
            '.doc': 'application/msword',
            '.epub': 'application/epub+zip',
            '.mobi': 'application/x-mobipocket-ebook',
            '.htm': 'text/html',
            '.html': 'text/html',
            '.js': 'application/javascript',
            '.css': 'text/css',
            '.ini': 'text/plain',
            '.ahk': 'text/plain',
            '.vtt': 'text/vtt',
            '.srt': 'text/plain',
            '.bat': 'text/plain',
            '.m3u': 'audio/x-mpegurl'
        };

        const contentType = mimeTypes[ext] || 'application/octet-stream';
        const headers = {
            'Accept-Ranges': 'bytes',
            'Content-Type': contentType,
            'Cache-Control': 'no-cache, no-store',
            'Content-Disposition': 'inline'
        };
        // java.js / css.css: allow revalidation (ETag) so a sort reload can reuse them the way a folder Path navigation does.
        // The .htm stays no-store so the new list is always fetched. no-store on the scripts made every Shuffle/Date
        // location.reload() re-download ~150 KB, a fixed lag even for a 2-item folder; Path felt instant because it
        // is address| (new URL, scripts often already in memory) not location.reload().
        if (ext === '.css' && path.basename(filePath).toLowerCase() === 'css.css') {
            // theme: settings.ini's BgHue/BgTint/FontSize appended as a :root block
            const theme = require('./lib/theme').css(require('./lib/render').loadSettings().config);
            const body = Buffer.from((await fsPromises.readFile(filePath, 'utf8')) + '\n' + theme + '\n', 'utf8');
            const etag =
                '"' +
                Math.round(stats.mtimeMs) +
                '-' +
                body.length +
                '-' +
                require('crypto').createHash('md5').update(theme).digest('hex').slice(0, 8) +
                '"';
            headers['Cache-Control'] = 'private, max-age=0, must-revalidate';
            headers['ETag'] = etag;
            if (req.headers['if-none-match'] === etag) {
                res.writeHead(304, headers);
                res.end();
                return;
            }
            headers['Content-Length'] = body.length;
            res.writeHead(200, headers);
            res.end(body);
            return;
        }
        if (ext === '.js' || ext === '.css') {
            const origin = ext === '.js' ? requestOrigin(req) : '';
            const etag = '"' + Math.round(stats.mtimeMs) + '-' + stats.size + (origin ? '-' + origin : '') + '"';
            headers['Cache-Control'] = 'private, max-age=0, must-revalidate';
            headers['ETag'] = etag;
            if (req.headers['if-none-match'] === etag) {
                res.writeHead(304, headers);
                res.end();
                return;
            }
        }

        if (ext === '.html' || ext === '.htm') {
            headers['Content-Type'] = 'text/html';
            headers['Content-Disposition'] = 'inline';
        }

        const rewrite = ext === '.htm' || ext === '.html' || ext === '.js'; // Localhost -> this request's Host
        if (rewrite) {
            let body = rewriteLocalOrigin(await fsPromises.readFile(filePath, 'utf8'), req);

            const buf = Buffer.from(body, 'utf8');
            headers['Content-Length'] = buf.length;
            res.writeHead(200, headers);
            res.end(buf);
            return;
        }

        if (req.headers.range) {
            const parts = req.headers.range.replace(/bytes=/, '').split('-');
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

            if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
                res.writeHead(416, { 'Content-Type': 'text/plain' });
                res.end('Requested Range Not Satisfiable');
                return;
            }

            const chunkSize = end - start + 1;
            headers['Content-Range'] = `bytes ${start}-${end}/${fileSize}`;
            headers['Content-Length'] = chunkSize;
            res.writeHead(206, headers);
            const stream = fs.createReadStream(filePath, { start, end });
            res.on('close', () => stream.destroy());
            stream.pipe(res);
        } else {
            headers['Content-Length'] = fileSize;
            res.writeHead(200, headers);
            const stream = fs.createReadStream(filePath);
            res.on('close', () => stream.destroy());
            stream.pipe(res);
        }
    } catch (err) {
        if (err.code !== 'ENOENT') logError('static ' + req.url, err);
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('File Not Found');
    }
});

function writeReady(why) {
    // inca.exe waits for this file; must be first in the listen callback
    try {
        fs.writeFileSync(READY_FILE, String(Date.now()));
        bootLine('node-ready', why + ' ' + READY_FILE);
        trace('startup', 'node-ready', Math.round(process.uptime() * 1000), why + ' ' + READY_FILE);
        return true;
    } catch (e) {
        bootLine('node-ready-failed', (e && e.message) + ' ' + READY_FILE);
        trace(
            'startup',
            'node-ready-failed',
            Math.round(process.uptime() * 1000),
            (e && (e.stack || e.message)) || String(e)
        );
        return false;
    }
}

function pidsOnPort(port) {
    // leftovers on 127.0.0.1:<port> (closing by process name only kills the first node.exe)
    const { spawnSync } = require('child_process');
    const found = [];
    const seen = new Set();
    const add = (pid, name) => {
        if (pid && pid !== process.pid && !seen.has(pid)) {
            seen.add(pid);
            found.push({ pid, name: name || '' });
        }
    };
    try {
        if (process.platform === 'win32') {
            const r = spawnSync('netstat', ['-ano', '-p', 'TCP'], {
                encoding: 'utf8',
                windowsHide: true,
                timeout: 5000
            });
            const re = new RegExp(':' + port + '\\s+\\S+\\s+LISTENING\\s+(\\d+)', 'i');
            const pids = new Set();
            for (const line of String(r.stdout || '').split(/\r?\n/)) {
                const m = re.exec(line);
                if (m && m[1] !== '0') pids.add(Number(m[1]));
            }
            pids.delete(process.pid);
            for (const pid of pids) {
                let name = '';
                try {
                    const t = spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], {
                        encoding: 'utf8',
                        windowsHide: true,
                        timeout: 3000
                    });
                    name = (/^"([^"]+)"/.exec(String(t.stdout || '').trim()) || [])[1] || '';
                } catch (e) {}
                add(pid, name);
            }
        } else {
            let r = spawnSync('ss', ['-ltnpH', 'sport = :' + port], { encoding: 'utf8', timeout: 5000 });
            for (const m of String(r.stdout || '').matchAll(/pid=(\d+)/g)) {
                let name = '';
                try {
                    name = require('path').basename(fs.readlinkSync('/proc/' + m[1] + '/exe'));
                } catch (e) {}
                add(Number(m[1]), name);
            }
            if (!found.length) {
                r = spawnSync('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-t'], {
                    encoding: 'utf8',
                    timeout: 5000
                });
                for (const pid of String(r.stdout || '')
                    .split(/\s+/)
                    .map(Number)
                    .filter(Boolean)) {
                    let name = '';
                    try {
                        name = require('path').basename(fs.readlinkSync('/proc/' + pid + '/exe'));
                    } catch (e) {}
                    add(pid, name);
                }
            }
        }
    } catch (e) {
        bootLine('port-scan-failed', (e && e.message) || String(e));
    }
    return found;
}

function isNodeProc(name) {
    return /^node(\.exe)?$/i.test(String(name || '').trim());
}

function killLeftoverNode(port) {
    // only node.exe / node holding our port, never some other program
    const { spawnSync } = require('child_process');
    const list = pidsOnPort(port);
    bootLine('port-holders', 'port=' + port + ' ' + JSON.stringify(list));
    trace('startup', 'port-holders', Math.round(process.uptime() * 1000), 'port=' + port + ' ' + JSON.stringify(list));
    let n = 0;
    for (const p of list) {
        if (!isNodeProc(p.name) && p.name !== '') continue;
        try {
            if (process.platform === 'win32')
                spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
            else process.kill(p.pid, 'SIGTERM');
            n++;
            bootLine('killed-leftover', 'pid=' + p.pid + ' name=' + p.name);
        } catch (e) {
            bootLine('kill-failed', 'pid=' + p.pid + ' ' + ((e && e.message) || e));
        }
    }
    return n;
}

let listenDone = false; // EADDRINUSE retry must not run launch / housekeep twice (same pid)
function onListening() {
    if (listenDone) return;
    listenDone = true;
    try {
        require('./lib/paths').ensureSettings();
    } catch (e) {} // ini.ini -> settings.ini once, if needed
    console.log('Server running on http://127.0.0.1:3000');
    writeReady('listen-ok pid=' + process.pid); // BEFORE any node-trace.log I/O or housekeep / watch
    bootLine('listening', 'pid=' + process.pid);
    trace('startup', 'listening', Math.round(process.uptime() * 1000), 'node booted, modules loaded, ready written');
    const launch = require('./lib/launch');
    if (launch.flagLaunch())
        launch.afterListen(nav).catch(e => logError('launch', e)); // Open/reuse the start page, then start the helper
    else host.onListen(nav).catch(e => logError('host', e)); // --host still opens the page without the helper (tests)
    setImmediate(() => {
        // housekeep + watch after ready, never delay the first render
        trace('housekeep', 'start', Math.round(process.uptime() * 1000), 'deferred');
        require('./lib/housekeep')
            .run()
            .then(hk => {
                if (hk) trace('housekeep', 'end', hk.ms, JSON.stringify(hk));
            })
            .catch(e => logError('housekeep', e));
        try {
            trace('watch', 'init', Math.round(process.uptime() * 1000), 'deferred');
            require('./lib/watch').init();
        } catch (e) {
            logError('watch', e);
        }
        watchEventLoop();
    });
}

function startListening(retries) {
    // tests rewrite the port in the listen() call below
    const onErr = err => {
        const port = (err && err.port) || 3000;
        server.removeAllListeners('listening'); // drop this attempt's listen callback so it cannot fire after a retry succeeds
        bootLine('listen-error', (err && err.code) + ' ' + (err && err.message) + ' retries=' + retries);
        trace(
            'startup',
            'listen-error',
            Math.round(process.uptime() * 1000),
            (err && err.code) + ' ' + (err && err.message) + ' retries=' + retries
        );
        if (err && err.code === 'EADDRINUSE' && retries > 0) {
            killLeftoverNode(port);
            setTimeout(() => startListening(retries - 1), 250);
            return;
        }
    };
    const onOk = () => {
        server.removeListener('error', onErr);
        onListening();
    };
    server.once('error', onErr);
    server.listen(3000, '127.0.0.1', onOk);
}
startListening(3);
