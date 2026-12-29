// Media lists (createList, spool) and the page itself (renderPage, one mediaList entry at a time).

const fs = require('fs');
const path = require('path');
const {
    P,
    INCA,
    PROFILE,
    SERVER,
    toLocal,
    asWin,
    DATA,
    SETTINGS,
    SETTINGS_LEGACY,
    ensureSettings,
    splitWinPath
} = require('./paths');
const { includesCI, lowerAscii, truthy } = require('./text');
const { readText, iniWritable, iniWrite } = require('./textfile');
const { mediaType } = require('./mediainfo');
const PL = require('./playlist');
const T = require('./templates');
const catalog = require('./catalog');
const durations = require('./durations');
const inDataTemp = p => includesCI(asWin(p), asWin(path.join(DATA, 'temp')) + '\\'); // a playlist in data\temp (was cache\temp)

// Replace each %name% with vars[name] ('' when missing). A % that does not start a %name% stays as it is,
// and inserted values are not scanned again.
function fillTemplate(tpl, vars) {
    return String(tpl ?? '').replace(/%([A-Za-z_]\w*)%/g, (m, name) => {
        const v = vars[name];
        return v === undefined || v === null ? '' : String(v);
    });
}

// The music view (music.js, music.css): a playlist or folder inside <inca>\music\, but not a search.
function isMusicPage(state) {
    const norm = p => lowerAscii(String(p || '').replace(/[\\/]+/g, '\\'));
    return !state.searchTerm && (norm(state.path) + '\\').startsWith(norm(INCA) + '\\music\\');
}

// On a music list, start comes only from #EXTVLCOPT:start-time on the current m3u.
// Fav, cues, history and the video thumbnail preview are ignored.
function m3uStartFor(state, srcPath) {
    if (!state.playlist) return '';
    if (!state._m3uEntries) {
        try {
            state._m3uEntries = PL.read(state.playlist);
        } catch (e) {
            state._m3uEntries = [];
        }
    }
    const k = lowerAscii(asWin(srcPath));
    const e = state._m3uEntries.find(x => lowerAscii(x.path) === k);
    const st = e && e.start;
    if (st === undefined || st === null || String(st).trim() === '' || Number(st) === 0) return '';
    return st;
}

const escHtml = s =>
    String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

// Fol: Pictures and Downloads are stored as %profile%\\Pictures\\ and %profile%\\Downloads\\. Downloads is always in the
// list (put back at the front when missing); Pictures only comes with it once, when FolDefaults is not yet set.
function folDefaults(fol, iniPath) {
    const items = fol ? fol.split('|') : [];
    const is = (v, name) =>
        ['%profile%\\' + name, (PROFILE || '') + '\\' + name].map(x => lowerAscii(x).replace(/[\\\/]+$/, '').split('/').join('\\')).includes(
            lowerAscii(v.trim())
                .replace(/[\\/]+$/, '')
                .split('/')
                .join('\\')
        );
    let raw = '';
    try {
        raw = fs.readFileSync(iniPath, 'latin1');
    } catch (e) {}
    const done = /^FolDefaults=/im.test(raw);
    const add = [];
    if (!done && !items.some(v => is(v, 'Pictures'))) add.push('%profile%\\Pictures\\');
    if (!items.some(v => is(v, 'Downloads'))) add.push('%profile%\\Downloads\\');
    if (!add.length && done) return fol;
    fol = add.concat(items).join('|');
    try {
        if (raw && iniWritable()) {
            if (add.length) iniWrite('Settings', 'Fol', fol);
            if (!done) iniWrite('Settings', 'FolDefaults', '1');
        }
    } catch (e) {}
    return fol;
}

// Fol entries as stored in the ini, by position (placeholders kept)
function folRaw() {
    let raw = '';
    try {
        raw = fs.readFileSync(ensureSettings(), 'latin1');
    } catch (e) {}
    const m = raw.match(/^Fol=([^\r\n]*)/im);
    return m ? m[1] : '';
}

// panel / setup entries (profile expanded) back to their stored form: an entry that is still at its place, or was
// moved, keeps what the ini had there (%profile% or a literal path); a new entry is stored as given
function folStore(list) {
    const raw = folRaw().split('|');
    const key = v =>
        lowerAscii(String(v).trim())
            .replace(/[\\/]+$/, '')
            .split('/')
            .join('\\');
    const same = (r, v) => key(/^%profile%/i.test(r.trim()) ? (PROFILE || '') + r.trim().slice(9) : r) === key(v);
    const used = raw.map(() => false);
    const out = list.map((v, i) => {
        if (i < raw.length && !used[i] && same(raw[i], v)) {
            used[i] = true;
            return raw[i];
        }
        return null;
    });
    return out.map((r, i) => {
        if (r !== null) return r;
        const j = raw.findIndex((x, k) => !used[k] && x && same(x, list[i]));
        if (j < 0) return list[i];
        used[j] = true;
        return raw[j];
    });
}

function loadSettings() {
    const iniPath = ensureSettings();
    let raw = '';
    try {
        raw = fs.readFileSync(iniPath, 'utf8').replace(/^\uFEFF/, '');
    } catch (e) {}
    const section = {};
    let cur = '';
    for (const line of raw.split(/\r?\n/)) {
        const s = line.trim();
        const sec = s.match(/^\[([^\]]+)\]$/);
        if (sec) {
            cur = sec[1];
            continue;
        }
        const eq = line.indexOf('=');
        if (eq > 0 && cur) {
            if (!section[cur]) section[cur] = {};
            section[cur][line.slice(0, eq).trim()] = line.slice(eq + 1);
        }
    }
    const S = section.Settings || {};
    const pick = k => (S[k] === undefined || S[k] === 'ERROR' ? '' : S[k]);
    let config = pick('config');
    let mediaFolders = pick('MediaFolders');
    let fol = pick('Fol');
    let search = pick('Search');
    let fav = pick('Fav');
    let music = pick('Music');
    let folHome = pick('FolHome'); // folder the Fol icon opens (long click on it sets it)
    const homes = { favHome: pick('FavHome'), musicHome: pick('MusicHome') };
    fav = String(fav)
        .split('|')
        .join('|' + INCA + '\\');
    fav = INCA + '\\' + fav;
    music = String(music)
        .split('|')
        .join('|' + INCA + '\\');
    music = INCA + '\\' + music;
    fol = folDefaults(String(fol), iniPath);
    const prof = PROFILE || '';
    folHome = /^%profile%/i.test(folHome) ? prof + folHome.slice(9) : folHome;
    fol = fol
        .split('|')
        .map(v => (/^%profile%/i.test(v) ? prof + v.slice(9) : v))
        .join('|');
    return {
        config,
        mediaFolders,
        fol,
        folHome,
        homes,
        search,
        fav,
        music,
        sortList: 'Shuffle|Alpha|Length|Date|Size|Type|Reverse|Recurse|Video|Image|Audio|Fav|Playlist'
    };
}

function setting(config, key) {
    for (const field of String(config || '').split('|')) {
        const k = field.split('/')[0];
        if (includesCI(k, key)) return field.split('/').slice(1).join('/');
    }
    return '';
}

// Titles: the helper reads the folder back from the window title
// "Inca - <folder> - <browser>". Escape & and < so the browser shows the name literally, and tell whether that
// name survives the helper's clean-up (names ending in a dash/space or containing " - Google Chrome" etc. do not).
function htmlText(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;');
}
function titleRoundTrips(folder) {
    let t = 'Inca - ' + folder + ' \u2014 Mozilla Firefox'; // same three RegExReplace + RegExMatch as GetBrowser()
    t = t.replace(
        /\s*[\-\u2013\u2014]\s*(Mozilla Firefox|Nightly|Firefox Developer Edition|Google Chrome|Microsoft[\u200B\s]*Edge|Opera|Brave).*$/i,
        ''
    );
    t = t.replace(/\s*[\-\u2013\u2014]\s*(Profile \d+|Personal|and \d+ more pages?).*$/i, '');
    t = t.replace(/[\s\-\u2013\u2014]+$/, '');
    const m = /^Inca - \s*(.+)$/.exec(t);
    return !!m && m[1].trim() === String(folder);
}

function readAllFav() {
    const dest = path.join(INCA, 'fav', 'all fav.m3u');
    if (fs.existsSync(dest)) return PL.format(PL.read(dest));
    // read-only stand-in: entries of fav\*.m3u except History (do not write all fav.m3u)
    let out = [];
    const walk = dir => {
        let names = [];
        try {
            names = fs.readdirSync(dir);
        } catch (e) {
            return;
        }
        for (const name of names) {
            const full = path.join(dir, name);
            let st;
            try {
                st = fs.statSync(full);
            } catch (e) {
                continue;
            }
            if (st.isDirectory()) {
                walk(full);
                continue;
            }
            if (!/\.m3u$/i.test(name)) continue;
            if (includesCI(full, '\\History.m3u') || includesCI(full, '/History.m3u')) continue;
            if (name.toLowerCase() === 'duplicates.m3u') continue;
            out = out.concat(PL.read(full));
        }
    };
    walk(path.join(INCA, 'fav'));
    return PL.format(out);
}

// music row cue entry: the first cue line whose type is not skinny, e.g. "3:43 goto 5:06", "1:23 pause", "0:10 speed 1.2"
function cueEntry(cues) {
    for (const line of String(cues || '').split(/[\r\n]+/)) {
        const [t, type, value = ''] = line.split('|').map(s => s.trim());
        const kind = String(type || '').toLowerCase();
        if (!kind || kind === 'skinny' || (kind === 'rate' && Number(value) === 1)) continue; // speed 1 is normal
        const name = type.toLowerCase() === 'rate' ? 'speed' : type;
        const v = type.toLowerCase() === 'goto' && value ? timeFmt(value) : type.toLowerCase() === 'pause' ? '' : value;
        return escHtml([timeFmt(t), name, v].filter(Boolean).join(' '));
    }
    return '';
}

function timeFmt(seconds) {
    const x = Number(seconds) || 0;
    const total = Math.floor(x);
    const pad = n => String(n).padStart(2, '0');
    if (x < 600) return Math.floor(total / 60) + ':' + pad(total % 60);
    if (x < 3600) return pad(Math.floor(total / 60)) + ':' + pad(total % 60);
    const d = new Date(2017, 0, 1, 0, 0, 0);
    d.setSeconds(d.getSeconds() + total);
    return d.getHours() + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function attr(s) {
    return String(s ?? '')
        .split('&')
        .join('&amp;')
        .split('<')
        .join('&lt;')
        .split('"')
        .join('&quot;');
}

function stampFromMs(ms) {
    const d = new Date(ms);
    const pad = n => String(n).padStart(2, '0');
    return (
        String(d.getFullYear()) +
        pad(d.getMonth() + 1) +
        pad(d.getDate()) +
        pad(d.getHours()) +
        pad(d.getMinutes()) +
        pad(d.getSeconds())
    );
}

function fileTimeStamp(p) {
    return stampFromMs(fs.statSync(toLocal(p)).mtimeMs);
}

function daysBetweenStamp(stamp) {
    const p = String(stamp);
    const d = new Date(
        +p.slice(0, 4),
        +p.slice(4, 6) - 1,
        +p.slice(6, 8),
        +p.slice(8, 10) || 0,
        +p.slice(10, 12) || 0,
        +p.slice(12, 14) || 0
    );
    return Math.floor((Date.now() - d.getTime()) / 86400000);
}

function sizeK(p) {
    try {
        return Math.floor(fs.statSync(toLocal(p)).size / 1024);
    } catch (e) {
        return 0;
    }
}

function existsLocal(p) {
    try {
        return fs.existsSync(toLocal(p));
    } catch (e) {
        return false;
    }
}

function readDur(mediaPath, meta) {
    return durations.get(mediaPath, meta && meta.mtimeMs, meta && meta.size);
}

function resolveLnk(input) {
    if (process.platform !== 'win32') return input;
    // best-effort; shadow logs a gap if this fails
    return input;
}

// Three decimals, always (24.020, 0.000, 21.300).
function formatStart(st) {
    const n = Math.round((Number(st) + Number.EPSILON) * 1000) / 1000;
    if (!Number.isFinite(n)) return '0.000';
    return n.toFixed(3);
}

function skipName(name) {
    // cheap, every platform: no Explorer hidden/system flags
    const n = String(name || '');
    if (!n || n === '.' || n === '..') return true;
    if (n.charAt(0) === '.' || n.startsWith('~$')) return true;
    const lower = n.toLowerCase();
    return (
        lower === 'desktop.ini' ||
        lower === 'thumbs.db' ||
        lower === 'ehthumbs.db' ||
        lower === '$recycle.bin' ||
        lower === 'system volume information'
    );
}

let testIncludeDirRoot = false;
function _setIncludeDirRoot(on) {
    testIncludeDirRoot = !!on;
}

// The folder walk can yield the search folder itself as a no-ext "image"
// (mediaType("") is image) when Windows reports it as a file-like
// entry — a junction/symlink or a directory with size > 0. Pictures stayed
// at 2 entries; Downloads (often a redirected folder) gained the folder row.
function extraRootCandidate(entry) {
    const raw = String(entry || '');
    const trimmed = raw.replace(/[\\/]+$/, '');
    if (!trimmed) return null;
    const local = toLocal(trimmed);
    let st;
    try {
        st = fs.lstatSync(local);
    } catch (e) {
        return null;
    }
    if (!(st.isDirectory() || st.isSymbolicLink())) return null;
    if (process.platform !== 'win32' && !testIncludeDirRoot) return null;
    if (!testIncludeDirRoot && !(st.size > 0 || st.isSymbolicLink())) return null;
    return { local, win: asWin(trimmed) };
}

function extraRootFile(entry) {
    const c = extraRootCandidate(entry);
    if (!c || skipName(path.basename(c.local))) return null;
    return c.win;
}

async function extraRootFileAsync(entry) {
    // same rule as the sync twin (name skip only)
    return extraRootFile(entry);
}

// Live hit count for the page (#incaPop): the real list size as entries are accepted, throttled to ~40 ms.
// Only this counter is published (a walk-time name count used to run high, then the list started at 0 — the number jumped).
function scanTick(state, n, force) {
    if (!state || !state.onScan) return;
    if (n < 2) return; // 0/1 is not a useful loading count (the first spool tick used to publish 1 at once)
    const now = Date.now();
    if (!force && state._scanT && now - state._scanT < 40) return;
    state._scanT = now;
    try {
        state.onScan(n);
    } catch (e) {}
}

function listFiles(dirWin, recurse) {
    let dir = toLocal(dirWin);
    if (dir.endsWith(path.sep) || dir.endsWith('/') || dir.endsWith('\\')) dir = dir.slice(0, -1);
    const out = [];
    const walk = d => {
        let names;
        try {
            names = fs.readdirSync(d);
        } catch (e) {
            return;
        }
        names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        for (const name of names) {
            if (skipName(name)) continue;
            const full = path.join(d, name);
            let st;
            try {
                st = fs.lstatSync(full);
            } catch (e) {
                continue;
            }
            if (st.isDirectory()) {
                if (recurse) walk(full);
                continue;
            }
            if (st.isFile() && st.size > 0) out.push(full);
        }
    };
    walk(dir);
    return out;
}

function yieldTick() {
    return new Promise(r => setImmediate(r));
}

// Test hook: shadow latency. delayMs>0 waits that long at the start of createListAsync.
// block=true busy-waits (old shadow behaviour); block=false uses setTimeout so the event loop stays free.
let testWalkDelay = 0;
let testWalkBlock = false;
function _setWalkDelay(ms, block) {
    testWalkDelay = Number(ms) || 0;
    testWalkBlock = !!block;
}

function cancelled(state) {
    return !!(state && typeof state.cancelled === 'function' && state.cancelled());
}

function throwIfCancelled(state) {
    if (cancelled(state)) {
        const err = new Error('shadow-cancelled');
        err.code = 'SHADOW_CANCELLED';
        throw err;
    }
}

const WALK_TTL_MS = 30000;
const WALK_MAX_ENTRIES = 64;
const walkCache = new Map(); // key -> { files, t }
function _clearWalkCache() {
    walkCache.clear();
}

function walkCacheKey(dir, recurse) {
    const n = path.resolve(dir);
    return (recurse ? 'R:' : 'P:') + (process.platform === 'win32' ? n.toLowerCase() : n);
}

function pruneWalkCache(now) {
    for (const [k, v] of walkCache) {
        if (now - v.t >= WALK_TTL_MS) walkCache.delete(k);
    }
    while (walkCache.size >= WALK_MAX_ENTRIES) {
        const oldest = walkCache.keys().next().value;
        if (oldest === undefined) break;
        walkCache.delete(oldest);
    }
}

function setWalkCache(key, files) {
    const now = Date.now();
    walkCache.delete(key);
    pruneWalkCache(now);
    walkCache.set(key, { files: files.slice(), t: now });
}

async function listFilesWithMetaAsync(dirWin, recurse, state, opts) {
    let dir = toLocal(dirWin);
    if (dir.endsWith(path.sep) || dir.endsWith('/') || dir.endsWith('\\')) dir = dir.slice(0, -1);
    const key = walkCacheKey(dir, recurse);
    const hit = walkCache.get(key);
    if (hit) {
        if (Date.now() - hit.t < WALK_TTL_MS) return hit.files.slice();
        walkCache.delete(key);
    }

    const cand = [];
    let n = 0;
    async function walk(d) {
        throwIfCancelled(state);
        let ents;
        try {
            ents = await fs.promises.readdir(d, { withFileTypes: true });
        } catch (e) {
            return;
        }
        ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        const subdirs = [];
        for (const ent of ents) {
            const name = ent.name;
            if (skipName(name)) continue;
            const full = path.join(d, name);
            if (ent.isDirectory()) {
                if (recurse) subdirs.push(full);
                continue;
            }
            if (ent.isFile()) cand.push(full);
        }
        if (n++ % 20 === 0) await yieldTick();
        for (const sub of subdirs) await walk(sub);
    }
    await walk(dir);

    const out = [];
    for (let i = 0; i < cand.length; i += 200) {
        throwIfCancelled(state);
        const chunk = cand.slice(i, i + 200);
        const sts = await Promise.all(
            chunk.map(f =>
                fs.promises.lstat(f).then(
                    st => st,
                    () => null
                )
            )
        );
        for (let j = 0; j < chunk.length; j++) {
            const st = sts[j];
            if (st && st.isFile() && st.size > 0) out.push({ full: chunk[j], mtimeMs: st.mtimeMs, size: st.size });
        }
        await yieldTick();
    }
    if (!cancelled(state) && (!opts || opts.cache !== false)) setWalkCache(key, out);
    return out;
}

async function listFilesAsync(dirWin, recurse, state) {
    const items = await listFilesWithMetaAsync(dirWin, recurse, state);
    return items.map(x => x.full);
}

function folderNameFromPath(p) {
    const parts = String(p || '')
        .replace(/[\\/]+$/, '')
        .split(/[\\/]/);
    return parts[parts.length - 1] || '';
}

function parentFolderName(searchEntry) {
    // fold = name of the parent folder
    // Do not strip a trailing slash first: splitting "C:\Pictures\"
    // yields OutDir "C:\Pictures", then the folder name "Pictures".
    const s = asWin(searchEntry);
    return splitWinPath(splitWinPath(s).dir).nameNoExt;
}

function sortEntries(list, options) {
    if (!list) return '';
    const lines = String(list).split('\r\n');
    const random = /Random/i.test(options);
    const reverse =
        !random && (/(?:^|\s)R(?:\s|$)/.test(options) || options.trim() === 'R' || / R /.test(' ' + options + ' '));
    const numeric = /(?:^|\s)N(?:\s|$)/.test(options);
    const bySlash = options.includes('\\');
    const keyOf = s => {
        if (bySlash) {
            const i = s.lastIndexOf('\\');
            return i >= 0 ? s.slice(i + 1) : s;
        }
        return s;
    };
    if (random) {
        for (let i = lines.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = lines[i];
            lines[i] = lines[j];
            lines[j] = tmp;
        }
        return lines.join('\r\n');
    }
    lines.sort((a, b) => {
        const ka = keyOf(a),
            kb = keyOf(b);
        if (numeric) {
            const na = parseFloat(ka),
                nb = parseFloat(kb);
            const aN = Number.isFinite(na) && /^\s*[-+]?\d/.test(ka);
            const bN = Number.isFinite(nb) && /^\s*[-+]?\d/.test(kb);
            if (aN && bN && na !== nb) return na - nb;
        }
        const la = lowerAscii(ka),
            lb = lowerAscii(kb);
        return la < lb ? -1 : la > lb ? 1 : ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    if (reverse) lines.reverse();
    return lines.join('\r\n');
}

function spool(state, input, count, start, fold, meta) {
    const { toggles, searchTerm, sort, filt, playlist, allFav } = state;
    if (splitWinPath(input).ext.toLowerCase() === 'lnk') input = resolveLnk(input);
    const sp = splitWinPath(input);
    const ex = sp.ext,
        filen = sp.nameNoExt;
    let med = mediaType(ex);
    if (!med) return '';
    if (med === 'video' && durations.audioOnly(input)) med = 'audio';
    if (includesCI(toggles, 'Video') && med !== 'video') return '';
    if (includesCI(toggles, 'Image') && med !== 'image') return '';
    if (includesCI(toggles, 'Audio') && med !== 'audio') return '';
    if (includesCI(toggles, 'Fav')) {
        if (state._favNames ? !state._favNames.has(lowerAscii(filen)) : !includesCI(allFav, filen)) return '';
    }
    if (searchTerm) {
        const parts = String(searchTerm).split('+');
        for (const term of parts) {
            if (term && !includesCI(filen, term)) return '';
        }
    }
    let listId = state.listSize;
    if (sort === 'Type') listId = ex;
    if (sort === 'Alpha') {
        const win = asWin(input);
        const pos = win.lastIndexOf('\\');
        const first = win.slice(pos + 1, pos + 2); // first letter of the file name
        const f = Number(filt) || 0;
        if (
            !includesCI(toggles, 'Reverse') &&
            truthy(filt) &&
            sort === 'Alpha' &&
            lowerAscii(first) < lowerAscii(String.fromCharCode(f + 64))
        )
            return '';
        else if (
            includesCI(toggles, 'Reverse') &&
            truthy(filt) &&
            sort === 'Alpha' &&
            lowerAscii(first) > lowerAscii(String.fromCharCode(f + 63))
        )
            return '';
    } else if (sort === 'Date') {
        if (meta) {
            listId = stampFromMs(meta.mtimeMs);
        } else {
            if (!existsLocal(input)) return '';
            listId = fileTimeStamp(input);
        }
        const sort_date = daysBetweenStamp(listId);
        const f = Number(filt) || 0;
        if (!includesCI(toggles, 'Reverse') && truthy(filt) && sort_date / 30 < f) return '';
        else if (includesCI(toggles, 'Reverse') && truthy(filt) && sort_date / 30 > f) return '';
    } else if (sort === 'Size') {
        listId = meta ? Math.floor(meta.size / 1024) : sizeK(input);
        const f = Number(filt) || 0;
        if (!includesCI(toggles, 'Reverse') && truthy(filt) && listId < f * 10000) return '';
        else if (includesCI(toggles, 'Reverse') && truthy(filt) && listId > f * 10000) return '';
    } else if (sort === 'Length') {
        listId = readDur(input, meta) || 0;
        const f = Number(filt) || 0;
        if (!includesCI(toggles, 'Reverse') && truthy(filt) && Number(listId) / 60 < f) return '';
        else if (includesCI(toggles, 'Reverse') && truthy(filt) && Number(listId) / 60 > f) return '';
    }
    state.listSize += 1;
    if (state.onScan) scanTick(state, state.listSize); // every page rebuild (search, shuffle, sort, filter, type, folder open): live count, throttled
    let st = start;
    if (!playlist) {
        st = 0;
        if (med === 'video') {
            const dur = readDur(input, meta);
            if (dur) {
                const d = Number(dur) || 0;
                if (d > 61) st = 20.1 + (4 * (d - 20)) / 200;
                else st = (4 * d) / 200;
            }
        }
    }
    const stStr = formatStart(st);
    const win = asWin(input);
    return listId + '/' + win + '/' + med + '/' + stStr + '/' + fold + '\r\n';
}

// Same file? NTFS is case-blind and the ini may spell a playlist differently from the file name (all fav.m3u is
// written by Inca itself, in lower case, while the ini entry was typed by hand), so compare without case.
function samePath(a, b) {
    return path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();
}

function createList(state) {
    let searchPath = state.searchPath;
    if (!searchPath) searchPath = state.path;
    let path_ = state.path;
    if (path_ && !existsLocal(path_)) {
        if (state.searchTerm) path_ = state.searchTerm + '\\';
        else path_ = (PROFILE || '') + '\\Pictures\\';
        state.path = path_;
    }
    let list = '';
    state.listSize = 0;
    state._favNames = includesCI(state.toggles, 'Fav')
        ? new Set(PL.parse(state.allFav || '').map(e => lowerAscii(splitWinPath(e.path).nameNoExt)))
        : null;
    const recurse = includesCI(state.toggles, 'Recurse') || state.searchTerm;
    if (state.playlist) {
        const folders = [path.join(INCA, 'fav'), path.join(INCA, 'music'), path.join(DATA, 'temp')];
        for (const f of folders) {
            let names = [];
            try {
                names = fs.readdirSync(f);
            } catch (e) {
                continue;
            }
            for (const name of names) {
                if (!/\.m3u$/i.test(name)) continue;
                const full = path.join(f, name);
                if (state.searchTerm && includesCI(name, '-history.m3u')) continue;
                if (!state.searchTerm && !samePath(full, toLocal(state.playlist))) continue;
                if (state.searchTerm && samePath(full, path.join(INCA, 'fav', 'all fav.m3u'))) continue;
                const fold = splitWinPath(asWin(full)).nameNoExt;
                let idx = 0;
                for (const e of PL.read(full)) {
                    idx++;
                    if (!state.searchTerm || includesCI(e.path, state.searchTerm))
                        list += spool(state, e.path, idx, e.start, fold);
                }
            }
        }
    } else {
        for (const entry of String(searchPath || path_ || '').split('|')) {
            if (!entry) continue;
            const fold = parentFolderName(entry);
            const files = listFiles(entry, recurse);
            const root = extraRootFile(entry);
            if (root) files.unshift(root);
            let idx = 0;
            for (const full of files) {
                idx++;
                if (state.listSize >= 350000) break;
                list += spool(state, asWin(full), idx, state.start, fold);
            }
        }
    }
    if (list.endsWith('\r\n')) list = list.slice(0, -2); // StringTrimRight, list, 2
    let sort = state.sort;
    if (
        includesCI(state.playlist, '\\cache\\temp\\') ||
        includesCI(state.playlist, '/cache/temp/') ||
        inDataTemp(state.playlist)
    )
        sort = 'Playlist';
    let reverse = '';
    if (includesCI(state.toggles, 'Reverse') && sort !== 'Date' && sort !== 'Playlist') reverse = 'R';
    if (!includesCI(state.toggles, 'Reverse') && (sort === 'Date' || sort === 'Playlist')) reverse = 'R';
    if (includesCI(state.playlist, '-history.m3u')) reverse = '';
    if (sort === 'Playlist' && !state.playlist) sort = 'Shuffle';
    state.sort = sort;
    if (sort === 'Type') list = sortEntries(list, reverse + ' Z');
    else if (sort !== 'Shuffle') list = sortEntries(list, reverse + ' Z N');
    if (sort === 'Shuffle') list = sortEntries(list, 'Random Z');
    if (sort === 'Alpha' && state.playlist) list = sortEntries(list, reverse + ' Z \\');
    if (state.onScan) scanTick(state, state.listSize, true);
    return list;
}

async function createListAsync(state) {
    const delay = testWalkDelay || Number(process.env.INCA_SHADOW_WALK_DELAY || 0) || 0;
    if (delay) {
        if (testWalkBlock) {
            const t0 = Date.now();
            while (Date.now() - t0 < delay) {}
        } else await new Promise(r => setTimeout(r, delay));
    }
    throwIfCancelled(state);
    let searchPath = state.searchPath;
    if (!searchPath) searchPath = state.path;
    let path_ = state.path;
    if (path_ && !existsLocal(path_)) {
        if (state.searchTerm) path_ = state.searchTerm + '\\';
        else path_ = (PROFILE || '') + '\\Pictures\\';
        state.path = path_;
    }
    let list = '';
    state.listSize = 0;
    state._favNames = includesCI(state.toggles, 'Fav')
        ? new Set(PL.parse(state.allFav || '').map(e => lowerAscii(splitWinPath(e.path).nameNoExt)))
        : null;
    const recurse = includesCI(state.toggles, 'Recurse') || state.searchTerm;
    if (state.playlist) {
        const folders = [path.join(INCA, 'fav'), path.join(INCA, 'music'), path.join(DATA, 'temp')];
        for (const f of folders) {
            let names = [];
            try {
                names = await fs.promises.readdir(f);
            } catch (e) {
                continue;
            }
            let n = 0;
            for (const name of names) {
                if (!/\.m3u$/i.test(name)) continue;
                const full = path.join(f, name);
                if (state.searchTerm && includesCI(name, '-history.m3u')) continue;
                if (!state.searchTerm && !samePath(full, toLocal(state.playlist))) continue;
                if (state.searchTerm && samePath(full, path.join(INCA, 'fav', 'all fav.m3u'))) continue;
                const fold = splitWinPath(asWin(full)).nameNoExt;
                let idx = 0;
                for (const e of PL.read(full)) {
                    idx++;
                    if (!state.searchTerm || includesCI(e.path, state.searchTerm))
                        list += spool(state, e.path, idx, e.start, fold);
                    throwIfCancelled(state);
                    if (++n % 40 === 0) await yieldTick();
                }
            }
        }
    } else {
        for (const entry of String(searchPath || path_ || '').split('|')) {
            if (!entry) continue;
            const fold = parentFolderName(entry);
            throwIfCancelled(state);
            const t0 = Date.now();
            const rootP = extraRootFileAsync(entry);
            const cached = catalog.list(entry, !!recurse);
            let items;
            if (cached) {
                items = cached;
            } else {
                const walked = await listFilesWithMetaAsync(entry, recurse, state, { cache: false });
                if (!cancelled(state)) {
                    const remembered = catalog.remember(entry, walked, !!recurse);
                    if (!remembered) {
                        let d = toLocal(entry);
                        if (d.endsWith(path.sep) || d.endsWith('/') || d.endsWith('\\')) d = d.slice(0, -1);
                        setWalkCache(walkCacheKey(d, recurse), walked);
                    }
                }
                items = walked;
            }
            const root = await rootP;
            state.walkMs = Date.now() - t0;
            let idx = 0;
            if (root) {
                idx++;
                if (state.listSize < 350000) list += spool(state, asWin(root), idx, state.start, fold);
            }
            for (const it of items) {
                idx++;
                if (state.listSize >= 350000) break;
                list += spool(state, it.win || asWin(it.full), idx, state.start, fold, it);
                throwIfCancelled(state);
                if (idx % 200 === 0) await yieldTick();
            }
        }
    }
    if (list.endsWith('\r\n')) list = list.slice(0, -2);
    let sort = state.sort;
    if (
        includesCI(state.playlist, '\\cache\\temp\\') ||
        includesCI(state.playlist, '/cache/temp/') ||
        inDataTemp(state.playlist)
    )
        sort = 'Playlist';
    let reverse = '';
    if (includesCI(state.toggles, 'Reverse') && sort !== 'Date' && sort !== 'Playlist') reverse = 'R';
    if (!includesCI(state.toggles, 'Reverse') && (sort === 'Date' || sort === 'Playlist')) reverse = 'R';
    if (includesCI(state.playlist, '-history.m3u')) reverse = '';
    if (sort === 'Playlist' && !state.playlist) sort = 'Shuffle';
    state.sort = sort;
    if (sort === 'Type') list = sortEntries(list, reverse + ' Z');
    else if (sort !== 'Shuffle') list = sortEntries(list, reverse + ' Z N');
    if (sort === 'Shuffle') list = sortEntries(list, 'Random Z');
    if (sort === 'Alpha' && state.playlist) list = sortEntries(list, reverse + ' Z \\');
    if (state.onScan) scanTick(state, state.listSize, true);
    return list;
}

function writeUtf8Bom(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = String(text).replace(/(?<!\r)\n/g, '\r\n');
    fs.writeFileSync(file, '\uFEFF' + body, 'utf8');
}

let noIndex = ''; // shared on purpose: once set, it carries over to later entries of the same render

function mediaList(state, j, input, start, fold) {
    let poster = '';
    if (includesCI(state.transcoding, input) || (state.transcoding && includesCI(input, 'temp_'))) input = '';
    const sp0 = splitWinPath(asWin(input));
    const ext = (sp0.ext || '').toLowerCase();
    const media = sp0.nameNoExt;
    let type = state._type || mediaType(ext);
    if (type === 'video' && durations.audioOnly(input)) type = 'audio';
    const srcPath = input;
    let thumb = '';
    if (existsLocal(input) && input) thumb = srcPath;

    let fo = '';
    if (state.searchTerm || includesCI(state.toggles, 'Recurse'))
        fo = "<div style='overflow: hidden; text-overflow: ellipsis; width: 8em'>" + fold + '</div>';

    let dur = readDur(srcPath);
    const durT = timeFmt(dur);
    if (type === 'document' || type === 'image' || !dur) dur = 0;

    const cues = readText(path.join(DATA, 'cues', media + '.txt'));
    let favicon = '&#8203';
    const x = media + '.' + ext;
    if (!state.playlist || /duplicates\.m3u$/i.test(state.playlist)) {
        // temporary: hearts in the Duplicates playlist
        if (state._favSrc !== state.allFav) {
            // lower-case the fav lines once per render, not once per entry (was seconds on big pages)
            state._favSrc = state.allFav;
            state._favLines = PL.parse(state.allFav).map(e => ({ e, k: lowerAscii(e.path) }));
        }
        const xk = lowerAscii(x);
        for (const e of state._favLines) {
            if (e.k.includes(xk)) {
                favicon = '&#x2764';
                if (!state._music) start = e.e.start;
                break;
            }
        }
    }
    const seek = (Math.round((Number(start) || 0) * 10) / 10).toFixed(1); // one decimal kept: 24.0
    if (type === 'video') {
        const favPoster = path.join(DATA, 'posters', media + ' ' + seek + '.jpg');
        const defPoster = path.join(DATA, 'posters', media + '.jpg');
        if (existsLocal(favPoster)) thumb = favPoster;
        else if (existsLocal(defPoster)) thumb = defPoster;
        else thumb = path.join(DATA, 'icons', 'no link.png');
    }
    let size = sizeK(srcPath);
    if (type === 'document') size = Math.round(size);
    else if (size < 9900)
        size = (Math.round((size / 1000) * 10) / 10).toFixed(1); // 2.0 not 2
    else size = Math.round(size / 1000);

    let date = 'today';
    if (existsLocal(srcPath)) {
        const stamp = fileTimeStamp(srcPath);
        const sort_date = daysBetweenStamp(stamp);
        const years = Math.floor(sort_date / 365);
        if (years) date = years + ' y';
        else if (sort_date) date = sort_date + ' d';
    }

    if (type === 'audio' || type === 'm3u') thumb = path.join(DATA, 'icons', 'music.png');
    if (type === 'document' || includesCI(media, '-history')) thumb = path.join(DATA, 'icons', 'ebook.png');
    if (type === 'document' && truthy(state.listView)) thumb = '';

    let preload = "'auto'";
    poster = '';
    if (thumb && existsLocal(thumb)) {
        preload = "'none'";
        let t = asWin(thumb).split('%').join('%25').split('#').join('%23');
        poster = t;
    }
    if (state._music) start = m3uStartFor(state, srcPath);
    const m3uStart = state._music && Number(start) ? formatStart(start) : '';
    start = formatStart(start);

    let data = '';
    if (ext === 'txt') data = srcPath;
    else if (existsLocal(path.join(DATA, 'srt', media + '.srt')))
        data = INCA.replace(/\\/g, '/') + '/cache/srt/' + media + '.srt';
    if (existsLocal(path.join(DATA, 'json', media + '.json')))
        data = INCA.replace(/\\/g, '/') + '/cache/json/' + media + '.json';
    if (data) favicon = favicon + ' &#169';
    if (!existsLocal(srcPath)) noIndex = "<span class='warning'>disk ?</span>";
    let src = asWin(srcPath);
    src = src.split('%').join('%25').split('#').join('%23');
    data = String(data).split('%').join('%25').split('#').join('%23');
    const media_s = String(media).split("'").join('&apos;');
    if (!Number(size)) size = 0; // "0.0" counts as zero
    src = '"' + SERVER + src + '"';
    const posterSrc = poster ? SERVER + poster : '';
    poster = poster ? 'poster = "' + SERVER + poster + '"' : '';
    data = data ? '"' + SERVER + data + '"' : '""';
    const favj = existsLocal(path.join(DATA, 'json', media + '.json')) ? 'fj' : '';
    const caption = '<pre id="dat' + j + '" style=\'display: none\' type="text/plain" data=' + data + '></pre>\n';

    const vars = {
        j,
        type,
        start,
        dur,
        size,
        poster,
        preload,
        src,
        favicon,
        favj,
        media_s,
        fo,
        caption,
        cues,
        noIndex,
        ext,
        date,
        durT,
        fold
    };
    if (state._music) {
        vars.media_t = escHtml(media);
        vars.fold_t = fo ? escHtml(fold) : '';
        vars.durM = dur ? durT : '';
        vars.cueM = cueEntry(cues);
        vars.m3uStart = m3uStart;
        vars.posterSrc = posterSrc ? 'src="' + posterSrc + '"' : '';
    }
    const tpl = state._music ? T.MUSIC_ROW : truthy(state.listView) ? T.ROW : T.GRID;
    state.mediaList = (state.mediaList || '') + fillTemplate(tpl, vars);
}

function discoverSubfolders(state) {
    if (state.playlist || state.searchTerm) {
        state.subfolders = '';
        state.showSubs = '';
        return;
    }
    const here = asWin(state.path).replace(/\\+$/, '') + '\\';
    const hereL = here.toLowerCase();
    // deepest Fol root that contains (or is) the current folder
    let root = '';
    for (const raw of (state.fol || '').split('|')) {
        if (!raw) continue;
        const f = raw.replace(/\\+$/, '') + '\\';
        if (hereL.startsWith(f.toLowerCase()) && f.length > root.length) root = f;
    }
    if (!root) {
        state.subfolders = '';
        state.showSubs = '';
        return;
    }
    // rebuild the open branch fresh from disk (root first, deeper subfolders appended at the end)
    const rel = here.slice(root.length).split('\\').filter(Boolean);
    const chain = [root];
    for (const seg of rel) chain.push(chain[chain.length - 1] + seg + '\\');
    const subs = [];
    for (let i = 0; i < chain.length; i++) {
        const dir = toLocal(chain[i]);
        let names = [];
        try {
            names = fs.readdirSync(dir);
        } catch (e) {
            names = [];
        }
        for (const name of names) {
            if (name[0] === '.') continue;
            const full = path.join(dir, name);
            try {
                if (!fs.statSync(full).isDirectory()) continue;
            } catch (e) {
                continue;
            }
            subs.push(asWin(full) + '\\');
        }
    }
    state.subfolders = subs.join('|');
    state.showSubs = rel.length ? 'true' : '';
}

function renderPage(state, list) {
    if (!state.path) return { htm: '', mediaList: '', skipped: 'no-path' };
    if (!truthy(state.index)) state.index = 0;
    state.mediaList = '';
    state._music = isMusicPage(state) && truthy(state.listView); // music list rows only; thumbs is the normal page
    state._musicUi = isMusicPage(state); // sound ribbon on list and thumbs of a music folder
    noIndex = '';
    const pathParts = String(state.path).split('\\').filter(Boolean);
    let heading = pathParts[pathParts.length - 1] || '';
    // heading = the last folder name; "C:\Videos\" ends with an empty element, so take the one before it
    const rawParts = String(state.path).split('\\');
    heading =
        rawParts[rawParts.length - 2] !== undefined && rawParts[rawParts.length - 1] === ''
            ? rawParts[rawParts.length - 2]
            : rawParts[rawParts.length - 1];
    if (state.searchTerm) heading = '';
    if (state.playlist) heading = splitWinPath(asWin(state.playlist)).nameNoExt;
    let lastIndex = state.command === 'More' ? (Number(state.value) || 0) - 1 : 0;
    let page;
    if (Number(state.index) > 32) page = Number(state.index);
    else if (state.folder === 'History') page = 300;
    else page = 32;
    const lines = String(list || '')
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter(l => l.replace(/\r$/, '') !== '');
    let n = 0;
    for (const line of lines) {
        n++;
        if (!(n > lastIndex && n < lastIndex + page + 1)) continue;
        const item = line.replace(/\r$/, '').split('/');
        const src = item[1] || '';
        const typ = item[2] || '';
        const seek = item[3];
        const fold = item[4] || '';
        state._type = typ;
        // shadow: do not Index() and do not append -history.m3u / History()
        try {
            mediaList(state, n, src, seek, fold);
        } catch (e) {}
    }
    if (state.command === 'More') {
        if (lastIndex + page >= state.listSize || !state.mediaList) {
        }
        return { htm: '', mediaList: state.mediaList, more: true };
    }
    discoverSubfolders(state);
    const title = state.safeTitle ? htmlText(state.folder) : state.folder; // The tab title shows exactly the folder name
    let typ = 'Type';
    if (includesCI(state.toggles, 'Fav')) typ = 'Fav';
    else if (includesCI(state.toggles, 'Audio')) typ = 'Audio';
    else if (includesCI(state.toggles, 'Image')) typ = 'Image';
    else if (includesCI(state.toggles, 'Video')) typ = 'Video';
    let lit = '';
    if (state.searchTerm) lit += 'Search ';
    if (includesCI(state.toggles, 'Recurse') || state.showSubs) lit += 'Sub ';
    if (!state.playlist && !state.showSubs && includesCI(state.fol, state.folder)) lit += 'Fol ';
    else if (state.playlist && includesCI(state.path, '\\music\\')) lit += 'Music ';
    else if (state.playlist && includesCI(state.path, '\\fav\\')) lit += 'Fav ';
    const pl = !state.playlist ? '' : includesCI(state.path, '\\music\\') ? '&#x266B;' : '&#10084;';
    let scroll = 'Fol';
    let st = '';
    if (state.searchTerm) {
        st = String(state.searchTerm).split('#').join('%23').split("'").join('&apos;');
        scroll = 'Fol';
    } else if (Number(state.silent) !== 999) {
        if (includesCI(state.path, '\\inca\\fav\\')) scroll = 'Fav';
        if (includesCI(state.path, '\\inca\\music\\')) scroll = 'Music';
        if (state.showSubs) scroll = 'Sub';
    }
    let x = String(state.searchTerm || '')
        .slice(0, 1)
        .toUpperCase();
    if (/^[A-Z]$/.test(x) && state.searchTerm) scroll = 'my' + x;

    const pdMusic = attr(state.music),
        pdSub = attr(state.subfolders),
        pdFol = attr(state.fol);
    const pdFav = attr(state.fav),
        pdSearch = attr(state.search),
        pdCur = attr(state.folder);
    const pdTerm = attr(state.searchTerm);
    let add = '',
        subs = '';
    if (state.searchTerm && !includesCI(state.search, state.searchTerm + '|')) add = '&#xFF0B;';
    if (state.subfolders) subs = '&#x1F5C1;';
    const folder_s = String(state.folder || '')
        .split("'")
        .join('&apos'); // no semicolon, as always
    const wheelDir = truthy(Number(setting(state.config, 'WheelDir')) * 1) ? 1 : -1;
    const keepSelected = state.command === 'View' ? state.selected || '' : '';
    // what globals() used to get as 11 positional arguments, now named (values as the old call gave them: / not \)
    const slash = s => String(s ?? '').split('\\').join('/');
    const num = n => Number(n) || 0;
    const pageData = {
        page: {
            folder: slash(folder_s),
            playlist: slash(state.playlist),
            index: num(state.index),
            listSize: num(state.listSize),
            keepSelected: slash(keepSelected)
        },
        prefs: {
            wheelDir,
            defPause: num(state.defPause),
            sort: slash(state.sort),
            filt: num(state.filt),
            listView: num(state.listView),
            toggles: slash(state.toggles)
        }
    };

    const vars = {
        sort: state.sort || '',
        toggles: state.toggles || '',
        listView: state.listView || 0,
        playlist: state.playlist || '',
        path: state.path || '',
        searchPath: state.searchPath || '',
        searchTerm: state.searchTerm || '',
        subfolders: state.subfolders || '',
        defPause: state.defPause || 0,
        title,
        folder_s,
        wheelDir,
        pageData: jsonScript(pageData),
        filt: state.filt || 0,
        keepSelected,
        index: state.index || 0,
        listSize: state.listSize || 0,
        scroll,
        server: SERVER,
        inca: INCA,
        lit,
        heading,
        st,
        lastSearch: state.lastSearch || '',
        add,
        subs,
        pl,
        type: typ,
        pdMusic,
        pdSub,
        pdFol,
        pdFav,
        pdSearch,
        pdCur,
        pdTerm,
        mediaList: state.mediaList || '',
        musicClass: state._music ? ' music-page' : state._musicUi ? ' music-thumbs' : '',
        topClass: setting(state.config, 'MenuBottom') == 1 ? '' : ' top', // setup: Menu at bottom (off = top)
        musicCss: state._musicUi ? '<link rel="stylesheet" href="' + SERVER + INCA + '/music.css">\n' : '',
        musicScript: state._musicUi ? '<script src="' + SERVER + INCA + '/music.js"></script>\n' : ''
    };
    const header = fillTemplate(T.HEADER, vars).split('\\').join('/');
    const body = fillTemplate(T.BODY, vars).split('\\').join('/');
    const script = fillTemplate(T.SCRIPTS, vars);
    const htm = header + body + script + '\n</body>\n</html>\n';
    return { htm, mediaList: state.mediaList || '', header, body, script, more: false };
}

// JSON for a <script type='application/json'>: '<' escaped so a name with </script> cannot end the script early
function jsonScript(o) {
    return JSON.stringify(o)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

function needsSetup() {
    ensureSettings();
    let hasIni = false;
    try {
        hasIni = fs.existsSync(SETTINGS) || fs.existsSync(SETTINGS_LEGACY);
    } catch (e) {}
    if (!hasIni) return true;
    return /(^|\|)firstRun\/1(\||$)/i.test(loadSettings().config || '');
}

module.exports = {
    loadSettings,
    needsSetup,
    folStore,
    setting,
    readAllFav,
    htmlText,
    titleRoundTrips,
    timeFmt,
    attr,
    createList,
    createListAsync,
    spool,
    renderPage,
    mediaList,
    isMusicPage,
    sortEntries,
    fillTemplate,
    writeUtf8Bom,
    listFiles,
    listFilesAsync,
    daysBetweenStamp,
    fileTimeStamp,
    parentFolderName,
    _setWalkDelay,
    _setIncludeDirRoot,
    _clearWalkCache,
    _walkCache: walkCache,
    _WALK_MAX_ENTRIES: WALK_MAX_ENTRIES,
    formatStart,
    extraRootFile,
    extraRootFileAsync
};
