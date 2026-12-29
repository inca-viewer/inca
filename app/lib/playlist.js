// Playlists are standard m3u. One reader and writer for every .m3u Inca touches.
// Inca writes:   #EXTM3U, then per entry an optional  #EXTVLCOPT:start-time=N  line and the full path. UTF-8 with BOM, CRLF.
// Inca reads:    UTF-8 (BOM or not), UTF-16 LE/BE (BOM), else windows-1252. Blank lines, #EXTM3U, #EXTINF and other # lines
//                are skipped; #EXTVLCOPT:start-time=N gives the next entry its start. file:/// entries are decoded,
//                / becomes \ and a relative entry is taken from the playlist's own folder.
// An entry is { path, start } where start is a string ('' = none).
const fs = require('fs');
const path = require('path');
const { includesCI, lowerAscii } = require('./text');
const { appendText, deleteFile, writeTextAtomic } = require('./textfile');
const { INCA, asWin, toLocal } = require('./paths');

function decode(buf) {
    if (!buf || !buf.length) return '';
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.slice(3).toString('utf8');
    if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
    if (buf[0] === 0xfe && buf[1] === 0xff) {
        const b = Buffer.from(buf.slice(2, buf.length - (buf.length % 2)));
        return b.swap16().toString('utf16le');
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {}
    try {
        return new TextDecoder('windows-1252').decode(buf);
    } catch (e) {
        return buf.toString('latin1');
    }
}
const isUtf8 = buf => {
    if (buf[0] === 0xff || buf[0] === 0xfe) return false;
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(buf);
        return true;
    } catch (e) {
        return false;
    }
};

function fixPath(p, dir) {
    p = p.trim();
    if (/^file:/i.test(p)) {
        p = p.slice(5); // file:///C:/a -> C:/a, file://server/share -> \\server\share
        if (/^\/\/localhost\//i.test(p)) p = p.slice(11);
        else if (!/^\/\/[^/]/.test(p)) p = p.replace(/^\/\/(?=\/)/, '');
        if (/^\/[a-z]:/i.test(p)) p = p.slice(1);
        try {
            p = decodeURIComponent(p);
        } catch (e) {}
    } else if (/^[a-z][a-z0-9+.-]+:\/\//i.test(p)) return p; // http:// and the like: leave alone
    p = asWin(p);
    if (!/^[a-z]:\\|^\\/i.test(p) && dir) p = path.win32.normalize(asWin(dir) + '\\' + p);
    return p;
}

// text of an m3u -> entries. dir = the playlist's folder, for relative entries.
function parse(text, dir) {
    const out = [];
    let start = '';
    for (const raw of String(text || '')
        .replace(/^\uFEFF/, '')
        .split(/\r\n|\n|\r/)) {
        const line = raw.trim();
        if (!line) continue;
        if (line[0] === '#') {
            const m = /^#EXTVLCOPT:\s*start-time\s*=\s*(.*)$/i.exec(line);
            if (m) start = m[1].trim();
            continue;
        }
        out.push({ path: fixPath(line, dir), start });
        start = '';
    }
    return out;
}

function read(file) {
    let buf;
    try {
        buf = fs.readFileSync(toLocal(file));
    } catch (e) {
        return [];
    }
    return parse(decode(buf), path.win32.dirname(asWin(file)));
}

const hasStart = s => s !== undefined && s !== null && String(s).trim() !== '' && Number(s) !== 0;
const lines = entries =>
    entries
        .map(
            e => (hasStart(e.start) ? '#EXTVLCOPT:start-time=' + String(e.start).trim() + '\r\n' : '') + e.path + '\r\n'
        )
        .join('');
const format = entries => '#EXTM3U\r\n' + lines(entries);

function write(file, entries) {
    return writeTextAtomic(toLocal(file), format(entries));
}

// add entries at the end. A file that is not UTF-8 (someone's UTF-16 list) is rewritten as UTF-8 first.
function append(file, entries) {
    if (!Array.isArray(entries)) entries = [entries];
    let buf = null;
    try {
        buf = fs.readFileSync(toLocal(file));
    } catch (e) {}
    const empty = !buf || !buf.length || (buf.length === 3 && buf[0] === 0xef);
    if (empty) return appendText(toLocal(file), format(entries));
    if (!isUtf8(buf)) return write(file, read(file).concat(entries));
    const nl = buf[buf.length - 1] === 0x0a ? '' : '\r\n';
    return appendText(toLocal(file), nl + lines(entries));
}

// same entry? path without case (A-Z, NTFS), start to one decimal ('' = 0), as getMedia's seek
const round1 = s => (Math.round((Number(s) || 0) * 10) / 10).toFixed(1);
const same = (e, src, seek) => lowerAscii(e.path) === lowerAscii(src) && round1(e.start) === round1(seek);
const has = (entries, src) => entries.some(e => lowerAscii(e.path) === lowerAscii(src));

// rebuild fav\all fav.m3u from fav\*.m3u (recursive), except History.m3u
function allFav() {
    const favDir = path.join(INCA, 'fav'),
        dest = path.join(favDir, 'all fav.m3u');
    deleteFile(dest);
    let all = null;
    const order = (a, b) => {
        const x = a.toUpperCase(),
            y = b.toUpperCase();
        return x < y ? -1 : x > y ? 1 : 0;
    }; // NTFS order
    const walk = dir => {
        let names = [];
        try {
            names = fs.readdirSync(dir).sort(order);
        } catch (e) {
            return;
        }
        const dirs = [];
        for (const n of names) {
            const full = path.join(dir, n);
            let st;
            try {
                st = fs.statSync(full);
            } catch (e) {
                continue;
            }
            if (st.isDirectory()) {
                dirs.push(full);
                continue;
            }
            if (!/\.m3u$/i.test(n) || full === dest) continue;
            if (includesCI(asWin(full), '\\History.m3u')) continue;
            if (lowerAscii(n) === 'duplicates.m3u') continue; // the duplicate finder's review list, not a favourite
            all = (all || []).concat(read(full));
        }
        for (const d of dirs) walk(d); // files first, then subfolders
    };
    walk(favDir);
    if (all) write(dest, all);
}

module.exports = { decode, parse, read, format, write, append, same, has, round1, allFav };
