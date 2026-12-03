// Index, Transcode, Join, loudNorm, jpg, ParakeetSrt — same ffmpeg exe and args as ahk.ahk.
// File work uses toLocal() so the same backslash paths work on Linux tests.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { P, INCA, PROFILE, SERVER, toLocal, parseTabSettings, asWin, replaceAllCI } = require('./paths');
const A = require('./ahk');
const { recycle } = require('./recycle');
const ffmpeg = require('./ffmpeg');

function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }

const { setProgress } = require('./queue');

function ofMsg(i, n, text) {					// AHK used "A_Index - text"; we add "of N"
    return n ? (i + ' of ' + n + ' - ' + text) : (i + ' - ' + text);
}

function shortName(p) {
    return require('./ahk').splitPath(String(p || '').split('|')[0]).nameNoExt || String(p || '');
}


function ahkTrim(s) { return String(s).replace(/^[\s]+|[\s]+$/g, ''); }

function ahkRound(n, digits) {
    n = Number(n);
    if (!Number.isFinite(n)) n = 0;
    const f = 10 ** digits;
    return Math.round((n + Number.EPSILON * (n < 0 ? -1 : 1)) * f) / f;
}

function fileTime(p) {
    try { return fs.statSync(toLocal(p)); } catch (e) { return null; }
}

function setFileTimes(file, birth, mtime) {
    const dest = toLocal(file);
    try { fs.utimesSync(dest, mtime || birth, mtime || birth); } catch (e) {}
    if (process.platform !== 'win32' || !birth) return;
    const pad = n => String(n).padStart(2, '0');
    const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    try {
        const f = dest.replace(/'/g, "''");
        spawn('powershell.exe', ['-NoProfile', '-Command',
            `$i=Get-Item -LiteralPath '${f}'; $i.CreationTime=Get-Date '${fmt(birth)}'; $i.LastWriteTime=Get-Date '${fmt(mtime || birth)}'`],
            { windowsHide: true, stdio: 'ignore' });
    } catch (e) {}
}

function sizeK(p) {
    try { return Math.floor(fs.statSync(toLocal(p)).size / 1024); } catch (e) { return 0; }
}

function sizeBytes(p) {
    try { return fs.statSync(toLocal(p)).size; } catch (e) { return 0; }
}

function exists(p) {
    try { return fs.existsSync(toLocal(p)); } catch (e) { return false; }
}

function parseDuration(meta) {
    const text = String(meta || '');
    let m = text.match(/"duration"\s*:\s*"?([\d\.]+)"?/);
    if (!m) m = text.match(/"DURATION"\s*:\s*"?([^"]+)"?/);
    if (!m) return 0;
    const raw = m[1];
    const t = String(raw).match(/(\d+):(\d+):(\d+\.?\d*)/);
    if (t) return (Number(t[1]) * 3600) + (Number(t[2]) * 60) + Number(t[3]);
    return Number(raw) || 0;
}

async function probeMeta(src, stream) {
    const r = await ffmpeg.probe(['-v', 'quiet', '-print_format', 'json', '-show_streams', '-select_streams', stream, toLocal(src)]);
    return r;
}

function ssToArgs(start, end) {
    const a = [];
    if (start) { a.push('-ss', String(start)); }
    if (end) { a.push('-to', String(end)); }
    return a;
}

function ensureDir(file) { mkdirp(path.dirname(toLocal(file))); }

// Index() ahk.ahk L1809. Returns 1 on video success (AHK), otherwise undefined.
async function index(src, force, doThumb, job) {
    if (force === undefined) force = 0;
    if (doThumb === undefined) doThumb = 1;
    let source = src, seek;
    if (A.inStr(String(src), '|')) {
        const sp = String(src).split('|');
        source = sp[0];
        seek = sp[1];
    }
    const parts = A.splitPath(source);
    const filen = parts.nameNoExt;
    const med = A.decodeExt(parts.ext);
    if (med !== 'video' && med !== 'audio') return;
    if (med === 'video' && sizeK(source) < 100) return;

    const durFile = path.join(INCA, 'cache', 'durations', filen + '.txt');
    mkdirp(path.join(INCA, 'cache', 'durations'));
    let dur;
    if (!exists(durFile) || force) {
        const stream = med === 'video' ? 'v:0' : 'a:0';
        const r = await probeMeta(source, stream);
        if (r.code) return;
        dur = ahkRound(parseDuration(r.stdout), 2);
        A.fileDelete(durFile);
        A.fileAppend(durFile, String(dur));
    } else {
        dur = Number(String(A.fileRead(durFile)).trim()) || 0;
    }

    if (med === 'audio') return;

    let t = (dur > 61) ? 20 : 0;
    dur -= t;
    const rRate = 40 / dur;
    t += dur / 50;

    mkdirp(path.join(INCA, 'cache', 'posters'));
    const poster = A.inStr(String(src), '|')
        ? path.join(INCA, 'cache', 'posters', filen + ' ' + seek + '.jpg')
        : path.join(INCA, 'cache', 'posters', filen + '.jpg');
    if (!exists(poster) || force) {
        if (job && !(job.progress && job.progress.includes(' of ')))
            setProgress(job, 'indexing ' + filen);
        if (A.inStr(String(src), '|'))
            await ffmpeg.run(['-ss', String(seek), '-i', toLocal(source), '-y', '-vf', 'scale=1280:1280/dar', '-vframes', '1', toLocal(poster)]);
        else
            await ffmpeg.run(['-ss', String(t), '-i', toLocal(source), '-y', '-vf', 'scale=480:480/dar', '-vframes', '1', toLocal(poster)]);
    }

    if (doThumb) {
        mkdirp(path.join(INCA, 'cache', 'thumbs'));
        const thumbPath = path.join(INCA, 'cache', 'thumbs', filen + '.jpg');
        let thumb = !exists(thumbPath);
        if (thumb || force) {
            if (job && !(job.progress && job.progress.includes(' of ')))
                setProgress(job, 'indexing ' + filen);
            const out = toLocal(thumbPath);
            if (dur < 300) {
                await ffmpeg.run(['-ss', String(t), '-i', toLocal(source), '-an', '-filter_complex',
                    'setpts=PTS-STARTPTS,fps=' + rRate + ':round=up,scale=480:480/dar,tile=6x6',
                    '-frames:v', '1', '-update', '1', '-y', out]);
            } else {
                const args = [];
                let fc = '', cat = '';
                for (let n = 0; n < 36; n++) {
                    const ts = t + n * dur / 40;
                    args.push('-ss', String(ts), '-t', '0.05', '-i', toLocal(source));
                    fc += '[' + n + ':v]scale=480:480/dar,trim=end_frame=1,setpts=PTS-STARTPTS[v' + n + '];';
                    cat += '[v' + n + ']';
                }
                args.push('-an', '-filter_complex', fc + cat + 'concat=n=36:v=1:a=0,tile=6x6',
                    '-frames:v', '1', '-update', '1', '-y', out);
                await ffmpeg.run(args);
            }
        }
    }
    return 1;
}

// Build the myMp4 ffmpeg command exactly as Transcode() in 7394ba6 (and SlowTimer's webm AutoIndex).
// AHK runs:  %ComSpec% /c cache\apps\ffmpeg.exe <this line>
// ss/to are omitted when start/end are 0 (AHK `if start` is false for 0).
function parseTranscodeMeta(meta) {
    const text = String(meta || '');
    let Width = 0, Height = 0, FrameRate = 25, Bitrate = 0;
    let m = text.match(/"width":\s*(\d+)/);
    if (m) Width = Number(m[1]) + 0;
    m = text.match(/"height":\s*(\d+)/);
    if (m) Height = Number(m[1]) + 0;
    m = text.match(/"r_frame_rate":\s*"(\d+)\/(\d+)"/);
    if (m) FrameRate = (Number(m[1]) + 0) / (Number(m[2]) + 0);
    else {
        m = text.match(/"r_frame_rate":\s*"(\d+\.?\d*)"/);
        if (m) FrameRate = Number(m[1]) + 0;
        else FrameRate = 25;
    }
    m = text.match(/"bit_rate":\s*"(\d+)"/);		// AHK requires the quotes; unquoted JSON is not used
    if (m) Bitrate = Math.ceil(Number(m[1]) / 1000);
    else Bitrate = 0;
    return { Width, Height, FrameRate, Bitrate };
}
function transcodeSize(Width, Height, FrameRate, Bitrate) {
    if (!Width || !Height || !FrameRate) return null;
    const AspectRatio = Width / Height;
    let OutWidth, OutHeight;
    if (AspectRatio >= 1) {
        OutWidth = Width < 1280 ? Width : 1280;
        OutHeight = Math.round(OutWidth / AspectRatio / 2) * 2;
    } else {
        OutHeight = Height < 1280 ? Height : 1280;
        OutWidth = Math.round(OutHeight * AspectRatio / 2) * 2;
    }
    const Resolution = OutWidth + ':' + OutHeight;
    const GOPFrames = Math.round(FrameRate);
    let MaxBitrate = 6000, BufSize = 12000;
    const LongSide = OutWidth > OutHeight ? OutWidth : OutHeight;
    if (Bitrate > 0) {
        MaxBitrate = Math.round(Bitrate * 3 / 2);
        if (MaxBitrate > 6000) MaxBitrate = 6000;
        BufSize = MaxBitrate * 2;
    } else if (LongSide <= 720) {
        MaxBitrate = 2500;
        BufSize = 5000;
    } else {
        MaxBitrate = 6000;
        BufSize = 12000;
    }
    return { Resolution, GOPFrames, MaxBitrate, BufSize, OutWidth, OutHeight };
}
// Tokenise an AHK command line the way cmd.exe does: "quoted parts" lose their quotes and can contain spaces.
function ahkArgv(line) {
    const out = [];
    let cur = '', q = false;
    for (const ch of String(line)) {
        if (ch === '"') { q = !q; continue; }
        if (!q && (ch === ' ' || ch === '\t')) { if (cur) { out.push(cur); cur = ''; } continue; }
        cur += ch;
    }
    if (cur) out.push(cur);
    return out;
}
function transcodePlan(src, neu, start, end, meta) {
    const parsed = parseTranscodeMeta(meta);
    const size = transcodeSize(parsed.Width, parsed.Height, parsed.FrameRate, parsed.Bitrate);
    if (!size) return Object.assign({ ok: false }, parsed);
    const ss = start ? '-ss ' + start + ' ' : '';
    const to = end ? '-to ' + end + ' ' : '';
    const inFile = 'file:"' + toLocal(src) + '"';
    const outFile = 'file:"' + toLocal(neu) + '"';
    const nvencCmd = '-hwaccel cuda -hwaccel_output_format cuda -y -i ' + inFile + ' ' + ss + to
        + '-vf scale_cuda=' + size.Resolution
        + ' -c:v h264_nvenc -profile:v high -pix_fmt yuv420p -preset p4 -rc vbr -b:v ' + size.MaxBitrate + 'k'
        + ' -bufsize ' + size.BufSize + 'k -spatial_aq 1 -temporal_aq 1 -force_key_frames "expr:gte(t,n_forced*2)"'
        + ' -g ' + size.GOPFrames + ' -keyint_min ' + size.GOPFrames + ' -maxrate ' + size.MaxBitrate + 'k'
        + ' -c:a aac -b:a 128k -ar 48000 -ac 2 -map 0:v:0 -map 0:a? -map 0:s? -c:s copy -f mp4'
        + ' -movflags +faststart+separate_moof -metadata:s:v:0 handler_name=Inca ' + outFile;
    const fallbackOf = encoder => '-y -i ' + inFile + ' ' + ss + to + encoder
        + ' -vf scale=' + size.Resolution + ',setsar=1:1 -force_key_frames "expr:gte(t,n_forced*2)" -sc_threshold 0'
        + ' -g ' + size.GOPFrames + ' -keyint_min ' + size.GOPFrames
        + ' -maxrate ' + size.MaxBitrate + 'k -bufsize ' + size.BufSize + 'k'
        + ' -c:a aac -b:a 128k -ar 48000 -ac 2 -map 0:v:0 -map 0:a? -map 0:s? -c:s copy -f mp4'
        + ' -movflags +faststart+separate_moof -metadata:s:v:0 handler_name=Inca ' + outFile;
    const amfEnc = '-c:v h264_amf -rc cqp -qp_i 22 -qp_p 24 -pix_fmt yuv420p';
    const x264Enc = '-c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p';
    return Object.assign({ ok: true, nvencCmd, amfCmd: fallbackOf(amfEnc), x264Cmd: fallbackOf(x264Enc),
        nvenc: ahkArgv(nvencCmd), amf: ahkArgv(fallbackOf(amfEnc)), x264: ahkArgv(fallbackOf(x264Enc)) }, parsed, size);
}
function tlog(what, extra) {
    try {
        const d = new Date();
        fs.appendFileSync(path.join(INCA, 'cache', 'apps', 'node-trace.log'), d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0')
            + '\ttranscode\t' + what + '\t0ms\t' + JSON.stringify(String(extra || '').slice(0, 800)) + '\r\n');
    } catch (e) {}
}

// Transcode() L1911. NVIDIA first, then AMF, then libx264. Returns the final path or undefined.
async function transcode(id, src, start, end, job) {
    const ss = ssToArgs(start, end);
    let suffix = '';
    if (start) suffix = '@' + start;
    else if (end) suffix = '@' + end;

    const sp = A.splitPath(src);
    const type = sp.ext, filen = sp.nameNoExt;
    const st = fileTime(src);
    if (!st) return;
    const CreationTime = st.birthtime || st.ctime;
    const ModifiedTime = st.mtime;

    const exten = (id === 'myMp3') ? 'mp3' : 'mp4';
    let neu = P.downloads('temp_' + filen + ' ' + suffix + '.' + exten);
    neu = ahkTrim(neu);
    mkdirp(P.downloads());

    if (id === 'myMp3') {
        const r = await ffmpeg.run([...ss, '-i', toLocal(src), '-y', 'file:' + toLocal(neu)]);
        if (r.code) return;
    } else {
        if (A.decodeExt(type) !== 'video') return;
        const pr = await probeMeta(src, 'v:0');
        if (pr.code) { tlog('probe-failed', 'exit ' + pr.code + ' ' + String(pr.err || '').slice(0, 200)); return; }
        const meta = pr.stdout || '';
        try { const metaPath = path.join(INCA, 'cache', 'temp', 'meta.txt'); mkdirp(path.dirname(metaPath)); fs.writeFileSync(metaPath, meta); } catch (e) {}	// same file AHK writes
        if (!start && !end && A.inStr(meta, 'Inca')) return;	// already transcoded (!join is always true)

        const plan = transcodePlan(src, neu, start, end, meta);
        if (!plan.ok) { tlog('bad-meta', 'w=' + plan.Width + ' h=' + plan.Height + ' fps=' + plan.FrameRate); return; }
        tlog('plan', 'nvenc ' + plan.Resolution + ' gop=' + plan.GOPFrames + ' b=' + plan.MaxBitrate + 'k buf=' + plan.BufSize + 'k src_bps=' + (plan.Bitrate || 'none') + ' bin=' + ffmpeg.bin());

        let r = await ffmpeg.run(plan.nvenc);
        let ok = !r.code && exists(neu);
        if (!ok) {
            tlog('nvenc-failed', 'exit ' + r.code + ' ' + String(r.err || '').trim().split(/\r?\n/).slice(-4).join(' / '));
            for (const [name, args] of [['h264_amf', plan.amf], ['libx264', plan.x264]]) {
                r = await ffmpeg.run(args);
                if (!r.code && exists(neu)) { ok = true; tlog('fallback', name); break; }
                tlog(name + '-failed', 'exit ' + r.code + ' ' + String(r.err || '').trim().split(/\r?\n/).slice(-3).join(' / '));
            }
        } else tlog('nvenc-ok', toLocal(neu));
        if (!ok) return;

    }

    if (!suffix && exten !== 'mp3') {
        setFileTimes(neu, CreationTime, ModifiedTime);
        await recycle(toLocal(src));
    }
    let orig = P.downloads(filen + ' ' + suffix);
    orig = ahkTrim(orig) + '.' + exten;
    try {
        ensureDir(orig);
        fs.renameSync(toLocal(neu), toLocal(orig));
    } catch (e) {
        try { fs.copyFileSync(toLocal(neu), toLocal(orig)); fs.unlinkSync(toLocal(neu)); } catch (e2) { return; }
    }
    A.fileAppend(P.history, asWin(orig) + '|0.0\r\n');
    return orig;
}

// Join() L764. Needs at least two selected items. Cleans only the concat temps we created
// (AHK deletes every file in cache\temp, including the media list — we don't).
async function join(folder, select, job) {
    const ids = String(select || '').split(',');
    if (!ids[1]) return { toast: '' };
    setProgress(job, 'Joining Media');
    const copied = [];
    let str = '';
    let last = null;
    let i = 0;
    const total = ids.filter(Boolean).length;
    for (const id of ids) {
        i++;
        if (!id) continue;
        const m = A.getMedia(folder, id);
        if (!m) continue;
        setProgress(job, ofMsg(i, total, m.media));
        last = m;
        const fullPath = path.join(INCA, 'cache', 'temp', i + '.' + m.ext);
        mkdirp(path.dirname(fullPath));
        try { fs.copyFileSync(toLocal(m.src), fullPath); } catch (e) { continue; }
        copied.push(fullPath);
        let escaped = fullPath.replace(/'/g, "'\\'");
        escaped = escaped.split('\\').join('/');
        str += "file '" + escaped + "'\r\n";
    }
    if (!last) return { toast: 'failed' };
    const listFile = path.join(INCA, 'cache', 'temp', 'temp.txt');
    mkdirp(path.dirname(listFile));
    A.fileDelete(listFile);
    fs.writeFileSync(listFile, str, { encoding: 'utf8' });		// UTF-8-RAW: no BOM
    const outJoin = path.join(toLocal(last.mediaPath) || last.mediaPath, last.media + ' -join.' + last.ext);
    mkdirp(path.dirname(outJoin));
    const r = await ffmpeg.run(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-y', outJoin]);
    let toast = '';
    if (r.code) toast = 'failed';
    else {
        const inp = path.join(last.mediaPath, last.media + ' -join.' + last.ext);
        const neu = await transcode('myMp4', inp, 0, 0, job);
        if (neu) await index(neu, 1, 1, job);
    }
    for (const f of copied) A.fileDelete(f);
    A.fileDelete(listFile);
    return { toast };
}

// loudNorm() L423
async function loudNormSelected(folder, selected, job) {
    let any = false;
    const ids = String(selected || '').split(',').filter(Boolean);
    let i = 0;
    for (const id of ids) {
        i++;
        const m = A.getMedia(folder, id);
        if (!m || (m.type !== 'video' && m.type !== 'audio')) continue;
        setProgress(job, ofMsg(i, ids.length, 'normalising volume - ' + m.media));
        const ex = (m.type === 'video') ? 'mp4' : 'mp3';
        const tmp = path.join(INCA, 'cache', 'temp', 'temp.' + ex);
        mkdirp(path.dirname(tmp));
        A.fileDelete(tmp);
        let args;
        if (m.type === 'video') {
            args = ['-y', '-i', 'file:' + toLocal(m.src), '-af', 'loudnorm=I=-23:TP=-3:LRA=7:linear=true',
                '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
                '-map', '0:v:0', '-map', '0:a:0', '-c:s', 'copy', '-f', 'mp4', '-movflags', '+faststart',
                'file:' + tmp];
        } else {
            args = ['-y', '-i', 'file:' + toLocal(m.src), '-af', 'loudnorm=I=-23:TP=-3:LRA=7:linear=true',
                '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-map', '0', '-f', 'mp3',
                'file:' + tmp];
        }
        await ffmpeg.run(args);
        if (exists(tmp) && sizeBytes(tmp) > 1000) {
            const st = fileTime(m.src);
            await recycle(toLocal(m.src));
            const dest = path.join(toLocal(m.mediaPath) || m.mediaPath, m.media + '.' + ex);
            mkdirp(path.dirname(dest));
            try { fs.renameSync(tmp, dest); } catch (e) { try { fs.copyFileSync(tmp, dest); fs.unlinkSync(tmp); } catch (e2) {} }
            if (st) setFileTimes(dest, st.mtime, st.mtime);
            any = true;
        } else A.fileDelete(tmp);
    }
    return { toast: any ? 'normalised' : '' };
}

// ParakeetSrt() L2574: ffmpeg -> 16 kHz mono wav, then  inca_ai.py srt wav srt  inside cmd with output to parakeet.log.
// Windows: AHK runs   cmd /c ""ai-env.bat" "inca_ai.py" srt "wav" "srt" > "log" 2>&1"   (working dir = Inca folder).
// Node's own argument quoting turns the inner " into \" which cmd does not understand (the command silently fails and
// no srt appears), so the line is passed verbatim, exactly as AHK builds it.
function srtCommand(wav, srt, log, win) {
    const ai = path.join(INCA, 'cache', 'apps', 'ai');
    const bat = path.join(ai, 'ai-env.bat');
    const py = path.join(ai, 'inca_ai.py');
    if (win) {
        const comspec = process.env.ComSpec || 'cmd.exe';
        const inner = '"' + bat + '" "' + py + '" srt "' + wav + '" "' + srt + '" > "' + log + '" 2>&1';
        return { cmd: comspec, args: ['/s', '/c', '"' + inner + '"'], opts: { windowsVerbatimArguments: true, windowsHide: true, cwd: INCA }, script: bat, py };
    }
    return { cmd: 'python3', args: [py, 'srt', wav, srt], opts: { cwd: INCA }, script: py, py };
}

function srtFail(med, why, extra) {				// one line in cache\apps\node-trace.log, then the message the page shows
    try {
        const d = new Date();
        fs.appendFileSync(path.join(INCA, 'cache', 'apps', 'node-trace.log'), d.toLocaleString('sv') + '.' + String(d.getMilliseconds()).padStart(3, '0')
            + '\tsrt-error\t' + med + '\t0ms\t' + JSON.stringify(String(why + (extra ? ' | ' + extra : '')).slice(0, 600)) + '\r\n');
    } catch (e) {}
    return new Error('captions failed: ' + why);
}
const tail = (file, n) => { try { return fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).slice(-(n || 4)).join(' / '); } catch (e) { return ''; } };

async function parakeetSrt(source, med) {
    const wav = path.join(INCA, 'cache', 'temp', med + '.wav');
    const srt = path.join(INCA, 'cache', 'srt', med + '.srt');
    const log = path.join(INCA, 'cache', 'temp', 'parakeet.log');
    mkdirp(path.dirname(wav));
    mkdirp(path.dirname(srt));
    try {
        let r;
        try { r = await ffmpeg.run(['-y', '-i', toLocal(source), '-ac', '1', '-ar', '16000', '-vn', wav]); }
        catch (e) { throw srtFail(med, 'ffmpeg did not start', e && e.message); }
        let size = 0; try { size = fs.statSync(wav).size; } catch (e) {}
        if (!size) throw srtFail(med, 'no audio in ' + med, 'ffmpeg exit ' + (r && r.code) + ' ' + String((r && r.err) || '').trim().split(/\r?\n/).slice(-2).join(' / '));
        A.fileDelete(srt);
        const c = srtCommand(wav, srt, log, process.platform === 'win32');
        if (!fs.existsSync(c.py)) throw srtFail(med, 'AI tools not found (cache\\apps\\ai)', c.py);
        let res;
        try { res = await ffmpeg.runCapture(c.cmd, c.args, c.opts); }
        catch (e) { throw srtFail(med, 'could not start ' + c.cmd, e && e.message); }
        let outSize = 0; try { outSize = fs.statSync(srt).size; } catch (e) {}
        if (!outSize) throw srtFail(med, 'no captions were created (see cache\\temp\\parakeet.log)',
            'exit ' + (res && res.code) + ' ' + tail(log, 4) + ' ' + String((res && (res.err || res.stdout)) || '').trim().split(/\r?\n/).slice(-3).join(' / '));
    } finally {
        A.fileDelete(wav);
    }
}

function readFileList(folder) {
    const text = A.fileRead(P.list(folder));
    const fileList = [];
    for (const line of text.split(/\r?\n/)) {
        if (line === '') { fileList.push(''); continue; }
        const parts = line.split('/');
        fileList.push((parts[1] || '') + '|' + ahkRound(parts[3], 1));
    }
    return fileList;
}

function selectedIds(select) {
    return String(select || '').split(',').filter(s => s !== '');
}

// Ffmpeg: label L2471
async function ffmpegJob(msg, job) {
    const parts = String(msg.value || '').split('|');
    const tim = ahkRound(msg.address, 2);
    const cue = ahkRound(parts[0], 2);
    const el_id = parts[1] || '';
    const skinny = parts[2] || '';
    const playing = parts[3] || '';
    let auxSrc = parts[4] || '';
    const auxStart = parts[5] || '';
    auxSrc = replaceAllCI(auxSrc, SERVER, '');
    auxSrc = auxSrc.split('/').join('\\');

    const fileList = readFileList(msg.folder);
    let sta = 0, end = 0;
    if (cue) {
        if (tim > cue + 0.1) { sta = cue; end = tim; }
        else if (tim < cue - 0.1) { sta = tim; end = cue; }
        else if (tim >= cue) sta = cue;
        else { sta = 0; end = cue; }
    }

    let toast = '';
    const select = msg.selected || '';
    setProgress(job, 'processing ...');

    if (A.inStr(el_id, 'Join')) {
        const r = await join(msg.folder, select, job);
        if (r && r.toast) toast = r.toast;
    } else if (el_id === 'myIndex' && !select) {
        const tab = parseTabSettings(msg.folder) || {};
        const playlist = tab.playlist;
        const searchTerm = tab.searchTerm;
        if (playlist || searchTerm) {
            const entries = fileList.filter(e => e && e !== '|0');
            let i = 0;
            for (const entry of entries) {
                i++;
                setProgress(job, 'Indexing ' + i + ' of ' + entries.length + ' - ' + shortName(entry));
                await index(entry, 0, 1, job);
            }
        } else {
            const dir = toLocal(tab.path || '');
            let names = [];
            try { names = fs.readdirSync(dir); } catch (e) { return { toast: '' }; }
            const files = [];
            for (const name of names) {
                const full = path.join(dir, name);
                try { if (fs.statSync(full).isFile()) files.push(full); } catch (e) {}
            }
            let i = 0;
            for (const full of files) {
                i++;
                setProgress(job, 'Indexing ' + i + ' of ' + files.length + ' - ' + shortName(full));
                await index(asWin(full), 0, 1, job);
            }
        }
    } else {
        const ids = selectedIds(select);
        let i = 0;
        for (const id of ids) {
            i++;
            const entry = fileList[Number(id) - 1] || '';
            let source = entry.split('|')[0];
            const sp = A.splitPath(source);
            if (sp.ext === 'txt') {
                source = auxSrc;
                // tim override: AHK sets tim := auxStart but sta/end already computed from address
            }
            const playlist = (parseTabSettings(msg.folder) || {}).playlist;
            if (playlist && A.inStr(el_id, 'myIndex')) source = entry;
            const med = A.splitPath(source).nameNoExt;
            setProgress(job, ofMsg(i, ids.length, 'processing - ' + med));
            const output = P.downloads(med + ' @' + (sp.ext === 'txt' ? auxStart : tim) + '.jpg');
            if (A.inStr(el_id, 'mySrt')) {
                await parakeetSrt(source, med);
            } else if (A.inStr(el_id, 'myJpg')) {
                const typ = A.decodeExt(A.splitPath(source).ext);
                const vf = 'scale=iw*' + skinny + ':ih';
                mkdirp(P.downloads());
                if (typ === 'image' && exists(source))
                    await ffmpeg.run(['-i', toLocal(source), '-vf', vf, '-y', toLocal(output)]);
                else
                    await ffmpeg.run(['-ss', String(sp.ext === 'txt' ? auxStart : tim), '-i', toLocal(source), '-vf', vf, '-y', toLocal(output)]);
                A.fileAppend(P.history, asWin(output) + '|0.0\r\n');
            }
            if (A.inStr(el_id, 'myIndex')) await index(source, 1, 1, job);
            if (A.inStr(el_id, 'myMp3') || A.inStr(el_id, 'myMp4')) {
                const neu = await transcode(el_id, source, sta, end, job);
                if (neu) await index(neu, 1, 1, job);
            }
        }
    }
    if (!cue && A.inStr(el_id, 'myMp4')) toast = 'original sent to recycle bin';
    return { toast };
}

function aiReadyExists() {
    return fs.existsSync(path.join(INCA, 'cache', 'apps', 'ai', 'ready'));
}

module.exports = { index, transcode, join, loudNormSelected, ffmpegJob, parakeetSrt, srtCommand, parseDuration, aiReadyExists, ssToArgs, transcodePlan, parseTranscodeMeta, transcodeSize, ahkArgv };
