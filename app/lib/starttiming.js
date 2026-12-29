// temporary startup timing (batch 235): appends lines to data\startup-timing.log so one launch shows where the seconds go.
// inca.exe empties the file when it starts and writes its own lines; Node only appends. Remove this file and its calls later.
// Line: HH:MM:SS.mmm <tab> +ms since this process started <tab> node <tab> label <tab> epoch ms
const fs = require('fs');
const path = require('path');
const { DATA } = require('./paths');

const FILE = path.join(DATA, 'startup-timing.log');
const t0 = Date.now() - Math.round(process.uptime() * 1000); // process start, before the requires
const pad = (n, w = 2) => String(n).padStart(w, '0');

function stamp(ms) {
    const d = new Date(ms);
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3);
}

function line(label, at) {
    return stamp(at) + '\t+' + (at - t0) + 'ms\tnode\t' + label + '\t' + at + '\r\n';
}

function log(label) {
    try {
        fs.appendFileSync(FILE, line(label, Date.now()));
    } catch (e) {}
}

// the process start itself, written once the requires are done (the file may not exist before inca.exe makes it)
function logStart() {
    try {
        fs.appendFileSync(FILE, line('node process start', t0));
    } catch (e) {}
}

// only the first two browser page requests: the startup page and the render that follows
let pageRequests = 0;
function pageRequest(folder) {
    if (pageRequests >= 2) return false;
    pageRequests++;
    log('page request ' + pageRequests + ': ' + folder);
    return true;
}

// entries in the list the page was built from (0 when unknown)
function listCount(folder) {
    try {
        const l = require('./pages').listOf(folder);
        if (l == null) return 0;
        return String(l).split(/\r?\n/).filter(x => x.trim()).length;
    } catch (e) {
        return 0;
    }
}

module.exports = { log, logStart, pageRequest, listCount };
