// Caption predictor: suggests the next few words from Keith's own text, with no LLM.
// Reads every .txt in data\corpus, counts which word follows each run of 1 to 4 words, keeps the top few, and saves
// the table to data\predict.json. A start with the same corpus (names, sizes, mtimes) only loads that file.
// Sentence ends (. ! ?) are words in the table, so a prediction stops there and a new sentence has a context too.
// A line break counts as a sentence end, as the corpus is mostly short caption lines.
// Caption files opened or saved in the editor are copied (words only) to data\corpus\captions\<name>.txt. That folder
// is its own small table, rebuilt in memory when a copy changes, and it is asked before the main one at every length.
// Runs in the background after boot (like indexall) and gives the event loop a turn often. suggest() is a lookup.
const fs = require('fs');
const path = require('path');
const { DATA, LOGS } = require('./paths');
const { readText, writeTextAtomic } = require('./textfile');

const DIR = path.join(DATA, 'corpus');
const CAPS = path.join(DIR, 'captions'); // the caption copies: not part of the main table or its cache signature
const CACHE = path.join(DATA, 'predict.json');
const VERSION = 2; // bump when the file format changes: old caches are rebuilt
const ORDER = 4; // contexts of 1 to 4 words
const KEEP = 3; // next words kept per context
const WORDS = 5; // most words suggested at once
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[.!?…]+|\n/gu; // a word, a sentence end, or a line break
const TAIL = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*$/u; // the word being typed

let M = null, // { w forms, c counts, l lower-case words (sorted), ids lower -> id, t [1..4-word tables] }
    C = null; // the same for data\corpus\captions
const tick = () => new Promise(r => setImmediate(r));
const stop = t => (t === '\n' ? '.' : /^[.!?…]/.test(t) ? (t[0] === '…' ? '.' : t[0]) : t); // . ! ? stay as they are, … and a line break are a .
const end = t => /^[.!?]$/.test(t);

function tokens(text) {
    // words and sentence ends; a line break after a sentence end, or at the start, adds nothing
    const out = [];
    for (const [t] of String(text).matchAll(WORD)) {
        const w = stop(t);
        if (t === '\n' && (!out.length || end(out[out.length - 1]))) continue;
        out.push(w);
    }
    return out;
}

function log(what, ms, detail) {
    try {
        const d = new Date();
        const stamp = d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0');
        fs.appendFileSync(
            path.join(LOGS, 'node-trace.log'),
            stamp + '\tpredict\t' + what + '\t' + ms + 'ms\t' + JSON.stringify(String(detail || '')) + '\r\n'
        );
    } catch (e) {}
}

function files() {
    // the corpus .txt files: name, size, mtime (the signature the cache is checked against)
    fs.mkdirSync(DIR, { recursive: true });
    return fs
        .readdirSync(DIR)
        .filter(n => /\.txt$/i.test(n))
        .sort()
        .map(n => {
            const s = fs.statSync(path.join(DIR, n));
            return { n, s: s.size, m: Math.round(s.mtimeMs) };
        });
}

function* build(texts, min, open) {
    // texts -> the tables; a generator: run() gives the loop a turn now and then, now() does it at once
    const vocab = new Map(), // lower-case word -> first-seen id
        forms = new Map(), // word as written -> times seen
        toks = [];
    let last = '.';
    const add = raw => {
        last = raw;
        forms.set(raw, (forms.get(raw) || 0) + 1);
        const low = raw.toLowerCase();
        let id = vocab.get(low);
        if (id === undefined) vocab.set(low, (id = vocab.size));
        toks.push(id);
    };
    for (const text of texts) {
        for (const w of tokens(text)) {
            add(w);
            if (toks.length % 10000 === 0) yield;
        }
        if ((!open || text !== texts[texts.length - 1]) && !end(last)) add('.'); // a file never runs into the next (but the one being typed)
    }
    // each word keeps its most common spelling; ids are re-numbered in alphabetical order so prefixes are a range
    const low = [...vocab.keys()],
        best = low.map(() => ['', 0]),
        count = low.map(() => 0);
    for (const [raw, n] of forms) {
        const id = vocab.get(raw.toLowerCase());
        count[id] += n;
        if (n > best[id][1]) best[id] = [raw, n];
    }
    const order = low.map((_, i) => i).sort((a, b) => (low[a] < low[b] ? -1 : 1)),
        rank = new Int32Array(low.length);
    order.forEach((id, i) => (rank[id] = i));
    const t = Int32Array.from(toks, id => rank[id]);
    const tables = [];
    for (let n = 1; n <= ORDER; n++) {
        const seen = new Map();
        for (let i = n; i < t.length; i++) {
            let key = t[i - n];
            for (let j = i - n + 1; j < i; j++) key += ' ' + t[j];
            key += '|' + t[i];
            seen.set(key, (seen.get(key) || 0) + 1);
            if (i % 10000 === 0) yield;
        }
        const by = new Map();
        let k = 0;
        for (const [key, c] of seen) {
            if (n > 2 && c < min) continue; // long contexts seen once are dropped (in the big corpus)
            const p = key.lastIndexOf('|'),
                ctx = key.slice(0, p);
            (by.get(ctx) || by.set(ctx, []).get(ctx)).push([+key.slice(p + 1), c]);
            if (++k % 10000 === 0) yield;
        }
        const table = {};
        k = 0;
        for (const [ctx, list] of by) {
            list.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
            table[ctx] = list.slice(0, KEEP).flat();
            if (++k % 10000 === 0) yield;
        }
        tables.push(table);
        yield;
    }
    return { w: order.map(i => best[i][0]), c: order.map(i => count[i]), t: tables, words: t.length };
}
const now = g => {
    let r;
    while (!(r = g.next()).done);
    return r.value;
};
async function run(g) {
    let r;
    while (!(r = g.next()).done) await tick();
    return r.value;
}

async function save(sig, data) {
    // line 1 = header, then one line per context length (so loading can give the loop a turn between them)
    const head = JSON.stringify({ v: VERSION, sig, w: data.w, c: data.c });
    const out = [head];
    for (const table of data.t) {
        out.push(JSON.stringify(table));
        await tick();
    }
    fs.writeFileSync(CACHE + '.tmp', out.join('\n'));
    fs.renameSync(CACHE + '.tmp', CACHE);
}

function model(w, c, t) {
    const l = w.map(x => x.toLowerCase());
    return { w, c, l, ids: new Map(l.map((x, i) => [x, i])), t };
}

async function load(sig) {
    // the saved table, or null when it is missing, from another version or made from other corpus files
    let lines;
    try {
        lines = fs.readFileSync(CACHE, 'utf8').split('\n');
    } catch (e) {
        return null;
    }
    const head = JSON.parse(lines[0]);
    if (head.v !== VERSION || JSON.stringify(head.sig) !== JSON.stringify(sig) || lines.length !== ORDER + 1)
        return null;
    const t = [];
    for (let n = 1; n <= ORDER; n++) {
        t.push(JSON.parse(lines[n]));
        await tick();
    }
    M = model(head.w, head.c, t);
    return t.reduce((a, x) => a + Object.keys(x).length, 0);
}

let started = false;
async function main() {
    const t0 = Date.now(),
        list = files();
    if (!list.length) return log('idle', Date.now() - t0, 'no .txt files in ' + DIR);
    const n = await load(list).catch(() => null);
    if (n !== null) return log('load', Date.now() - t0, n + ' contexts');
    const texts = list.map(f => fs.readFileSync(path.join(DIR, f.n), 'utf8').replace(/^\uFEFF/, ''));
    const data = await run(build(texts, 2));
    M = model(data.w, data.c, data.t);
    await save(list, data);
    log(
        'build',
        Date.now() - t0,
        (list.reduce((a, f) => a + f.s, 0) / 1048576).toFixed(1) + 'MB, ' + data.words + ' words'
    );
}

let capsBusy = false,
    capsDirty = false;
async function captions() {
    // (re)build the small captions table from every copy; a change during a build triggers one more round
    if (capsBusy) return (capsDirty = true);
    capsBusy = true;
    try {
        do {
            capsDirty = false;
            const t0 = Date.now();
            let names = [];
            try {
                names = fs.readdirSync(CAPS).filter(n => /\.txt$/i.test(n));
            } catch (e) {}
            if (!names.length) C = null;
            else {
                const data = await run(
                    build(
                        names.map(n => readText(path.join(CAPS, n))),
                        1
                    )
                );
                C = model(data.w, data.c, data.t);
            }
            log('captions', Date.now() - t0, names.length + ' files');
        } while (capsDirty);
    } catch (e) {
        log('error', 0, e && e.message);
    }
    capsBusy = false;
}

async function init() {
    if (started) return;
    started = true;
    try {
        await main();
    } catch (e) {
        log('error', 0, e && e.message);
    }
    await captions();
}

function schedule() {
    // one delayed start per process, a few seconds after listen
    const ms = Number(process.env.INCA_PREDICT_DELAY_MS);
    const t = setTimeout(init, Number.isFinite(ms) && ms >= 0 ? ms : 3000);
    t.unref && t.unref();
}

function prefix(m, p) {
    // the most common word of model m that starts with p (words are sorted, so they sit in one run)
    const l = m.l;
    let lo = 0,
        hi = l.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (l[mid] < p) lo = mid + 1;
        else hi = mid;
    }
    let id = -1;
    for (let i = lo; i < l.length && l[i].startsWith(p); i++) if (id < 0 || m.c[i] > m.c[id]) id = i;
    return id < 0 ? '' : m.w[id];
}

function follow(ms, words, pick) {
    // back off from the last 4 words to the last 1; at each length the models are asked in order (the caption being
    // edited, the caption copies, the main corpus) and the first with an answer wins
    for (let k = Math.min(ORDER, words.length); k > 0; k--)
        for (const m of ms) {
            const ids = words.slice(-k).map(w => m.ids.get(w));
            const list = !ids.includes(undefined) && m.t[k - 1][ids.join(' ')];
            const id = list ? pick(list, m) : -1;
            if (id >= 0) return m.w[id];
        }
    return '';
}

function suggest(text, live) {
    // text before the cursor -> the words to show after it (starts with a space when a new word begins)
    // live: the other text of the caption being edited, which counts first
    const ms = [C, M].filter(Boolean);
    text = String(text || '').slice(-300);
    live = String(live || '').slice(-8000);
    const tail = (TAIL.exec(text) || [''])[0],
        before = text.slice(0, text.length - tail.length);
    if (live || before) {
        const d = now(build([live, before], 1, true)); // the caret is not the end of a sentence
        ms.unshift(model(d.w, d.c, d.t));
    }
    if (!ms.length) return '';
    const words = tokens(before).map(w => w.toLowerCase());
    if (!words.length) {
        if (/\S/.test(before)) return '';
        words.push('.'); // the start of a text is the start of a sentence
    }
    let out = '',
        space = text && !/\s$/.test(text) ? ' ' : '',
        n = 0;
    if (tail) {
        const low = tail.toLowerCase();
        let hit = follow(ms, words, (list, m) => {
            let b = -1;
            for (let i = 0; i < list.length; i += 2)
                if (m.l[list[i]].startsWith(low) && (b < 0 || list[i + 1] > list[b + 1])) b = i;
            return b < 0 ? -1 : list[b];
        });
        for (let i = 0; !hit && i < ms.length; i++) hit = prefix(ms[i], low);
        if (!hit) return '';
        out = hit.slice(tail.length);
        words.push(hit.toLowerCase());
        space = ' ';
        n = 1;
    }
    for (; n < WORDS; n++) {
        const w = follow(ms, words, list => list[0]);
        if (!w) break;
        if (/^[.!?]$/.test(w)) return out + w;
        out += space + w;
        words.push(w.toLowerCase());
        space = ' ';
    }
    return out;
}

function captionText(raw) {
    // the words of a caption file (Inca json, srt, vtt or plain text): no timing, cue numbers or markup
    raw = String(raw || '')
        .replace(/^\uFEFF/, '')
        .trim();
    let texts = null;
    if (/^[{[]/.test(raw))
        try {
            const j = JSON.parse(raw);
            texts = (Array.isArray(j) ? j : j.blocks || []).map(b => b && b.text);
        } catch (e) {}
    if (!texts) {
        const time = l => /^\d{1,2}:[\d.,:]+\s*--?>/.test(l || '');
        texts = raw.split(/\r?\n\r?\n+/).map(para => {
            let lines = para
                .split(/\r?\n/)
                .map(l => l.trim())
                .filter(Boolean);
            if (/^\d+$/.test(lines[0]) && time(lines[1])) lines = lines.slice(2);
            else if (time(lines[0]) || /^WEBVTT/.test(lines[0])) lines = lines.slice(1);
            return lines.join('\n');
        });
    }
    return texts
        .map(t =>
            String(t ?? '')
                .replace(/<[^>]*>/g, '')
                .replace(/[\u200B\u00A0]/g, ' ')
                .replace(/[ \t]+/g, ' ')
                .trim()
        )
        .filter(Boolean)
        .join('\n\n');
}

function addCaption(name, raw) {
    // copy a caption's words to data\corpus\captions\<name>.txt (when they changed) and refresh the captions table
    const base = String(name || '')
        .replace(/^.*[\\/]/, '')
        .replace(/\.[^.]*$/, '')
        .replace(/[\\/:*?"<>|]/g, '_')
        .trim();
    const text = captionText(raw);
    if (!base || !text) return false;
    const file = path.join(CAPS, base + '.txt');
    if (readText(file).replace(/\r\n/g, '\n').trim() === text) return false;
    if (!writeTextAtomic(file, text + '\n')) return false;
    if (started) captions();
    return true;
}

module.exports = { schedule, init, suggest, addCaption, captionText, ready: () => !!(M || C) };
