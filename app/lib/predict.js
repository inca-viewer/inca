// Caption predictor: suggests the next few words from Keith's own text, with no LLM.
// Reads every .txt in data\corpus, counts which word follows each run of 1 to 4 words, keeps the top few, and saves
// the table to data\predict.json. A start with the same corpus (names, sizes, mtimes) only loads that file.
// Sentence ends (. ! ?) are words in the table, so a prediction stops there and a new sentence has a context too.
// Runs in the background after boot (like indexall) and gives the event loop a turn often. suggest() is a lookup.
const fs = require('fs');
const path = require('path');
const { DATA, LOGS } = require('./paths');

const DIR = path.join(DATA, 'corpus');
const CACHE = path.join(DATA, 'predict.json');
const VERSION = 1; // bump when the file format changes: old caches are rebuilt
const ORDER = 4; // contexts of 1 to 4 words
const KEEP = 3; // next words kept per context
const WORDS = 5; // most words suggested at once
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[.!?…]+/gu; // a word, or a sentence end
const TAIL = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*$/u; // the word being typed

let M = null; // { w forms, c counts, l lower-case words (sorted), ids lower -> id, marks Set, t [1..4-word tables] }
const tick = () => new Promise(r => setImmediate(r));
const stop = t => (/^[.!?…]/.test(t) ? (t[0] === '…' ? '.' : t[0]) : t); // . ! ? stay as they are, … is a .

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

async function build(list) {
    const vocab = new Map(), // lower-case word -> first-seen id
        forms = new Map(), // word as written -> times seen
        toks = [];
    const add = raw => {
        forms.set(raw, (forms.get(raw) || 0) + 1);
        const low = raw.toLowerCase();
        let id = vocab.get(low);
        if (id === undefined) vocab.set(low, (id = vocab.size));
        toks.push(id);
    };
    let bytes = 0;
    for (const f of list) {
        const text = fs.readFileSync(path.join(DIR, f.n), 'utf8').replace(/^\uFEFF/, '');
        bytes += f.s;
        WORD.lastIndex = 0;
        let m;
        while ((m = WORD.exec(text))) {
            add(stop(m[0]));
            if (toks.length % 10000 === 0) await tick();
        }
        add('.'); // a file never runs into the next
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
            if (i % 10000 === 0) await tick();
        }
        const by = new Map();
        let k = 0;
        for (const [key, c] of seen) {
            if (n > 2 && c < 2) continue; // long contexts seen once are dropped
            const p = key.lastIndexOf('|'),
                ctx = key.slice(0, p);
            (by.get(ctx) || by.set(ctx, []).get(ctx)).push([+key.slice(p + 1), c]);
            if (++k % 10000 === 0) await tick();
        }
        const table = {};
        k = 0;
        for (const [ctx, list] of by) {
            list.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
            table[ctx] = list.slice(0, KEEP).flat();
            if (++k % 10000 === 0) await tick();
        }
        tables.push(table);
        await tick();
    }
    return { w: order.map(i => best[i][0]), c: order.map(i => count[i]), t: tables, words: t.length, bytes };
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

function use(w, c, t) {
    const l = w.map(x => x.toLowerCase());
    const ids = new Map(l.map((x, i) => [x, i]));
    M = { w, c, l, ids, t, marks: new Set(['.', '!', '?'].map(x => ids.get(x)).filter(x => x !== undefined)) };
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
    use(head.w, head.c, t);
    return t.reduce((a, x) => a + Object.keys(x).length, 0);
}

let started = false;
async function init() {
    if (started) return;
    started = true;
    const t0 = Date.now();
    try {
        const list = files();
        if (!list.length) return log('idle', Date.now() - t0, 'no .txt files in ' + DIR);
        const n = await load(list).catch(() => null);
        if (n !== null) return log('load', Date.now() - t0, n + ' contexts');
        const data = await build(list);
        use(data.w, data.c, data.t);
        await save(list, data);
        log('build', Date.now() - t0, (data.bytes / 1048576).toFixed(1) + 'MB, ' + data.words + ' words');
    } catch (e) {
        log('error', Date.now() - t0, e && e.message);
    }
}

function schedule() {
    // one delayed start per process, a few seconds after listen
    const ms = Number(process.env.INCA_PREDICT_DELAY_MS);
    const t = setTimeout(init, Number.isFinite(ms) && ms >= 0 ? ms : 3000);
    t.unref && t.unref();
}

function prefix(p) {
    // the most common word that starts with p (words are sorted, so they sit in one run)
    const l = M.l;
    let lo = 0,
        hi = l.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (l[mid] < p) lo = mid + 1;
        else hi = mid;
    }
    let id = -1;
    for (let i = lo; i < l.length && l[i].startsWith(p); i++) if (id < 0 || M.c[i] > M.c[id]) id = i;
    return id;
}

function follow(ctx, pick) {
    // back off from the last 4 words to the last 1: the first context that has an answer
    for (let k = Math.min(ORDER, ctx.length); k > 0; k--) {
        const list = M.t[k - 1][ctx.slice(-k).join(' ')];
        const id = list && pick(list);
        if (id >= 0) return id;
    }
    return -1;
}

function suggest(text) {
    // text before the cursor -> the words to show after it (starts with a space when a new word begins)
    if (!M) return '';
    text = String(text || '').slice(-300);
    const tail = (TAIL.exec(text) || [''])[0],
        before = text.slice(0, text.length - tail.length),
        ctx = [];
    for (const m of before.matchAll(WORD)) {
        const id = M.ids.get(stop(m[0]).toLowerCase());
        if (id === undefined)
            ctx.length = 0; // an unknown word: what came before no longer counts
        else ctx.push(id);
    }
    if (!ctx.length) {
        if (/\S/.test(before)) return '';
        ctx.push(M.ids.get('.')); // the start of a text is the start of a sentence
    }
    let out = '',
        space = text && !/\s$/.test(text) ? ' ' : '',
        n = 0;
    if (tail) {
        const low = tail.toLowerCase();
        const id = follow(ctx, list => {
            let b = -1;
            for (let i = 0; i < list.length; i += 2)
                if (M.l[list[i]].startsWith(low) && (b < 0 || list[i + 1] > list[b + 1])) b = i;
            return b < 0 ? -1 : list[b];
        });
        const hit = id >= 0 ? id : prefix(low);
        if (hit < 0) return '';
        out = M.w[hit].slice(tail.length);
        ctx.push(hit);
        space = ' ';
        n = 1;
    }
    for (; n < WORDS; n++) {
        const id = follow(ctx, list => list[0]);
        if (id < 0) break;
        if (M.marks.has(id)) return out + M.w[id];
        out += space + M.w[id];
        ctx.push(id);
        space = ' ';
    }
    return out;
}

module.exports = { schedule, init, suggest, ready: () => !!M };
