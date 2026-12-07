// Setup "Index all": walk every ini indexFolders folder, count the media, then index() each file (two at a time).
// index() skips what already exists, so a later run carries on where this one stopped. Runs on the server, so
// it goes on when the setup page is left or the browser is closed. State is in memory: status() feeds the page.
const fs = require('fs');
const path = require('path');
const { toLocal, asWin, DATA, splitWinPath } = require('./paths');
const { mediaType } = require('./mediainfo');
const R = require('./render');
const media = require('./media');
const { ignored, IGNORE } = require('./watch');

const S = { running: false, stop: false, ran: false, total: 0, done: 0, made: 0, current: '' };
const status = () => ({ ...S, stopping: S.running && S.stop });

async function list() {
    // every video and audio file under the index folders (cache, temp, recycle-bin and dot folders skipped)
    const out = [];
    for (const f of String(R.loadSettings().indexFolders || '').split('|')) {
        const root = toLocal(f).replace(/[\\/]+$/, '');
        const stack = f ? [root] : [];
        while (stack.length && !S.stop) {
            const d = stack.pop();
            let names = [];
            try {
                names = fs.readdirSync(d, { withFileTypes: true });
            } catch (e) {}
            for (const x of names) {
                const full = path.join(d, x.name);
                if (x.isDirectory()) {
                    if (
                        !x.name.startsWith('.') &&
                        !IGNORE.has(x.name.toLowerCase()) &&
                        !ignored(root, path.join(full, 'x'))
                    )
                        stack.push(full);
                } else if (/^(video|audio)$/.test(mediaType(splitWinPath(x.name).ext))) out.push(full);
            }
            await new Promise(r => setImmediate(r)); // never block the server
        }
    }
    return out;
}

async function one(full) {
    const src = asWin(full),
        sp = splitWinPath(src),
        audio = mediaType(sp.ext) === 'audio';
    const want = [['duration', path.join(DATA, 'durations', sp.nameNoExt + '.txt')]];
    if (!audio)
        want.push(
            ['poster', path.join(DATA, 'posters', sp.nameNoExt + '.jpg')],
            ['thumbsheet', path.join(DATA, 'thumbs', sp.nameNoExt + '.jpg')]
        );
    const todo = want.filter(w => !fs.existsSync(w[1]));
    if (todo.length) S.current = 'making ' + todo[0][0] + ' for ' + sp.nameNoExt;
    try {
        await media.index(src, 0, 1);
    } catch (e) {}
    if (todo.some(w => fs.existsSync(w[1]))) S.made++;
    S.done++;
}

async function start() {
    if (S.running) return;
    Object.assign(S, { running: true, stop: false, ran: true, total: 0, done: 0, made: 0, current: 'counting files' });
    try {
        const files = await list();
        let i = 0;
        S.total = files.length;
        const worker = async () => {
            while (!S.stop && i < files.length) await one(files[i++]);
        };
        await Promise.all([worker(), worker()]);
    } catch (e) {}
    Object.assign(S, { running: false, current: '' });
}

module.exports = { start, stop: () => (S.stop = true), status };
