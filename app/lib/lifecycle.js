// YtDlp and Quit are always Node (no node-cmds.txt line).
//   YtDlp  POST /yt-dlp  body = url   -> cache\apps\yt-dlp(.exe) --no-mtime -P <Downloads> -f bestvideo+bestaudio <url>
//          (the input helper Find() sends the YouTube url here; Watch then indexes it)
//   Quit   POST /quit                 -> stop the AI servers (ports 8004-8007), inca.exe, then Node itself
// Both need the X-Inca-Local: 1 header: a web page from another site cannot send it without a CORS preflight,
// which this server never allows.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { INCA, P, LOGS } = require('./paths');
const platform = require('./platform');

const TRACE = path.join(LOGS, 'node-trace.log');
function log(what, extra) {
    try {
        const d = new Date();
        fs.appendFileSync(
            TRACE,
            d.toLocaleString('sv') +
                '.' +
                String(d.getMilliseconds()).padStart(3, '0') +
                '\tlife\t' +
                what +
                '\t0ms\t' +
                JSON.stringify(String(extra || '')) +
                '\r\n'
        );
    } catch (e) {}
}
const local = req => req.headers['x-inca-local'] === '1';

function ytdlp(url) {
    url = String(url || '').trim();
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(url) || url.length > 2000) return 'toast|not a url';
    if (process.env.INCA_YTDLP_LOG) {
        fs.appendFileSync(process.env.INCA_YTDLP_LOG, url + '\n');
        return 'toast|downloading';
    }
    try {
        const p = spawn(platform.bin('yt-dlp'), ['--no-mtime', '-P', P.downloads(), '-f', 'bestvideo+bestaudio', url], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            cwd: P.downloads()
        });
        p.on('error', e => log('yt-dlp failed', e.message));
        p.unref();
    } catch (e) {
        log('yt-dlp failed', e.message);
        return 'toast|yt-dlp failed';
    }
    log('yt-dlp', url);
    return 'toast|downloading';
}

async function quit(server) {
    log('quit', '');
    const killed = [];
    for (const port of [8004, 8005, 8006, 8007])
        for (const pid of platform.portPids(port)) {
            if (platform.killPid(pid)) killed.push(pid);
        }
    if (killed.length) log('quit ai', killed.join(' '));
    if (platform.incaRunning()) platform.closeInca();
    return killed;
}

// -> true when the request was answered here
function route(req, res, server) {
    const send = (code, text) => {
        res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(text);
    };
    if (req.url === '/yt-dlp') {
        if (req.method !== 'POST' || !local(req)) {
            send(403, 'off');
            return true;
        }
        let body = '';
        req.on('data', c => {
            body += c;
            if (body.length > 4096) req.destroy();
        });
        req.on('end', () => send(200, ytdlp(body)));
        return true;
    }
    if (req.url === '/quit') {
        if (req.method !== 'POST' || !local(req)) {
            send(403, 'off');
            return true;
        }
        quit(server).then(() => {
            send(200, 'bye');
            setTimeout(() => {
                try {
                    server.close();
                } catch (e) {}
                process.exit(0);
            }, 200).unref();
        });
        return true;
    }
    return false;
}

module.exports = { route, ytdlp, quit };
