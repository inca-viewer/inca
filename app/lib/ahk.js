// Small helpers that copy AutoHotkey v1 behaviour, so Node writes the same bytes inca.exe would.
const fs = require('fs');
const { P } = require('./paths');

const BOM = '\uFEFF';
const { physical } = require('./paths');		// old cache\ names -> data\ (batch 6 layout)

// FileRead: strips a UTF-8 BOM. Missing file -> ''.
function fileRead(file) {
    file = physical(file);
    try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); }
    catch (e) { if (e.code === 'ENOENT') return ''; throw e; }
}

// FileAppend, text, file, UTF-8:
//  - text mode: a lone `n is written as `r`n (an existing `r`n stays `r`n)
//  - a BOM is written when the file is new (or empty)
// A missing parent folder (e.g. inca\\fav on a fresh install) is created and the write retried once. Returns false only if that fails too.
function mkParent(file) {
    try { fs.mkdirSync(require('path').dirname(file), { recursive: true }); return true; } catch (e) { return false; }
}
function fileAppend(file, text) {
    file = physical(file);
    text = String(text).replace(/(?<!\r)\n/g, '\r\n');
    let size = -1;
    try { size = fs.statSync(file).size; } catch (e) {}
    let made = false;
    for (let tries = 1; ; tries++) {				// Windows: retry briefly if inca.exe has it open
        try { fs.appendFileSync(file, (size <= 0 ? BOM : '') + text, 'utf8'); return true; }
        catch (e) {
            if (e.code === 'ENOENT' && !made) { made = true; if (mkParent(file)) { size = -1; continue; } return false; }
            if (e.code === 'ENOENT') return false;
            if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
}

// Whole-file replace with the same bytes fileAppend gives a new file (BOM, CRLF), but crash-safe:
// written to a temp name beside it, then renamed over the target, so the file is always the old or the new
// version, never half-written or missing. A missing parent folder is created; returns false only if that fails.
let tmpSeq = 0;
function writeAtomic(file, text) {
    file = physical(file);
    text = String(text).replace(/(?<!\r)\n/g, '\r\n');
    const tmp = file + '.tmp' + process.pid + '-' + (tmpSeq++);
    try { fs.writeFileSync(tmp, BOM + text, 'utf8'); }
    catch (e) {
        if (e.code !== 'ENOENT') throw e;
        if (!mkParent(file)) return false;				// missing parent folder: create it, write once more
        try { fs.writeFileSync(tmp, BOM + text, 'utf8'); } catch (e2) { if (e2.code === 'ENOENT') return false; throw e2; }
    }
    for (let tries = 1; ; tries++) {				// Windows: retry briefly if something has the target open
        try { fs.renameSync(tmp, file); return true; }
        catch (e) {
            if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) { try { fs.unlinkSync(tmp); } catch (e2) {} throw e; }
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
}

function fileDelete(file) {
    file = physical(file);
    try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}

// AHK v1 string rules (StringCaseSense Off: only A-Z fold)
const lowerAZ = s => String(s).replace(/[A-Z]/g, c => c.toLowerCase());
const inStr = (hay, needle) => lowerAZ(hay).includes(lowerAZ(needle));
const NUM = /^\s*[-+]?(0x[0-9a-f]+|(\d+\.?\d*|\.\d+)(e[-+]?\d+)?)\s*$/i;
const isNum = s => NUM.test(String(s));
const num = s => isNum(s) ? Number(String(s).trim()) : null;	// AHK 1*s: number, or "" (null here) if not numeric
// AHK `=` / `!=`: numeric compare when both look numeric, else case-insensitive string compare
const eq = (a, b) => (isNum(a) && isNum(b)) ? num(a) === num(b) : lowerAZ(a) === lowerAZ(b);

// AHK SplitPath (backslash paths)
function splitPath(p) {
    const i = p.lastIndexOf('\\');
    const name = p.slice(i + 1), dir = i >= 0 ? p.slice(0, i) : '';
    const d = name.lastIndexOf('.');
    return { dir, name, ext: d >= 0 ? name.slice(d + 1) : '', nameNoExt: d >= 0 ? name.slice(0, d) : name };
}

// getMedia(id) + DetectMedia(): line `id` of cache\temp\<folder>.txt = "sortKey/src/type/start/fold".
// Returns null when AHK would not have set src (bad id, no list, no such line).
// Returns undefined when Node can't know the answer (no folder) -> caller should let AHK handle it.
function getMedia(folder, id) {
    if (!/^\d+$/.test(String(id)) || Number(id) === 0) return null;	// AHK: if !id return
    if (!folder || /[\\/]|^\.\.?$/.test(folder)) return undefined;	// folder is a name, never a path
    let text;
    try { text = fs.readFileSync(P.list(folder), 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return undefined; throw e; }
    const line = text.replace(/^\uFEFF/, '').split('\n')[Number(id) - 1];
    if (line === undefined) return null;
    const parts = line.replace(/\r$/, '').split('/');
    const src = parts[1] || '';
    if (!src) return null;
    const sp = splitPath(src);
    const ext = sp.ext.toLowerCase();
    return { src, start: parts[3], fold: parts[4], mediaPath: sp.dir, media: sp.nameNoExt, ext,
             type: decodeExt(ext), exists: fs.existsSync(src) };
}

// DecodeExt() L1575. InStr is a substring test, copied on purpose (e.g. "p4" counts as "mp4").
function decodeExt(ex) {
    ex = String(ex).replace(/[A-Z]/g, c => c.toLowerCase());
    if (inStr('jpg png jpeg webp gif heic svg', ex)) return 'image';
    if (inStr('mp4 wmv avi mov webm mpg mpeg flv divx mkv asf m4v mvb rmvb vob rm ts', ex)) return 'video';
    if (inStr('mp3 m4a wma mid wav', ex)) return 'audio';
    if (inStr('pdf txt rtf doc epub mobi htm html js css ini ahk vtt srt bat json', ex)) return 'document';
    if (ex === 'm3u') return 'm3u';
}

const firstSelected = sel => String(sel ?? '').split(',')[0];	// AHK: StrSplit(selected, ",").1

module.exports = { BOM, fileRead, fileAppend, writeAtomic, fileDelete, lowerAZ, inStr, isNum, num, eq, splitPath, getMedia, decodeExt, firstSelected };
