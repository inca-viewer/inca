// OSK helper link (Phase 12). inca-osk.exe is a tiny resident helper started elevated by a scheduled task
// ("Inca OSK", see osk-setup.cmd). Only an elevated process may move / close the Windows on-screen keyboard,
// so inca.exe (no longer Administrator) asks Node, and Node hands the request to the helper over http, like AhkLink:
//   helper     GET  /osk/poll                -> "id|open|x|y|run" / "id|close" / "id|toggle|x|y|run", or 204 after HOLD ms
//   helper     POST /osk/ack?id=N            body "ok" (or "fail ...") once it has done it
//   inca.exe   POST /osk/cmd?cmd=open&x=&y=&run=0|1   -> "ok" | "nohelper" | "timeout" | "bad"
//   anyone     GET  /osk/status              -> "present" | "absent"
// All of them need the X-Inca-Local: 1 header (a web page from another site cannot send it).
// "nohelper" tells inca.exe to fall back to its old direct run / WinMove / WinClose code.
const fs = require('fs');
const path = require('path');
const { INCA } = require('./paths');

const HOLD = Number(process.env.INCA_OSK_HOLD_MS) || 20000;		// a poll is answered 204 after this
const ACK = Number(process.env.INCA_OSK_ACK_MS) || 3000;		// helper has the command but did not answer
const GRACE = Number(process.env.INCA_OSK_GRACE_MS) || 5000;			// a helper counts as present this long after its last poll
const DELIVER = Number(process.env.INCA_OSK_DELIVER_MS) || 1500;	// nobody picked it up -> nohelper
const TRACE = path.join(INCA, 'cache', 'apps', 'node-trace.log');
let nextId = 1, lastPoll = 0;
const pollers = [];			// { res, timer }
const queue = [];			// entries waiting for a poll
const waiting = new Map();		// id -> entry

function log(what, ms, extra) {
    try {
        const d = new Date();
        fs.appendFileSync(TRACE, d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0')
            + '\tosk\t' + what + '\t' + (ms || 0) + 'ms\t' + JSON.stringify(String(extra || '')) + '\r\n');
    } catch (e) {}
}

const present = () => pollers.length > 0 || (lastPoll > 0 && Date.now() - lastPoll < HOLD + GRACE);

function dropPoller(p) {
    const i = pollers.indexOf(p);
    if (i >= 0) pollers.splice(i, 1);
    clearTimeout(p.timer);
}
function deliver(e, res) {
    e.delivered = true;
    clearTimeout(e.dtimer);
    e.atimer = setTimeout(() => finish(e, 'timeout'), ACK);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(e.id + '|' + e.line);
    lastPoll = Date.now();
}
function finish(e, result) {
    if (e.finished) return;
    e.finished = true;
    clearTimeout(e.dtimer); clearTimeout(e.atimer);
    waiting.delete(e.id);
    e.resolve(result);
}

function poll(req, res) {
    lastPoll = Date.now();
    while (queue.length) {
        const e = queue.shift();
        if (!e.finished) { deliver(e, res); return; }
    }
    const p = { res, timer: null };
    p.timer = setTimeout(() => { dropPoller(p); try { res.writeHead(204); res.end(); } catch (e) {} lastPoll = Date.now(); }, HOLD);
    req.on('close', () => dropPoller(p));
    pollers.push(p);
}

function ack(id, text) {
    lastPoll = Date.now();
    const e = waiting.get(Number(id));
    if (!e) return false;
    const t = String(text || '').replace(/^\uFEFF/, '').trim();
    finish(e, /^ok/i.test(t) ? 'ok' : 'fail');
    return true;
}

const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(-20000, Math.min(20000, n)) : d; };

// -> 'ok' | 'fail' | 'timeout' | 'nohelper' | 'bad'
function command(cmd, x, y, run) {
    cmd = String(cmd || '');
    if (!['open', 'close', 'toggle'].includes(cmd)) return Promise.resolve('bad');
    if (!present()) return Promise.resolve('nohelper');
    const line = cmd === 'close' ? 'close' : cmd + '|' + int(x, 0) + '|' + int(y, 0) + '|' + (String(run) === '0' ? 0 : 1);
    return new Promise(resolve => {
        const e = { id: nextId++, line, resolve, delivered: false, finished: false, dtimer: null, atimer: null };
        waiting.set(e.id, e);
        while (pollers.length) {
            const p = pollers.shift();
            clearTimeout(p.timer);
            if (p.res.destroyed || p.res.writableEnded) continue;
            deliver(e, p.res);
            return;
        }
        queue.push(e);
        e.dtimer = setTimeout(() => {
            if (e.delivered || e.finished) return;
            const i = queue.indexOf(e);
            if (i >= 0) queue.splice(i, 1);
            finish(e, 'nohelper');
        }, DELIVER);
    });
}

// -> true when the request was answered here
function route(req, res) {
    if (!req.url.startsWith('/osk/')) return false;
    const u = new URL(req.url, 'http://127.0.0.1');
    const send = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); };
    if (req.headers['x-inca-local'] !== '1') { send(403, 'off'); return true; }
    if (req.method === 'GET' && u.pathname === '/osk/poll') { poll(req, res); return true; }
    if (req.method === 'GET' && u.pathname === '/osk/status') { send(200, present() ? 'present' : 'absent'); return true; }
    if (req.method === 'POST' && u.pathname === '/osk/ack') {
        let body = '';
        req.setEncoding('utf8');
        req.on('data', c => { body += c; if (body.length > 1024) req.destroy(); });
        req.on('end', () => { const ok = ack(u.searchParams.get('id'), body); log(ok ? 'ack' : 'ack-late', 0, body); send(200, ok ? 'ok' : 'late'); });
        return true;
    }
    if (req.method === 'POST' && u.pathname === '/osk/cmd') {
        const t0 = Date.now(), q = u.searchParams;
        req.resume();
        command(q.get('cmd'), q.get('x'), q.get('y'), q.get('run')).then(r => {
            log('cmd-' + r, Date.now() - t0, [q.get('cmd'), q.get('x'), q.get('y'), q.get('run')].join(' '));
            send(200, r);
        });
        return true;
    }
    send(404, 'no');
    return true;
}

module.exports = { route, poll, ack, command, present, _state: () => ({ pollers: pollers.length, queue: queue.length, waiting: waiting.size, lastPoll }) };
