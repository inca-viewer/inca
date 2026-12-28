// Shared fs.watch registry so watch.js and catalog.js share one OS watcher per folder + mode.
const fs = require('fs');
const path = require('path');

const registry = new Map(); // key -> { key, dir, recursive, watcher, ok, listeners }

function watchKey(dir, recursive) {
    const n = path.resolve(dir);
    return (recursive ? 'R:' : 'P:') + (process.platform === 'win32' ? n.toLowerCase() : n);
}

function dropEntry(entry) {
    if (registry.get(entry.key) === entry) registry.delete(entry.key);
    try {
        if (entry.watcher) entry.watcher.close();
    } catch (e) {}
    entry.watcher = null;
    entry.ok = false;
}

// Subscribe to a directory's fs.watch events. Returns { ok, close() }.
function subscribe(dir, opts, onEvent, onError) {
    const recursive = !!(opts && opts.recursive);
    const norm = path.resolve(dir);
    const key = watchKey(norm, recursive);
    const listener = { onEvent, onError };
    let entry = registry.get(key);

    if (!entry || !entry.ok) {
        entry = { key, dir: norm, recursive, watcher: null, ok: false, listeners: new Set() };
        try {
            const w = fs.watch(norm, { persistent: false, recursive }, (ev, name) => {
                for (const l of Array.from(entry.listeners)) {
                    try {
                        if (l.onEvent) l.onEvent(ev, name);
                    } catch (e) {}
                }
            });
            w.on('error', err => {
                const list = Array.from(entry.listeners);
                dropEntry(entry);
                for (const l of list) {
                    try {
                        if (l.onError) l.onError(err);
                    } catch (e) {}
                }
            });
            entry.watcher = w;
            entry.ok = true;
            registry.set(key, entry);
        } catch (e) {
            return { ok: false, close() {} };
        }
    }

    entry.listeners.add(listener);
    let closed = false;
    return {
        ok: true,
        close() {
            if (closed) return;
            closed = true;
            entry.listeners.delete(listener);
            if (entry.listeners.size === 0) dropEntry(entry);
        }
    };
}

const _count = () => registry.size;
const _listeners = (dir, recursive) => {
    const e = registry.get(watchKey(dir, !!recursive));
    return e ? e.listeners.size : 0;
};

module.exports = { subscribe, _count, _listeners };
