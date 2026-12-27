// batch 207 (test): Ctrl+Q rebuilds the posters of every video under the current page's media folder path.
// Walks the folder (and its subfolders) recursively, skips a poster JPG newer than 7 days, rebuilds the rest with
// media.index(src, 1, 0) on 4 workers, shows "posters <n> of <total>" every 100 videos, and stops when cancel() is called.
const fs = require('fs');
const path = require('path');
const { DATA, toLocal, asWin, splitWinPath } = require('./paths');
const { mediaType } = require('./mediainfo');
const media = require('./media');
const pages = require('./pages');
const popup = require('./popup');

const WEEK_MS = 7 * 86400 * 1000;
const WORKERS = 4;
let job = null; // { cancel } while a rebuild runs

// same cheap skip rule as render.js skipName (dot files, ~$, desktop.ini, recycle bin ...)
function skipName(name) {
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

// the media folder path(s) of a page: a search walks its searchPath roots, a playlist its own entries, else its path
function rootsOf(folder) {
    const info = folder ? pages.info(folder) : null;
    if (!info) return null;
    if (info.playlist && !info.searchTerm) return { playlist: info.playlist };
    const roots = String(info.searchPath || info.path || '')
        .split('|')
        .map(s => s.trim())
        .filter(Boolean);
    return { roots };
}

async function walk(dir, out, j) {
    if (j.cancel) return;
    let ents;
    try {
        ents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
        return;
    }
    const subs = [];
    for (const ent of ents) {
        if (skipName(ent.name)) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) subs.push(full);
        else if (ent.isFile() && mediaType(splitWinPath(ent.name).ext) === 'video') out.push(full);
    }
    for (const s of subs) await walk(s, out, j);
}

async function collect(where, j) {
    const out = [];
    if (where.playlist) {
        for (const e of require('./playlist').read(where.playlist)) {
            const p = String(e.path || '').split('|')[0];
            if (p && mediaType(splitWinPath(asWin(p)).ext) === 'video') out.push(toLocal(p));
        }
        return out;
    }
    for (const r of where.roots) {
        const local = toLocal(r).replace(/[\\/]+$/, '');
        let st = null;
        try {
            st = await fs.promises.stat(local);
        } catch (e) {}
        if (!st) continue;
        if (st.isDirectory()) await walk(local, out, j);
        else if (st.isFile() && mediaType(splitWinPath(local).ext) === 'video') out.push(local);
    }
    // one poster per file name (posters are DATA/posters/<name>.jpg), so the same name twice is done once
    const seen = new Set(),
        list = [];
    for (const f of out) {
        const k = splitWinPath(asWin(f)).nameNoExt.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        list.push(f);
    }
    return list;
}

function posterOf(file) {
    return path.join(DATA, 'posters', splitWinPath(asWin(file)).nameNoExt + '.jpg');
}

async function fresh(file) {
    try {
        const st = await fs.promises.stat(posterOf(file));
        return st.isFile() && Date.now() - st.mtimeMs < WEEK_MS;
    } catch (e) {
        return false;
    }
}

async function rebuild(folder) {
    if (job) return { ok: false, error: 'already running' };
    const j = { cancel: false };
    job = j;
    const res = { ok: true, total: 0, rebuilt: 0, skipped: 0, failed: 0, cancelled: false };
    const show = (msg, opts) => popup.set(msg, opts);
    const scanTimer = setTimeout(() => {
        if (!j.cancel) show('scanning folder...', { sticky: true });
    }, 200);
    try {
        const where = rootsOf(folder);
        if (!where) {
            res.ok = false;
            res.error = 'unknown folder';
            return res;
        }
        const list = await collect(where, j);
        clearTimeout(scanTimer);
        res.total = list.length;
        if (!j.cancel && res.total) show('posters 0 of ' + res.total, { sticky: true });
        let next = 0,
            processed = 0;
        const worker = async () => {
            while (!j.cancel && next < list.length) {
                const f = list[next++];
                if (await fresh(f)) res.skipped++;
                else {
                    let ok = false;
                    try {
                        // force 1 rewrites the existing poster, doThumb 0 skips the 6x6 sheet (as batch 206)
                        ok = (await media.index(asWin(f), 1, 0)) === 1;
                    } catch (e) {}
                    if (ok) ok = fs.existsSync(posterOf(f)); // index() returns 1 even when ffmpeg wrote no poster
                    if (ok) res.rebuilt++;
                    else res.failed++;
                }
                processed++;
                if (!j.cancel && processed % 100 === 0 && processed < list.length)
                    show('posters ' + processed + ' of ' + res.total, { sticky: true });
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
        res.cancelled = j.cancel;
        if (j.cancel) show('posters cancelled (' + res.rebuilt + ' rebuilt)', { ms: 3000 });
        else
            show(
                'posters rebuilt: ' + res.rebuilt + ' (skipped ' + res.skipped + ')' + (res.failed ? ', ' + res.failed + ' failed' : ''),
                { ms: 3000 }
            );
        return res;
    } finally {
        clearTimeout(scanTimer);
        job = null;
    }
}

function cancel() {
    if (!job) return false;
    job.cancel = true;
    return true;
}

module.exports = { rebuild, cancel, running: () => !!job };
