// Favicon: /favicon.ico (image/x-icon) and /favicon.png (image/png), served from data\icons\inca.ico (and inca.png if there is one),
// cached in memory by file time and in the browser for a day. If the files are missing, the small built-in icon is used, so the tab never loses its icon.
// The PNG is data\icons\inca.png, else the largest PNG-compressed image inside inca.ico, else the built-in one.
const fs = require('fs');
const path = require('path');
const DATA = require('./paths').DATA;

const BUILTIN_ICO = Buffer.from(
    'AAABAAEAEBAAAAEAIABoBAAAFgAAACgAAAAQAAAAIAAAAAEAIAAAAAAAQAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJGI/zqShf87AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAI+D/0CLg/61joP+tY2B/0EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/0ONgv+6mZn/CpmZ/wqNgv+6lIX/QwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/0ONgv+6m5v+EgAAAAAAAAAAm5v+Eo2C/7qUhf9DAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/0ONgv+6m5v+EgAAAAAAAAAAAAAAAAAAAACbm/4SjYL/upSF/0MAAAAAAAAAAAAAAAAAAAAAAAAAAIuD/0KNgv+6m5v+EgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJub/hKNgv+6koP/QgAAAAAAAAAAAAAAAI6C/yuLgv+7m5v+EgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAm5v+EouC/7uOgv8rAAAAAAAAAACNg/2dlon/JwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACWif8njYP9nQAAAACVjP4djYH9lAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAI2B/ZSVjP4dmYz/KIyB/YoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACMgf2KmYz/KKmp/gmOg/+j////AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD///8BjoP/o6mp/gkAAAAAjIL/ZI2C/o0AAAAAAAAAAAAAAAAAAAAAj4//KY+P/ykAAAAAAAAAAAAAAAAAAAAAjYL+jYyC/2QAAAAAAAAAAAAAAACNgf6Ei4P9pZGF/1SKg/9GjYP/fIuC/q6Lgv6ujYP/fIqD/0aRhf9UjYT+pIuB/oQAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/y6NhP9wjIL+e5CB/1EAAAAAAAAAAJCB/1GMgv57jYT/cJCF/y4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
    'base64'
);
const BUILTIN_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACCElEQVR4nO2VsU+TQRjGf+99FYIaBhdDHAiLBAcHBwcnA/8ATDK5KA7GkDYVMSnQQCEBpbYmxMHq4iQT/gPi5OLA4CDRyYSYxsU0RGIw/e51OI+0FkhrG/sReaY3d8+9z72/4Q7+d8lBG7qQv+iKcBBArZ4CEI19AJB0fK3KP5sfAVApXwAQIzsuIVgHkFT8/X45prn7N68aAnY2Ow+gxvYBGNPhJrW7284RXAZQtZeqGonZcFX4DgDT2e185WG3bD8DmPTEVOW56BDQueWbAIoMAJiZZPKwg5rLDVQ1SiQ2D/PbuWzWBeomgMzcfQZRIGBXV7sA5NOXpwBMJa4DiIi2MkhVHe353AsAPX/uFkSAgJGtUq9slXqttUVrbVFEtNXTgyMqIrqX8zu37QRiStm9WMjJfxPpcnxu2wnsvQNhJvscwHR0PQCQydsfWxmkS0/6AezPH/cAgunkDYgAgZgvjMojAHZ3VgBsoXANwIyNfWsmwBYKZwAollYADEG8cr/tBGp+Q808HHSFuQ+gPd2j0DgJP7kUt1+6pBOLADI9vl7pix4BL13IDwEQhpNQP4mayYPOJQBJ3Xm9nz+6BLzqJdHo5F7RJ+D1JwnOnh6uMnz9/gqoe3Kvo0PASzO5qwBKecKtBK6R1WUASSffNNLv6BHw0sXHVwAIRQAkNf72b/q0ncCxfgEWC8RWUtsycAAAAABJRU5ErkJggg==',
    'base64'
);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngInsideIco(buf) {
    // ICO directory: count at 4, 16-byte entries from 6 (size, offset at +8 / +12)
    try {
        if (buf.length < 22 || buf.readUInt16LE(2) !== 1) return null;
        let best = null;
        for (let i = 0, n = buf.readUInt16LE(4); i < n; i++) {
            const e = 6 + i * 16,
                size = buf.readUInt32LE(e + 8),
                off = buf.readUInt32LE(e + 12);
            if (off + size <= buf.length && buf.subarray(off, off + 8).equals(PNG_SIG) && (!best || size > best.length))
                best = buf.subarray(off, off + size);
        }
        return best;
    } catch (e) {
        return null;
    }
}

const cache = {}; // name -> { mtime, body }
function load(name) {
    const file = path.join(DATA, 'icons', name === 'ico' ? 'inca.ico' : 'inca.png');
    const stat = f => {
        try {
            const s = fs.statSync(f);
            return s.mtimeMs + ':' + s.size;
        } catch (e) {
            return '';
        }
    };
    const st = stat(file);
    const key = st + '|' + (name === 'png' && !st ? stat(path.join(DATA, 'icons', 'inca.ico')) : ''); // no inca.png: the PNG comes from inca.ico, so its time counts too
    if (cache[name] && cache[name].key === key) return cache[name];
    let body = null;
    if (st) {
        try {
            body = fs.readFileSync(file);
        } catch (e) {}
    }
    if (!body && name === 'png') {
        // no inca.png: take the PNG image inside inca.ico, if it has one
        try {
            body = pngInsideIco(fs.readFileSync(path.join(DATA, 'icons', 'inca.ico')));
        } catch (e) {}
    }
    cache[name] = {
        key,
        body: body || (name === 'ico' ? BUILTIN_ICO : BUILTIN_PNG),
        type: name === 'ico' ? 'image/x-icon' : 'image/png'
    };
    return cache[name];
}

function route(req, res) {
    // true when the request was a favicon one and has been answered
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const p = String(req.url || '')
        .split('?')[0]
        .toLowerCase();
    if (p !== '/favicon.ico' && p !== '/favicon.png') return false;
    const f = load(p.endsWith('.ico') ? 'ico' : 'png');
    const etag = '"' + f.body.length + '-' + f.key.replace(/[^\w.:-]/g, '') + '"';
    if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'public, max-age=86400' });
        res.end();
        return true;
    }
    res.writeHead(200, {
        'Content-Type': f.type,
        'Content-Length': f.body.length,
        ETag: etag,
        'Cache-Control': 'public, max-age=86400'
    });
    res.end(req.method === 'HEAD' ? undefined : f.body);
    return true;
}

module.exports = { route, load };
