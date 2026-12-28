// The start-up clean-up, done by Node when it starts.
//   cache\temp\*.*            deleted (files only)
//   fav\History.m3u           last 90 entries kept (really 91: the long-standing off-by-one is kept), entries whose file is gone dropped, generated voice entries dropped
// Runs after node-ready.txt (deferred from the listen callback) and yields so it cannot delay startup or the first render.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { INCA, P, toLocal, DATA } = require('./paths');
const PL = require('./playlist');

const yieldTick = () => new Promise(resolve => setImmediate(resolve));

async function clearTemp() {
    const dir = path.join(DATA, 'temp');
    let n = 0;
    let names = [];
    try {
        names = await fsp.readdir(dir);
    } catch (e) {
        return 0;
    }
    for (let i = 0; i < names.length; i++) {
        const f = path.join(dir, names[i]);
        try {
            if ((await fsp.stat(f)).isFile()) {
                await fsp.unlink(f);
                n++;
            }
        } catch (e) {} // open (chatterbox.log) = skipped
        if ((i & 15) === 15) await yieldTick();
    }
    return n;
}

// generated voice file: <inca>\cache\speech\... (browser name) or <inca>\data\speech\...
const isSpeechPath = p => /[\\/](?:cache|data)[\\/]speech[\\/]/i.test(String(p ?? ''));

// keep the last 90 History entries (plus one, as always) whose file still exists; generated voice entries are dropped
async function trimHistory() {
    if (!fs.existsSync(P.history)) return 0;
    const list = PL.read(P.history);
    let count = list.length;
    count = count > 90 ? count - 90 : 0;
    const keep = [];
    for (let i = 0; i < list.length; i++) {
        if (i + 1 >= count && !isSpeechPath(list[i].path)) {
            try {
                await fsp.access(toLocal(list[i].path));
                keep.push(list[i]);
            } catch (e) {}
        }
        if ((i & 15) === 15) await yieldTick();
    }
    try {
        if (!PL.write(P.history, keep)) return -1;
    } catch (e) {
        return -1;
    }
    return list.length - keep.length;
}

// -> a summary for the trace, or null when the work is skipped
async function run(now) {
    // Always runs (inca.exe no longer does this clean-up)
    const t0 = Date.now();
    const temp = await clearTemp();
    const history = await trimHistory();
    return { temp, history, ms: Date.now() - t0 };
}

module.exports = { run, clearTemp, trimHistory };
