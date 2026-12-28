// File operations: Delete (and playlist entry delete), Rename, Favorite, Add, CutCopyPaste,
//   Move (playlist entries), MoveFiles (Path with selected media), Mute, and the all fav rebuild.
// Each command runs here only if its own line is in cache\apps\node-cmds.txt (Path with selected = MoveFiles).
// A handler returns null to give the message to inca.exe unchanged (tab unknown, list file missing, ...).
// After a change the page is rebuilt the way Messages() did (reload 1/2/3 -> CreateList/RenderPage) and the
// reply is 'reload|<message>': java.js reloads the tab (as for page navigation) and shows <message> after it.
const fs = require('fs');
const path = require('path');
const { INCA, toLocal, asWin, replaceAllCI, DATA, ensureSettings, splitWinPath } = require('./paths');
const { firstSelected, includesCI, isNumeric, looseEquals, lowerAscii, toNumber, truthy } = require('./text');
const { appendText, deleteFile, readText } = require('./textfile');
const { getMedia } = require('./mediainfo');
const PL = require('./playlist');
const R = require('./render');
const platform = require('./platform'); // Recycle Bin / clipboard per OS
const { recycle, recycleMany } = platform;
const ffmpeg = require('./ffmpeg');
const live = require('./popup');
const catalog = require('./catalog');
const durations = require('./durations');

const nav = () => require('./nav'); // lazy: nav.js requires this file for Path with selected
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CHECK = String.fromCharCode(0x2713); // Chr(0x2713)
const inca = asWin(INCA); // Inca folder with backslashes
const cache = (...p) => path.join(DATA, ...p);
const L = p => toLocal(p);

// running count in the page's popup ("4 of 25"); the page polls /popup. Cleared shortly after the work, so the final toast is not wiped.
function count(i, n) {
    if (n > 1) live.set(i + ' of ' + n, { sticky: true });
}
function countEnd() {
    const held = (live.current() || {}).text;
    setTimeout(() => live.clearIf(held), 500);
}

// ---------- file helpers ----------
function exists(p) {
    if (!p) return false;
    try {
        fs.lstatSync(L(p));
        return true;
    } catch (e) {
        return false;
    }
}
function isFile(p) {
    try {
        return fs.statSync(L(p)).isFile();
    } catch (e) {
        return false;
    }
}
function size(p) {
    try {
        const s = fs.statSync(L(p));
        return s.isFile() ? s.size : null;
    } catch (e) {
        return null;
    }
} // FileGetSize ('' = null)
function sameCI(a, b) {
    return lowerAscii(path.resolve(L(a))) === lowerAscii(path.resolve(L(b)));
}
function intoDir(src, dest) {
    // FileMove/FileCopy to "folder\" keeps the name
    return /[\\/]$/.test(dest) ? dest + splitWinPath(String(src).split('/').join('\\')).name : dest;
}
// FileMove, src, dest [, overwrite]: false (ErrorLevel) if src is missing or dest exists without overwrite
function fileMove(src, dest, overwrite) {
    if (!isFile(src)) return false;
    dest = intoDir(src, dest);
    const s = L(src),
        d = L(dest);
    if (exists(dest) && !sameCI(src, dest)) {
        // same file in another case = rename, allowed
        if (!overwrite) return false;
        try {
            fs.unlinkSync(d);
        } catch (e) {
            return false;
        }
    }
    try {
        fs.renameSync(s, d);
        catalog.notifyMove(s, d);
        return true;
    } catch (e) {
        if (e.code !== 'EXDEV') return false; // other drive: copy then delete (MoveFileEx does this)
        try {
            fs.copyFileSync(s, d, fs.constants.COPYFILE_EXCL);
            fs.unlinkSync(s);
            catalog.notifyMove(s, d);
            return true;
        } catch (e2) {
            return false;
        }
    }
}
function fileCopy(src, dest, overwrite) {
    // FileCopy, src, dest [, overwrite]
    if (!isFile(src)) return false;
    dest = intoDir(src, dest);
    try {
        fs.copyFileSync(L(src), L(dest), overwrite ? 0 : fs.constants.COPYFILE_EXCL);
        catalog.notifyAdd(L(dest));
        return true;
    } catch (e) {
        return false;
    }
}
// async versions for MoveFiles: a 1 GB copy must not block the server, or the page's /popup poll stalls
async function fileMoveA(src, dest, overwrite) {
    if (!isFile(src)) return false;
    dest = intoDir(src, dest);
    const s = L(src),
        d = L(dest);
    if (exists(dest) && !sameCI(src, dest)) {
        if (!overwrite) return false;
        try {
            await fs.promises.unlink(d);
        } catch (e) {
            return false;
        }
    }
    try {
        await fs.promises.rename(s, d);
        catalog.notifyMove(s, d);
        return true;
    } catch (e) {
        if (e.code !== 'EXDEV') return false;
        try {
            await fs.promises.copyFile(s, d, fs.constants.COPYFILE_EXCL);
            await fs.promises.unlink(s);
            catalog.notifyMove(s, d);
            return true;
        } catch (e2) {
            return false;
        }
    }
}
async function fileCopyA(src, dest, overwrite) {
    if (!isFile(src)) return false;
    dest = intoDir(src, dest);
    try {
        await fs.promises.copyFile(L(src), L(dest), overwrite ? 0 : fs.constants.COPYFILE_EXCL);
        catalog.notifyAdd(L(dest));
        return true;
    } catch (e) {
        return false;
    }
}
function isDir(p) {
    try {
        return fs.statSync(L(p)).isDirectory();
    } catch (e) {
        return false;
    }
}
function moveDirMerge(s, d) {
    fs.mkdirSync(d, { recursive: true });
    for (const n of fs.readdirSync(s)) {
        const a = path.join(s, n),
            b = path.join(d, n);
        if (fs.statSync(a).isDirectory()) moveDirMerge(a, b);
        else {
            try {
                fs.unlinkSync(b);
            } catch (e) {}
            fs.renameSync(a, b);
        }
    }
    fs.rmdirSync(s);
}
function fileMoveDir(src, dest) {
    // FileMoveDir, src, dest, 1 (overwrite = merge into dest)
    if (!isDir(src)) return false;
    try {
        if (!exists(dest) || sameCI(src, dest)) fs.renameSync(L(src), L(dest));
        else moveDirMerge(L(src), L(dest));
        catalog.notifyMove(L(src), L(dest));
        return true;
    } catch (e) {
        return false;
    }
}
function fileCopyDir(src, dest) {
    // FileCopyDir, src, dest, 1
    if (!isDir(src)) return false;
    try {
        fs.cpSync(L(src), L(dest), { recursive: true, force: true });
        catalog.notifyAdd(L(dest));
        return true;
    } catch (e) {
        return false;
    }
}
function round1(v) {
    // Round(x, 1): "24.0"; not a number -> ""
    if (!isNumeric(v)) return '';
    return (Math.round(toNumber(v) * 10) / 10).toFixed(1);
}
// getMedia(id) as globals: src, seek, media, mediaPath, ext, type; ok = what getMedia() returned (type if the file exists)
function media(folder, id) {
    const m = getMedia(folder, id);
    if (m === undefined) return undefined;
    if (!m) {
        let seek = ''; // no line or no src: src = "", seek of the (missing) field
        return { src: '', seek, media: '', mediaPath: '', ext: '', type: '', ok: false };
    }
    const seek = round1(m.start);
    return {
        src: m.src,
        seek,
        media: m.media,
        mediaPath: m.mediaPath,
        ext: m.ext,
        type: m.type || '',
        ok: !!(m.type && exists(m.src))
    }; // DetectMedia: IfExist, %src% return type
}
// true if every numeric id can be read from the tab's list file (otherwise Node leaves it to the helper)
function listKnown(folder, ids) {
    for (const id of String(ids || '').split(','))
        if (isNumeric(id) && getMedia(folder, id) === undefined) return false;
    return true;
}

// ---------- settings.ini (IniWrite; was ini.ini) ----------
const INI = () => ensureSettings();
function iniWritable() {
    try {
        const b = fs.readFileSync(INI());
        return !(b[0] === 0xff && b[1] === 0xfe);
    } catch (e) {
        return e.code === 'ENOENT';
    }
}
// IniWrite, value, settings.ini, section, key: rewrite only that line ("key=value"), keep every other byte
function iniWrite(section, key, value) {
    let text = '';
    try {
        text = fs.readFileSync(INI()).toString('latin1');
    } catch (e) {}
    const val = Buffer.from(String(value), 'utf8').toString('latin1');
    const lines = text.split('\n');
    const bare = l => l.replace(/\r$/, '');
    let inSec = false,
        secAt = -1,
        lastKey = -1,
        done = false;
    for (let i = 0; i < lines.length; i++) {
        const t = bare(lines[i]).trim();
        if (/^\[.*\]$/.test(t)) {
            if (inSec) break;
            inSec = lowerAscii(t.slice(1, -1).trim()) === lowerAscii(section);
            if (inSec) {
                secAt = i;
                lastKey = i;
            }
            continue;
        }
        if (!inSec) continue;
        const eqAt = bare(lines[i]).indexOf('=');
        if (t !== '') lastKey = i;
        if (eqAt > 0 && lowerAscii(bare(lines[i]).slice(0, eqAt).trim()) === lowerAscii(key)) {
            lines[i] = key + '=' + val + (lines[i].endsWith('\r') ? '\r' : '');
            done = true;
            break;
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
        try {
            fs.writeFileSync(file, data);
            return;
        } catch (e) {
            if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
}

// ---------- rebuild fav\all fav.m3u from fav\*.m3u (recursive), except History.m3u ----------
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
            all = (all || []).concat(PL.read(full));
        }
        for (const d of dirs) walk(d); // Loop Files FR: files first, then subfolders
    };
    walk(favDir);
    if (all) PL.write(dest, all);
}

// ---------- page refresh after a change (Messages() tail: CreateList(1|0), RenderPage) ----------
async function refresh(folder, reload, index, message, override, keepIfSame) {
    let r = '';
    const pages = require('./pages');
    const before = keepIfSame ? pages.hashOf(folder) : null; // fingerprint of the page as last built (without its scroll index)
    if (truthy(reload)) r = await nav().rerender({ folder }, 'render|' + reload + '|' + (index ?? ''), override);
    r = String(r ?? '');
    if (r === 'reload|' && before !== null) {
        // Node wrote the page again: identical to what the browser has -> no reload, just clear the selection
        const after = pages.hashOf(folder);
        if (after !== null && after === before) return 'clear|' + (message || '');
    }
    if (r === 'reload|') return 'reload|' + (message || '');
    if (r.startsWith('toast|') || r.startsWith('address|')) return r;
    return message ? 'toast|' + message : 'done';
}
const lastOfSelection = sel => {
    const x = String(sel || '').split(',');
    return x.length >= 2 ? x[x.length - 2] : '';
}; // the second-to-last item

// ---------- delete playlist entries ----------
async function deleteEntries(playlist, folder, selected) {
    if (!truthy(playlist) || !isFile(playlist)) return; // IfNotExist, %playlist%
    const list = PL.read(L(playlist));
    await recycle(L(playlist));
    for (const id of String(selected || '').split(',')) {
        if (!truthy(id)) continue;
        const m = media(folder, id);
        const i = m ? list.findIndex(e => PL.same(e, m.src, m.seek)) : -1;
        if (i >= 0) list.splice(i, 1);
    }
    PL.write(L(playlist), list);
    allFav();
}

// ---------- copies made for a name collision ----------
function copyAssets(m, newMedia) {
    const c = (dir, ext) => fileCopy(cache(dir, m.media + ext), cache(dir, newMedia + ext), 1);
    c('posters', '.jpg');
    c('thumbs', '.jpg');
    c('json', '.json');
    c('cues', '.txt');
    c('srt', '.srt');
    c('posters', ' ' + m.seek + '.jpg');
    fileCopyDir(cache('speech', m.media), cache('speech', newMedia));
    const json = cache('json', newMedia + '.json');
    if (exists(json)) {
        let s = readText(json);
        s = replaceAllCI(s, '/cache/speech/' + m.media, '/cache/speech/' + newMedia);
        deleteFile(json);
        appendText(json, s);
    }
}

// ---------- MoveFiles. ctx: address, folder (list to read), selected, long, button, playlist, path ----------
async function moveFiles(ctx) {
    if (ctx.button !== '1') return { popup: '', fail: '' }; // if (lastClick != "LButton") return
    const { long } = ctx,
        address = asWin(ctx.address),
        cpath = asWin(ctx.path); // Inca paths are backslash paths
    let fail = '',
        popup = '',
        done = 0;
    const toPlaylist = includesCI(address, 'inca\\fav') || includesCI(address, 'inca\\music');
    if (truthy(ctx.playlist) && !includesCI(address, '\\inca\\') && !long) popup = 'Use Long Click';
    else {
        const fields = String(ctx.selected || '').split(',');
        const total = fields.filter(isNumeric).length;
        let shown = 0;
        for (let i = 0; i < fields.length; i++) {
            const n = i + 1,
                id = fields[i];
            if (!isNumeric(id)) continue;
            count(++shown, total);
            let m = media(ctx.folder, id);
            if (toPlaylist) {
                if (long && PL.read(L(address)).some(e => PL.same(e, m.src, m.seek))) {
                    // already exists -> full media clone
                    let newMedia = '';
                    for (let k = 1; k <= 9999; k++) {
                        newMedia = m.media + ' - Copy (' + k + ')';
                        if (!exists(m.mediaPath + '\\' + newMedia + '.' + m.ext)) break;
                    }
                    if (!(await fileCopyA(m.src, m.mediaPath + '\\' + newMedia + '.' + m.ext, 1))) {
                        fail = 'failed';
                        popup = 'Failed ' + n;
                        continue;
                    }
                    copyAssets(m, newMedia);
                    const src = m.mediaPath + '\\' + newMedia + '.' + m.ext;
                    durations.copy(m.src, src);
                    m = { ...m, src, media: newMedia };
                    popup = 'Copied as ' + newMedia;
                }
                PL.append(L(address), { path: m.src, start: m.seek });
                done++;
                if (m.src && !includesCI(cpath, '\\inca\\')) {
                    try {
                        await ffmpeg.run([
                            '-i',
                            L(m.src),
                            '-y',
                            '-vf',
                            'scale=1280:1280/dar',
                            '-vframes',
                            '1',
                            cache('posters', m.media + ' 0.0.jpg')
                        ]);
                    } catch (e) {}
                }
            } else if (m.src) {
                // to folder, not playlist
                const x = size(address + m.media + '.' + m.ext),
                    y = size(m.src);
                let z = '';
                if (x && !truthy(ctx.playlist)) {
                    for (let k = 1; k <= 9999; k++) {
                        z = '\\' + m.media + ' - Copy (' + k + ').' + m.ext;
                        if (!size(address + z)) break;
                    }
                }
                if (z) {
                    copyAssets(m, splitWinPath(z).nameNoExt);
                    durations.copy(m.src, address + z);
                }
                if (!long && String(x ?? '') === String(y ?? '')) {
                    fail = 'failed';
                    popup = 'Duplicate ' + n;
                    continue;
                }
                let ok = false;
                for (let t = 0; t < 4; t++) {
                    ok = long ? await fileCopyA(m.src, address + z) : await fileMoveA(m.src, address + z);
                    if (ok) break;
                    await sleep(50);
                }
                if (!ok) {
                    fail = 'failed';
                    popup = 'Failed ' + n;
                } else {
                    done++;
                    // durations.json is keyed by the full path: it follows a move (a copy keeps the original's)
                    const dest = intoDir(m.src, address + z);
                    if (long) {
                        if (!z) durations.copy(m.src, dest);
                    } else durations.rename(m.src, dest);
                }
            }
        }
    }
    countEnd();
    if ((popup || done) && !long && toPlaylist) await deleteEntries(ctx.playlist, ctx.folder, ctx.selected);
    if (!popup && done) {
        // what happened: fav/music target from a folder = added; from a playlist (fav to fav) or to a folder:
        // long click copies, short click moves
        const verb = toPlaylist && !truthy(ctx.playlist) ? 'added' : long ? 'copied' : 'moved';
        popup = (done > 1 ? done + ' ' : '') + verb;
    }
    return { popup, fail };
}
const moveToast = r => (r.fail ? 'failed' : r.popup);

// ---------- renameFile: returns true on error ----------
async function renameFile(m, newName) {
    if (!isFile(m.src)) return true;
    const dest = m.mediaPath + '\\' + newName + '.' + m.ext;
    if (!fileMove(m.src, dest)) return true;
    for (const dir of [path.join(INCA, 'fav'), path.join(INCA, 'music')]) {
        const files = [];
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
                else if (/\.m3u$/i.test(n)) files.push(f); // *.m3u only (not a backup such as x.m3u.old)
            }
        };
        walk(dir);
        for (const f of files) {
            const list = PL.read(f);
            let changed = false;
            for (const e of list) {
                if (e.path !== m.src) continue;
                const seek = e.start || '0.0'; // poster name: "media 0.0.jpg" when there is no start
                e.path = m.mediaPath + '\\' + newName + '.' + m.ext;
                changed = true;
                fileMove(
                    cache('posters', m.media + ' ' + seek + '.jpg'),
                    cache('posters', newName + ' ' + seek + '.jpg'),
                    1
                );
            }
            if (changed) PL.write(f, list);
        }
    }
    const mv = (dir, ext) => fileMove(cache(dir, m.media + ext), cache(dir, newName + ext), 1);
    durations.rename(m.src, dest);
    mv('cues', '.txt');
    mv('thumbs', '.jpg');
    mv('posters', '.jpg');
    mv('srt', '.srt');
    mv('json', '.json');
    fileMoveDir(cache('speech', m.media), cache('speech', newName));
    const json = cache('json', newName + '.json');
    if (exists(json) && exists(cache('speech', newName))) {
        // read and written without decoding: bytes go back unchanged, so work on the raw bytes
        let s = fs.readFileSync(json).toString('latin1');
        const b = t => Buffer.from(t, 'utf8').toString('latin1');
        s = replaceAllCI(s, b('/cache/speech/' + m.media), b('/cache/speech/' + newName));
        await recycle(json);
        fs.writeFileSync(json, Buffer.from(s.replace(/^\xEF\xBB\xBF/, ''), 'latin1'));
    }
    return false;
}

// ---------- clipboard (CutCopyPaste): lib/platform.js (Windows PowerShell, Linux wl-copy/xclip/xsel) ----------
const clipboard = platform.clipboard;

// ---------- tab state, the way Messages() had it (GetBrowser / GetTabSettings(1)) ----------
function tab(msg) {
    if (!msg.folder) return null;
    const st = nav()._loadTab(msg, R.loadSettings());
    return st.known ? st : null;
}
const STALE = 'toast|page out of date - open the folder again'; // inca.exe has no copy of these commands any more: say so
const header = (req, k) => String((req && req.headers && req.headers[k]) || '');

// Path with selected media: java sends the short click at mousedown and a long follow-up at 300 ms if still held.
// Wait briefly for that follow-up so a long click copies once instead of moving first.
const LONG_WAIT = 420;
const pending = new Map();
async function pathSelected(msg, req) {
    const hasHeaders = !!(req && req.headers && req.headers['x-inca-long'] !== undefined);
    const long = header(req, 'x-inca-long') === '1';
    const button = hasHeaders ? header(req, 'x-inca-button') : '1'; // old java.js: left click
    const key = [msg.folder, msg.selected, msg.address].join('#');
    if (hasHeaders && !long && button === '1') {
        const p = { long: false };
        pending.set(key, p);
        await sleep(LONG_WAIT);
        if (pending.get(key) === p) pending.delete(key);
        if (p.long) return ''; // the long follow-up does it (copy)
    } else if (long) {
        const p = pending.get(key);
        if (p) p.long = true;
    }
    return serial(async () => {
        const st = tab(msg);
        if (!st || !listKnown(msg.folder, msg.selected)) return STALE;
        nav()._panelAddress(st);
        if (!exists(st.address)) return 'toast|not found'; // Path(): PopUp("not found")
        const index = lastOfSelection(msg.selected);
        const r = await moveFiles({
            address: st.address,
            folder: msg.folder,
            selected: msg.selected,
            long,
            button: long ? '1' : button,
            playlist: st.playlist,
            path: st.path
        });
        return refresh(msg.folder, long ? 1 : 3, index, moveToast(r), undefined, true);
    });
}

let chain = Promise.resolve();
function serial(fn) {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
}

const handlers = {
    // Mute is remembered by the page (localStorage incaMute), not settings.ini. Kept so a page that is still open does not get a toast.
    async Mute() {
        return 'done';
    },

    // title-case the term, add to Search list (sorted, unique), page again (reload 1)
    async Add(msg) {
        if (!msg.address) return 'done'; // ProcessMessage: command == "Add" && address
        if (!iniWritable()) return 'toast|settings.ini is UTF-16 - cannot save';
        if (!tab(msg)) return STALE;
        return serial(async () => {
            let term = '';
            for (const ch of String(msg.address))
                term += /\p{L}/u.test(term.slice(-1)) ? ch.toLowerCase() : ch.toUpperCase();
            let s = R.loadSettings().search + term + '|';
            const trailing = s.endsWith('|');
            const items = (trailing ? s.slice(0, -1) : s).split('|');
            items.sort((a, b) => {
                const x = lowerAscii(a),
                    y = lowerAscii(b);
                return x < y ? -1 : x > y ? 1 : 0;
            });
            const out = items.filter((v, i) => i === 0 || lowerAscii(v) !== lowerAscii(items[i - 1]));
            iniWrite('Settings', 'Search', out.join('|') + (trailing ? '|' : ''));
            return refresh(msg.folder, 1, 0, 'Added');
        });
    },

    // panel drag: move entry <selected> to position <address> of the Fol / Fav / Music / Search list (panel indexes), save it, return the panel lists
    async Reorder(msg) {
        const key = { fol: 'Fol', fav: 'Fav', music: 'Music', search: 'Search' }[msg.value];
        let from = Number(msg.selected),
            to = Number(String(msg.address).replace(/,$/, ''));
        if (!key || !(from > 0 && to > 0) || from === to) return 'done';
        if (!iniWritable()) return 'toast|settings.ini is UTF-16 - cannot save';
        return serial(async () => {
            let s = String(R.loadSettings()[msg.value] || ''); // as the panel shows it
            if (msg.value === 'fav' || msg.value === 'music')
                s = s
                    .split('|')
                    .map(v => (v.startsWith(INCA + '\\') ? v.slice(INCA.length + 1) : v))
                    .join('|'); // stored names only
            const trailing = s.endsWith('|');
            let items = (trailing ? s.slice(0, -1) : s).split('|');
            if (from > items.length || to > items.length) return 'done';
            items.splice(to - 1, 0, items.splice(from - 1, 1)[0]);
            if (msg.value === 'fol') items = R.folStore(items); // keep %profile% or a literal path as stored
            iniWrite('Settings', key, items.join('|') + (trailing ? '|' : ''));
            const n = R.loadSettings();
            const u = v => String(v ?? '').split('\\').join('/'); // as the page gets them (render.js)
            return 'panel|' + JSON.stringify({ music: u(n.music), fol: u(n.fol), fav: u(n.fav), search: u(n.search) });
        });
    },

    // src and its time to fav\new.m3u, poster at that time, AllFav. No reload.
    async Favorite(msg) {
        const m = media(msg.folder, msg.address);
        if (m === undefined) return STALE;
        if (!m || !m.ok) return 'done';
        return serial(async () => {
            PL.append(path.join(INCA, 'fav', 'new.m3u'), { path: m.src, start: msg.value });
            if (m.type === 'audio' || m.type === 'video') {
                try {
                    await ffmpeg.run([
                        '-ss',
                        String(msg.value),
                        '-i',
                        L(m.src),
                        '-y',
                        '-vf',
                        'scale=1280:1280/dar',
                        '-vframes',
                        '1',
                        cache('posters', m.media + ' ' + msg.value + '.jpg')
                    ]);
                } catch (e) {}
            }
            allFav();
            return 'done';
        });
    },

    // Recycle Bin for files; in a playlist only the entries go (DeleteEntries). Reload 2.
    async Delete(msg) {
        if (!msg.selected) return 'done';
        const st = tab(msg);
        if (!st || !listKnown(msg.folder, msg.selected)) return STALE;
        return serial(async () => {
            let popup = '';
            if (!truthy(st.playlist)) {
                const items = [];
                String(msg.selected)
                    .split(',')
                    .forEach((id, i) => {
                        const m = media(msg.folder, id);
                        if (m && m.ok) items.push({ n: i + 1, src: L(m.src) });
                    });
                const srcs = items.map(x => x.src);
                for (let i = 0; i < srcs.length; i += 5) {
                    // a PowerShell per 5 files, so the popup can count
                    count(Math.min(i + 5, srcs.length), srcs.length);
                    await recycleMany(srcs.slice(i, i + 5));
                }
                countEnd();
                for (const x of items) {
                    const gone = !fs.existsSync(x.src);
                    if (gone) {
                        catalog.notifyRemove(x.src);
                        durations.remove(x.src);
                    }
                    popup = (gone ? 'Deleted ' : 'Error ') + x.n;
                }
            } else await deleteEntries(st.playlist, msg.folder, msg.selected);
            return refresh(msg.folder, 2, lastOfSelection(msg.selected), popup);
        });
    },

    // Reload 2.
    async Rename(msg) {
        const id = firstSelected(msg.selected);
        const m = media(msg.folder, id);
        if (m === undefined || !tab(msg)) return STALE;
        return serial(async () => {
            let popup = '';
            if (String(msg.value).length < 4) popup = 'too small';
            if (!m || !m.ok) popup = 'no media';
            if (!popup)
                popup = (await renameFile(m, String(msg.value).replace(/^[ \t]+|[ \t]+$/g, '')))
                    ? 'Error . . .'
                    : CHECK;
            return refresh(msg.folder, 2, id, popup);
        });
    },

    // move playlist entries to the entry at `value`. Reload 2.
    async Move(msg) {
        const st = tab(msg);
        if (!st || !listKnown(msg.folder, msg.selected + ',' + msg.value)) return STALE;
        return serial(async () => {
            if (st.sort !== 'Playlist')
                // toggles =, sort = Playlist, PopUp
                return refresh(msg.folder, 2, msg.value, 'Playlist must be unSorted', {
                    sort: 'Playlist',
                    toggles: ''
                });
            const pl = L(st.playlist);
            for (const id of String(msg.selected || '').split(',')) {
                if (!isNumeric(id) || looseEquals(id, msg.value)) continue;
                const source = media(msg.folder, id),
                    target = media(msg.folder, msg.value);
                if (!truthy(st.playlist)) continue;
                const list = PL.read(pl);
                const i = list.findIndex(e => PL.same(e, source.src, source.seek));
                if (i < 0) continue;
                const [moved] = list.splice(i, 1);
                const j = list.findIndex(e => PL.same(e, target.src, target.seek));
                list.splice(j < 0 ? i : j + 1, 0, moved); // after the target entry (target gone: back where it was)
                PL.write(pl, list);
            }
            return refresh(msg.folder, 2, msg.value, '');
        });
    },

    // Keyboard cut/copy/paste of text (send ^x ^c ^v) stays in inca.exe: only that returns null.
    async CutCopyPaste(msg, req) {
        const v = msg.value;
        if (v === 'myCut' || v === 'myCopy') {
            if (!msg.selected) return null; // text: inca.exe sends ^x / ^c (and ^a)
            if (!tab(msg)) return STALE;
            return serial(async () => {
                if (!(await clipboard.set((v === 'myCut' ? '#cut#' : '#copy#') + msg.folder + '|' + msg.selected)))
                    return 'toast|clipboard not available';
                return refresh(msg.folder, 1, 0, CHECK);
            });
        }
        if (v !== 'myPaste') return null;
        return serial(async () => {
            const clip = await clipboard.get();
            if (clip == null) return 'toast|clipboard not available';
            if (!(includesCI(clip, '#copy#') || includesCI(clip, '#cut#'))) return null; // text paste: inca.exe sends ^v
            const st = tab(msg);
            if (!st) return STALE;
            const long = includesCI(clip, '#copy#') || header(req, 'x-inca-long') === '1';
            const rest = replaceAllCI(replaceAllCI(clip, '#copy#', ''), '#cut#', '');
            const arr = rest.split('|');
            const folder = arr[0] || '',
                selected = arr[1] || '';
            if (!listKnown(folder, selected) && selected) return STALE;
            await clipboard.set(rest);
            const button =
                req && req.headers && req.headers['x-inca-button'] !== undefined ? header(req, 'x-inca-button') : '1';
            const r = await moveFiles({
                address: truthy(st.playlist) ? st.playlist : st.path,
                folder,
                selected,
                long,
                button,
                playlist: st.playlist,
                path: st.path
            });
            return refresh(msg.folder, 2, 0, moveToast(r) || CHECK, undefined, true);
        });
    }
};

const ALWAYS = ['Mute', 'Add', 'Favorite', 'Rename', 'Delete', 'Move', 'CutCopyPaste']; // On regardless of node-cmds.txt

module.exports = {
    handlers,
    ALWAYS,
    pathSelected,
    allFav,
    iniWrite,
    iniWritable,
    moveFiles,
    _clipboard: clipboard,
    LONG_WAIT
};
