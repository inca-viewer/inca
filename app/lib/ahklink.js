// AhkLink - Node talks to inca.exe over http. There are no in.txt / out.txt files any more.
// inca.exe (FastTimer -> AhkLink()) keeps one long-poll open: GET /ahk/poll. Node answers it with "id|#cmd#value#sel#addr"
// when a browser command needs inca.exe (text keystrokes, long-click open with PathOpen off, anything not ported),
// inca.exe runs Messages() and POSTs its reply (the global ahkOut, set with AhkReply()) to /ahk/reply?id=<id>.
// No poll seen (inca.exe closed / not started): send() resolves { fallback: true } and server.js answers with a
// 'toast|<cmd> needs inca.exe' - there is no file relay.

const fs = require('fs');
const path = require('path');
const { LOGS } = require('./paths');
const TRACE = path.join(LOGS, 'node-trace.log');

const HOLD = Number(process.env.INCA_AHKLINK_HOLD_MS) || 20000; // a poll is answered empty after this
const DELIVER = Number(process.env.INCA_AHKLINK_DELIVER_MS) || 3000; // not picked up in time -> { fallback: true } (toast)
const REPLY = Number(process.env.INCA_AHKLINK_REPLY_MS) || 15000; // inca.exe took it but did not answer
let nextId = 1,
    lastPoll = 0;

function cmdOf(body) {
    return String(body || '').split('#')[1] || '';
}
function log(what, ms, detail) {
    try {
        const d = new Date();
        const stamp = d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0');
        fs.appendFileSync(
            TRACE,
            stamp + '\tahk\t' + what + '\t' + ms + 'ms\t' + JSON.stringify(String(detail || '')) + '\r\n'
        );
    } catch (e) {}
}

const pollers = []; // { res, timer }
const queue = []; // messages waiting for a poll
const waiting = new Map(); // id -> entry

const connected = () => pollers.length > 0 || (lastPoll > 0 && Date.now() - lastPoll < HOLD + 5000);
const active = () => connected(); // Always on (no node-cmds.txt line)

function dropPoller(p) {
    const i = pollers.indexOf(p);
    if (i >= 0) pollers.splice(i, 1);
    clearTimeout(p.timer);
}
function deliver(e, res) {
    e.delivered = true;
    clearTimeout(e.dtimer);
    e.rtimer = setTimeout(() => finish(e, null), REPLY);
    log('deliver', 0, cmdOf(e.body) + ' id=' + e.id);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(e.id + '|' + e.body);
    lastPoll = Date.now();
}
function finish(e, out) {
    if (e.finished) return;
    e.finished = true;
    clearTimeout(e.dtimer);
    clearTimeout(e.rtimer);
    waiting.delete(e.id);
    if (out === null) log('timeout', REPLY, cmdOf(e.body) + ' id=' + e.id);
    e.resolve({ out, fallback: false });
}

// GET /ahk/poll from inca.exe
function poll(req, res) {
    lastPoll = Date.now();
    if (queue.length) {
        deliver(queue.shift(), res);
        return;
    }
    const p = { res, timer: null };
    p.timer = setTimeout(() => {
        dropPoller(p);
        try {
            res.writeHead(204);
            res.end();
        } catch (e) {}
        lastPoll = Date.now();
    }, HOLD);
    req.on('close', () => dropPoller(p));
    pollers.push(p);
}
// POST /ahk/reply?id=N from inca.exe: body = the reply Messages() left in ahkOut (may be empty)
function reply(id, text) {
    lastPoll = Date.now();
    const e = waiting.get(Number(id));
    if (!e) return false;
    log('reply', 0, cmdOf(e.body) + ' id=' + e.id);
    finish(e, String(text || '').replace(/^\uFEFF/, ''));
    return true;
}
// -> { out: string | null (no answer), fallback: true = nobody picked it up in time }
function send(body) {
    return new Promise(resolve => {
        const e = {
            id: nextId++,
            body: String(body || ''),
            resolve,
            delivered: false,
            finished: false,
            dtimer: null,
            rtimer: null
        };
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
            e.finished = true;
            waiting.delete(e.id);
            log('timeout', DELIVER, cmdOf(e.body) + ' id=' + e.id + ' no-pickup');
            resolve({ out: null, fallback: true });
        }, DELIVER);
    });
}

module.exports = {
    active,
    connected,
    poll,
    reply,
    send,
    _state: () => ({ pollers: pollers.length, queue: queue.length, waiting: waiting.size, lastPoll })
};
