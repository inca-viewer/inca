// Batch 14, run once: turn Inca's old playlists (one line per entry: path|start) into standard m3u.
// Converts every *.m3u under fav\ and music\ (subfolders too) in place. No backups.
// A file that already starts with #EXTM3U is left alone, so running it twice is harmless.
// Delete this file and convert-playlists.cmd afterwards.
const fs = require('fs');
const path = require('path');
const PL = require('./app/lib/playlist');

const root = process.argv[2] || __dirname;
let files = 0, entries = 0, skipped = 0;
const walk = dir => {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return; }
    for (const n of names) {
        const full = path.join(dir, n);
        let st; try { st = fs.statSync(full); } catch (e) { continue; }
        if (st.isDirectory()) { walk(full); continue; }
        if (!/\.m3u$/i.test(n)) continue;
        const text = PL.decode(fs.readFileSync(full)).replace(/^\uFEFF/, '');
        if (/^\s*#EXTM3U/i.test(text)) { skipped++; continue; }
        const list = [];
        for (const raw of text.split(/\r\n|\n|\r/)) {
            const line = raw.trim();
            if (!line || line[0] === '#') continue;
            const i = line.indexOf('|');
            list.push(i < 0 ? { path: line, start: '' } : { path: line.slice(0, i).trim(), start: line.slice(i + 1).trim() });
        }
        PL.write(full, list);
        files++; entries += list.length;
        console.log(list.length + '\t' + path.relative(root, full));
    }
};
for (const d of ['fav', 'music']) walk(path.join(root, d));
console.log('\nConverted ' + files + ' playlists, ' + entries + ' entries.' + (skipped ? ' ' + skipped + ' already standard m3u, left alone.' : ''));
