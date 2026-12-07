// Async job queue for ffmpeg work. Concurrency 1: the jobs use shared temp names
// (cache\temp\temp.mp4, temp.txt) and a single GPU encoder, so two jobs at once
// would stomp each other. Tests can call _reset() and _setConcurrency().

const popup = require('./popup');

let nextId = 1;
let concurrency = 1;
let running = 0;
const jobs = new Map();
const waiting = [];

function enqueue(fn, meta) {
    const id = nextId++;
    const job = { id, state: 'queued', toast: '', error: '', progress: '', ...(meta || {}) };
    jobs.set(id, job);
    waiting.push({ id, fn });
    if (jobs.size > 200) {
        // drop the oldest finished ones
        for (const [k, j] of jobs) {
            if (j.state === 'done' || j.state === 'error') jobs.delete(k);
            if (jobs.size <= 80) break;
        }
    }
    kick();
    return job;
}

function kick() {
    while (running < concurrency && waiting.length) {
        const { id, fn } = waiting.shift();
        const job = jobs.get(id);
        if (!job) continue;
        job.state = 'running';
        running++;
        Promise.resolve()
            .then(() => fn(job))
            .then(r => {
                if (r && r.toast) job.toast = r.toast;
                if (r && r.error) job.error = r.error;
                job.state = r && r.error && !r.ok ? 'error' : 'done';
            })
            .catch(e => {
                job.state = 'error';
                job.error = (e && e.message) || String(e);
            })
            .finally(() => {
                running--;
                if (job.progress) popup.clearIf(job.progress);
                kick();
            });
    }
}

function status(id) {
    if (id === undefined || id === null || id === '') {
        return { running, queued: waiting.length };
    }
    return jobs.get(Number(id)) || { id: Number(id), state: 'unknown' };
}

function _reset() {
    nextId = 1;
    running = 0;
    jobs.clear();
    waiting.length = 0;
}

function _setConcurrency(n) {
    concurrency = n;
}

function _pending() {
    return waiting.length;
}

function setProgress(job, text) {
    if (job) job.progress = String(text || '');
    if (text) popup.set(String(text), { sticky: true });
    else popup.clear();
}

module.exports = { enqueue, status, setProgress, _reset, _setConcurrency, _pending };
