// Index, Transcode, Join, loudNorm, jpg, ParakeetSrt: the ffmpeg work, with the same exe and args as before.
// File work uses toLocal() so the same backslash paths work on Linux tests.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
    P,
    INCA,
    PROFILE,
    SERVER,
    toLocal,
    asWin,
    replaceAllCI,
    DATA,
    TOOLS,
    splitWinPath
} = require('./paths');
const { includesCI } = require('./text');
const { appendText, deleteFile, readText } = require('./textfile');
const { getMedia, mediaType } = require('./mediainfo');
const PL = require('./playlist');
const { recycle, recycleMany } = require('./recycle');
const ffmpeg = require('./ffmpeg');
const durations = require('./durations');

function mkdirp(d) {
    fs.mkdirSync(d, { recursive: true });
}

const { setProgress } = require('./queue');

function ofMsg(i, n, text) {
    // "i of N - text"
    return n ? i + ' of ' + n + ' - ' + text : i + ' - ' + text;
}

// What a queue job is doing, in words, for the popup (one place on the page): derived from the job type.
function verbFor(elId, ext, hasCue) {
    const id = String(elId || '');
    if (id.includes('Join')) return 'joining media';
    if (id.includes('mySrt')) return 'making captions';
    if (id.includes('myJpg')) return 'saving frame as jpg';
    if (id.includes('myMp3')) return 'making mp3';
    if (id.includes('myMp4'))
        return hasCue
            ? 'cutting mp4'
            : String(ext || '').toLowerCase() === 'webm'
              ? 'converting webm to mp4'
              : 'converting to mp4';
    if (id.includes('myIndex')) return 'indexing';
    return 'working';
}
function stepMsg(job, verb, name) {
    // a step inside a job: keep the "3 of 10 - " prefix, replace the rest
    if (!job) return;
    const m = /^(\d+ of \d+) - /.exec(job.progress || '');
    setProgress(job, (m ? m[1] + ' - ' : '') + verb + ' - ' + name);
}

function shortName(p) {
    return splitWinPath(String(p || '').split('|')[0]).nameNoExt || String(p || '');
}

function trimSpace(s) {
    return String(s).replace(/^[\s]+|[\s]+$/g, '');
}

function roundTo(n, digits) {
    n = Number(n);
    if (!Number.isFinite(n)) n = 0;
    const f = 10 ** digits;
    return Math.round((n + Number.EPSILON * (n < 0 ? -1 : 1)) * f) / f;
}

function fileTime(p) {
    try {
        return fs.statSync(toLocal(p));
    } catch (e) {
        return null;
    }
}

function setFileTimes(file, birth, mtime) {
    const dest = toLocal(file);
    try {
        fs.utimesSync(dest, mtime || birth, mtime || birth);
    } catch (e) {}
    if (process.platform !== 'win32' || !birth) return;
    const pad = n => String(n).padStart(2, '0');
    const fmt = d =>
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    try {
        const f = dest.replace(/'/g, "''");
        spawn(
            'powershell.exe',
            [
                '-NoProfile',
                '-Command',
                `$i=Get-Item -LiteralPath '${f}'; $i.CreationTime=Get-Date '${fmt(birth)}'; $i.LastWriteTime=Get-Date '${fmt(mtime || birth)}'`
            ],
            { windowsHide: true, stdio: 'ignore' }
        );
    } catch (e) {}
}

function sizeK(p) {
    try {
        return Math.floor(fs.statSync(toLocal(p)).size / 1024);
    } catch (e) {
        return 0;
    }
}

function sizeBytes(p) {
    try {
        return fs.statSync(toLocal(p)).size;
    } catch (e) {
        return 0;
    }
}

function exists(p) {
    try {
        return fs.existsSync(toLocal(p));
    } catch (e) {
        return false;
    }
}

function parseDuration(meta) {
    const text = String(meta || '');
    let m = text.match(/"duration"\s*:\s*"?([\d\.]+)"?/);
    if (!m) m = text.match(/"DURATION"\s*:\s*"?([^"]+)"?/);
    if (!m) return 0;
    const raw = m[1];
    const t = String(raw).match(/(\d+):(\d+):(\d+\.?\d*)/);
    if (t) return Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]);
    return Number(raw) || 0;
}

async function probeMeta(src, stream) {
    const r = await ffmpeg.probe([
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_streams',
        '-select_streams',
        stream,
        toLocal(src)
    ]);
    return r;
}

function parseProbeJson(stdout) {
    try {
        return JSON.parse(stdout || '{}');
    } catch (e) {
        return {};
    }
}

function streamHandlerName(stream) {
    const tags = (stream && stream.tags) || {};
    return String(tags.handler_name || tags.HANDLER_NAME || '').trim();
}

// true if the first video stream is already stamped handler_name=Inca (transcode token)
async function videoHasInca(src) {
    const r = await probeMeta(src, 'v:0');
    if (r.code) return false;
    const s = (parseProbeJson(r.stdout).streams || [])[0];
    return streamHandlerName(s) === 'Inca';
}

// Fresh ffprobe for the context menu: Inca on the video stream, IncaLoud on audio or an mp3 ID3 TXXX.
async function probeMenuTags(folder, id) {
    const empty = { inca: false, loudnorm: false };
    if (!folder || !/^\d+$/.test(String(id))) return empty;
    const m = getMedia(folder, id);
    if (!m || (m.type !== 'video' && m.type !== 'audio')) return empty;
    if (!exists(m.src)) return empty;
    const r = await ffmpeg.probe([
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_streams',
        '-show_format',
        toLocal(m.src)
    ]);
    if (r.code) return empty;
    const j = parseProbeJson(r.stdout);
    let inca = false,
        loudnorm = false;
    for (const s of j.streams || []) {
        const h = streamHandlerName(s);
        if (s.codec_type === 'video' && h === 'Inca') inca = true;
        if (s.codec_type === 'audio' && h === 'IncaLoud') loudnorm = true;
    }
    const ft = (j.format && j.format.tags) || {};
    for (const k of Object.keys(ft)) {
        if (k.toLowerCase() === 'incaloud') loudnorm = true;
        if (String(ft[k] || '').trim() === 'IncaLoud') loudnorm = true;
    }
    return { inca, loudnorm };
}

function ssToArgs(start, end) {
    const a = [];
    if (start) {
        a.push('-ss', String(start));
    }
    if (end) {
        a.push('-to', String(end));
    }
    return a;
}

function ensureDir(file) {
    mkdirp(path.dirname(toLocal(file)));
}

async function writeOut(file, args) {
    // if ffmpeg fails, drop a partial output so the next scan can try again
    let r;
    try {
        r = await ffmpeg.run(args);
    } catch (e) {
        r = { code: 1 };
    }
    if (r.code || !sizeBytes(file)) deleteFile(file);
}

// Index: durations, poster and thumbs. Returns 1 on video success, otherwise undefined.
async function index(src, force, doThumb, job, smallOk) {
    if (force === undefined) force = 0;
    if (doThumb === undefined) doThumb = 1;
    let source = src,
        seek;
    if (includesCI(String(src), '|')) {
        const sp = String(src).split('|');
        source = sp[0];
        seek = sp[1];
    }
    const parts = splitWinPath(source);
    const filen = parts.nameNoExt;
    let med = mediaType(parts.ext);
    if (med !== 'video' && med !== 'audio') return;

    const hasDur = durations.has(source);
    const mark = med === 'video' && hasDur ? durations.flag(source) : 0;
    // Earlier versions stored 0 for audio-only files in video containers: check those old entries once.
    const retry = med === 'video' && hasDur && !mark && !(durations.get(source) > 0);
    const small = med === 'video' && sizeK(source) < 100 && !smallOk;
    if (small && hasDur && !force && !retry && mark !== 1) return;
    if (small && !sizeBytes(source)) {
        if (!hasDur || force || retry) durations.set(source, 0, 0, 0, 2);
        return;
    }
    let dur;
    if (!hasDur || force || retry) {
        let audioOnly = false;
        if (med === 'video') {
            // One probe reads all streams: a video container may hold only audio (yt-dlp .f251.webm).
            const r = await ffmpeg.probe([
                '-v',
                'quiet',
                '-print_format',
                'json',
                '-show_streams',
                '-show_format',
                toLocal(source)
            ]);
            const j = (!r.code && parseProbeJson(r.stdout)) || {};
            const streams = Array.isArray(j.streams) ? j.streams : [];
            const video = streams.find(s => s.codec_type === 'video');
            const audio = !video && streams.find(s => s.codec_type === 'audio');
            dur = 0;
            if (audio) {
                audioOnly = true;
                dur = roundTo(parseDuration(JSON.stringify(audio)), 2);
                if (!(dur > 0) && j.format) dur = roundTo(Number(j.format.duration), 2);
            } else if (video && !small) {
                dur = roundTo(parseDuration(JSON.stringify(video)), 2);
            }
        } else {
            const r = await probeMeta(source, 'a:0');
            dur = !r.code ? roundTo(parseDuration(r.stdout), 2) : 0;
        }
        if (!(dur > 0)) dur = 0;
        if (audioOnly) {
            durations.set(source, dur, 0, 0, 1);
            med = 'audio';
        } else if (med === 'video' && !(dur > 0)) durations.set(source, 0, 0, 0, 2);
        else durations.set(source, dur);
    } else {
        dur = durations.get(source);
        if (mark === 1) med = 'audio';
    }
    if (!(dur > 0)) return; // broken or empty: remember 0, skip poster and thumbsheet

    if (med === 'audio') return;

    let t = dur > 61 ? 20 : 0;
    dur -= t;
    const rRate = 40 / dur;
    t += dur / 50;
    if (dur < 200) t = 0; // poster at start for videos under ~3.3 min

    mkdirp(path.join(DATA, 'posters'));
    const poster = includesCI(String(src), '|')
        ? path.join(DATA, 'posters', filen + ' ' + seek + '.jpg')
        : path.join(DATA, 'posters', filen + '.jpg');
    if (!exists(poster) || force) {
        stepMsg(job, 'making poster', filen);
        if (includesCI(String(src), '|'))
            await writeOut(poster, [
                '-ss',
                String(seek),
                '-i',
                toLocal(source),
                '-y',
                '-vf',
                'scale=1280:1280/dar',
                '-vframes',
                '1',
                toLocal(poster)
            ]);
        else
            await writeOut(poster, [
                '-ss',
                String(t),
                '-i',
                toLocal(source),
                '-y',
                '-vf',
                'scale=480:480/dar',
                '-vframes',
                '1',
                toLocal(poster)
            ]);
    }

    if (doThumb) {
        mkdirp(path.join(DATA, 'thumbs'));
        const thumbPath = path.join(DATA, 'thumbs', filen + '.jpg');
        let thumb = !exists(thumbPath);
        if (thumb || force) {
            stepMsg(job, 'making thumbsheet', filen);
            const out = toLocal(thumbPath);
            if (dur < 300) {
                await writeOut(thumbPath, [
                    '-ss',
                    String(t),
                    '-i',
                    toLocal(source),
                    '-an',
                    '-filter_complex',
                    'setpts=PTS-STARTPTS,fps=' + rRate + ':round=up,scale=480:480/dar,tile=6x6',
                    '-frames:v',
                    '1',
                    '-update',
                    '1',
                    '-y',
                    out
                ]);
            } else {
                const args = [];
                let fc = '',
                    cat = '';
                for (let n = 0; n < 36; n++) {
                    const ts = t + (n * dur) / 40;
                    args.push('-ss', String(ts), '-t', '0.05', '-i', toLocal(source));
                    fc += '[' + n + ':v]scale=480:480/dar,trim=end_frame=1,setpts=PTS-STARTPTS[v' + n + '];';
                    cat += '[v' + n + ']';
                }
                args.push(
                    '-an',
                    '-filter_complex',
                    fc + cat + 'concat=n=36:v=1:a=0,tile=6x6',
                    '-frames:v',
                    '1',
                    '-update',
                    '1',
                    '-y',
                    out
                );
                await writeOut(thumbPath, args);
            }
        }
    }
    return 1;
}

// Transcode: NVIDIA first, then AMF, then libx264. Returns the final path or undefined.
async function transcode(id, src, start, end, job) {
    const ss = ssToArgs(start, end);
    let suffix = '';
    if (start) suffix = '@' + start;
    else if (end) suffix = '@' + end;

    const sp = splitWinPath(src);
    const type = sp.ext,
        filen = sp.nameNoExt;
    const st = fileTime(src);
    if (!st) return;
    const CreationTime = st.birthtime || st.ctime;
    const ModifiedTime = st.mtime;

    const exten = id === 'myMp3' ? 'mp3' : 'mp4';
    let neu = P.downloads('temp_' + filen + ' ' + suffix + '.' + exten);
    neu = trimSpace(neu);
    mkdirp(P.downloads());

    if (id === 'myMp3') {
        const r = await ffmpeg.run([...ss, '-i', toLocal(src), '-y', 'file:' + toLocal(neu)]);
        if (r.code) return;
    } else {
        const isGif = String(type).toLowerCase() === 'gif';
        if (mediaType(type) !== 'video' && !isGif) return;
        const pr = await probeMeta(src, 'v:0');
        if (pr.code) return;
        const meta = pr.stdout || '';
        if (!start && !end && includesCI(meta, 'Inca')) return; // already transcoded (!join is always true)

        let Width = 0,
            Height = 0,
            FrameRate = 25,
            Bitrate = 0;
        let m = meta.match(/"width":\s*(\d+)/);
        if (m) Width = Number(m[1]) + 0;
        m = meta.match(/"height":\s*(\d+)/);
        if (m) Height = Number(m[1]) + 0;
        m = meta.match(/"r_frame_rate":\s*"(\d+)\/(\d+)"/);
        if (m) FrameRate = (Number(m[1]) + 0) / (Number(m[2]) + 0);
        else {
            m = meta.match(/"r_frame_rate":\s*"(\d+\.?\d*)"/);
            if (m) FrameRate = Number(m[1]) + 0;
            else FrameRate = 25;
        }
        m = meta.match(/"bit_rate":\s*"(\d+)"/);
        if (m) Bitrate = Math.ceil(Number(m[1]) / 1000);
        else Bitrate = 0;
        if (isGif && !(FrameRate >= 1 && Number.isFinite(FrameRate))) FrameRate = 25;
        if (!Width || !Height || !FrameRate) return;

        const AspectRatio = Width / Height;
        let OutWidth, OutHeight;
        if (AspectRatio >= 1) {
            OutWidth = Width < 1280 ? Width : 1280;
            OutHeight = Math.round(OutWidth / AspectRatio / 2) * 2;
        } else {
            OutHeight = Height < 1280 ? Height : 1280;
            OutWidth = Math.round((OutHeight * AspectRatio) / 2) * 2;
        }
        if (isGif) {
            OutWidth = Math.max(2, Math.floor(OutWidth / 2) * 2);
            OutHeight = Math.max(2, Math.floor(OutHeight / 2) * 2);
        }
        const Resolution = OutWidth + ':' + OutHeight;
        const GOPFrames = Math.round(FrameRate);

        let MaxBitrate = 6000,
            BufSize = 12000;
        const LongSide = OutWidth > OutHeight ? OutWidth : OutHeight;
        if (Bitrate > 0) {
            MaxBitrate = Math.round((Bitrate * 3) / 2);
            if (MaxBitrate > 6000) MaxBitrate = 6000;
            BufSize = MaxBitrate * 2;
        } else if (LongSide <= 720) {
            MaxBitrate = 2500;
            BufSize = 5000;
        } else {
            MaxBitrate = 6000;
            BufSize = 12000;
        }

        const inFile = 'file:' + toLocal(src);
        const outFile = 'file:' + toLocal(neu);
        const nvenc = [
            '-hwaccel',
            'cuda',
            '-hwaccel_output_format',
            'cuda',
            '-y',
            '-i',
            inFile,
            ...ss,
            '-vf',
            'scale_cuda=' + Resolution,
            '-c:v',
            'h264_nvenc',
            '-profile:v',
            'high',
            '-pix_fmt',
            'yuv420p',
            '-preset',
            'p4',
            '-rc',
            'vbr',
            '-b:v',
            MaxBitrate + 'k',
            '-bufsize',
            BufSize + 'k',
            '-spatial_aq',
            '1',
            '-temporal_aq',
            '1',
            '-force_key_frames',
            'expr:gte(t,n_forced*2)',
            '-g',
            String(GOPFrames),
            '-keyint_min',
            String(GOPFrames),
            '-maxrate',
            MaxBitrate + 'k',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-ar',
            '48000',
            '-ac',
            '2',
            '-map',
            '0:v:0',
            '-map',
            '0:a?',
            '-map',
            '0:s?',
            '-c:s',
            'copy',
            '-f',
            'mp4',
            '-movflags',
            '+faststart+separate_moof',
            '-metadata:s:v:0',
            'handler_name=Inca',
            outFile
        ];

        const scaleFilter = 'scale=' + Resolution + ',setsar=1:1';
        const cpuFilter = (isGif ? 'fps=' + FrameRate + ',' : '') + scaleFilter;
        if (isGif) {
            // decode GIF in software; NVENC can still encode it
            nvenc.splice(0, 4);
            nvenc[nvenc.indexOf('-vf') + 1] = cpuFilter;
        }
        let r = await ffmpeg.run(nvenc);
        let ok = !r.code && exists(neu);
        if (!ok) {
            const encoders = [
                ['-c:v', 'h264_amf', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '24', '-pix_fmt', 'yuv420p'],
                ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p']
            ];
            for (const encoder of encoders) {
                const cmd = [
                    '-y',
                    '-i',
                    inFile,
                    ...ss,
                    ...encoder,
                    '-vf',
                    cpuFilter,
                    '-force_key_frames',
                    'expr:gte(t,n_forced*2)',
                    '-sc_threshold',
                    '0',
                    '-g',
                    String(GOPFrames),
                    '-keyint_min',
                    String(GOPFrames),
                    '-maxrate',
                    MaxBitrate + 'k',
                    '-bufsize',
                    BufSize + 'k',
                    '-c:a',
                    'aac',
                    '-b:a',
                    '128k',
                    '-ar',
                    '48000',
                    '-ac',
                    '2',
                    '-map',
                    '0:v:0',
                    '-map',
                    '0:a?',
                    '-map',
                    '0:s?',
                    '-c:s',
                    'copy',
                    '-f',
                    'mp4',
                    '-movflags',
                    '+faststart+separate_moof',
                    '-metadata:s:v:0',
                    'handler_name=Inca',
                    outFile
                ];
                r = await ffmpeg.run(cmd);
                if (!r.code) {
                    ok = true;
                    break;
                }
            }
        }
        if (!ok) return;
    }

    if (!suffix && exten !== 'mp3') {
        setFileTimes(neu, CreationTime, ModifiedTime);
        await recycle(toLocal(src));
    }
    let orig = P.downloads(filen + ' ' + suffix);
    orig = trimSpace(orig) + '.' + exten;
    try {
        ensureDir(orig);
        fs.renameSync(toLocal(neu), toLocal(orig));
    } catch (e) {
        try {
            fs.copyFileSync(toLocal(neu), toLocal(orig));
            fs.unlinkSync(toLocal(neu));
        } catch (e2) {
            return;
        }
    }
    PL.append(P.history, { path: asWin(orig) });
    return orig;
}

// Join: needs at least two selected items. Cleans only the concat temps we created
// (not every file in cache\temp, which would include the media list).
async function join(folder, select, job) {
    const ids = String(select || '').split(',');
    if (!ids[1]) return { toast: '' };
    setProgress(job, 'joining media');
    const copied = [];
    const srcs = [];
    let str = '';
    let last = null;
    let i = 0;
    const total = ids.filter(Boolean).length;
    for (const id of ids) {
        i++;
        if (!id) continue;
        const m = getMedia(folder, id);
        if (!m) continue;
        setProgress(job, ofMsg(i, total, 'joining - ' + m.media));
        last = m;
        const fullPath = path.join(DATA, 'temp', i + '.' + m.ext);
        mkdirp(path.dirname(fullPath));
        try {
            fs.copyFileSync(toLocal(m.src), fullPath);
        } catch (e) {
            continue;
        }
        copied.push(fullPath);
        srcs.push(toLocal(m.src));
        let escaped = fullPath.replace(/'/g, "'\\'");
        escaped = escaped.split('\\').join('/');
        str += "file '" + escaped + "'\r\n";
    }
    if (!last) return { toast: 'failed' };
    const listFile = path.join(DATA, 'temp', 'temp.txt');
    mkdirp(path.dirname(listFile));
    deleteFile(listFile);
    fs.writeFileSync(listFile, str, { encoding: 'utf8' }); // UTF-8-RAW: no BOM
    const outJoin = path.join(toLocal(last.mediaPath) || last.mediaPath, last.media + ' -join.' + last.ext);
    mkdirp(path.dirname(outJoin));
    const r = await ffmpeg.run(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-y', outJoin]);
    let toast = '';
    if (r.code) toast = 'failed';
    else {
        const inp = path.join(last.mediaPath, last.media + ' -join.' + last.ext);
        const neu = await transcode('myMp4', inp, 0, 0, job); // returns nothing when the inputs were Inca encoded already
        if (neu || fs.existsSync(outJoin)) await index(neu || inp, 1, 1, job);
        if (fs.existsSync(outJoin) || neu) await recycleMany(srcs.filter(f => f !== outJoin)); // inputs to the Recycle Bin
    }
    for (const f of copied) deleteFile(f);
    deleteFile(listFile);
    return { toast };
}

// loudNorm
async function loudNormSelected(folder, selected, job) {
    let any = false;
    const ids = String(selected || '')
        .split(',')
        .filter(Boolean);
    let i = 0;
    for (const id of ids) {
        i++;
        const m = getMedia(folder, id);
        if (!m || (m.type !== 'video' && m.type !== 'audio')) continue;
        setProgress(job, ofMsg(i, ids.length, 'fixing volume - ' + m.media));
        const ex = m.type === 'video' ? 'mp4' : 'mp3';
        const tmp = path.join(DATA, 'temp', 'temp.' + ex);
        mkdirp(path.dirname(tmp));
        deleteFile(tmp);
        let args;
        if (m.type === 'video') {
            const keepInca = await videoHasInca(m.src);
            args = [
                '-y',
                '-i',
                'file:' + toLocal(m.src),
                '-af',
                'loudnorm=I=-23:TP=-3:LRA=7:linear=true',
                '-c:v',
                'copy',
                '-c:a',
                'aac',
                '-b:a',
                '128k',
                '-ar',
                '48000',
                '-ac',
                '2',
                '-map',
                '0:v:0',
                '-map',
                '0:a:0',
                '-c:s',
                'copy',
                '-f',
                'mp4',
                '-movflags',
                '+faststart',
                '-metadata:s:a:0',
                'handler_name=IncaLoud'
            ];
            if (keepInca) {
                args.push('-metadata:s:v:0', 'handler_name=Inca');
            }
            args.push('file:' + tmp);
        } else {
            args = [
                '-y',
                '-i',
                'file:' + toLocal(m.src),
                '-af',
                'loudnorm=I=-23:TP=-3:LRA=7:linear=true',
                '-c:a',
                'libmp3lame',
                '-b:a',
                '128k',
                '-ar',
                '48000',
                '-ac',
                '2',
                '-map',
                '0',
                '-f',
                'mp3',
                '-id3v2_version',
                '3',
                '-metadata',
                'IncaLoud=1',
                'file:' + tmp
            ];
        }
        await ffmpeg.run(args);
        if (exists(tmp) && sizeBytes(tmp) > 1000) {
            const st = fileTime(m.src);
            await recycle(toLocal(m.src));
            const dest = path.join(toLocal(m.mediaPath) || m.mediaPath, m.media + '.' + ex);
            mkdirp(path.dirname(dest));
            try {
                fs.renameSync(tmp, dest);
            } catch (e) {
                try {
                    fs.copyFileSync(tmp, dest);
                    fs.unlinkSync(tmp);
                } catch (e2) {}
            }
            if (st) setFileTimes(dest, st.mtime, st.mtime);
            any = true;
        } else deleteFile(tmp);
    }
    return { toast: any ? 'normalised' : '' };
}

// ParakeetSrt: ffmpeg -> 16 kHz mono wav, then  inca_ai.py srt wav srt  inside cmd with output to parakeet.log.
// Windows runs   cmd /c ""ai-env.bat" "inca_ai.py" srt "wav" "srt" > "log" 2>&1"   (working dir = Inca folder).
// Node's own argument quoting turns the inner " into \" which cmd does not understand (the command silently fails and
// no srt appears), so the line is passed verbatim, exactly as built.
function srtCommand(wav, srt, log, win) {
    const ai = path.join(TOOLS, 'ai');
    const bat = path.join(ai, 'ai-env.bat');
    const py = path.join(ai, 'inca_ai.py');
    if (win) {
        const comspec = process.env.ComSpec || 'cmd.exe';
        const inner = '"' + bat + '" "' + py + '" srt "' + wav + '" "' + srt + '" > "' + log + '" 2>&1';
        return {
            cmd: comspec,
            args: ['/s', '/c', '"' + inner + '"'],
            opts: { windowsVerbatimArguments: true, windowsHide: true, cwd: INCA },
            script: bat,
            py
        };
    }
    return { cmd: 'python3', args: [py, 'srt', wav, srt], opts: { cwd: INCA }, script: py, py };
}

function srtFail(med, why, extra) {
    return new Error('captions failed: ' + why);
}
const tail = (file, n) => {
    try {
        return fs
            .readFileSync(file, 'utf8')
            .trim()
            .split(/\r?\n/)
            .slice(-(n || 4))
            .join(' / ');
    } catch (e) {
        return '';
    }
};

async function parakeetSrt(source, med) {
    const wav = path.join(DATA, 'temp', med + '.wav');
    const srt = path.join(DATA, 'srt', med + '.srt');
    const log = path.join(DATA, 'temp', 'parakeet.log');
    mkdirp(path.dirname(wav));
    mkdirp(path.dirname(srt));
    try {
        const a = await require('./ai').ensure('srt'); // Parakeet installed? (else: download it in Setup)
        if (!a.ok) throw srtFail(med, a.message || 'voice tools not available');
        let r;
        try {
            r = await ffmpeg.run(['-y', '-i', toLocal(source), '-ac', '1', '-ar', '16000', '-vn', wav]);
        } catch (e) {
            throw srtFail(med, 'ffmpeg did not start', e && e.message);
        }
        let size = 0;
        try {
            size = fs.statSync(wav).size;
        } catch (e) {}
        if (!size)
            throw srtFail(
                med,
                'no audio in ' + med,
                'ffmpeg exit ' +
                    (r && r.code) +
                    ' ' +
                    String((r && r.err) || '')
                        .trim()
                        .split(/\r?\n/)
                        .slice(-2)
                        .join(' / ')
            );
        deleteFile(srt);
        const c = srtCommand(wav, srt, log, process.platform === 'win32');
        if (!fs.existsSync(c.py)) throw srtFail(med, 'AI tools not found (app\\tools\\ai)', c.py);
        let res;
        try {
            res = await ffmpeg.runCapture(c.cmd, c.args, c.opts);
        } catch (e) {
            throw srtFail(med, 'could not start ' + c.cmd, e && e.message);
        }
        let outSize = 0;
        try {
            outSize = fs.statSync(srt).size;
        } catch (e) {}
        if (!outSize)
            throw srtFail(
                med,
                'no captions were created (see data\\temp\\parakeet.log)',
                'exit ' +
                    (res && res.code) +
                    ' ' +
                    tail(log, 4) +
                    ' ' +
                    String((res && (res.err || res.stdout)) || '')
                        .trim()
                        .split(/\r?\n/)
                        .slice(-3)
                        .join(' / ')
            );
    } finally {
        deleteFile(wav);
    }
}

function readFileList(folder) {
    const text = require('./pages').listOf(folder) || ''; // was data\temp\<folder>.txt
    const fileList = [];
    for (const line of text.split(/\r?\n/)) {
        if (line === '') {
            fileList.push('');
            continue;
        }
        const parts = line.split('/');
        fileList.push((parts[1] || '') + '|' + roundTo(parts[3], 1));
    }
    return fileList;
}

function selectedIds(select) {
    return String(select || '')
        .split(',')
        .filter(s => s !== '');
}

// Ffmpeg sub-jobs
async function ffmpegJob(msg, job) {
    const parts = String(msg.value || '').split('|');
    const tim = roundTo(msg.address, 2);
    const cue = roundTo(parts[0], 2);
    const el_id = parts[1] || '';
    const skinny = parts[2] || '';
    const playing = parts[3] || '';
    let auxSrc = parts[4] || '';
    const auxStart = parts[5] || '';
    auxSrc = replaceAllCI(auxSrc, SERVER, '');
    auxSrc = auxSrc.split('/').join('\\');

    const fileList = msg.fileList || readFileList(msg.folder); // list as it was when queued: an earlier cut landing in the folder shifts the ids
    let sta = 0,
        end = 0;
    if (cue) {
        if (tim > cue + 0.1) {
            sta = cue;
            end = tim;
        } else if (tim < cue - 0.1) {
            sta = tim;
            end = cue;
        } else if (tim >= cue) sta = cue;
        else {
            sta = 0;
            end = cue;
        }
    }

    let toast = '';
    const select = msg.selected || '';
    setProgress(job, verbFor(el_id, '', cue) + ' ...');

    if (includesCI(el_id, 'Join')) {
        const r = await join(msg.folder, select, job);
        if (r && r.toast) toast = r.toast;
    } else if (el_id === 'myIndex' && !select) {
        const tab = require('./pages').info(msg.folder) || {};
        const playlist = tab.playlist;
        const searchTerm = tab.searchTerm;
        if (playlist || searchTerm) {
            const entries = fileList.filter(e => e && e !== '|0');
            let i = 0;
            for (const entry of entries) {
                i++;
                setProgress(job, ofMsg(i, entries.length, 'indexing - ' + shortName(entry)));
                await index(entry, 0, 1, job);
            }
        } else {
            const dir = toLocal(tab.path || '');
            let names = [];
            try {
                names = fs.readdirSync(dir);
            } catch (e) {
                return { toast: '' };
            }
            const files = [];
            for (const name of names) {
                const full = path.join(dir, name);
                try {
                    if (fs.statSync(full).isFile()) files.push(full);
                } catch (e) {}
            }
            let i = 0;
            for (const full of files) {
                i++;
                setProgress(job, ofMsg(i, files.length, 'indexing - ' + shortName(full)));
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
            const sp = splitWinPath(source);
            if (sp.ext === 'txt') {
                source = auxSrc;
                // tim is set to auxStart, but sta/end were already computed from address
            }
            const playlist = (require('./pages').info(msg.folder) || {}).playlist;
            if (playlist && includesCI(el_id, 'myIndex')) source = entry;
            const med = splitWinPath(source).nameNoExt;
            setProgress(job, ofMsg(i, ids.length, verbFor(el_id, sp.ext, cue) + ' - ' + med));
            const output = P.downloads(med + ' @' + (sp.ext === 'txt' ? auxStart : tim) + '.jpg');
            if (includesCI(el_id, 'mySrt')) {
                await parakeetSrt(source, med);
            } else if (includesCI(el_id, 'myJpg')) {
                const typ = mediaType(splitWinPath(source).ext);
                const vf = 'scale=iw*' + skinny + ':ih';
                mkdirp(P.downloads());
                if (typ === 'image' && exists(source))
                    await ffmpeg.run(['-i', toLocal(source), '-vf', vf, '-y', toLocal(output)]);
                else
                    await ffmpeg.run([
                        '-ss',
                        String(sp.ext === 'txt' ? auxStart : tim),
                        '-i',
                        toLocal(source),
                        '-vf',
                        vf,
                        '-y',
                        toLocal(output)
                    ]);
                PL.append(P.history, { path: asWin(output) });
            }
            if (includesCI(el_id, 'myIndex')) await index(source, 1, 1, job);
            if (includesCI(el_id, 'myMp3') || includesCI(el_id, 'myMp4')) {
                const neu = await transcode(el_id, source, sta, end, job);
                if (neu) await index(neu, 1, 1, job, /\.gif$/i.test(source));
            }
        }
    }
    if (!cue && includesCI(el_id, 'myMp4')) toast = 'original sent to recycle bin';
    return { toast };
}

function aiReadyExists() {
    return fs.existsSync(path.join(TOOLS, 'ai', 'ready'));
}

module.exports = {
    readFileList,
    index,
    transcode,
    join,
    loudNormSelected,
    ffmpegJob,
    parakeetSrt,
    srtCommand,
    parseDuration,
    aiReadyExists,
    ssToArgs,
    verbFor,
    probeMenuTags
};
