// Node handlers for browser commands, keyed by command name.
// A handler returns the reply text for the page (BOM included),
// '' for "no reply", or null to hand the message to inca.exe unchanged (used when Node can't be
// sure it would do the same thing, e.g. the tab's folder is unknown).
// A command only runs here if it is also listed in cache\apps\node-cmds.txt.
// Replies may use toast|<message> so java.js shows an in-page message.
const fs = require('fs');
const path = require('path');
const { P, INCA, urlToPath, stripServer, DATA, LOGS, splitWinPath } = require('./paths');
const { firstSelected, includesCI, isNumeric, looseEquals, toNumber } = require('./text');
const { BOM, appendText, deleteFile, readText } = require('./textfile');
const { getMedia } = require('./mediainfo');
const PL = require('./playlist');
const { recycle, recycleMany } = require('./recycle');
const ffmpeg = require('./ffmpeg');
const queue = require('./queue');
const media = require('./media');

const OUT = text => BOM + text; // replies start with a UTF-8 BOM
const toast = msg => OUT('toast|' + msg);

const { toLocal } = require('./paths'); // backslash paths -> real paths (old cache\ names -> data\)

// Caption json paths: drop the server prefix, then / -> \  (no \inca rewrite, unlike addHistory)
function editedSrcPath(m1) {
    return stripServer(m1).split('/').join('\\');
}

// Speech prune: same, then leading \inca or /inca is replaced with inca
function speechUsedPath(m1) {
    let p = editedSrcPath(m1);
    const low = s => s.replace(/[A-Z]/g, c => c.toLowerCase());
    if (low(p.slice(0, 5)) === '\\inca') p = INCA + p.slice(5);
    else if (low(p.slice(0, 6)) === '/inca') p = INCA + p.slice(6);
    return p;
}

// Edited() must answer at once. On Windows every Recycle Bin move is a PowerShell start (1 to 15+ s when the
// machine is busy), and the old code did one for the json, one for a .txt or .srt source and one per unused speech file
// before replying. Now the new text is written directly, the old version is copied aside,
// and the Recycle Bin moves happen after the reply, batched into one PowerShell. Nothing is lost if that fails:
// the old copy stays in cache\temp\prev-*.
let backupSeq = 0;
let binList = [];
let binTimer = null;
function binLater(file) {
    binList.push(file);
    if (binTimer) return;
    binTimer = setTimeout(() => {
        const list = binList;
        binList = [];
        binTimer = null;
        recycleMany(list)
            .catch(() => {})
            .finally(() => {
                for (const f of list) {
                    if (!fs.existsSync(f)) {
                        try {
                            fs.rmdirSync(path.dirname(f));
                        } catch (e) {}
                    }
                }
            });
    }, 100);
    if (binTimer.unref) binTimer.unref();
}
// A save is one direct write of the new text (BOM + CRLF); the OS error text is returned when it fails, and the page shows it.
// No retries, waits, read-back or per-file queue: the write is synchronous, so saves of one file cannot interleave.
// The previous version is copied aside first and goes to the Recycle Bin after the reply (never the new file).
function writeOnce(file, text) {
    const body = Buffer.from(BOM + String(text).replace(/(?<!\r)\n/g, '\r\n'), 'utf8');
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
    } catch (e) {
        return e.code || e.message || 'write failed';
    }
    for (let tries = 1; ; tries++) {
        // Windows: retry briefly if something has the file open
        try {
            fs.writeFileSync(file, body);
            return '';
        } catch (e) {
            if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code))
                return e.code || e.message || 'write failed';
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
}
function saveKeepingOld(file, text) {
    // returns '' or an error text
    let prev = '';
    if (fs.existsSync(file)) {
        const dir = path.join(DATA, 'temp', 'prev-' + Date.now() + '-' + backupSeq++);
        try {
            fs.mkdirSync(dir, { recursive: true });
            prev = path.join(dir, path.basename(file));
            fs.copyFileSync(file, prev);
        } catch (e) {
            prev = '';
        }
    }
    const err = writeOnce(file, text);
    if (!err && prev) binLater(prev); // the copy; on failure the old copy just stays
    return err;
}
const pruneChains = new Map(); // one speech prune at a time per media
function pruneSpeechLater(media, jsonFile) {
    const run = async () => {
        try {
            const speechDir = P.speech(media);
            if (!fs.existsSync(jsonFile) || !fs.existsSync(speechDir)) return;
            const txt = readText(jsonFile); // read now (not at save time): a newer save may have added a voice
            const used = {};
            for (const raw of txt.split('\n')) {
                const line = raw.replace(/\r$/, '');
                if (!includesCI(line, '"voice"')) continue;
                const mm = /"voice"\s*:\s*"(\/[^"]+)"/.exec(line);
                if (mm) {
                    const p = speechUsedPath(mm[1]);
                    if (fs.existsSync(toLocal(p))) used[toLocal(p)] = 1;
                }
            }
            const unused = [];
            for (const name of fs.readdirSync(speechDir, { withFileTypes: true })) {
                if (!name.isFile()) continue;
                const full = path.join(speechDir, name.name);
                if (!used[full]) unused.push(full);
            }
            if (unused.length) await recycleMany(unused);
            for (const name of fs.readdirSync(speechDir, { withFileTypes: true })) {
                if (!name.isDirectory()) continue;
                try {
                    fs.rmdirSync(path.join(speechDir, name.name));
                } catch (e) {} // only empty ones
            }
        } catch (e) {}
    };
    const next = (pruneChains.get(media) || Promise.resolve()).then(run);
    pruneChains.set(media, next);
    next.finally(() => {
        if (pruneChains.get(media) === next) pruneChains.delete(media);
    });
}

function round1(n) {
    // one decimal, kept as text: 24.0
    return Math.round((Number(n) + Number.EPSILON) * 10) / 10;
}

const TRACE_FILE = path.join(LOGS, 'node-trace.log');
function saveTrace(what, info) {
    // every Edited leaves its exact target path and byte count in node-trace.log
    try {
        const d = new Date(),
            z = (n, w) => String(n).padStart(w || 2, '0');
        const st =
            d.getFullYear() +
            '-' +
            z(d.getMonth() + 1) +
            '-' +
            z(d.getDate()) +
            ' ' +
            z(d.getHours()) +
            ':' +
            z(d.getMinutes()) +
            ':' +
            z(d.getSeconds()) +
            '.' +
            z(d.getMilliseconds(), 3);
        fs.appendFileSync(TRACE_FILE, st + '\tnode\t' + what + '\t0ms\t' + JSON.stringify(info) + '\r\n');
    } catch (e) {}
}
function diskBytes(f) {
    try {
        return fs.statSync(f).size;
    } catch (e) {
        return -1;
    }
}

function srtTime(sec) {
    // seconds -> HH:MM:SS,mmm
    let n = Number(sec);
    if (!isFinite(n) || n < 0) n = 0;
    const ms = Math.round(n * 1000);
    const pad = (v, w) => String(v).padStart(w, '0');
    return (
        pad(Math.floor(ms / 3600000), 2) +
        ':' +
        pad(Math.floor((ms % 3600000) / 60000), 2) +
        ':' +
        pad(Math.floor((ms % 60000) / 1000), 2) +
        ',' +
        pad(ms % 1000, 3)
    );
}
function srtFromBlocks(blocks) {
    // standard srt; last cue lasts 3s; a 1s gap if the next start is not later
    let out = '';
    for (let i = 0; i < blocks.length; i++) {
        const start = Number(blocks[i].startTime);
        const s = isFinite(start) ? start : 0;
        let end = s + 3;
        if (i + 1 < blocks.length) {
            const n = Number(blocks[i + 1].startTime);
            if (isFinite(n)) end = n;
        }
        if (end <= s) end = s + 1;
        out += i + 1 + '\n' + srtTime(s) + ' --> ' + srtTime(end) + '\n' + String(blocks[i].text).trim() + '\n\n';
    }
    return out;
}
function textsFromJson(json, parsed) {
    // caption text in block order; JSON.parse when the body is valid JSON
    if (parsed && Array.isArray(parsed.blocks)) return parsed.blocks.map(b => String(b.text ?? ''));
    const texts = [];
    const reText = /"text"\s*:\s*"([\s\S]*?)(?="\s*[,}])/g; // non-greedy, across lines
    let match;
    while ((match = reText.exec(json))) {
        let text = match[1].replace(/\\\\/g, '\\'); // first unescape backslashes
        text = text.replace(/\\n/g, '\n'); // JSON \n → real newline
        text = text.replace(/\\r/g, '\r');
        texts.push(text);
    }
    return texts;
}

const handlers = {
    // names of cache\voices\*.mp3, in folder order
    async getVoices() {
        let names = [];
        try {
            names = fs
                .readdirSync(P.voices, { withFileTypes: true })
                .filter(d => d.isFile() && /\.mp3$/i.test(d.name))
                .map(d => d.name.slice(0, -4))
                .filter(n => n !== '');
        } catch (e) {
            if (e.code !== 'ENOENT') throw e;
        }
        return OUT('voices|' + names.join('|'));
    },

    // append value and address to fav\History.m3u if not already there
    async addHistory(msg) {
        const history = PL.read(P.history);
        for (const v of [msg.value, msg.address]) {
            const p = urlToPath(v);
            if (p.length > 4 && !PL.has(history, p)) {
                PL.append(P.history, { path: p });
                history.push({ path: p });
            }
        }
        return OUT('done');
    },

    // append the selected media with its start time
    async History(msg) {
        const sel = firstSelected(msg.selected);
        let src = '';
        if (msg.selected) {
            // Messages(): if selected getMedia(...)
            const m = getMedia(msg.folder, sel);
            if (m === undefined) return toast('page out of date - open the folder again');
            src = m ? m.src : '';
        }
        const history = readText(P.history);
        const start = msg.value !== '' ? msg.value : '0.0';
        if (!looseEquals(msg.folder, 'History') && !includesCI(history, src) && src.length > 4)
            PL.append(P.history, { path: src, start });
        return OUT('done');
    },

    // Goto: append a cue line, return the whole cue file
    async Goto(msg) {
        const m = getMedia(msg.folder, firstSelected(msg.selected));
        if (!m) return toast('page out of date - open the folder again');
        const file = P.cues(m.media);
        appendText(file, '\r\n' + msg.value);
        return OUT('cues|' + readText(file));
    },

    // replace the rate/skinny cue at time `address`, return the cue file
    async addCue(msg) {
        const m = getMedia(msg.folder, firstSelected(msg.selected));
        if (!m) return toast('page out of date - open the folder again');
        if (!isNumeric(msg.address) && msg.address !== '') return toast('page out of date - open the folder again');
        const vals = msg.value.split(','); // StringSplit, vals, value, `,
        const v = i => vals[i - 1] ?? '';
        const cue = (toNumber(msg.address) ?? 0).toFixed(2); // Format("{:.2f}", address)
        const n1 = toNumber(v(1)),
            n2 = toNumber(v(2));
        if (n1 !== null && n2 !== null && n1 + n2 > 4) return ''; // guard: no write, no reply
        const file = P.cues(m.media);
        const cues = readText(file);
        let updated = '';
        for (const raw of cues.split('\n')) {
            // Loop, Parse, cues, `n, `r
            const line = raw.replace(/^\r+|\r+$/g, '');
            if (!line) continue;
            const a = line.split('|');
            const a1 = a[0] ?? '',
                a2 = a[1] ?? '';
            if ((looseEquals(a2, 'rate') || looseEquals(a2, 'skinny')) && looseEquals(a1, cue)) {
                const i = looseEquals(a2, 'rate') ? 1 : 2;
                if (looseEquals(v(i), 'undefined')) updated += line + '\r\n';
            } else updated += line + '\r\n';
        }
        ['rate', 'skinny'].forEach((type, k) => {
            const n = toNumber(v(k + 1));
            if (n) updated += cue + '|' + type + '|' + v(k + 1) + '\r\n';
        });
        updated = updated.replace(/[\r\n]+$/, ''); // RTrim(updatedCues, "`r`n")
        if (updated) {
            // Sort, updatedCues, NZ (numeric, by leading number)
            const lead = s => {
                const f = parseFloat(s);
                return isNaN(f) ? 0 : f;
            };
            updated = updated
                .split('\r\n')
                .sort((x, y) => lead(x) - lead(y))
                .join('\r\n');
        }
        // Toggle/clear is "if 1*vals" above (a 0 or empty value drops that type).
        // The old FileDelete-then-maybe-write meant a no-change save deleted the file; only rewrite when changed.
        if (!looseEquals(updated, cues)) {
            deleteFile(file);
            if (updated) appendText(file, updated);
        }
        return OUT('cues|' + updated);
    },

    // save caption json (and the .txt or .srt source, if any); prune unused speech files
    async Edited(msg) {
        const json = msg.value;
        let parsed = null;
        try {
            parsed = JSON.parse(json);
        } catch (e) {}
        const srcInJson =
            (parsed && parsed.defaultMedia && parsed.defaultMedia.src) || (/"src"\s*:\s*"([^"]+)"/.exec(json) || [])[1];
        if (!srcInJson) {
            saveTrace('EditedSave', 'FAILED no src in json, bytes=' + String(json || '').length);
            return toast('NOT saved - no source in the captions');
        }
        const jsonSrcWin = editedSrcPath(srcInJson);
        const sp = splitWinPath(jsonSrcWin);
        const media = sp.nameNoExt,
            ext = sp.ext;
        if (!media || !ext || looseEquals(ext, 'htm')) {
            saveTrace('EditedSave', 'FAILED bad src=' + srcInJson);
            return toast('NOT saved - cannot save captions for this page');
        }
        const jsonFile = P.json(media);
        let existed = false;
        try {
            existed = fs.existsSync(jsonFile);
        } catch (e) {}
        const reload = !existed; // first json of this media: the page is rebuilt so its data= points at it
        if (json) {
            let err = saveKeepingOld(jsonFile, json);
            const want = Buffer.byteLength(BOM + String(json).replace(/(?<!\r)\n/g, '\r\n'), 'utf8');
            saveTrace(
                'EditedSave',
                (err ? 'FAILED ' + err + ' ' : 'ok ') +
                    'file=' +
                    jsonFile +
                    ' wanted=' +
                    want +
                    ' ondisk=' +
                    diskBytes(jsonFile) +
                    ' src=' +
                    srcInJson +
                    ' folder=' +
                    msg.folder +
                    ' index=' +
                    firstSelected(msg.selected) +
                    ' new=' +
                    (!existed ? 1 : 0)
            );
            if (err) {
                return toast('NOT saved - ' + err);
            }
            try {
                require('./predict').addCaption(media, json); // a words-only copy for the caption predictor
            } catch (e) {}
            const srtFile = looseEquals(ext, 'srt') ? toLocal(jsonSrcWin) : P.srt(media); // a video's captions live in data\srt\<media>.srt
            if (looseEquals(ext, 'txt') || fs.existsSync(srtFile)) {
                const srcLocal = looseEquals(ext, 'txt') ? toLocal(jsonSrcWin) : srtFile;
                if (looseEquals(ext, 'txt')) {
                    const texts = textsFromJson(json, parsed);
                    if (texts.length || fs.existsSync(srcLocal)) {
                        err = saveKeepingOld(srcLocal, texts.map(t => t + '\n\n').join(''));
                        if (err) return toast('NOT saved (text file) - ' + err);
                    }
                } else {
                    if (!parsed || !Array.isArray(parsed.blocks))
                        return toast('NOT saved (srt file) - captions were not valid JSON');
                    const cues = parsed.blocks.filter(b => String(b.text ?? '').trim());
                    if (cues.length || fs.existsSync(srcLocal)) {
                        err = saveKeepingOld(srcLocal, srtFromBlocks(cues));
                        if (err) return toast('NOT saved (srt file) - ' + err);
                    }
                }
            }
        }
        if (fs.existsSync(jsonFile)) pruneSpeechLater(media, jsonFile); // after the reply, batched; only touches cache\speech\<media>, never caption files
        const index = firstSelected(msg.selected);
        const hasMedia = fs.existsSync(P.srt(media)) || fs.existsSync(jsonFile) ? 1 : 0;
        let reply = 'edited|' + hasMedia + '|' + index;
        if (reload) reply += '|reload'; // first json: the page reloads
        if (reload) {
            // rebuild the page file (its data= was empty); the write above is already done and does not depend on this
            let rr = '';
            try {
                rr = await require('./nav').rerender({ folder: msg.folder }, 'render|1|' + index);
            } catch (e) {
                rr = 'error';
            }
            saveTrace('EditedRender', 'folder=' + msg.folder + ' index=' + index + ' reply=' + String(rr).slice(0, 60));
        }
        return OUT(reply);
    },

    // one cropped frame (or image) into Downloads
    async Crop(msg) {
        const m = getMedia(msg.folder, firstSelected(msg.selected));
        if (!m) return OUT('done'); // nothing to crop: plain done (no popup)
        const c = String(msg.value).split(',');
        const cx = c[0] ?? '',
            cy = c[1] ?? '',
            cw = c[2] ?? '',
            ch = c[3] ?? '';
        const out = P.downloads(m.media + ' - ' + ch + '.jpg');
        const args = [];
        if (m.type !== 'image') {
            args.push('-ss', msg.address);
        }
        args.push(
            '-i',
            m.src,
            '-vf',
            'crop=iw*' + cw + ':ih*' + ch + ':iw*' + cx + ':ih*' + cy,
            '-vframes',
            '1',
            '-y',
            out
        );
        try {
            await ffmpeg.run(args);
        } catch (e) {}
        return toast('Downloads');
    },

    // 20-second voice reference from the current media
    async newClone(msg) {
        if (!msg.address) return toast('no name');
        const m = getMedia(msg.folder, firstSelected(msg.selected));
        if (m === undefined) return toast('page out of date - open the folder again');
        if (m && (m.type === 'video' || m.type === 'audio')) {
            const end = round1((toNumber(msg.value) ?? 0) + 20);
            const dest = P.voiceFile(msg.address);
            if (fs.existsSync(dest)) await recycle(dest);
            const args = ['-ss', msg.value, '-to', String(end), '-i', m.src, '-y', 'file:' + dest];
            try {
                await ffmpeg.run(args);
            } catch (e) {}
            return toast(msg.address + ' created');
        }
        return toast('no media');
    },

    // Thumb: Index(src) of the current media, wait, then done. No reload.
    async Thumb(msg) {
        const m = getMedia(msg.folder, firstSelected(msg.selected));
        if (m === undefined) return toast('page out of date - open the folder again');
        if (!m) return OUT('done');
        await media.index(m.src, 0, 1);
        return OUT('done');
    },

    // queue the work, reply job|<id>; java.js polls /job-status then Reload 3.
    async loudNorm(msg) {
        if (!msg.folder) return toast('page out of date - open the folder again');
        const ids = String(msg.selected || '')
            .split(',')
            .filter(s => s !== '');
        for (const id of ids) {
            if (getMedia(msg.folder, id) === undefined) return toast('page out of date - open the folder again');
        }
        const folder = msg.folder,
            selected = msg.selected;
        const job = queue.enqueue(j => media.loudNormSelected(folder, selected, j));
        return OUT('job|' + job.id);
    },

    // one handler, toggled per sub-job as Ffmpeg:myJpg etc. in node-cmds.txt.
    // Always handled here (no inca.exe fallback). Missing tab -> toast.
    async Ffmpeg(msg) {
        const el_id = String(msg.value || '').split('|')[1] || '';
        if (!msg.folder) return toast('page out of date - open the folder again');
        if (el_id === 'myIndex' && !String(msg.selected || '').replace(/,/g, '')) {
            const tab = require('./paths').parseTabSettings(msg.folder);
            if (tab == null) return toast('page out of date - open the folder again');
            if (!(tab.playlist || tab.searchTerm) && !tab.path)
                return toast('page out of date - open the folder again');
        }
        const snap = { folder: msg.folder, value: msg.value, selected: msg.selected, address: msg.address };
        const job = queue.enqueue(j => media.ffmpegJob(snap, j));
        return OUT('job|' + job.id);
    },

    // Osk: show / hide Windows osk.exe via inca.exe (Setting("osk")). Silent if inca.exe is not polling.
    async Osk(msg) {
        const ahkLink = require('./ahklink');
        if (!ahkLink.active()) return OUT('');
        const body = '#Osk#' + (msg.value || '') + '#' + (msg.selected || '') + '#' + (msg.address || '');
        try {
            const link = await ahkLink.send(body);
            if (!link || link.fallback) return OUT('');
            return OUT(String(link.out || ''));
        } catch (e) {
            return OUT('');
        }
    }
};

// These no longer have an inca.exe fallback (on even if commented out of node-cmds.txt).
const ALWAYS = ['History', 'Goto', 'addCue', 'newClone', 'loudNorm', 'Thumb', 'Ffmpeg'];
module.exports = handlers;
module.exports.ALWAYS = ALWAYS;
