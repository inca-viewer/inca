// The start-up clean-up, done by Node when it starts.
//   cache\temp\*.*            deleted (files only)
//   fav\History.m3u           last 90 entries kept (really 91: the long-standing off-by-one is kept), entries whose file is gone dropped
//   cache\html\*.htm          older than 30 days deleted unless the name is in Fol / Fav / Music / Search
// Runs after node-ready.txt (deferred from the listen callback) and yields so it cannot delay startup or the first render.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { INCA, P, toLocal, DATA } = require('./paths');
const { includesCI } = require('./text');
const R = require('./render');
const PL = require('./playlist');

const DAY = 86400000;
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
        if (/\.txt$/i.test(names[i]) && fs.existsSync(path.join(DATA, 'html', names[i].slice(0, -4) + '.htm')))
            continue; // list of a page that still exists: an open browser tab (or its restored copy) numbers its thumbs from it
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

// keep the last 90 History entries (plus one, as always) whose file still exists
async function trimHistory() {
    if (!fs.existsSync(P.history)) return 0;
    const list = PL.read(P.history);
    let count = list.length;
    count = count > 90 ? count - 90 : 0;
    const keep = [];
    for (let i = 0; i < list.length; i++) {
        if (i + 1 >= count) {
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

async function pruneHtm(now) {
    const s = R.loadSettings();
    const known = s.fol + ',' + s.fav + ',' + s.music + ',' + s.search;
    const dir = path.join(DATA, 'html');
    let n = 0;
    let names = [];
    try {
        names = await fsp.readdir(dir);
    } catch (e) {
        return 0;
    }
    for (let i = 0; i < names.length; i++) {
        const name = names[i];
        if (!/\.htm$/i.test(name)) continue;
        const f = path.join(dir, name);
        let st;
        try {
            st = await fsp.stat(f);
        } catch (e) {
            continue;
        }
        if (!st.isFile()) continue;
        const days = Math.floor((now - st.mtimeMs) / DAY);
        if (!includesCI(known, name.slice(0, -4)) && days > 30) {
            try {
                await fsp.unlink(f);
                n++;
            } catch (e) {}
        }
        if ((i & 15) === 15) await yieldTick();
    }
    return n;
}

// -> a summary for the trace, or null when the work is skipped
async function run(now) {
    // Always runs (inca.exe no longer does this clean-up)
    const t0 = Date.now();
    const temp = await clearTemp();
    const history = await trimHistory();
    const htm = 0; // batch 78: pages are built on request; old data\html\*.htm files are left alone (pruneHtm no longer run)
    return { temp, history, htm, ms: Date.now() - t0 };
}

module.exports = { run, clearTemp, trimHistory, pruneHtm };
