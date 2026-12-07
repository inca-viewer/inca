// What a page entry points at: the media type of an extension, and the entry behind a page index.
const fs = require('fs');
const { P, splitWinPath } = require('./paths');
const { includesCI, lowerAscii } = require('./text');

// Media type from a file extension. This is a substring test on purpose (e.g. "p4" counts as video and an
// empty extension counts as an image), because the lists and pages have always been built that way.
function mediaType(ext) {
    ext = lowerAscii(ext);
    if (includesCI('jpg png jpeg webp gif heic svg', ext)) return 'image';
    if (includesCI('mp4 wmv avi mov webm mpg mpeg flv divx mkv asf m4v mvb rmvb vob rm ts', ext)) return 'video';
    if (includesCI('mp3 m4a wma mid wav', ext)) return 'audio';
    if (includesCI('pdf txt rtf doc epub mobi htm html js css ini ahk vtt srt bat json', ext)) return 'document';
    if (ext === 'm3u') return 'm3u';
}

// Entry `id` (1-based) of the folder's list file data\temp\<folder>.txt, whose lines are "sortKey/src/type/start/fold".
// Returns null for a bad id, a missing line or an empty src, and undefined when there is no usable folder
// or list file (the caller then leaves the command to the helper).
function getMedia(folder, id) {
    if (!/^\d+$/.test(String(id)) || Number(id) === 0) return null;
    if (!folder || /[\\/]|^\.\.?$/.test(folder)) return undefined; // folder is a name, never a path
    let text;
    try {
        text = fs.readFileSync(P.list(folder), 'utf8');
    } catch (e) {
        if (e.code === 'ENOENT') return undefined;
        throw e;
    }
    const line = text.replace(/^\uFEFF/, '').split('\n')[Number(id) - 1];
    if (line === undefined) return null;
    const parts = line.replace(/\r$/, '').split('/');
    const src = parts[1] || '';
    if (!src) return null;
    const sp = splitWinPath(src);
    const ext = sp.ext.toLowerCase();
    return {
        src,
        start: parts[3],
        fold: parts[4],
        mediaPath: sp.dir,
        media: sp.nameNoExt,
        ext,
        type: mediaType(ext),
        exists: fs.existsSync(src)
    };
}

module.exports = { mediaType, getMedia };
