// Persistent folder catalog: keeps an in-memory index of large root folders (backed by data/catalog/<hash>.json)
// so opening a 10,000-file folder in any sort/filter/search mode runs from RAM instead of re-walking NTFS.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA, toLocal, asWin } = require('./paths');
const fswatch = require('./fswatch');

const VERSION = 1;
const IS_WIN = process.platform === 'win32';
const WATCH_DEBOUNCE_MS = 150;
const RECONCILE_DELAY_MS = 400;

let minFiles = Number(process.env.INCA_CATALOG_MIN_FILES) || 200;
let saveDebounceMs = 2000;
let catalogDir = path.join(DATA, 'catalog');

const roots = new Map(); // rootKey -> Root
const indexing = new Set(); // rootKeys currently running background indexRoot
let started = false;
let rememberHeld = false; // batch 237: until the saved catalog is loaded after the first page
let reconcileTimers = [];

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

function hasSkippedSegment(rel) {
    if (!rel) return false;
    const parts = rel.split('/');
    for (let i = 0; i < parts.length; i++) {
        if (skipName(parts[i])) return true;
    }
    return false;
}

function normLocal(p) {
    let d = path.resolve(toLocal(p));
    while (d.length > 1 && (d.endsWith(path.sep) || d.endsWith('/') || d.endsWith('\\'))) {
        if (IS_WIN && /^[a-zA-Z]:\\$/.test(d)) break;
        d = d.slice(0, -1);
    }
    return d;
}

function keyOf(s) {
    return IS_WIN ? s.toLowerCase() : s;
}

function hashKey(k) {
    return crypto.createHash('sha1').update(k).digest('hex').slice(0, 16);
}

function catalogFileFor(rootKey) {
    return path.join(catalogDir, hashKey(rootKey) + '.json');
}

function winPrefixFor(localRoot) {
    const w = asWin(localRoot);
    return w.endsWith('\\') ? w : w + '\\';
}

function relDirOf(rel) {
    const i = rel.lastIndexOf('/');
    return i >= 0 ? rel.slice(0, i) : '';
}

function makeEntry(root, rel, mtimeMs, size) {
    const dir = relDirOf(rel);
    return {
        rel,
        dir,
        dirKey: keyOf(dir),
        win: root.winPrefix + rel.split('/').join('\\'),
        mtimeMs,
        size
    };
}

function yieldTick() {
    return new Promise(r => setImmediate(r));
}

function isUnder(childKey, parentKey) {
    if (childKey === parentKey) return true;
    const prefix = parentKey.endsWith(path.sep) ? parentKey : parentKey + path.sep;
    return childKey.startsWith(prefix);
}

function findRootFor(localPath) {
    const k = keyOf(localPath);
    for (const root of roots.values()) {
        if (isUnder(k, root.key)) return root;
    }
    return null;
}

function relFromRoot(root, localPath) {
    if (keyOf(localPath) === root.key) return '';
    const baseLen = root.local.endsWith(path.sep) ? root.local.length : root.local.length + 1;
    return localPath.slice(baseLen).split(path.sep).join('/');
}

function createRoot(localRoot, filePath) {
    const local = normLocal(localRoot);
    const key = keyOf(local);
    return {
        key,
        local,
        win: asWin(local),
        winPrefix: winPrefixFor(local),
        file: filePath || catalogFileFor(key),
        files: new Map(),
        dirs: new Map(),
        dirty: false,
        saveTimer: null,
        watcher: null,
        watchOk: false,
        pending: new Map(),
        reconciling: false,
        reconcileQueued: false,
        reconcileTouched: null,
        reconcileTimer: null,
        updated: Date.now()
    };
}

function noteReconcileTouch(root, rel) {
    if (root && root.reconciling && root.reconcileTouched && rel) root.reconcileTouched.add(rel);
}

function serializeRoot(root) {
    const dirsObj = {};
    for (const [k, v] of root.dirs) dirsObj[k] = v;
    const filesArr = [];
    for (const e of root.files.values()) filesArr.push([e.rel, e.mtimeMs, e.size]);
    return JSON.stringify({
        v: VERSION,
        root: root.win,
        updated: root.updated,
        dirs: dirsObj,
        files: filesArr
    });
}

function writeRootSync(root) {
    if (!root.dirty) return;
    if (root.saveTimer) {
        clearTimeout(root.saveTimer);
        root.saveTimer = null;
    }
    try {
        fs.mkdirSync(catalogDir, { recursive: true });
        const tmp = root.file + '.tmp.' + process.pid;
        fs.writeFileSync(tmp, serializeRoot(root), 'utf8');
        fs.renameSync(tmp, root.file);
        root.dirty = false;
    } catch (e) {}
}

async function writeRootAsync(root) {
    if (!root.dirty) return;
    root.dirty = false;
    try {
        await fs.promises.mkdir(catalogDir, { recursive: true });
        const tmp = root.file + '.tmp.' + process.pid;
        await fs.promises.writeFile(tmp, serializeRoot(root), 'utf8');
        await fs.promises.rename(tmp, root.file);
    } catch (e) {
        root.dirty = true;
    }
}

function markDirty(root) {
    root.dirty = true;
    root.updated = Date.now();
    if (root.saveTimer) clearTimeout(root.saveTimer);
    root.saveTimer = setTimeout(() => {
        root.saveTimer = null;
        writeRootAsync(root).catch(() => {});
    }, saveDebounceMs);
    if (root.saveTimer.unref) root.saveTimer.unref();
}

function closeRoot(root, deleteFile) {
    if (root.saveTimer) {
        clearTimeout(root.saveTimer);
        root.saveTimer = null;
    }
    if (root.reconcileTimer) {
        clearTimeout(root.reconcileTimer);
        root.reconcileTimer = null;
    }
    for (const t of root.pending.values()) clearTimeout(t);
    root.pending.clear();
    root.reconcileQueued = false;
    root.reconcileTouched = null;
    try {
        if (root.watcher) root.watcher.close();
    } catch (e) {}
    root.watcher = null;
    root.watchOk = false;
    if (deleteFile) {
        try {
            fs.unlinkSync(root.file);
        } catch (e) {}
    }
}

function dropRoot(root) {
    roots.delete(root.key);
    closeRoot(root, true);
}

function removePrefixFromRoot(root, rel) {
    const rk = keyOf(rel);
    let changed = false;
    if (root.files.delete(rk)) changed = true;
    const prefix = rk + '/';
    for (const [k, e] of root.files) {
        if (e.dirKey === rk || e.dirKey.startsWith(prefix)) {
            root.files.delete(k);
            changed = true;
        }
    }
    for (const k of Array.from(root.dirs.keys())) {
        if (k === rk || k.startsWith(prefix)) {
            root.dirs.delete(k);
            changed = true;
        }
    }
    return changed;
}

async function walkTreeAsync(localDir, relBase) {
    const files = new Map();
    const dirs = new Map();
    const cand = [];
    let dirCount = 0;

    async function walk(d, relDir) {
        let ents;
        try {
            ents = await fs.promises.readdir(d, { withFileTypes: true });
        } catch (e) {
            return;
        }
        try {
            const dst = await fs.promises.lstat(d);
            dirs.set(keyOf(relDir), dst.mtimeMs);
        } catch (e) {}
        ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        const subdirs = [];
        for (const ent of ents) {
            const name = ent.name;
            if (skipName(name)) continue;
            const full = path.join(d, name);
            const rel = relDir ? relDir + '/' + name : name;
            if (ent.isDirectory()) {
                subdirs.push({ full, rel });
                continue;
            }
            if (ent.isFile()) cand.push({ full, rel });
        }
        if (++dirCount % 20 === 0) await yieldTick();
        for (const sub of subdirs) await walk(sub.full, sub.rel);
    }

    await walk(localDir, relBase || '');

    for (let i = 0; i < cand.length; i += 200) {
        const chunk = cand.slice(i, i + 200);
        const sts = await Promise.all(
            chunk.map(c =>
                fs.promises.lstat(c.full).then(
                    st => st,
                    () => null
                )
            )
        );
        for (let j = 0; j < chunk.length; j++) {
            const st = sts[j];
            if (st && st.isFile() && st.size > 0) {
                files.set(keyOf(chunk[j].rel), {
                    rel: chunk[j].rel,
                    mtimeMs: st.mtimeMs,
                    size: st.size
                });
            }
        }
        await yieldTick();
    }
    return { files, dirs };
}

async function reconcileSubtree(root, relDir) {
    if (!roots.has(root.key)) return;
    noteReconcileTouch(root, relDir);
    const full = path.join(root.local, relDir);
    const walked = await walkTreeAsync(full, relDir);
    if (!roots.has(root.key)) return;

    const rk = keyOf(relDir);
    const prefix = rk + '/';
    let changed = false;

    for (const [k, e] of root.files) {
        if ((e.dirKey === rk || e.dirKey.startsWith(prefix)) && !walked.files.has(k)) {
            root.files.delete(k);
            changed = true;
        }
    }
    for (const [k, info] of walked.files) {
        const cur = root.files.get(k);
        if (!cur || cur.mtimeMs !== info.mtimeMs || cur.size !== info.size || cur.rel !== info.rel) {
            root.files.set(k, makeEntry(root, info.rel, info.mtimeMs, info.size));
            changed = true;
        }
    }
    for (const k of Array.from(root.dirs.keys())) {
        if ((k === rk || k.startsWith(prefix)) && !walked.dirs.has(k)) {
            root.dirs.delete(k);
            changed = true;
        }
    }
    for (const [k, m] of walked.dirs) {
        if (root.dirs.get(k) !== m) {
            root.dirs.set(k, m);
            changed = true;
        }
    }
    if (changed) markDirty(root);
}

async function refreshPath(root, rel) {
    if (!roots.has(root.key) || !rel || hasSkippedSegment(rel)) return;
    noteReconcileTouch(root, rel);
    const full = path.join(root.local, rel);
    let st = null;
    try {
        st = await fs.promises.lstat(full);
    } catch (e) {}

    if (!roots.has(root.key)) return;

    if (!st) {
        if (removePrefixFromRoot(root, rel)) markDirty(root);
        return;
    }
    if (st.isDirectory()) {
        await reconcileSubtree(root, rel);
        return;
    }
    const rk = keyOf(rel);
    if (st.isFile() && st.size > 0) {
        const cur = root.files.get(rk);
        if (!cur || cur.mtimeMs !== st.mtimeMs || cur.size !== st.size || cur.rel !== rel) {
            root.files.set(rk, makeEntry(root, rel, st.mtimeMs, st.size));
            markDirty(root);
        }
    } else if (root.files.delete(rk)) {
        markDirty(root);
    }
}

function queueWatchPath(root, rawName) {
    if (!rawName) {
        if (root.reconcileTimer) clearTimeout(root.reconcileTimer);
        root.reconcileTimer = setTimeout(() => {
            root.reconcileTimer = null;
            reconcile(root).catch(() => {});
        }, WATCH_DEBOUNCE_MS);
        if (root.reconcileTimer.unref) root.reconcileTimer.unref();
        return;
    }
    const rel = String(rawName)
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '');
    if (!rel || hasSkippedSegment(rel)) return;
    const rk = keyOf(rel);
    const prev = root.pending.get(rk);
    if (prev) clearTimeout(prev);
    const t = setTimeout(() => {
        root.pending.delete(rk);
        refreshPath(root, rel).catch(() => {});
    }, WATCH_DEBOUNCE_MS);
    if (t.unref) t.unref();
    root.pending.set(rk, t);
}

function startWatch(root) {
    if (root.watcher) return;
    const sub = fswatch.subscribe(
        root.local,
        { recursive: true },
        (ev, name) => queueWatchPath(root, name),
        () => {
            root.watchOk = false;
        }
    );
    if (sub.ok) {
        root.watcher = sub;
        root.watchOk = true;
    } else {
        root.watchOk = false;
    }
}

function mapsDiffer(root, newFiles) {
    if (root.files.size !== newFiles.size) return true;
    for (const [k, info] of newFiles) {
        const cur = root.files.get(k);
        if (!cur || cur.mtimeMs !== info.mtimeMs || cur.size !== info.size || cur.rel !== info.rel) return true;
    }
    return false;
}

async function reconcile(rootOrDir) {
    const root = typeof rootOrDir === 'string' ? roots.get(keyOf(normLocal(rootOrDir))) : rootOrDir;
    if (!root || !roots.has(root.key)) return false;
    if (root.reconciling) {
        root.reconcileQueued = true;
        return false;
    }
    root.reconciling = true;
    root.reconcileTouched = new Set();
    try {
        let exists = false;
        try {
            exists = (await fs.promises.lstat(root.local)).isDirectory();
        } catch (e) {}
        if (!exists) {
            dropRoot(root);
            return true;
        }
        const walked = await walkTreeAsync(root.local, '');
        if (!roots.has(root.key)) return false;
        const changed = mapsDiffer(root, walked.files);
        const nextFiles = new Map();
        for (const [k, info] of walked.files) {
            nextFiles.set(k, makeEntry(root, info.rel, info.mtimeMs, info.size));
        }
        root.files = nextFiles;
        root.dirs = walked.dirs;
        if (changed) markDirty(root);
        const touched = root.reconcileTouched ? Array.from(root.reconcileTouched) : [];
        root.reconcileTouched = null;
        for (const rel of touched) {
            if (!roots.has(root.key)) break;
            await refreshPath(root, rel);
        }
        return changed || touched.length > 0;
    } finally {
        root.reconciling = false;
        root.reconcileTouched = null;
        if (root.reconcileQueued && roots.has(root.key)) {
            root.reconcileQueued = false;
            setImmediate(() => {
                reconcile(root).catch(() => {});
            });
        }
    }
}

function absorbSubRoots(parentKey) {
    for (const [k, existing] of Array.from(roots.entries())) {
        if (k !== parentKey && isUnder(k, parentKey)) {
            roots.delete(k);
            closeRoot(existing, true);
        }
    }
}

async function indexRoot(localDir) {
    const local = normLocal(localDir);
    const k = keyOf(local);
    if (indexing.has(k) || findRootFor(local)) return;
    indexing.add(k);
    try {
        const walked = await walkTreeAsync(local, '');
        if (walked.files.size < minFiles || findRootFor(local)) return;
        absorbSubRoots(k);
        const root = createRoot(local);
        for (const [rk, info] of walked.files) {
            root.files.set(rk, makeEntry(root, info.rel, info.mtimeMs, info.size));
        }
        root.dirs = walked.dirs;
        roots.set(root.key, root);
        startWatch(root);
        markDirty(root);
    } catch (e) {
    } finally {
        indexing.delete(k);
    }
}

function list(dirWin, recurse) {
    if (!dirWin || roots.size === 0) return null;
    const local = normLocal(dirWin);
    const root = findRootFor(local);
    if (!root) return null;
    const subRel = relFromRoot(root, local);
    const subKey = keyOf(subRel);
    const out = [];
    if (!subKey) {
        if (recurse) {
            for (const e of root.files.values()) out.push(e);
        } else {
            for (const e of root.files.values()) {
                if (e.dirKey === '') out.push(e);
            }
        }
    } else if (recurse) {
        const prefix = subKey + '/';
        for (const e of root.files.values()) {
            if (e.dirKey === subKey || e.dirKey.startsWith(prefix)) out.push(e);
        }
    } else {
        for (const e of root.files.values()) {
            if (e.dirKey === subKey) out.push(e);
        }
    }
    return out;
}

function remember(dirWin, walkedEntries, wasRecursive) {
    if (rememberHeld) return false; // keep saved catalog roots until init() loads them
    if (!dirWin || !Array.isArray(walkedEntries) || walkedEntries.length < minFiles) return false;
    const local = normLocal(dirWin);
    if (findRootFor(local)) return true;
    if (!wasRecursive) {
        setImmediate(() => {
            indexRoot(local).catch(() => {});
        });
        return false;
    }
    const k = keyOf(local);
    absorbSubRoots(k);
    const root = createRoot(local);
    for (let i = 0; i < walkedEntries.length; i++) {
        const it = walkedEntries[i];
        const full = it.full || toLocal(it.win || '');
        const rel = relFromRoot(root, path.resolve(full));
        if (!rel || hasSkippedSegment(rel)) continue;
        root.files.set(keyOf(rel), makeEntry(root, rel, it.mtimeMs, it.size));
    }
    roots.set(root.key, root);
    startWatch(root);
    markDirty(root);
    return true;
}

function notifyRemove(p) {
    if (!p || roots.size === 0) return;
    const local = normLocal(p);
    const root = findRootFor(local);
    if (!root) return;
    const rel = relFromRoot(root, local);
    if (!rel) {
        dropRoot(root);
        return;
    }
    noteReconcileTouch(root, rel);
    if (removePrefixFromRoot(root, rel)) markDirty(root);
}

function notifyAdd(p) {
    if (!p || roots.size === 0) return;
    const local = normLocal(p);
    const root = findRootFor(local);
    if (!root) return;
    const rel = relFromRoot(root, local);
    if (!rel || hasSkippedSegment(rel)) return;
    noteReconcileTouch(root, rel);
    let st = null;
    try {
        st = fs.lstatSync(local);
    } catch (e) {}
    if (!st) {
        if (removePrefixFromRoot(root, rel)) markDirty(root);
        return;
    }
    if (st.isDirectory()) {
        reconcileSubtree(root, rel).catch(() => {});
        return;
    }
    const rk = keyOf(rel);
    if (st.isFile() && st.size > 0) {
        root.files.set(rk, makeEntry(root, rel, st.mtimeMs, st.size));
        markDirty(root);
    } else if (root.files.delete(rk)) {
        markDirty(root);
    }
}

function notifyMove(src, dst) {
    notifyRemove(src);
    notifyAdd(dst);
}

function loadFile(filePath) {
    let raw;
    try {
        raw = fs.readFileSync(filePath, 'utf8');
    } catch (e) {
        return null;
    }
    let data;
    try {
        data = JSON.parse(raw);
    } catch (e) {
        try {
            fs.unlinkSync(filePath);
        } catch (e2) {}
        return null;
    }
    if (!data || data.v !== VERSION || typeof data.root !== 'string' || !Array.isArray(data.files)) {
        try {
            fs.unlinkSync(filePath);
        } catch (e2) {}
        return null;
    }
    const local = normLocal(data.root);
    let exists = false;
    try {
        exists = fs.lstatSync(local).isDirectory();
    } catch (e) {}
    if (!exists) {
        try {
            fs.unlinkSync(filePath);
        } catch (e2) {}
        return null;
    }
    const root = createRoot(local, filePath);
    root.updated = Number(data.updated) || Date.now();
    if (data.dirs && typeof data.dirs === 'object') {
        for (const [k, v] of Object.entries(data.dirs)) {
            if (typeof v === 'number') root.dirs.set(k, v);
        }
    }
    for (let i = 0; i < data.files.length; i++) {
        const row = data.files[i];
        if (!Array.isArray(row) || row.length < 3) continue;
        const rel = String(row[0] || '');
        const mtimeMs = Number(row[1]);
        const size = Number(row[2]);
        if (!rel || !Number.isFinite(mtimeMs) || !Number.isFinite(size) || size <= 0) continue;
        if (hasSkippedSegment(rel)) continue;
        root.files.set(keyOf(rel), makeEntry(root, rel, mtimeMs, size));
    }
    return root;
}

function init() {
    rememberHeld = false;
    if (started) return;
    started = true;
    const stT0 = Date.now(); // temporary startup timing
    let names = [];
    try {
        names = fs.readdirSync(catalogDir);
    } catch (e) {
        try {
            require('./starttiming').log('catalog loaded: 0 roots'); // temporary startup timing
        } catch (err) {}
        return;
    }
    let stagger = 0;
    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        const full = path.join(catalogDir, name);
        const root = loadFile(full);
        if (!root) continue;
        if (findRootFor(root.local)) {
            try {
                fs.unlinkSync(full);
            } catch (e) {}
            continue;
        }
        absorbSubRoots(root.key);
        roots.set(root.key, root);
        startWatch(root);
        const delay = RECONCILE_DELAY_MS + stagger;
        stagger += 250;
        const t = setTimeout(() => {
            reconcile(root).catch(() => {});
        }, delay);
        if (t.unref) t.unref();
        reconcileTimers.push(t);
    }
    try {
        require('./starttiming').log('catalog loaded: ' + roots.size + ' roots, ' + (Date.now() - stT0) + ' ms'); // temporary startup timing
    } catch (e) {}
}

function flush() {
    for (const root of roots.values()) writeRootSync(root);
}

function stop() {
    started = false;
    for (const t of reconcileTimers) clearTimeout(t);
    reconcileTimers = [];
    for (const root of roots.values()) {
        writeRootSync(root);
        closeRoot(root, false);
    }
    roots.clear();
    indexing.clear();
}

function _setMinFiles(n) {
    minFiles = Number(n) || 200;
}

function _setCatalogDir(d) {
    catalogDir = d || path.join(DATA, 'catalog');
}

function _setSaveDelay(ms) {
    saveDebounceMs = Number(ms) || 2000;
}

module.exports = {
    init,
    holdRemember: () => {
        if (!started) rememberHeld = true;
    },
    stop,
    flush,
    list,
    remember,
    reconcile,
    notifyRemove,
    notifyAdd,
    notifyChange: notifyAdd,
    notifyMove,
    skipName,
    _setMinFiles,
    _setCatalogDir,
    _setSaveDelay,
    _roots: () => roots
};
