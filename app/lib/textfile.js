// Text files in Inca's own format (UTF-8 with BOM, CRLF), which the Windows helper and other tools also read.
const fs = require('fs');
const { physical } = require('./paths'); // old cache\ names -> data\

const BOM = '\uFEFF';

// Read a text file without its UTF-8 BOM. A missing file reads as ''.
function readText(file) {
    file = physical(file);
    try {
        return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    } catch (e) {
        if (e.code === 'ENOENT') return '';
        throw e;
    }
}

// Append text the way Inca's Windows files are written: a lone \n becomes \r\n (an existing \r\n stays),
// and a UTF-8 BOM goes first when the file is new or empty.
// A missing parent folder (e.g. inca\fav on a fresh install) is created and the write retried once. Returns false only if that fails too.
function mkParent(file) {
    try {
        fs.mkdirSync(require('path').dirname(file), { recursive: true });
        return true;
    } catch (e) {
        return false;
    }
}
function appendText(file, text) {
    file = physical(file);
    text = String(text).replace(/(?<!\r)\n/g, '\r\n');
    let size = -1;
    try {
        size = fs.statSync(file).size;
    } catch (e) {}
    let made = false;
    for (let tries = 1; ; tries++) {
        // Windows: retry briefly if the helper has it open
        try {
            fs.appendFileSync(file, (size <= 0 ? BOM : '') + text, 'utf8');
            return true;
        } catch (e) {
            if (e.code === 'ENOENT' && !made) {
                made = true;
                if (mkParent(file)) {
                    size = -1;
                    continue;
                }
                return false;
            }
            if (e.code === 'ENOENT') return false;
            if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
}

// Whole-file replace with the same bytes appendText gives a new file (BOM, CRLF), but crash-safe:
// written to a temp name beside it, then renamed over the target, so the file is always the old or the new
// version, never half-written or missing. A missing parent folder is created; returns false only if that fails.
let tmpSeq = 0;
function writeTextAtomic(file, text) {
    file = physical(file);
    text = String(text).replace(/(?<!\r)\n/g, '\r\n');
    const tmp = file + '.tmp' + process.pid + '-' + tmpSeq++;
    try {
        fs.writeFileSync(tmp, BOM + text, 'utf8');
    } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        if (!mkParent(file)) return false; // missing parent folder: create it, write once more
        try {
            fs.writeFileSync(tmp, BOM + text, 'utf8');
        } catch (e2) {
            if (e2.code === 'ENOENT') return false;
            throw e2;
        }
    }
    for (let tries = 1; ; tries++) {
        // Windows: retry briefly if something has the target open
        try {
            fs.renameSync(tmp, file);
            return true;
        } catch (e) {
            if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) {
                try {
                    fs.unlinkSync(tmp);
                } catch (e2) {}
                throw e;
            }
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
}

function deleteFile(file) {
    file = physical(file);
    try {
        fs.unlinkSync(file);
    } catch (e) {
        if (e.code !== 'ENOENT') throw e;
    }
}

module.exports = { BOM, readText, appendText, writeTextAtomic, deleteFile };
