// cache\apps\node-cmds.txt lines, for modules that are not request handlers (host, watcher, render).
// Same rules as server.js: one name per line, ; or # = comment, re-read when the file changes.
const fs = require('fs');
const path = require('path');
const { INCA, DATA } = require('./paths');

const FILE = path.join(DATA, 'node-cmds.txt');
let cache = { mtimeMs: undefined, set: new Set() };
function load() {
    try {
        const st = fs.statSync(FILE);
        if (cache.mtimeMs === st.mtimeMs) return cache.set;
        const set = new Set(
            fs
                .readFileSync(FILE, 'utf8')
                .replace(/^\uFEFF/, '')
                .split(/\r?\n/)
                .map(l => l.trim())
                .filter(l => l && !l.startsWith(';') && !l.startsWith('#'))
        );
        cache = { mtimeMs: st.mtimeMs, set };
    } catch (e) {
        cache = { mtimeMs: undefined, set: new Set() };
    }
    return cache.set;
}
const has = name => load().has(name);

module.exports = { has, load };
