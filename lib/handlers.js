// Node handlers for browser commands (Phase 1 and 2). Each one copies the AHK routine named beside it.
// A handler returns the exact text inca.exe would have replied with (its ahkOut; BOM included),
// '' for "no reply", or null to hand the message to inca.exe unchanged (used when Node can't be
// sure it would do the same thing, e.g. the tab's folder is unknown).
// A command only runs here if it is also listed in cache\apps\node-cmds.txt.
// Phase 2 replies use toast|<message> so java.js can show an in-page message in place of AHK PopUp.
const fs = require('fs');
const path = require('path');
const { P, INCA, SERVER, urlToPath, replaceAllCI } = require('./paths');
const A = require('./ahk');
const { recycle, recycleMany } = require('./recycle');
const ffmpeg = require('./ffmpeg');
const queue = require('./queue');
const media = require('./media');

const OUT = text => A.BOM + text;				// as AhkReply(...) in ahk.ahk, UTF-8
const toast = msg => OUT('toast|' + msg);

// AHK paths use backslashes; on Linux we turn them into real paths under INCA.
function toLocal(p) {
    p = String(p || '');
    if (process.platform === 'win32') return p;
    p = p.replace(/\\/g, '/');
    if (!path.isAbsolute(p)) p = path.join(INCA, p);
    return p;
}

// Edited() L877: StrReplace server, then / -> \  (no \inca rewrite, unlike addHistory)
function editedSrcPath(m1) {
    let p = replaceAllCI(String(m1 ?? ''), SERVER, '');
    return p.split('/').join('\\');
}

// Edited() speech prune L926: same, then leading \inca or /inca is replaced with inca
function speechUsedPath(m1) {
    let p = editedSrcPath(m1);
    const low = s => s.replace(/[A-Z]/g, c => c.toLowerCase());
    if (low(p.slice(0, 5)) === '\\inca') p = INCA + p.slice(5);
    else if (low(p.slice(0, 6)) === '/inca') p = INCA + p.slice(6);
    return p;
}

// Edited() must answer at once. On Windows every Recycle Bin move is a PowerShell start (1 to 15+ s when the
// machine is busy), and the old code did one for the json, one for a .txt source and one per unused speech file
// before replying. Now the new text is written atomically (temp file + rename), the old version is copied aside,
// and the Recycle Bin moves happen after the reply, batched into one PowerShell. Nothing is lost if that fails:
// the old copy stays in cache\temp\prev-*.
let backupSeq = 0;
let binList = [];
let binTimer = null;
function binLater(file) {
    binList.push(file);
    if (binTimer) return;
    binTimer = setTimeout(() => {
        const list = binList; binList = []; binTimer = null;
        recycleMany(list).catch(() => {}).finally(() => {
            for (const f of list) { if (!fs.existsSync(f)) { try { fs.rmdirSync(path.dirname(f)); } catch (e) {} } }
        });
    }, 100);
    if (binTimer.unref) binTimer.unref();
}
// A save is only good once the file on disk holds the new bytes. Windows can refuse a rename over a file that something
// has open (player, track element, virus scanner on the file just written): retry with backoff, then copy over, then write in
// place; read the file back each time. Returns '' when verified on disk, else a short error text (shown to the user).
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
let tmpSeq = 0;
async function writeVerified(file, text) {
    const body = Buffer.from(A.BOM + String(text).replace(/(?<!\r)\n/g, '\r\n'), 'utf8');
    const onDisk = () => { try { const b = fs.readFileSync(file); return b.length === body.length && b.equals(body); } catch (e) { return false; } };
    const tmp = file + '.tmp' + process.pid + '-' + (tmpSeq++);
    let err = '';
    let haveTmp = false;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch (e) {}	// first save of a media: cache\json may not exist yet (FileAppend made folders)
    try { fs.writeFileSync(tmp, body); haveTmp = true; }
    catch (e) { if (e.code === 'ENOENT') return 'folder missing'; err = e.code || e.message; }
    if (haveTmp) {
        for (let i = 0; i < 7; i++) {				// 40, 80, 160 ... 2560 ms: about 5 s at the very worst
            try { fs.renameSync(tmp, file); if (onDisk()) return ''; err = 'verify failed'; break; }
            catch (e) {
                err = e.code || e.message;
                if (!['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes(e.code)) break;
                await sleepMs(40 * 2 ** i);
            }
        }
        try { fs.copyFileSync(tmp, file); if (onDisk()) { try { fs.unlinkSync(tmp); } catch (e) {} return ''; } err = 'verify failed'; }	// copy over the target
        catch (e) { err = e.code || e.message || err; }
    }
    for (let i = 0; i < 4; i++) {					// last resort: write the target in place
        try { fs.writeFileSync(file, body); if (onDisk()) { if (haveTmp) { try { fs.unlinkSync(tmp); } catch (e) {} } return ''; } err = 'verify failed'; }
        catch (e) { err = e.code || e.message || err; await sleepMs(100 * (i + 1)); }
    }
    return err || 'write failed';				// the .tmp file is left beside it so nothing typed is lost
}
const fileChains = new Map();					// saves of one file run in the order they arrived
function serialFile(file, fn) {
    const key = String(file).toLowerCase();
    const run = (fileChains.get(key) || Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    fileChains.set(key, tail);
    tail.then(() => { if (fileChains.get(key) === tail) fileChains.delete(key); });
    return run;
}
function saveKeepingOld(file, text) {			// the previous version ends up in the Recycle Bin, as FileRecycle did. Resolves to '' or an error text
    return serialFile(file, async () => {
        let prev = '';
        if (fs.existsSync(file)) {
            const dir = path.join(INCA, 'cache', 'temp', 'prev-' + Date.now() + '-' + (backupSeq++));
            try { fs.mkdirSync(dir, { recursive: true }); prev = path.join(dir, path.basename(file)); fs.copyFileSync(file, prev); }
            catch (e) { prev = ''; }
        }
        const err = await writeVerified(file, text);
        if (!err && prev) binLater(prev);			// the copy, never the new file; on failure the old copy just stays
        return err;
    });
}
const pruneChains = new Map();				// one speech prune at a time per media
function pruneSpeechLater(media, jsonFile) {
    const run = async () => {
        try {
            const speechDir = P.speech(media);
            if (!fs.existsSync(jsonFile) || !fs.existsSync(speechDir)) return;
            const txt = A.fileRead(jsonFile);			// read now (not at save time): a newer save may have added a voice
            const used = {};
            for (const raw of txt.split('\n')) {
                const line = raw.replace(/\r$/, '');
                if (!A.inStr(line, '"voice"')) continue;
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
                try { fs.rmdirSync(path.join(speechDir, name.name)); } catch (e) {}	// only empty ones
            }
        } catch (e) {}
    };
    const next = (pruneChains.get(media) || Promise.resolve()).then(run);
    pruneChains.set(media, next);
    next.finally(() => { if (pruneChains.get(media) === next) pruneChains.delete(media); });
}

function round1(n) {						// AHK Round(n, 1)
    return Math.round((Number(n) + Number.EPSILON) * 10) / 10;
}

const TRACE_FILE = path.join(INCA, 'cache', 'apps', 'node-trace.log');
function saveTrace(what, info) {				// every Edited leaves its exact target path and byte count in node-trace.log
    try {
        const d = new Date(), z = (n, w) => String(n).padStart(w || 2, '0');
        const st = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()) + '.' + z(d.getMilliseconds(), 3);
        fs.appendFileSync(TRACE_FILE, st + '\tnode\t' + what + '\t0ms\t' + JSON.stringify(info) + '\r\n');
    } catch (e) {}
}
function patchPageData(folder, index, media) {		// edit the rendered page in place: <pre id="datN" data="..."> -> the json (what RenderPage would have written)
    try {
        const file = path.join(INCA, 'cache', 'html', folder + '.htm');
        const html = fs.readFileSync(file, 'utf8');
        const url = SERVER + INCA.replace(/\\/g, '/') + '/cache/json/' + String(media).split('%').join('%25').split('#').join('%23') + '.json';
        const re = new RegExp('(id="dat' + Number(index) + '"[^>]*data=")[^"]*(")');
        if (re.test(html)) { fs.writeFileSync(file, html.replace(re, (m, x, y) => x + url + y), 'utf8'); saveTrace('EditedRender', 'patched page data index=' + index); }
    } catch (e) {}
}
function pageStale(folder, index, media) {		// the rendered page does not point this media at its json (rendered before the json existed): reopening would load the old srt
    try {
        const html = fs.readFileSync(path.join(INCA, 'cache', 'html', folder + '.htm'), 'utf8');
        const m = new RegExp('id="dat' + Number(index) + '"[^>]*data="([^"]*)"').exec(html);
        return !!m && !/\/cache\/json\//i.test(m[1]);
    } catch (e) { return false; }
}
function diskBytes(f) { try { return fs.statSync(f).size; } catch (e) { return -1; } }

const handlers = {

    // getVoices() ahk.ahk L478: names of cache\voices\*.mp3, in folder order
    async getVoices() {
        let names = [];
        try {
            names = fs.readdirSync(P.voices, { withFileTypes: true })
                .filter(d => d.isFile() && /\.mp3$/i.test(d.name))
                .map(d => d.name.slice(0, -4))
                .filter(n => n !== '');
        } catch (e) { if (e.code !== 'ENOENT') throw e; }
        return OUT('voices|' + names.join('|'));
    },

    // addHistory() L391: append value and address to fav\History.m3u if not already there
    async addHistory(msg) {
        let history = A.fileRead(P.history);
        for (const v of [msg.value, msg.address]) {
            const p = urlToPath(v);
            if (p.length > 4 && !A.inStr(history, p + '|')) {
                A.fileAppend(P.history, p + '|0.0\r\n');
                history += p + '|';
            }
        }
        return OUT('done');
    },

    // History() L382: append the selected media with its start time
    async History(msg) {
        const sel = A.firstSelected(msg.selected);
        let src = '';
        if (msg.selected) {						// Messages(): if selected getMedia(...)
            const m = A.getMedia(msg.folder, sel);
            if (m === undefined) return toast('page out of date - open the folder again');
            src = m ? m.src : '';
        }
        const history = A.fileRead(P.history);
        const start = msg.value !== '' ? msg.value : '0.0';
        if (!A.eq(msg.folder, 'History') && !A.inStr(history, src) && src.length > 4)
            A.fileAppend(P.history, src + '|' + start + '\r\n');
        return OUT('done');
    },

    // "Goto" in ProcessMessage() L256: append a cue line, return the whole cue file
    async Goto(msg) {
        const m = A.getMedia(msg.folder, A.firstSelected(msg.selected));
        if (!m) return toast('page out of date - open the folder again');
        const file = P.cues(m.media);
        A.fileAppend(file, '\r\n' + msg.value);
        return OUT('cues|' + A.fileRead(file));
    },

    // addCue() L1185: replace the rate/skinny cue at time `address`, return the cue file
    async addCue(msg) {
        const m = A.getMedia(msg.folder, A.firstSelected(msg.selected));
        if (!m) return toast('page out of date - open the folder again');
        if (!A.isNum(msg.address) && msg.address !== '') return toast('page out of date - open the folder again');
        const vals = msg.value.split(',');				// StringSplit, vals, value, `,
        const v = i => vals[i - 1] ?? '';
        const cue = (A.num(msg.address) ?? 0).toFixed(2);		// Format("{:.2f}", address)
        const n1 = A.num(v(1)), n2 = A.num(v(2));
        if (n1 !== null && n2 !== null && n1 + n2 > 4) return '';	// guard: no write, no reply
        const file = P.cues(m.media);
        const cues = A.fileRead(file);
        let updated = '';
        for (const raw of cues.split('\n')) {				// Loop, Parse, cues, `n, `r
            const line = raw.replace(/^\r+|\r+$/g, '');
            if (!line) continue;
            const a = line.split('|');
            const a1 = a[0] ?? '', a2 = a[1] ?? '';
            if ((A.eq(a2, 'rate') || A.eq(a2, 'skinny')) && A.eq(a1, cue)) {
                const i = A.eq(a2, 'rate') ? 1 : 2;
                if (A.eq(v(i), 'undefined')) updated += line + '\r\n';
            }
            else updated += line + '\r\n';
        }
        ['rate', 'skinny'].forEach((type, k) => {
            const n = A.num(v(k + 1));
            if (n) updated += cue + '|' + type + '|' + v(k + 1) + '\r\n';
        });
        updated = updated.replace(/[\r\n]+$/, '');			// RTrim(updatedCues, "`r`n")
        if (updated) {							// Sort, updatedCues, NZ (numeric, by leading number)
            const lead = s => { const f = parseFloat(s); return isNaN(f) ? 0 : f; };
            updated = updated.split('\r\n').sort((x, y) => lead(x) - lead(y)).join('\r\n');
        }
        // Toggle/clear is "if 1*vals" above (a 0 or empty value drops that type).
        // The old FileDelete-then-maybe-write meant a no-change save deleted the file; only rewrite when changed.
        if (!A.eq(updated, cues)) {
            A.fileDelete(file);
            if (updated) A.fileAppend(file, updated);
        }
        return OUT('cues|' + updated);
    },

    // Export in ProcessMessage() L237: write the caption text to Downloads\<media>.txt
    async Export(msg) {
        const m = A.getMedia(msg.folder, A.firstSelected(msg.selected));
        if (!m) return toast('page out of date - open the folder again');
        const dest = P.downloads(m.media + '.txt');
        await recycle(dest);
        A.fileAppend(dest, msg.value);
        return toast('\u2713');
    },

    // Edited() L873: save caption json (and the .txt source, if any); prune unused speech files
    async Edited(msg) {
        const json = msg.value;
        const mSrc = /"src"\s*:\s*"([^"]+)"/.exec(json);
        if (!mSrc) { saveTrace('EditedSave', 'FAILED no src in json, bytes=' + String(json || '').length); return toast('NOT saved - no source in the captions'); }
        const jsonSrcWin = editedSrcPath(mSrc[1]);
        const sp = A.splitPath(jsonSrcWin);
        const ext = sp.ext, media = sp.nameNoExt;
        if (!media || !ext || A.eq(ext, 'htm')) { saveTrace('EditedSave', 'FAILED bad src=' + mSrc[1]); return toast('NOT saved - cannot save captions for this page'); }
        const jsonFile = P.json(media);
        let existed = false;
        try { existed = fs.existsSync(jsonFile); } catch (e) {}
        const index0 = A.firstSelected(msg.selected);
        const reload = !existed || pageStale(msg.folder, index0, media);
        if (json) {
            let err = await saveKeepingOld(jsonFile, json);
            const want = Buffer.byteLength(A.BOM + String(json).replace(/(?<!\r)\n/g, '\r\n'), 'utf8');
            saveTrace('EditedSave', (err ? 'FAILED ' + err + ' ' : 'ok ') + 'file=' + jsonFile + ' wanted=' + want + ' ondisk=' + diskBytes(jsonFile) + ' src=' + mSrc[1] + ' folder=' + msg.folder + ' index=' + A.firstSelected(msg.selected) + ' new=' + (!existed ? 1 : 0));
            if (err) { return toast('NOT saved - ' + err); }
            if (A.eq(ext, 'txt')) {
                const texts = [];
                const reText = /"text"\s*:\s*"([\s\S]*?)(?="\s*[,}])/g;	// AHK (?s)"text"\s*:\s*"(.*?)(?="\s*[,}])
                let match;
                while ((match = reText.exec(json))) {
                    let text = match[1].replace(/\\\\/g, '\\');	// first unescape backslashes
                    text = text.replace(/\\n/g, '\n');		// JSON \n → real newline
                    text = text.replace(/\\r/g, '\r');
                    texts.push(text);
                }
                const srcLocal = toLocal(jsonSrcWin);
                if (texts.length || fs.existsSync(srcLocal)) {
                    err = await saveKeepingOld(srcLocal, texts.map(t => t + '\n\n').join(''));
                    if (err) return toast('NOT saved (text file) - ' + err);
                }
            }
        }
        if (fs.existsSync(jsonFile)) pruneSpeechLater(media, jsonFile);		// after the reply, batched; only touches cache\speech\<media>, never caption files
        const index = A.firstSelected(msg.selected);
        const hasMedia = (fs.existsSync(P.srt(media)) || fs.existsSync(jsonFile)) ? 1 : 0;
        let reply = 'edited|' + hasMedia + '|' + index;
        if (reload) reply += '|reload';			// first json: AHK set reload:=1 → RenderPage / F5
        if (reload) {						// the page file on disk was rendered before this json existed (its data= is empty): rebuild it, or the F5 shows the same stale page and the next edit opens blank
            let rr = '';
            try { rr = await require('./nav').rerender({ folder: msg.folder }, 'render|1|' + index); } catch (e) { rr = 'error'; }
            if (!/^reload/.test(String(rr))) patchPageData(msg.folder, index, media);	// no tab state / list to render from: at least point this media's data= at the json
            saveTrace('EditedRender', 'folder=' + msg.folder + ' index=' + index + ' reply=' + String(rr).slice(0, 60));
        }
        return OUT(reply);
    },

    // Crop() L411: one cropped frame (or image) into Downloads
    async Crop(msg) {
        const m = A.getMedia(msg.folder, A.firstSelected(msg.selected));
        if (!m) return OUT('done');				// AHK returns, Messages still writes done (no popup)
        const c = String(msg.value).split(',');
        const cx = c[0] ?? '', cy = c[1] ?? '', cw = c[2] ?? '', ch = c[3] ?? '';
        const out = P.downloads(m.media + ' - ' + ch + '.jpg');
        const args = [];
        if (m.type !== 'image') { args.push('-ss', msg.address); }
        args.push('-i', m.src, '-vf', 'crop=iw*' + cw + ':ih*' + ch + ':iw*' + cx + ':ih*' + cy, '-vframes', '1', '-y', out);
        try { await ffmpeg.run(args); } catch (e) {}
        return toast('Downloads');
    },

    // newClone() L461: 20-second voice reference from the current media
    async newClone(msg) {
        if (!msg.address) return toast('no name');
        const m = A.getMedia(msg.folder, A.firstSelected(msg.selected));
        if (m === undefined) return toast('page out of date - open the folder again');
        if (m && (m.type === 'video' || m.type === 'audio')) {
            const end = round1((A.num(msg.value) ?? 0) + 20);
            const dest = P.voiceFile(msg.address);
            if (fs.existsSync(dest)) await recycle(dest);
            const args = ['-ss', msg.value, '-to', String(end), '-i', m.src, '-y', 'file:' + dest];
            try { await ffmpeg.run(args); } catch (e) {}
            return toast(msg.address + ' created');
        }
        return toast('no media');
    },

    // Thumb: Messages() L294 — Index(src) of the current media, wait, then done. No reload.
    async Thumb(msg) {
        const m = A.getMedia(msg.folder, A.firstSelected(msg.selected));
        if (m === undefined) return toast('page out of date - open the folder again');
        if (!m) return OUT('done');
        await media.index(m.src, 0, 1);
        return OUT('done');
    },

    // loudNorm() L423 — queue the work, reply job|<id>; java.js polls /job-status then Reload 3.
    async loudNorm(msg) {
        if (!msg.folder) return toast('page out of date - open the folder again');
        const ids = String(msg.selected || '').split(',').filter(s => s !== '');
        for (const id of ids) {
            if (A.getMedia(msg.folder, id) === undefined) return toast('page out of date - open the folder again');
        }
        const folder = msg.folder, selected = msg.selected;
        const job = queue.enqueue(j => media.loudNormSelected(folder, selected, j));
        return OUT('job|' + job.id);
    },

    // Ffmpeg: L2471 — one handler, toggled per sub-job as Ffmpeg:myJpg etc. in node-cmds.txt.
    // Phase 8 strip: always handled here (no inca.exe fallback). Missing tab -> toast.
    async Ffmpeg(msg) {
        const el_id = String(msg.value || '').split('|')[1] || '';
        if (!msg.folder) return toast('page out of date - open the folder again');
        if (el_id === 'myIndex' && !String(msg.selected || '').replace(/,/g, '')) {
            const tab = require('./paths').parseTabSettings(msg.folder);
            if (tab == null) return toast('page out of date - open the folder again');
            if (!(tab.playlist || tab.searchTerm) && !tab.path) return toast('page out of date - open the folder again');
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
    },
};

// Phase 8 strip: these no longer have an inca.exe fallback (on even if commented out of node-cmds.txt).
const ALWAYS = ['History', 'Goto', 'addCue', 'Export', 'newClone', 'loudNorm', 'Thumb', 'Ffmpeg'];
module.exports = handlers;
module.exports.ALWAYS = ALWAYS;
