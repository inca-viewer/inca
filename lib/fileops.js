// Phase 6: file operations that inca.exe did, copied step by step from ahk.ahk (5d774aa line numbers):
//   Delete() L636, DeleteEntries() L1032, Rename() L523 + RenameFile() L1076, Favorite() L661, Add() L675,
//   CutCopyPaste() L690, MoveEntry() L1048 (command "Move"), MoveFiles() L904 (Path with selected media),
//   Mute (ProcessMessage L257), AllFav() L1194.
// Each command runs here only if its own line is in cache\apps\node-cmds.txt (Path with selected = MoveFiles).
// A handler returns null to give the message to inca.exe unchanged (tab unknown, list file missing, ...).
// After a change the page is rebuilt the way Messages() did (reload 1/2/3 -> CreateList/RenderPage) and the
// reply is 'reload|<message>': java.js reloads the tab (the proven Phase 5 path) and shows <message> after it.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { INCA, toLocal, asWin, replaceAllCI } = require('./paths');
const A = require('./ahk');
const R = require('./render');
const { recycle, recycleMany } = require('./recycle');
const ffmpeg = require('./ffmpeg');

const nav = () => require('./nav');				// lazy: nav.js requires this file for Path with selected
const ahkTrue = v => R.ahkTrue(v);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CHECK = String.fromCharCode(0x2713);			// Chr(0x2713)
const inca = asWin(INCA);					// AHK %inca% (backslashes)
const cache = (...p) => path.join(INCA, 'cache', ...p);
const L = p => toLocal(p);

// ---------- AHK file commands ----------
function exists(p) { if (!p) return false; try { fs.lstatSync(L(p)); return true; } catch (e) { return false; } }
function isFile(p) { try { return fs.statSync(L(p)).isFile(); } catch (e) { return false; } }
function size(p) { try { const s = fs.statSync(L(p)); return s.isFile() ? s.size : null; } catch (e) { return null; } }	// FileGetSize ('' = null)
function sameCI(a, b) { return A.lowerAZ(path.resolve(L(a))) === A.lowerAZ(path.resolve(L(b))); }
function intoDir(src, dest) {					// FileMove/FileCopy to "folder\" keeps the name
    return /[\\/]$/.test(dest) ? dest + A.splitPath(String(src).split('/').join('\\')).name : dest;
}
// FileMove, src, dest [, overwrite]: false (ErrorLevel) if src is missing or dest exists without overwrite
function fileMove(src, dest, overwrite) {
    if (!isFile(src)) return false;
    dest = intoDir(src, dest);
    const s = L(src), d = L(dest);
    if (exists(dest) && !sameCI(src, dest)) {			// same file in another case = rename, allowed
        if (!overwrite) return false;
        try { fs.unlinkSync(d); } catch (e) { return false; }
    }
    try { fs.renameSync(s, d); return true; }
    catch (e) {
        if (e.code !== 'EXDEV') return false;			// other drive: copy then delete (MoveFileEx does this)
        try { fs.copyFileSync(s, d, fs.constants.COPYFILE_EXCL); fs.unlinkSync(s); return true; } catch (e2) { return false; }
    }
}
function fileCopy(src, dest, overwrite) {			// FileCopy, src, dest [, overwrite]
    if (!isFile(src)) return false;
    dest = intoDir(src, dest);
    try { fs.copyFileSync(L(src), L(dest), overwrite ? 0 : fs.constants.COPYFILE_EXCL); return true; } catch (e) { return false; }
}
function isDir(p) { try { return fs.statSync(L(p)).isDirectory(); } catch (e) { return false; } }
function moveDirMerge(s, d) {
    fs.mkdirSync(d, { recursive: true });
    for (const n of fs.readdirSync(s)) {
        const a = path.join(s, n), b = path.join(d, n);
        if (fs.statSync(a).isDirectory()) moveDirMerge(a, b);
        else { try { fs.unlinkSync(b); } catch (e) {} fs.renameSync(a, b); }
    }
    fs.rmdirSync(s);
}
function fileMoveDir(src, dest) {				// FileMoveDir, src, dest, 1 (overwrite = merge into dest)
    if (!isDir(src)) return false;
    try {
        if (!exists(dest) || sameCI(src, dest)) fs.renameSync(L(src), L(dest));
        else moveDirMerge(L(src), L(dest));
        return true;
    } catch (e) { return false; }
}
function fileCopyDir(src, dest) {				// FileCopyDir, src, dest, 1
    if (!isDir(src)) return false;
    try { fs.cpSync(L(src), L(dest), { recursive: true, force: true }); return true; } catch (e) { return false; }
}
function replaceFirstCI(hay, needle, rep) {			// StringReplace / StrReplace(.., Limit 1): case-insensitive A-Z
    hay = String(hay); needle = String(needle);
    if (!needle) return hay;
    const i = A.lowerAZ(hay).indexOf(A.lowerAZ(needle));
    return i < 0 ? hay : hay.slice(0, i) + (rep || '') + hay.slice(i + needle.length);
}
function round1(v) {						// Round(x, 1): "24.0"; not a number -> ""
    if (!A.isNum(v)) return '';
    return (Math.round(A.num(v) * 10) / 10).toFixed(1);
}
// getMedia(id) as globals: src, seek, target, media, mediaPath, ext, type; ok = what getMedia() returned (type if the file exists)
function media(folder, id) {
    const m = A.getMedia(folder, id);
    if (m === undefined) return undefined;
    if (!m) {
        let seek = '';						// FileReadLine failed or no src: src = "", seek of the (missing) field
        return { src: '', seek, target: '|' + seek, media: '', mediaPath: '', ext: '', type: '', ok: false };
    }
    const seek = round1(m.start);
    return { src: m.src, seek, target: m.src + '|' + seek, media: m.media, mediaPath: m.mediaPath, ext: m.ext,
             type: m.type || '', ok: !!(m.type && exists(m.src)) };	// DetectMedia: IfExist, %src% return type
}
// true if every numeric id can be read from the tab's list file (otherwise Node declines to AHK)
function listKnown(folder, ids) {
    for (const id of String(ids || '').split(',')) if (A.isNum(id) && A.getMedia(folder, id) === undefined) return false;
    return true;
}

// ---------- ini.ini (IniWrite) ----------
const INI = () => path.join(INCA, 'ini.ini');
function iniWritable() {
    try { const b = fs.readFileSync(INI()); return !(b[0] === 0xFF && b[1] === 0xFE); } catch (e) { return e.code === 'ENOENT'; }
}
// IniWrite, value, ini.ini, section, key: rewrite only that line ("key=value"), keep every other byte
function iniWrite(section, key, value) {
    let text = '';
    try { text = fs.readFileSync(INI()).toString('latin1'); } catch (e) {}
    const val = Buffer.from(String(value), 'utf8').toString('latin1');
    const lines = text.split('\n');
    const bare = l => l.replace(/\r$/, '');
    let inSec = false, secAt = -1, lastKey = -1, done = false;
    for (let i = 0; i < lines.length; i++) {
        const t = bare(lines[i]).trim();
        if (/^\[.*\]$/.test(t)) {
            if (inSec) break;
            inSec = A.lowerAZ(t.slice(1, -1).trim()) === A.lowerAZ(section);
            if (inSec) { secAt = i; lastKey = i; }
            continue;
        }
        if (!inSec) continue;
        const eqAt = bare(lines[i]).indexOf('=');
        if (t !== '') lastKey = i;
        if (eqAt > 0 && A.lowerAZ(bare(lines[i]).slice(0, eqAt).trim()) === A.lowerAZ(key)) {
            lines[i] = key + '=' + val + (lines[i].endsWith('\r') ? '\r' : '');
            done = true; break;
        }
    }
    if (!done) {
        if (secAt >= 0) lines.splice(lastKey + 1, 0, key + '=' + val + '\r');
        else {
            if (text && !text.endsWith('\n')) lines[lines.length - 1] += '\r\n';
            else if (lines[lines.length - 1] === '') lines.pop();
            lines.push('[' + section + ']\r', key + '=' + val + '\r', '');
        }
    }
    writeRetry(INI(), Buffer.from(lines.join('\n'), 'latin1'));
}
function writeRetry(file, data) {
    for (let tries = 1; ; tries++) {
        try { fs.writeFileSync(file, data); return; }
        catch (e) {
            if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
}

// ---------- AllFav() L1194: rebuild fav\all fav.m3u from fav\*.m3u (recursive), except History.m3u ----------
function allFav() {
    const favDir = path.join(INCA, 'fav'), dest = path.join(favDir, 'all fav.m3u');
    A.fileDelete(dest);
    const order = (a, b) => { const x = a.toUpperCase(), y = b.toUpperCase(); return x < y ? -1 : x > y ? 1 : 0; };	// NTFS order
    const walk = dir => {
        let names = [];
        try { names = fs.readdirSync(dir).sort(order); } catch (e) { return; }
        const dirs = [];
        for (const n of names) {
            const full = path.join(dir, n);
            let st; try { st = fs.statSync(full); } catch (e) { continue; }
            if (st.isDirectory()) { dirs.push(full); continue; }
            if (!/\.m3u$/i.test(n) || full === dest) continue;
            if (A.inStr(asWin(full), '\\History.m3u')) continue;
            A.fileAppend(dest, A.fileRead(full));
        }
        for (const d of dirs) walk(d);				// Loop Files FR: files first, then subfolders
    };
    walk(favDir);
}

// ---------- page refresh after a change (Messages() tail: CreateList(1|0), RenderPage) ----------
async function refresh(folder, reload, index, message, override) {
    let r = '';
    if (ahkTrue(reload)) r = await nav().rerender({ folder }, 'render|' + reload + '|' + (index ?? ''), override);
    r = String(r ?? '');
    if (r === 'reload|') return 'reload|' + (message || '');
    if (r.startsWith('toast|') || r.startsWith('address|')) return r;
    return message ? 'toast|' + message : 'done';
}
const lastOfSelection = sel => { const x = String(sel || '').split(','); return x.length >= 2 ? x[x.length - 2] : ''; };	// x[x.MaxIndex()-1]

// ---------- DeleteEntries() L1032 ----------
async function deleteEntries(playlist, folder, selected) {
    if (!ahkTrue(playlist) || !isFile(playlist)) return;	// IfNotExist, %playlist%
    let str = A.fileRead(L(playlist));
    await recycle(L(playlist));
    for (const id of String(selected || '').split(',')) {
        if (!ahkTrue(id)) continue;
        const m = media(folder, id);
        str = replaceFirstCI(str, (m ? m.target : '|') + '\r\n', '');
    }
    A.fileAppend(L(playlist), str);
    allFav();
}

// ---------- copies made for a name collision (MoveFiles L930 / L966) ----------
function copyAssets(m, newMedia) {
    const c = (dir, ext) => fileCopy(cache(dir, m.media + ext), cache(dir, newMedia + ext), 1);
    c('durations', '.txt'); c('posters', '.jpg'); c('thumbs', '.jpg'); c('json', '.json');
    c('cues', '.txt'); c('srt', '.srt'); c('posters', ' ' + m.seek + '.jpg');
    fileCopyDir(cache('speech', m.media), cache('speech', newMedia));
    const json = cache('json', newMedia + '.json');
    if (exists(json)) {
        let s = A.fileRead(json);
        s = replaceAllCI(s, '/cache/speech/' + m.media, '/cache/speech/' + newMedia);
        A.fileDelete(json);
        A.fileAppend(json, s);
    }
}

// ---------- MoveFiles() L904. ctx: address, folder (list to read), selected, long, button, playlist, path ----------
async function moveFiles(ctx) {
    if (ctx.button !== '1') return { popup: '', fail: '' };	// if (lastClick != "LButton") return
    const { long } = ctx, address = asWin(ctx.address), cpath = asWin(ctx.path);	// AHK paths are backslash paths
    let fail = '', popup = '';
    const toPlaylist = A.inStr(address, 'inca\\fav') || A.inStr(address, 'inca\\music');
    if (ahkTrue(ctx.playlist) && !A.inStr(address, '\\inca\\') && !long) popup = 'Use Long Click';
    else {
        const fields = String(ctx.selected || '').split(',');
        for (let i = 0; i < fields.length; i++) {
            const n = i + 1, id = fields[i];
            if (!A.isNum(id)) continue;
            let m = media(ctx.folder, id);
            popup = (long ? 'Copying ' : 'Moving ') + n;
            if (!A.inStr(cpath, '\\inca\\') && A.inStr(address, '\\inca\\')) popup = 'Added ' + n;
            if (toPlaylist) {
                const plStr = A.fileRead(L(address));
                if (A.inStr(plStr, m.target) && long) {			// already exists -> full media clone
                    let newMedia = '';
                    for (let k = 1; k <= 9999; k++) {
                        newMedia = m.media + ' - Copy (' + k + ')';
                        if (!exists(m.mediaPath + '\\' + newMedia + '.' + m.ext)) break;
                    }
                    if (!fileCopy(m.src, m.mediaPath + '\\' + newMedia + '.' + m.ext, 1)) {
                        fail = 'failed'; popup = 'Failed ' + n; continue;
                    }
                    copyAssets(m, newMedia);
                    const src = m.mediaPath + '\\' + newMedia + '.' + m.ext;
                    m = { ...m, src, target: src + '|' + m.seek, media: newMedia };
                    popup = 'Copied as ' + newMedia;
                }
                A.fileAppend(L(address), m.target + '\r\n');
                if (m.src && !A.inStr(cpath, '\\inca\\')) {
                    try { await ffmpeg.run(['-i', L(m.src), '-y', '-vf', 'scale=1280:1280/dar', '-vframes', '1', cache('posters', m.media + ' 0.0.jpg')]); } catch (e) {}
                }
            } else if (m.src) {						// to folder, not playlist
                const x = size(address + m.media + '.' + m.ext), y = size(m.src);
                let z = '';
                if (x && !ahkTrue(ctx.playlist)) {
                    for (let k = 1; k <= 9999; k++) {
                        z = '\\' + m.media + ' - Copy (' + k + ').' + m.ext;
                        if (!size(address + z)) break;
                    }
                }
                if (z) copyAssets(m, A.splitPath(z).nameNoExt);
                if (!long && String(x ?? '') === String(y ?? '')) { fail = 'failed'; popup = 'Duplicate ' + n; continue; }
                let ok = false;
                for (let t = 0; t < 4; t++) {
                    ok = long ? fileCopy(m.src, address + z) : fileMove(m.src, address + z);
                    if (ok) break;
                    await sleep(50);
                }
                if (!ok) { fail = 'failed'; popup = 'Failed ' + n; }
            }
        }
    }
    if (popup && !long && toPlaylist) await deleteEntries(ctx.playlist, ctx.folder, ctx.selected);
    return { popup, fail };
}
const moveToast = r => r.fail ? 'failed' : r.popup;

// ---------- RenameFile() L1076: returns true on error (AHK returns 1) ----------
async function renameFile(m, newName) {
    if (!isFile(m.src)) return true;
    const dest = m.mediaPath + '\\' + newName + '.' + m.ext;
    if (!fileMove(m.src, dest)) return true;
    for (const dir of [path.join(INCA, 'fav'), path.join(INCA, 'music')]) {
        const files = [];
        const walk = d => {
            let names = []; try { names = fs.readdirSync(d); } catch (e) { return; }
            for (const n of names) {
                const f = path.join(d, n);
                let st; try { st = fs.statSync(f); } catch (e) { continue; }
                if (st.isDirectory()) walk(f);
                else if (/\.m3u/i.test(n)) files.push(f);		// pattern *.m3u*.*
            }
        };
        walk(dir);
        for (const f of files) {
            let str = A.fileRead(f);
            if (!A.inStr(str, m.src)) continue;
            A.fileDelete(f);
            for (const line of str.split('\n')) {
                const parts = line.split('|');
                const x = parts[0], seek = (parts[1] ?? '').replace(/\r/g, '');
                const nw = m.mediaPath + '\\' + newName + '.' + m.ext + '|' + seek;
                const old = m.mediaPath + '\\' + m.media + '.' + m.ext + '|' + seek;
                if (m.src === x) {
                    str = replaceAllCI(str, old, nw);
                    fileMove(cache('posters', m.media + ' ' + seek + '.jpg'), cache('posters', newName + ' ' + seek + '.jpg'), 1);
                }
            }
            A.fileAppend(f, str);
        }
    }
    const mv = (dir, ext) => fileMove(cache(dir, m.media + ext), cache(dir, newName + ext), 1);
    mv('cues', '.txt'); mv('durations', '.txt'); mv('thumbs', '.jpg'); mv('posters', '.jpg'); mv('srt', '.srt'); mv('json', '.json');
    fileMoveDir(cache('speech', m.media), cache('speech', newName));
    const json = cache('json', newName + '.json');
    if (exists(json) && exists(cache('speech', newName))) {
        // FileRead / FileAppend without UTF-8: bytes go back unchanged, so work on the raw bytes
        let s = fs.readFileSync(json).toString('latin1');
        const b = t => Buffer.from(t, 'utf8').toString('latin1');
        s = replaceAllCI(s, b('/cache/speech/' + m.media), b('/cache/speech/' + newName));
        await recycle(json);
        fs.writeFileSync(json, Buffer.from(s.replace(/^\xEF\xBB\xBF/, ''), 'latin1'));
    }
    return false;
}

// ---------- clipboard (CutCopyPaste). Windows: PowerShell; tests: INCA_CLIPBOARD_FILE ----------
function ps(script, value) {
    return new Promise(resolve => {
        const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
                        { windowsHide: true, env: Object.assign({}, process.env, { INCA_CLIP: value ?? '' }) });	// text via env: no console encoding
        let out = '';
        const t = setTimeout(() => { try { p.kill(); } catch (e) {} }, 5000);
        p.stdout.on('data', d => { out += d; });
        p.on('error', () => { clearTimeout(t); resolve(null); });
        p.on('close', code => { clearTimeout(t); resolve(code === 0 ? out : null); });
        p.stdin.end();
    });
}
const clipboard = {
    async get() {
        if (process.env.INCA_CLIPBOARD_FILE) { try { return fs.readFileSync(process.env.INCA_CLIPBOARD_FILE, 'utf8'); } catch (e) { return ''; } }
        if (process.platform !== 'win32') return null;
        const out = await ps('[Console]::OutputEncoding=[Text.Encoding]::UTF8; $c = Get-Clipboard -Raw; if ($c) { [Console]::Out.Write($c) }');
        return out;
    },
    async set(text) {
        if (process.env.INCA_CLIPBOARD_FILE) { fs.writeFileSync(process.env.INCA_CLIPBOARD_FILE, text, 'utf8'); return true; }
        if (process.platform !== 'win32') return false;
        const out = await ps('Set-Clipboard -Value $env:INCA_CLIP', text);
        return out !== null;
    },
};

// ---------- tab state, the way Messages() had it (GetBrowser / GetTabSettings(1)) ----------
function tab(msg) {
    if (!msg.folder) return null;
    const st = nav()._loadTab(msg, R.loadSettings());
    return st.known ? st : null;
}
const STALE = 'toast|page out of date - open the folder again';		// inca.exe has no copy of these commands any more: say so
const header = (req, k) => String((req && req.headers && req.headers[k]) || '');

// Path with selected media: java sends the short click at mousedown and a long follow-up at 300 ms if still held.
// Wait briefly for that follow-up so a long click copies once instead of moving first.
const LONG_WAIT = 420;
const pending = new Map();
async function pathSelected(msg, req) {
    const hasHeaders = !!(req && req.headers && req.headers['x-inca-long'] !== undefined);
    const long = header(req, 'x-inca-long') === '1';
    const button = hasHeaders ? header(req, 'x-inca-button') : '1';	// old java.js: left click
    const key = [msg.folder, msg.selected, msg.address].join('#');
    if (hasHeaders && !long && button === '1') {
        const p = { long: false };
        pending.set(key, p);
        await sleep(LONG_WAIT);
        if (pending.get(key) === p) pending.delete(key);
        if (p.long) return '';						// the long follow-up does it (copy)
    } else if (long) { const p = pending.get(key); if (p) p.long = true; }
    return serial(async () => {
        const st = tab(msg);
        if (!st || !listKnown(msg.folder, msg.selected)) return STALE;
        nav()._panelAddress(st);
        if (!exists(st.address)) return 'toast|not found';		// Path(): PopUp("not found")
        const index = lastOfSelection(msg.selected);
        const r = await moveFiles({ address: st.address, folder: msg.folder, selected: msg.selected, long,
                                    button: long ? '1' : button, playlist: st.playlist, path: st.path });
        return refresh(msg.folder, long ? 1 : 3, index, moveToast(r));
    });
}

let chain = Promise.resolve();
function serial(fn) { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; }

const handlers = {
    // ProcessMessage L257: config Mute/<value>, IniWrite. No reply text, no reload.
    async Mute(msg) {
        if (!iniWritable()) return 'toast|ini.ini is UTF-16 - cannot save';
        return serial(async () => {
            const config = R.loadSettings().config;
            iniWrite('Settings', 'config', String(config).replace(/Mute\/[^|]*/g, () => 'Mute/' + msg.value));
            return 'done';
        });
    },

    // Add() L675: title-case the term, add to Search list (sorted, unique), page again (reload 1)
    async Add(msg) {
        if (!msg.address) return 'done';				// ProcessMessage: command == "Add" && address
        if (!iniWritable()) return 'toast|ini.ini is UTF-16 - cannot save';
        if (!tab(msg)) return STALE;
        return serial(async () => {
            let term = '';
            for (const ch of String(msg.address)) term += /\p{L}/u.test(term.slice(-1)) ? ch.toLowerCase() : ch.toUpperCase();
            let s = R.loadSettings().search + term + '|';
            const trailing = s.endsWith('|');
            const items = (trailing ? s.slice(0, -1) : s).split('|');
            items.sort((a, b) => { const x = A.lowerAZ(a), y = A.lowerAZ(b); return x < y ? -1 : x > y ? 1 : 0; });
            const out = items.filter((v, i) => i === 0 || A.lowerAZ(v) !== A.lowerAZ(items[i - 1]));
            iniWrite('Settings', 'Search', out.join('|') + (trailing ? '|' : ''));
            return refresh(msg.folder, 1, 0, 'Added');
        });
    },

    // Favorite() L661: src|time to fav\new.m3u, poster at that time, AllFav. No reload.
    async Favorite(msg) {
        const m = media(msg.folder, msg.address);
        if (m === undefined) return STALE;
        if (!m || !m.ok) return 'done';
        return serial(async () => {
            A.fileAppend(path.join(INCA, 'fav', 'new.m3u'), m.src + '|' + msg.value + '\r\n');
            if (m.type === 'audio' || m.type === 'video') {
                try { await ffmpeg.run(['-ss', String(msg.value), '-i', L(m.src), '-y', '-vf', 'scale=1280:1280/dar', '-vframes', '1',
                                        cache('posters', m.media + ' ' + msg.value + '.jpg')]); } catch (e) {}
            }
            allFav();
            return 'done';
        });
    },

    // Delete() L636: Recycle Bin for files; in a playlist only the entries go (DeleteEntries). Reload 2.
    async Delete(msg) {
        if (!msg.selected) return 'done';
        const st = tab(msg);
        if (!st || !listKnown(msg.folder, msg.selected)) return STALE;
        return serial(async () => {
            let popup = '';
            if (!ahkTrue(st.playlist)) {
                const items = [];
                String(msg.selected).split(',').forEach((id, i) => { const m = media(msg.folder, id); if (m && m.ok) items.push({ n: i + 1, src: L(m.src) }); });
                await recycleMany(items.map(x => x.src));		// one PowerShell for all of them
                for (const x of items) popup = (fs.existsSync(x.src) ? 'Error ' : 'Deleted ') + x.n;
            } else await deleteEntries(st.playlist, msg.folder, msg.selected);
            return refresh(msg.folder, 2, lastOfSelection(msg.selected), popup);
        });
    },

    // Rename() L523 + RenameFile() L1076. Reload 2.
    async Rename(msg) {
        const id = A.firstSelected(msg.selected);
        const m = media(msg.folder, id);
        if (m === undefined || !tab(msg)) return STALE;
        return serial(async () => {
            let popup = '';
            if (String(msg.value).length < 4) popup = 'too small';
            if (!m || !m.ok) popup = 'no media';
            if (!popup) popup = (await renameFile(m, String(msg.value).replace(/^[ \t]+|[ \t]+$/g, ''))) ? 'Error . . .' : CHECK;
            return refresh(msg.folder, 2, id, popup);
        });
    },

    // "Move" ProcessMessage L248 + MoveEntry() L1048: move playlist entries to the entry at `value`. Reload 2.
    async Move(msg) {
        const st = tab(msg);
        if (!st || !listKnown(msg.folder, msg.selected + ',' + msg.value)) return STALE;
        return serial(async () => {
            if (st.sort !== 'Playlist')					// toggles =, sort = Playlist, PopUp
                return refresh(msg.folder, 2, msg.value, 'Playlist must be unSorted', { sort: 'Playlist', toggles: '' });
            const pl = L(st.playlist);
            for (const id of String(msg.selected || '').split(',')) {
                if (!A.isNum(id) || A.eq(id, msg.value)) continue;
                const source = media(msg.folder, id).target;
                const target = media(msg.folder, msg.value).target;
                if (!ahkTrue(st.playlist)) continue;
                let str = A.fileRead(pl);
                A.fileDelete(pl);
                str = replaceFirstCI(str, source + '\r\n', '');
                str = replaceFirstCI(str, target, target + '\r\n' + source);
                A.fileAppend(pl, str);
            }
            return refresh(msg.folder, 2, msg.value, '');
        });
    },

    // CutCopyPaste() L690. Keyboard cut/copy/paste of text (send ^x ^c ^v) stays in inca.exe: only that returns null.
    async CutCopyPaste(msg, req) {
        const v = msg.value;
        if (v === 'myCut' || v === 'myCopy') {
            if (!msg.selected) return null;				// text: inca.exe sends ^x / ^c (and ^a)
            if (!tab(msg)) return STALE;
            return serial(async () => {
                if (!(await clipboard.set((v === 'myCut' ? '#cut#' : '#copy#') + msg.folder + '|' + msg.selected))) return 'toast|clipboard not available';
                return refresh(msg.folder, 1, 0, CHECK);
            });
        }
        if (v !== 'myPaste') return null;
        return serial(async () => {
            const clip = await clipboard.get();
            if (clip == null) return 'toast|clipboard not available';
            if (!(A.inStr(clip, '#copy#') || A.inStr(clip, '#cut#'))) return null;	// text paste: inca.exe sends ^v
            const st = tab(msg);
            if (!st) return STALE;
            const long = A.inStr(clip, '#copy#') || header(req, 'x-inca-long') === '1';
            const rest = replaceAllCI(replaceAllCI(clip, '#copy#', ''), '#cut#', '');
            const arr = rest.split('|');
            const folder = arr[0] || '', selected = arr[1] || '';
            if (!listKnown(folder, selected) && selected) return STALE;
            await clipboard.set(rest);
            const button = req && req.headers && req.headers['x-inca-button'] !== undefined ? header(req, 'x-inca-button') : '1';
            const r = await moveFiles({ address: ahkTrue(st.playlist) ? st.playlist : st.path, folder, selected, long,
                                        button, playlist: st.playlist, path: st.path });
            return refresh(msg.folder, 2, 0, moveToast(r) || CHECK);
        });
    },
};

const ALWAYS = ['Mute', 'Add', 'Favorite', 'Rename', 'Delete', 'Move', 'CutCopyPaste'];	// Phase 6 strip: on regardless of node-cmds.txt

module.exports = { handlers, ALWAYS, pathSelected, allFav, iniWrite, moveFiles, _clipboard: clipboard, LONG_WAIT };
