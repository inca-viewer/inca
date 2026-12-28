// Clean cache (Setup > Maintenance). Finds files in data\ whose media is gone and sends them to the Recycle Bin.
// Thumbs, posters and durations are rebuilt on demand, so they are deleted outright (recycling thousands loads Explorer).
//   thumbs, posters, json, srt, cues, speech   all named after the media file without its extension (poster: "name 24.0.jpg" too)
//   durations   entries of data\durations.json whose media (full path) is gone
//   old leftovers (data\html, node-trace.old.log, settings.bad.json)
//   fav\*.m3u, music\*.m3u entries whose file is gone (drive reachable) are removed, listed in Downloads\orphan links.txt
//   settings.json page prefs of folders / playlists that no longer exist (settings.json is copied to the Recycle Bin first)
// A name counts as "still there" when a file with it exists under any media folder Inca knows (settings.ini MediaFolders and Fol,
// Downloads, Pictures, every folder in settings.json) or when any playlist (fav, music, temp, saved pages) lists it. The per-media
// files carry no folder, so one media folder that cannot be reached (unplugged drive, offline share, missing folder) could hide
// the media of its files: then every per-media category is skipped and the reason is reported. Unsure = kept.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { INCA, DATA, LOGS, P, toLocal, splitWinPath } = require('./paths');
const R = require('./render');
const PL = require('./playlist');
const S = require('./settings');
const popup = require('./popup');
const durations = require('./durations');
const recycle = require('./recycle');

// [folder in data, label, file extension ('' = a folder per media)]
const CATS = [
    ['thumbs', 'thumbsheets', '.jpg'],
    ['posters', 'posters', '.jpg'],
    ['json', 'caption json', '.json'],
    ['srt', 'srt', '.srt'],
    ['cues', 'cues', '.txt'],
    ['speech', 'speech folders', '']
];
const HARD = new Set(['thumbs', 'posters']); // deleted, not recycled
const dep = { rootOf: p => path.parse(p).root, recycleMany: files => recycle.recycleMany(files) }; // tests replace these
const tick = () => new Promise(r => setImmediate(r));
const exists = p => fs.existsSync(p);
const norm = p =>
    path
        .resolve(p)
        .replace(/[\\/]+/g, '/')
        .replace(/\/$/, '')
        .toLowerCase();
const lc = s => String(s).toLowerCase();
const looksAbs = p => process.platform !== 'win32' || /^([a-z]:[\\/]|\\\\)/i.test(p);
const nameOf = file => lc(splitWinPath(file).nameNoExt);
const parts = v =>
    String(v || '')
        .split('|')
        .map(x => x.trim().replace(/[\\/]+$/, ''))
        .filter(x => x && looksAbs(x));
// a path that is surely gone: missing while its drive (or share) can be reached
const gone = p => {
    const l = toLocal(p);
    return looksAbs(p) && !exists(l) && exists(dep.rootOf(l));
};

// every file name (without extension, lower case) under the roots; data\ is skipped so the cache itself never counts as media
async function walk(roots, names) {
    const skip = new Set([norm(DATA), '$recycle.bin', 'system volume information']);
    const done = [];
    for (const r of roots.map(toLocal).sort((a, b) => a.length - b.length)) {
        const n = norm(r);
        if (done.some(d => n === d || n.startsWith(d + '/'))) continue; // inside a root already walked
        done.push(n);
        const stack = [r];
        while (stack.length) {
            const dir = stack.pop();
            let list = [];
            try {
                list = await fsp.readdir(dir, { withFileTypes: true });
            } catch (e) {}
            for (const x of list) {
                const full = path.join(dir, x.name);
                if (!x.isDirectory()) names.add(nameOf(x.name));
                else if (!skip.has(lc(x.name)) && !skip.has(norm(full))) stack.push(full);
            }
            await tick(); // never block the server
        }
    }
}

function addPlaylist(file, names) {
    for (const e of PL.read(file)) names.add(nameOf(e.path));
}

// fav / music playlist entries whose file is surely gone, subfolders too
// (not History, which has its own start-up trim, nor the built 'all fav.m3u'; duplicates are kept)
function orphans() {
    const out = [];
    const walk = d => {
        let list = [];
        try {
            list = fs.readdirSync(d, { withFileTypes: true });
        } catch (e) {}
        for (const x of list) {
            const file = path.join(d, x.name);
            if (x.isDirectory()) walk(file);
            else if (/\.m3u$/i.test(x.name) && !['history.m3u', 'all fav.m3u'].includes(lc(x.name))) {
                const all = PL.read(file);
                const lost = all.filter(e => gone(e.path));
                if (lost.length) out.push({ file, keep: all.filter(e => !lost.includes(e)), lost: lost.map(e => e.path) });
            }
        }
    };
    walk(path.join(INCA, 'fav'));
    walk(path.join(INCA, 'music'));
    return out;
}

// the file name that keys a data entry, and the names it could belong to
function keysOf(cat, name, ext) {
    const stem = name.slice(0, name.length - ext.length);
    const keys = [lc(stem)];
    if (cat === 'posters') keys.push(lc(stem.replace(/ \d+(\.\d+)?$/, ''))); // "name 24.0.jpg": a poster at a favourite's start
    return keys;
}

async function scan() {
    const out = { cats: {}, left: [], prune: { ids: [], pages: [] }, blocked: [], htmlFiles: 0, orphans: orphans(), durOrphans: [] };
    const st = S.read();
    const ini = R.loadSettings();
    const known = (list, hard) => list.map(r => ({ r, hard }));
    const fol = String(ini.fol || '').split('|');
    let roots = known(parts(ini.mediaFolders), 1).concat(
        known(parts(fol.join('|')), 1) // every Fol entry, Pictures and Downloads included
    );
    const lists = new Set();
    for (const id of Object.keys(st.folders)) {
        if (id.startsWith('dir:')) roots.push(...known(parts(id.slice(4)), 0));
        else if (id.startsWith('pl:')) lists.add(id.slice(3));
    }
    for (const p of Object.values(st.pages)) {
        if (!p || typeof p !== 'object') continue;
        for (const k of ['path', 'searchPath', 'subfolders']) roots.push(...known(parts(p[k]), 0));
        if (p.playlist) lists.add(String(p.playlist));
    }
    // a missing folder from settings.ini blocks, a missing folder only seen in settings.json blocks when its drive cannot be reached
    const bad = new Set();
    roots = roots.filter(x => {
        if (exists(toLocal(x.r))) return true;
        if (x.hard || !exists(dep.rootOf(toLocal(x.r)))) bad.add(x.r);
        return false;
    });
    for (const b of bad) out.blocked.push('cannot reach ' + b);

    const names = new Set();
    if (!bad.size) {
        await walk(
            roots.map(x => x.r),
            names
        );
        for (const d of [path.join(INCA, 'fav'), path.join(INCA, 'music'), path.join(DATA, 'temp')])
            try {
                for (const f of fs.readdirSync(d)) if (/\.m3u$/i.test(f)) lists.add(path.join(d, f));
            } catch (e) {}
        for (const f of lists) addPlaylist(f, names);
        if (!names.size) out.blocked.push('no media found in the media folders');
    }
    if (!out.blocked.length) {
        out.durOrphans = durations.orphans(); // data\durations.json entries whose media is gone
        for (const [cat, , ext] of CATS) {
            const found = (out.cats[cat] = []);
            let list = [];
            try {
                list = await fsp.readdir(path.join(DATA, cat), { withFileTypes: true });
            } catch (e) {}
            let i = 0;
            for (const x of list) {
                if ((ext ? !x.isFile() : !x.isDirectory()) || x.name.startsWith('.')) continue;
                if (ext && lc(x.name).slice(-ext.length) !== ext) continue; // only the files Inca writes; anything else stays
                if (!keysOf(cat, x.name, ext).some(k => names.has(k))) found.push(path.join(DATA, cat, x.name));
                if (++i % 500 === 0) await tick();
            }
        }
    }

    const html = path.join(DATA, 'html');
    try {
        out.htmlFiles = fs.readdirSync(html).length;
    } catch (e) {}
    for (const f of [
        html,
        path.join(LOGS, 'node-trace.old.log'),
        path.join(LOGS, 'node-trace.log'),
        path.join(LOGS, 'node-boot.log'),
        path.join(DATA, 'settings.bad.json') // not temp\chatterbox.log: the voice server holds it open, and each start overwrites it
    ])
        if (exists(f)) out.left.push(f);

    // page prefs of folders and playlists that are gone (q:<term> alone is a typed search: kept)
    for (const id of Object.keys(st.folders)) {
        const m = /^(?:dir:(.+)|(?:q:.*\|)?pl:(.+))$/.exec(id);
        if (m && gone(m[1] || m[2])) out.prune.ids.push(id);
    }
    for (const [k, p] of Object.entries(st.pages)) {
        const t = p && (p.playlist || p.path);
        if (t && gone(String(t))) out.prune.pages.push(k);
    }
    return out;
}

const files = out => Object.values(out.cats).flat().concat(out.left);
const lost = out => out.orphans.reduce((a, o) => a + o.lost.length, 0);
const total = out =>
    files(out).length + out.durOrphans.length + out.prune.ids.length + out.prune.pages.length + lost(out);
const n = x => x.toLocaleString('en-US');

function describe(out, did) {
    const lines = [],
        hard = [];
    for (const [cat, label] of CATS)
        if (out.cats[cat] && out.cats[cat].length) (HARD.has(cat) ? hard : lines).push(label + ' ' + n(out.cats[cat].length));
    if (out.durOrphans.length) hard.push('durations ' + n(out.durOrphans.length));
    if (out.left.length)
        lines.push(
            'old leftovers ' +
                out.left
                    .map(f => path.basename(f) + (f.endsWith('html') ? ' (' + n(out.htmlFiles) + ' files)' : ''))
                    .join(', ')
        );
    const p = out.prune;
    if (p.ids.length || p.pages.length) lines.push('page settings ' + n(p.ids.length + p.pages.length));
    const parts = [];
    if (lost(out)) hard.push('playlist entries ' + n(lost(out)) + ' (listed in Downloads\\orphan links.txt)');
    if (hard.length) parts.push((did ? 'Deleted: ' : 'Would delete: ') + hard.join(', '));
    if (lines.length) parts.push((did ? 'Moved to the Recycle Bin: ' : 'Would move to the Recycle Bin: ') + lines.join(', '));
    let text = total(out) ? parts.join('. ') : 'Nothing to clean';
    if (out.blocked.length)
        text +=
            '. Orphan thumbs, posters, captions, cues and speech were skipped: ' +
            out.blocked.slice(0, 3).join(', ') +
            (out.blocked.length > 3 ? ' ...' : '') +
            ' (plug the drive in and run it again)';
    return text;
}

let busy = false;
// go = false: only look. -> { total, text }
async function clean(go) {
    if (busy) return { total: 0, text: 'Clean cache is already running' };
    busy = true;
    try {
        const out = await scan();
        if (!go) return { total: total(out), text: describe(out, 0) };
        const dropped = [];
        for (const o of out.orphans)
            try {
                if (PL.write(o.file, o.keep)) dropped.push(o.file, ...o.lost.map(x => '    ' + x), '');
            } catch (e) {}
        if (dropped.length)
            try {
                fs.appendFileSync(
                    P.downloads('orphan links.txt'),
                    new Date().toLocaleString('sv') + '  removed from playlists\r\n' + dropped.join('\r\n') + '\r\n'
                );
            } catch (e) {}
        out.orphans = out.orphans.filter(o => dropped.includes(o.file));
        if (out.orphans.some(o => norm(o.file).startsWith(norm(path.join(INCA, 'fav')) + '/')))
            try {
                require('./fileops').allFav(); // all fav.m3u is built from the fav lists
            } catch (e) {}
        const all = files(out);
        if (out.durOrphans.length) out.durOrphans.length -= durations.prune(out.durOrphans); // gone from durations.json
        durations.flushSync();
        const hard = new Set([...HARD].flatMap(c => out.cats[c] || []));
        for (const f of hard)
            try {
                fs.unlinkSync(f);
            } catch (e) {}
        await dep.recycleMany(all.filter(f => !hard.has(f)));
        const stuck = new Set(all.filter(exists));
        for (const k of Object.keys(out.cats)) out.cats[k] = out.cats[k].filter(f => !stuck.has(f));
        out.left = out.left.filter(f => !stuck.has(f));
        let note = stuck.size ? '. ' + n(stuck.size) + ' could not be removed (in use)' : '';
        if (out.prune.ids.length || out.prune.pages.length) {
            const copy = path.join(DATA, 'temp', 'settings-before-clean-' + Date.now() + '.json');
            try {
                fs.copyFileSync(S.FILE, copy);
                await dep.recycleMany([copy]); // the backup of settings.json goes to the Recycle Bin
            } catch (e) {}
            if (exists(copy) || !S.prune(out.prune.ids, out.prune.pages)) {
                out.prune = { ids: [], pages: [] };
                note += '. Page settings were left alone (settings.json backup failed)';
            }
        }
        const text = describe(out, 1) + note;
        popup.set('clean cache: ' + text, { ms: 8000 });
        return { total: total(out), text };
    } catch (e) {
        return { total: 0, text: 'Clean cache failed: ' + e.message };
    } finally {
        busy = false;
    }
}

module.exports = { clean, scan, _dep: dep };
