// GIF -> mp4: watch.js converts new gifs; a .gif becomes an .mp4 beside it (same base name), then the gif goes to the Recycle Bin.
// mp4 has no transparency (transparent pixels keep the colour the gif stored for them, often white) and odd sizes
// are rounded down to even. Frame timing is kept. Auto-convert also converts static (one frame) gifs.
// If <name>.mp4 already exists, <name> (gif).mp4, <name> (gif 2).mp4 ... is used instead; nothing is overwritten.
// The output goes to a hidden .part file that is renamed only when ffmpeg succeeded, so a failure leaves the gif.
// Favourites / music playlists that list the gif are pointed at the new mp4, then the mp4 is indexed (duration, poster, thumbsheet).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { asWin, INCA } = require('./paths');
const ffmpeg = require('./ffmpeg');
const { recycle } = require('./recycle');
const PL = require('./playlist');

const busy = new Set(); // gifs being converted
const exists = p => {
    try {
        return fs.statSync(p);
    } catch (e) {
        return null;
    }
};
const drop = p => {
    try {
        fs.unlinkSync(p);
    } catch (e) {}
};
const isGif = p => /\.gif$/i.test(p);
// <name>.mp4, else <name> (gif).mp4, <name> (gif 2).mp4 ...
function freeName(gif) {
    const base = gif.replace(/\.gif$/i, '');
    let out = base + '.mp4';
    for (let n = 1; exists(out); n++) out = base + ' (gif' + (n > 1 ? ' ' + n : '') + ').mp4';
    return out;
}

function encode(gif, tmp) {
    return new Promise(resolve => {
        let child;
        try {
            child = spawn(
                ffmpeg.bin(),
                [
                    '-nostdin',
                    '-v',
                    'error',
                    '-i',
                    gif,
                    '-movflags',
                    '+faststart+separate_moof',
                    '-pix_fmt',
                    'yuv420p',
                    '-vf',
                    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                    '-c:v',
                    'libx264',
                    '-crf',
                    '18',
                    // time decides the keyframes: a large GOP keeps frame-count keyframes from landing in between
                    '-force_key_frames',
                    'expr:gte(t,n_forced*1)',
                    '-sc_threshold',
                    '0',
                    '-g',
                    '1000000',
                    '-keyint_min',
                    '1',
                    '-metadata:s:v:0',
                    'handler_name=Inca',
                    '-an',
                    '-f',
                    'mp4',
                    '-y',
                    tmp
                ],
                { windowsHide: true, stdio: 'ignore' }
            );
        } catch (e) {
            return resolve(-1);
        }
        child.on('error', () => {
            resolve(-1);
        });
        child.on('close', code => {
            resolve(code);
        });
    });
}

// fav\ and music\ playlists: entries of the gif now point at the mp4
function relist(gifWin, mp4Win) {
    const low = s => String(s).toLowerCase();
    for (const dir of [path.join(INCA, 'fav'), path.join(INCA, 'music')]) {
        const stack = [dir];
        while (stack.length) {
            const d = stack.pop();
            let names = [];
            try {
                names = fs.readdirSync(d, { withFileTypes: true });
            } catch (e) {
                continue;
            }
            for (const x of names) {
                const f = path.join(d, x.name);
                if (x.isDirectory()) stack.push(f);
                else if (/\.m3u$/i.test(x.name)) {
                    try {
                        const list = PL.read(f);
                        let changed = false;
                        for (const e of list)
                            if (low(asWin(e.path)) === low(gifWin)) {
                                e.path = mp4Win;
                                changed = true;
                            }
                        if (changed) PL.write(f, list);
                    } catch (e) {}
                }
            }
        }
    }
}

// one gif -> 'done' | 'failed' | 'skipped'
async function convert(gif) {
    gif = path.resolve(gif);
    if (!isGif(gif) || busy.has(gif)) return 'skipped';
    const st = exists(gif);
    if (!st || !st.isFile() || !st.size) return 'skipped';
    busy.add(gif);
    const tmp = path.join(path.dirname(gif), '.' + path.basename(gif) + '.gif2mp4.part');
    try {
        const code = await encode(gif, tmp);
        const made = exists(tmp);
        if (code !== 0 || !made || !made.size) {
            drop(tmp);
            return 'failed';
        }
        const out = freeName(gif);
        try {
            fs.renameSync(tmp, out);
        } catch (e) {
            drop(tmp);
            return 'failed';
        }
        const gifWin = asWin(gif),
            mp4Win = asWin(out);
        relist(gifWin, mp4Win);
        try {
            await recycle(gif);
        } catch (e) {}
        try {
            await require('./media').index(mp4Win, 1, 1, undefined, 1); // force: small mp4s (under 100 KB) are indexed too
        } catch (e) {}
        return 'done';
    } finally {
        busy.delete(gif);
    }
}

module.exports = { convert };
