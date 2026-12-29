// Duplicate video finder (Setup > Maintenance > Find duplicates).
// Videos (mp4 and the other video types) with a duration of at least the minimum, sorted by duration: a file is a
// candidate only when another video is within 1 s of it. Only candidates are checked on disk (file exists, poster
// data\posters\<name>.jpg exists) and their poster byte size read. A group starts at the first free candidate; later
// candidates join it when their duration is within 1 s of the group's first file and their poster size is within the
// tolerance (%) of the first file's poster size. Comparing with the first member keeps chains from growing.
// Result: fav\Duplicates.m3u, groups one after another; in a group, copies listed in a fav or music playlist come first.
// data\duplicates.json keeps the groups and the last-used tolerance and minimum, so Delete can repoint playlist
// entries of a deleted copy to a surviving copy of its group.
const fs = require('fs');
const path = require('path');
const { INCA, DATA, asWin, toLocal, splitWinPath } = require('./paths');
const { lowerAscii } = require('./text');
const PL = require('./playlist');
const durations = require('./durations');

const VIDEO = new Set('mp4 wmv avi mov webm mpg mpeg flv divx mkv asf m4v mvb rmvb vob rm ts'.split(' '));
const WINDOW = 1; // seconds
const PLAYLIST = path.join(INCA, 'fav', 'Duplicates.m3u');
const STATE = path.join(DATA, 'duplicates.json');
const DEF = { tol: 5, min: 3 };

const norm = p => lowerAscii(asWin(p).replace(/\/+/g, '\\'));

function readState() {
    try {
        const j = JSON.parse(fs.readFileSync(STATE, 'utf8'));
        return j && typeof j === 'object' ? j : {};
    } catch (e) {
        return {};
    }
}

function writeState(j) {
    try {
        fs.mkdirSync(DATA, { recursive: true });
        fs.writeFileSync(STATE, JSON.stringify(j), 'utf8');
    } catch (e) {}
}

const numOr = (v, d, max) => {
    const n = Number(v);
    return v === '' || v === null || v === undefined || !Number.isFinite(n) || n < 0 ? d : Math.min(n, max);
};

// last-used tolerance (%) and minimum duration (minutes)
function prefs() {
    const s = readState();
    return { tol: numOr(s.tol, DEF.tol, 100), min: numOr(s.min, DEF.min, 100000) };
}

// all *.m3u in fav and music (recursive), as renameFile does
function m3uFiles() {
    const out = [];
    const walk = d => {
        let names = [];
        try {
            names = fs.readdirSync(d);
        } catch (e) {
            return;
        }
        for (const n of names) {
            const f = path.join(d, n);
            let st;
            try {
                st = fs.statSync(f);
            } catch (e) {
                continue;
            }
            if (st.isDirectory()) walk(f);
            else if (/\.m3u$/i.test(n)) out.push(f);
        }
    };
    walk(path.join(INCA, 'fav'));
    walk(path.join(INCA, 'music'));
    return out;
}

const isSelf = f => norm(f) === norm(PLAYLIST);
const isAllFav = f => lowerAscii(path.basename(f)) === 'all fav.m3u';

// paths listed in any fav or music playlist (not Duplicates itself, not the derived all fav.m3u)
function referenced() {
    const set = new Set();
    for (const f of m3uFiles()) {
        if (isSelf(f) || isAllFav(f)) continue;
        for (const e of PL.read(f)) set.add(norm(e.path));
    }
    return set;
}

function statSize(p) {
    try {
        const st = fs.statSync(p);
        return st.isFile() ? st.size : -1;
    } catch (e) {
        return -1;
    }
}

// -> { groups, files, checked, ms, tol, min }
function find(tol, min) {
    const t0 = Date.now();
    const p = prefs();
    tol = numOr(tol, p.tol, 100);
    min = numOr(min, p.min, 100000);
    const all = durations.all(); // full durations.json (batch 237 may have loaded only the first page)
    const minSec = min * 60;
    const items = [];
    for (const [k, v] of all) {
        const dur = Number(v[0]);
        if (!(dur > 0) || dur < minSec || v[3] === 1) continue;
        const ext = lowerAscii(splitWinPath(asWin(k)).ext);
        if (!VIDEO.has(ext)) continue;
        items.push({ key: k, path: asWin(k), dur });
    }
    items.sort((a, b) => a.dur - b.dur);
    // candidates: another video within 1 s (sorted, so a neighbour is enough)
    const cand = [];
    for (let i = 0; i < items.length; i++) {
        const a = items[i];
        if ((i > 0 && a.dur - items[i - 1].dur <= WINDOW) || (i + 1 < items.length && items[i + 1].dur - a.dur <= WINDOW))
            cand.push(a);
    }
    const posters = path.join(DATA, 'posters');
    const live = [];
    for (const c of cand) {
        if (statSize(toLocal(c.key)) < 0) continue; // media gone
        const name = splitWinPath(c.path).nameNoExt;
        const size = statSize(path.join(posters, name + '.jpg'));
        if (size < 0) continue; // no poster
        c.poster = size;
        live.push(c);
    }
    const used = new Uint8Array(live.length);
    const groups = [];
    for (let i = 0; i < live.length; i++) {
        if (used[i]) continue;
        const first = live[i];
        const g = [first];
        for (let j = i + 1; j < live.length && live[j].dur - first.dur <= WINDOW; j++) {
            if (used[j]) continue;
            const d = Math.abs(live[j].poster - first.poster);
            if (d <= (first.poster * tol) / 100) {
                used[j] = 1;
                g.push(live[j]);
            }
        }
        if (g.length < 2) continue;
        used[i] = 1;
        groups.push(g);
    }
    const refs = referenced();
    const out = groups.map(g => {
        const fav = g.filter(c => refs.has(norm(c.path)));
        const rest = g.filter(c => !refs.has(norm(c.path)));
        return fav.concat(rest).map(c => c.path);
    });
    // the playlist view shows a playlist newest first (reversed), so write it reversed: groups in order, fav copy first
    PL.write(PLAYLIST, out.flat().reverse().map(pth => ({ path: pth, start: '' })));
    const files = out.reduce((n, g) => n + g.length, 0);
    const ms = Date.now() - t0;
    writeState({ tol, min, at: Date.now(), groups: out });
    return { groups: out.length, files, checked: live.length, ms, tol, min, playlist: asWin(PLAYLIST) };
}

// Delete recycled these files: playlist entries pointing at a deleted copy go to a surviving copy of its duplicate group.
// -> number of playlist entries changed
function repoint(deleted) {
    const s = readState();
    if (!Array.isArray(s.groups) || !s.groups.length || !deleted.length) return 0;
    const gone = new Set(deleted.map(norm));
    const to = new Map(); // deleted path -> surviving copy
    const drop = new Set(); // deleted paths that were in a group
    for (const g of s.groups) {
        if (!Array.isArray(g)) continue;
        const survivor = g.find(pth => !gone.has(norm(pth)) && statSize(toLocal(pth)) >= 0);
        for (const pth of g) {
            if (!gone.has(norm(pth))) continue;
            drop.add(norm(pth));
            if (survivor) to.set(norm(pth), survivor);
        }
    }
    if (!drop.size) {
        // the last remaining copy of a group (the group was forgotten after the previous delete)
        const list = fs.existsSync(PLAYLIST) ? PL.read(PLAYLIST) : [];
        const left = list.filter(e => !gone.has(norm(e.path)));
        if (left.length !== list.length) PL.write(PLAYLIST, left);
        return 0;
    }
    let changed = 0,
        favChanged = false;
    for (const f of m3uFiles()) {
        const list = PL.read(f);
        let touched = false;
        const next = [];
        for (const e of list) {
            const n = norm(e.path);
            if (isSelf(f)) {
                // the review list: a deleted copy just goes
                if (gone.has(n)) {
                    touched = true;
                    continue;
                }
                next.push(e);
                continue;
            }
            const survivor = to.get(n);
            if (survivor) {
                if (list.some(x => norm(x.path) === norm(survivor)) || next.some(x => norm(x.path) === norm(survivor))) {
                    touched = true; // the survivor is already listed here
                    changed++;
                    continue;
                }
                e.path = survivor;
                touched = true;
                changed++;
            }
            next.push(e);
        }
        if (touched) {
            PL.write(f, next);
            if (!isSelf(f) && lowerAscii(f).startsWith(lowerAscii(path.join(INCA, 'fav')))) favChanged = true;
        }
    }
    if (favChanged && fs.existsSync(path.join(INCA, 'fav', 'all fav.m3u'))) PL.allFav();
    // forget deleted copies, and groups left with one copy
    s.groups = s.groups
        .map(g => (Array.isArray(g) ? g.filter(pth => !gone.has(norm(pth))) : []))
        .filter(g => g.length > 1);
    writeState(s);
    return changed;
}

module.exports = { find, repoint, prefs, PLAYLIST };
