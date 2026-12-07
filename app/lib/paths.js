// Inca folder layout and path conversions (the helper uses the same layout).
const fs = require('fs');
const path = require('path');

// Layout:  inca\inca.exe  inca\fav  inca\music
//                    inca\app\server.js  app\lib  app\web  app\helper  app\tools (node, ffmpeg, yt-dlp, Ahk2Exe, ai, python ...)
//                    inca\data (was cache\: json, srt, thumbs ...)  data\logs  data\node-cmds.txt  inca\settings.ini (with fav, music)
const APP = path.dirname(__dirname); // inca\app (holds server.js and lib)
const INCA = path.dirname(APP); // Inca root: inca.exe, settings.ini, fav, music. Browser URLs still use it (/inca/..., D:/inca/cache/...)
const WEB = path.join(APP, 'web'); // java.js, css.css, osk.js, pitch.js, music.js, music.css
const HELPER = path.join(APP, 'helper'); // ahk.ahk, compile.cmd, inca.exe
const TOOLS = path.join(APP, 'tools'); // third-party programs (was cache\apps)
const DATA = path.join(INCA, 'data'); // user data (was cache\), never replaced by an update
const LOGS = path.join(DATA, 'logs');
const PROFILE = process.env.USERPROFILE || process.env.HOME || '';
const SERVER = 'http://localhost:3000/';
const SETTINGS = path.join(INCA, 'settings.ini'); // [Settings] (was ini.ini)
const SETTINGS_LEGACY = path.join(INCA, 'ini.ini');

function ensureSettings() {
    // if settings.ini is missing but ini.ini exists, rename once (never delete)
    try {
        if (!fs.existsSync(SETTINGS) && fs.existsSync(SETTINGS_LEGACY)) fs.renameSync(SETTINGS_LEGACY, SETTINGS);
    } catch (e) {}
    return SETTINGS;
}

const P = {
    inca: INCA,
    profile: PROFILE,
    history: path.join(INCA, 'fav', 'History.m3u'),
    voices: path.join(DATA, 'voices'),
    cues: media => path.join(DATA, 'cues', media + '.txt'),
    list: folder => path.join(DATA, 'temp', folder + '.txt'), // written by CreateList()
    json: media => path.join(DATA, 'json', media + '.json'),
    srt: media => path.join(DATA, 'srt', media + '.srt'),
    speech: media => path.join(DATA, 'speech', media),
    voiceFile: name => path.join(DATA, 'voices', name + '.mp3'),
    downloads: (...parts) => path.join(PROFILE, 'Downloads', ...parts)
};

// Old names -> where the file lives now. Browser URLs, rendered pages, caption json ("voice":"/inca/cache/speech/..."),
// fav\History.m3u (...\cache\temp\x-history.m3u) still use the old names; they keep working through this.
//   <inca>\cache\apps\<x>   -> app\tools\<x>   (osk.js / pitch.js -> app\web, runtime/config files -> data, *.log -> data\logs)
//   <inca>\cache\<x>        -> data\<x>
//   <inca>\java.js css.css osk.js pitch.js -> app\web ;  <inca>\settings.ini stays in the Inca root (with fav, music)
// Anything else is returned unchanged.
const WEB_FILES = new Set(['java.js', 'css.css', 'osk.js', 'pitch.js', 'music.js', 'music.css']);
const DATA_FILES = new Set(['node-cmds.txt', 'node-ready.txt', 'ahk-helper.pid', 'elevenlabs_api.txt']);
function physical(p) {
    const s = String(p ?? '');
    if (!s) return s;
    const norm = s.replace(/[\\/]+/g, '/');
    const root = INCA.replace(/[\\/]+/g, '/').replace(/\/$/, '');
    if (!norm.toLowerCase().startsWith(root.toLowerCase() + '/')) return s;
    const rel = norm.slice(root.length + 1),
        low = rel.toLowerCase();
    let base = '',
        rest = rel;
    if (low === 'cache/apps') ((base = TOOLS), (rest = ''));
    else if (low === 'cache') ((base = DATA), (rest = ''));
    else if (low.startsWith('cache/apps/')) {
        rest = rel.slice(11);
        const r = rest.toLowerCase();
        if (!r.includes('/')) base = WEB_FILES.has(r) ? WEB : DATA_FILES.has(r) ? DATA : r.endsWith('.log') ? LOGS : '';
        if (!base) base = TOOLS;
    } else if (low.startsWith('cache/')) {
        base = DATA;
        rest = rel.slice(6);
    } else if (WEB_FILES.has(low)) base = WEB;
    else return s;
    return rest ? path.join(base, ...rest.split('/')) : base;
}

// case-insensitive for A-Z only, as everywhere in Inca
function replaceAllCI(hay, needle, rep) {
    if (!needle) return hay;
    const low = s => s.replace(/[A-Z]/g, c => c.toLowerCase());
    const h = low(hay),
        n = low(needle);
    let out = '',
        i = 0,
        j;
    while ((j = h.indexOf(n, i)) !== -1) {
        out += hay.slice(i, j) + rep;
        i = j + needle.length;
    }
    return out + hay.slice(i);
}

// Pages may use http://127.0.0.1:3000 (rewriteLocalOrigin) instead of http://localhost:3000
function stripServer(p) {
    p = replaceAllCI(String(p ?? ''), SERVER, '');
    return replaceAllCI(p, 'http://127.0.0.1:3000/', '');
}

// Browser src/url -> Windows path, exactly as addHistory has always done it (no URL-decoding)
function urlToPath(p) {
    p = stripServer(p);
    p = p.split('/').join('\\');
    if (/^\\?inca\\/i.test(p)) p = INCA + '\\' + p.replace(/^\\?inca\\/i, '');
    else if (!/^[a-zA-Z]:\\/.test(p)) p = INCA.slice(0, 2) + p; // no drive: use the Inca drive
    return p;
}

// X-Inca-Folder header (sent by inca() in java.js) -> the tab's folder
function folderFromHeader(h) {
    if (typeof h !== 'string' || h === '') return null;
    try {
        h = decodeURIComponent(h);
    } catch (e) {
        return null;
    }
    return h.replace(/&apos;?/g, "'"); // RenderPage writes ' as "&apos" (no ;) into globals()
}

// Inca paths use backslashes; on Linux we turn them into real paths under INCA.
function toLocal(p) {
    p = String(p || '');
    if (process.platform === 'win32') return physical(p);
    p = p.replace(/\\/g, '/');
    if (!path.isAbsolute(p)) p = path.join(INCA, p);
    return physical(p);
}

// First-line <!-- key=val|... --> of cache\html\<folder>.htm (GetTabSettings).
// Returns null if the .htm is missing (caller should leave it to the helper).
// Longer keys first so `path=` cannot steal the tail of `searchPath=`.
// filt: Node pages add it at the end (old pages don't have it).
const TAB_KEYS = [
    'searchPath',
    'searchTerm',
    'subfolders',
    'listView',
    'playlist',
    'defPause',
    'toggles',
    'sort',
    'path',
    'filt'
];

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
        if (
            hits[i].key === 'path' ||
            hits[i].key === 'playlist' ||
            hits[i].key === 'searchPath' ||
            hits[i].key === 'subfolders'
        )
            val = val.split('/').join('\\');
        out[hits[i].key] = val;
    }
    return out;
}

function parseTabSettings(folder) {
    if (!folder) return null;
    const file = path.join(DATA, 'html', folder + '.htm');
    let first;
    try {
        first =
            fs
                .readFileSync(file, 'utf8')
                .replace(/^\uFEFF/, '')
                .split(/\r?\n/)[0] || '';
    } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
    }
    return parseTabComment(first);
}

// Split a backslash path into folder, file name, extension (no dot) and name without extension.
// Only backslash separates, and ".bashrc" has extension "bashrc"; path.win32.parse differs on both, so it is not used here.
function splitWinPath(p) {
    const i = p.lastIndexOf('\\');
    const name = p.slice(i + 1),
        dir = i >= 0 ? p.slice(0, i) : '';
    const d = name.lastIndexOf('.');
    return { dir, name, ext: d >= 0 ? name.slice(d + 1) : '', nameNoExt: d >= 0 ? name.slice(0, d) : name };
}

function asWin(p) {
    return String(p || '')
        .split('/')
        .join('\\');
}

module.exports = {
    P,
    INCA,
    APP,
    WEB,
    HELPER,
    TOOLS,
    DATA,
    LOGS,
    SETTINGS,
    SETTINGS_LEGACY,
    ensureSettings,
    physical,
    PROFILE,
    SERVER,
    urlToPath,
    stripServer,
    folderFromHeader,
    replaceAllCI,
    toLocal,
    parseTabComment,
    parseTabSettings,
    asWin,
    splitWinPath
};
