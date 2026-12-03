// Phase 7b: switch `Housekeep` - the start-up clean-up of Initialize() (ahk.ahk), done by Node when it starts.
// With the line on, inca.exe skips its own copy (it reads node-cmds.txt), so nothing runs twice.
//   cache\temp\*.*            deleted (files only)
//   fav\History.m3u           last 90 lines kept (same off-by-one as AHK), entries whose file is gone dropped
//   cache\html\*.htm          older than 30 days deleted unless the name is in Fol / Fav / Music / Search
// Runs synchronously before node-ready.txt is written, so no request can see a half-cleaned cache.
const fs = require('fs');
const path = require('path');
const { INCA, P, toLocal } = require('./paths');
const A = require('./ahk');
const R = require('./render');
const switches = require('./switches');

const BOM = '\uFEFF';
const DAY = 86400000;

function clearTemp() {
    const dir = path.join(INCA, 'cache', 'temp');
    let n = 0;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return 0; }
    for (const name of names) {
        const f = path.join(dir, name);
        try { if (fs.statSync(f).isFile()) { fs.unlinkSync(f); n++; } } catch (e) {}	// open (chatterbox.log) = skipped, like AHK
    }
    return n;
}

// Initialize(): Loop, Parse, history, `n, `r ... keep A_Index >= count (count = lines - 90), non-empty, file exists
function trimHistory() {
    let raw = '';
    try { raw = fs.readFileSync(P.history, 'utf8'); } catch (e) {}
    raw = raw.replace(/^\uFEFF/, '');
    const lines = raw === '' ? [] : raw.split('\n').map(l => l.replace(/^\r+|\r+$/g, ''));
    let count = lines.length;
    count = count > 90 ? count - 90 : 0;
    const keep = [];
    lines.forEach((line, i) => {
        if (line && i + 1 >= count && fs.existsSync(toLocal(line.split('|')[0]))) keep.push(line + '\r\n');
    });
    try { fs.writeFileSync(P.history, BOM + keep.join(''), 'utf8'); } catch (e) { return -1; }
    return lines.filter(Boolean).length - keep.length;
}

function pruneHtm(now) {
    const s = R.loadSettings();
    const known = s.fol + ',' + s.fav + ',' + s.music + ',' + s.search;
    const dir = path.join(INCA, 'cache', 'html');
    let n = 0;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return 0; }
    for (const name of names) {
        if (!/\.htm$/i.test(name)) continue;
        const f = path.join(dir, name);
        let st; try { st = fs.statSync(f); } catch (e) { continue; }
        if (!st.isFile()) continue;
        const days = Math.floor((now - st.mtimeMs) / DAY);
        if (!A.inStr(known, name.slice(0, -4)) && days > 30) { try { fs.unlinkSync(f); n++; } catch (e) {} }
    }
    return n;
}

// -> null when the line is off, else a summary for the trace
function run(now) {
    if (!switches.has('Housekeep')) return null;
    const t0 = Date.now();
    const temp = clearTemp();
    const history = trimHistory();
    const htm = pruneHtm(now || Date.now());
    return { temp, history, htm, ms: Date.now() - t0 };
}

module.exports = { run, clearTemp, trimHistory, pruneHtm };
