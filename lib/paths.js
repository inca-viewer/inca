// Inca folder layout and path conversions, matching what ahk.ahk uses.
const path = require('path');

const INCA = path.dirname(__dirname);				// Inca root = folder holding server.js (AHK: inca := A_ScriptDir)
const PROFILE = process.env.USERPROFILE || process.env.HOME || '';	// AHK: EnvGet, profile, UserProfile
const SERVER = 'http://localhost:3000/';			// AHK: Global server

const P = {
    inca: INCA,
    profile: PROFILE,
    history: path.join(INCA, 'fav', 'History.m3u'),
    voices: path.join(INCA, 'cache', 'voices'),
    cues: (media) => path.join(INCA, 'cache', 'cues', media + '.txt'),
    list: (folder) => path.join(INCA, 'cache', 'temp', folder + '.txt'),	// written by CreateList()
    json: (media) => path.join(INCA, 'cache', 'json', media + '.json'),
    srt: (media) => path.join(INCA, 'cache', 'srt', media + '.srt'),
    speech: (media) => path.join(INCA, 'cache', 'speech', media),
    voiceFile: (name) => path.join(INCA, 'cache', 'voices', name + '.mp3'),
    downloads: (...parts) => path.join(PROFILE, 'Downloads', ...parts),
};

// AHK StrReplace is case-insensitive for A-Z only (StringCaseSense Off)
function replaceAllCI(hay, needle, rep) {
    if (!needle) return hay;
    const low = s => s.replace(/[A-Z]/g, c => c.toLowerCase());
    const h = low(hay), n = low(needle);
    let out = '', i = 0, j;
    while ((j = h.indexOf(n, i)) !== -1) { out += hay.slice(i, j) + rep; i = j + needle.length; }
    return out + hay.slice(i);
}

// Browser src/url -> Windows path, exactly as addHistory() in ahk.ahk (no URL-decoding, like AHK)
function urlToPath(p) {
    p = replaceAllCI(String(p ?? ''), SERVER, '');
    p = p.split('/').join('\\');
    if (/^\\?inca\\/i.test(p)) p = INCA + '\\' + p.replace(/^\\?inca\\/i, '');
    else if (!/^[a-zA-Z]:\\/.test(p)) p = INCA.slice(0, 2) + p;	// AHK: SubStr(A_ScriptDir, 1, 2) . p
    return p;
}

// X-Inca-Folder header (sent by inca() in java.js) -> AHK `folder`
function folderFromHeader(h) {
    if (typeof h !== 'string' || h === '') return null;
    try { h = decodeURIComponent(h); } catch (e) { return null; }
    return h.replace(/&apos;?/g, "'");			// RenderPage writes ' as "&apos" (no ;) into globals()
}

// AHK paths use backslashes; on Linux we turn them into real paths under INCA.
function toLocal(p) {
    p = String(p || '');
    if (process.platform === 'win32') return p;
    p = p.replace(/\\/g, '/');
    if (!path.isAbsolute(p)) p = path.join(INCA, p);
    return p;
}

// First-line <!-- key=val|... --> of cache\html\<folder>.htm (GetTabSettings).
// Returns null if the .htm is missing (caller should decline to AHK).
const fs = require('fs');
// Longer keys first so `path=` cannot steal the tail of `searchPath=`.
// filt: Phase 5 Node pages add it at the end (AHK pages don't have it).
const TAB_KEYS = ['searchPath', 'searchTerm', 'subfolders', 'listView', 'playlist', 'defPause', 'toggles', 'sort', 'path', 'filt'];

// Values like searchPath and subfolders contain `|`, so we must not split the whole comment on `|`.
function parseTabComment(line) {
    line = String(line || '').replace(/^\uFEFF/, '');
    if (!line.includes('<!--')) return {};
    line = line.replace(/^<!--\s*/, '').replace(/\s*-->$/, '');
    const out = {};
    const re = new RegExp('(?:^|\\|)(' + TAB_KEYS.join('|') + ')=', 'g');
    const hits = [];
    let m;
    while ((m = re.exec(line))) hits.push({ key: m[1], at: m.index, end: m.index + m[0].length });
    for (let i = 0; i < hits.length; i++) {
        const valEnd = i + 1 < hits.length ? hits[i + 1].at : line.length;
        let val = line.slice(hits[i].end, valEnd);
        if (hits[i].key === 'path' || hits[i].key === 'playlist' || hits[i].key === 'searchPath' || hits[i].key === 'subfolders')
            val = val.split('/').join('\\');
        out[hits[i].key] = val;
    }
    return out;
}

function parseTabSettings(folder) {
    if (!folder) return null;
    const file = path.join(INCA, 'cache', 'html', folder + '.htm');
    let first;
    try { first = (fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0] || ''); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    return parseTabComment(first);
}


function asWin(p) { return String(p || '').split('/').join('\\'); }

module.exports = { P, INCA, PROFILE, SERVER, urlToPath, folderFromHeader, replaceAllCI, toLocal, parseTabComment, parseTabSettings, asWin };
