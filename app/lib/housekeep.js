// The start-up clean-up, done by Node when it starts.
//   cache\temp\*.*            deleted (files only)
//   fav\History.m3u           last 90 entries kept (really 91: the long-standing off-by-one is kept), entries whose file is gone dropped
//   fav\*.m3u, music\*.m3u   entries whose file is gone dropped (drive not reachable = left alone), listed in Downloads\orphan links.txt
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

// drop entries whose file is gone from every fav / music playlist; each dropped entry is noted in Downloads\orphan links.txt
async function dropOrphans() {
    const out = [];
    let n = 0;
    for (const d of [path.join(INCA, 'fav'), path.join(INCA, 'music')]) {
        let names = [];
        try {
            names = fs.readdirSync(d).filter(f => /\.m3u$/i.test(f));
        } catch (e) {}
        for (const f of names) {
            const file = path.join(d, f);
            if (file.toLowerCase() === P.history.toLowerCase()) continue; // trimHistory does this one
            const list = PL.read(file);
            const keep = [],
                lost = [];
            for (let i = 0; i < list.length; i++) {
                const l = toLocal(list[i].path);
                if (fs.existsSync(l) || !fs.existsSync(path.parse(l).root)) keep.push(list[i]);
                else lost.push(list[i].path);
                if ((i & 15) === 15) await yieldTick();
            }
            if (!lost.length) continue;
            try {
                if (!PL.write(file, keep)) continue;
            } catch (e) {
                continue;
            }
            n += lost.length;
            out.push(file, ...lost.map(x => '    ' + x), '');
        }
    }
    if (out.length)
        try {
            const stamp = new Date().toLocaleString('sv');
            fs.appendFileSync(P.downloads('orphan links.txt'), stamp + '  removed from playlists\r\n' + out.join('\r\n') + '\r\n');
        } catch (e) {}
    return n;
}

// -> a summary for the trace, or null when the work is skipped
async function run(now) {
    // Always runs (inca.exe no longer does this clean-up)
    const t0 = Date.now();
    const temp = await clearTemp();
    const history = await trimHistory();
    const orphans = await dropOrphans();
    return { temp, history, orphans, ms: Date.now() - t0 };
}

module.exports = { run, clearTemp, trimHistory, dropOrphans };
