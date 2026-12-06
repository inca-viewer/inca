// CreateList / Spool / RenderPage / mediaList, ported from ahk.ahk for shadow mode.
// Shadow writes only under cache/shadow/ — never into cache/temp or cache/html.

const fs = require('fs');
const path = require('path');
const { P, INCA, PROFILE, SERVER, toLocal, parseTabSettings, asWin } = require('./paths');
const A = require('./ahk');

const HEADER_TPL = "<!-- sort=%sort%|toggles=%toggles%|listView=%listView%|playlist=%playlist%|path=%path%|searchPath=%searchPath%|searchTerm=%searchTerm%|subfolders=%subfolders%|defPause=%defPause% -->`n<!doctype html>`n<html>`n<head>`n<meta charset=\"UTF-8\">`n<title>Inca - %title%</title>`n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">`n<link rel=\"icon\" href=\"data:image/x-icon;base64,AAABAAEAEBAAAAEAIABoBAAAFgAAACgAAAAQAAAAIAAAAAEAIAAAAAAAQAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJGI/zqShf87AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAI+D/0CLg/61joP+tY2B/0EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/0ONgv+6mZn/CpmZ/wqNgv+6lIX/QwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/0ONgv+6m5v+EgAAAAAAAAAAm5v+Eo2C/7qUhf9DAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/0ONgv+6m5v+EgAAAAAAAAAAAAAAAAAAAACbm/4SjYL/upSF/0MAAAAAAAAAAAAAAAAAAAAAAAAAAIuD/0KNgv+6m5v+EgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJub/hKNgv+6koP/QgAAAAAAAAAAAAAAAI6C/yuLgv+7m5v+EgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAm5v+EouC/7uOgv8rAAAAAAAAAACNg/2dlon/JwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACWif8njYP9nQAAAACVjP4djYH9lAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAI2B/ZSVjP4dmYz/KIyB/YoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACMgf2KmYz/KKmp/gmOg/+j////AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD///8BjoP/o6mp/gkAAAAAjIL/ZI2C/o0AAAAAAAAAAAAAAAAAAAAAj4//KY+P/ykAAAAAAAAAAAAAAAAAAAAAjYL+jYyC/2QAAAAAAAAAAAAAAACNgf6Ei4P9pZGF/1SKg/9GjYP/fIuC/q6Lgv6ujYP/fIqD/0aRhf9UjYT+pIuB/oQAAAAAAAAAAAAAAAAAAAAAAAAAAJCF/y6NhP9wjIL+e5CB/1EAAAAAAAAAAJCB/1GMgv57jYT/cJCF/y4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==\">`n<link rel=\"stylesheet\" href=\"%server%%inca%/css.css\">`n</head>`n`n";
const BODY1_TPL = "<body id='myBody' class='myBody' data-sort=\"%sort%\" data-toggles=\"%toggles%\" data-lit=\"%lit%\" onload=\"myBody.style.opacity=1; globals('%folder_s%', %wheelDir%, '%mute%', %defPause%, '%sort%', %filt%, %listView%, '%keepSelected%', '%playlist%', %index%, %listSize%); panelOpen('%scroll%')\">`n`n";
const CHROME_TPL = "  <div id=\"editor\">\n    <div id=\"ribbon\">\n      <span id=\"edPause\" style=\"position:absolute;left:5px;color:red;transition:0.3s\"></span>\n      <div id=\"media-header\" class=\"dropdown\">\n        <div class=\"header\"></div>\n        <div class=\"dropdown-content\"><div>No media</div></div>`n\n      </div>\n      <div id=\"search-header\">\n        <input type=\"text\" id=\"caption-search-input\" placeholder=\"&#x1F50D;&#xFE0E;\" autocomplete=\"off\">\n        <span id=\"search-match-count\"></span>`n\n      </div>\n      <div id='myCancel' onmouseout=\"this.innerHTML='&#x2715;'\" class=\"dropdown-header\">&#8978;</div>`n\n    </div>\n    <div id=\"viewport\" class=\"caption-viewport\"></div>\n  </div>`n`n\n\n<video id='myPic' class='pic' muted onwheel='wheelEvent(event)' onmouseout='thumb.pause()'></video>`n\n\n<div id=\"myPlayerWrap\" class=\"player-wrap\">`n\n<video id=\"myPlayer\" class='player' type=\"video/mp4\" muted onwheel='wheelEvent(event)'></video></div>`n\n\n<div id='mySeek' class='seekbar'><span id='myDur'></span></div>`n\n<span id='mySelected' class='selected'></span>`n\n<div id='myContent' class='mycontent' onwheel='if (mouseDown) wheelEvent(event)'>`n \n  <div id='myView' class='myview'>`n`n %mediaList%</div></div>`n`n\n\n<div id=\"myNav\" class=\"context\">\n  <div class=\"trigger\">\n    <a id=\"myInca\">...</a>\n    <div id='myAlt' class=\"menu alt\">`n\n      <a id=\"myCut\">cut</a>`n\n      <a id=\"myCopy\">copy</a>`n\n      <a id=\"myPaste\">paste</a>`n\n      <a id=\"myIndex\">index</a>`n\n      <a id='myClone'>new clone &#x2726;</a>`n\n      <a id='myLoudnorm'>fix volume</a>`n\n      <a id=\"myMp3\">mp3</a>`n\n      <a id=\"myMp4\">mp4</a>`n\n      <a id=\"myJoin\">join</a>`n\n      <a id=\"myJpg\">jpg</a>`n\n      <a id=\"mySrt\">srt</a>`n\n    </div>\n  </div>`n\n\n  <div id='myDefault'>\n    <div class=\"menu editor\">`n\n      <a id='myStart'>0 : 00 . 0</a>`n\n      <a id='myBookmark'>Bookmark <span style=\"font-size:0.64em; vertical-align:0.1em\">&#x2764</span></a>`n\n      <a id='myRate'>Speed</a>`n\n      <a id='myVol'>Volume</a>`n\n       <a id='myDelay'>Delay</a>`n\n     <a id=\"myVoiceHeader\" style=\"color:pink\">voice:</a>\n      <div id=\"voiceSub\" class=\"submenu\"></div>\n      <a id='myEmotion'>Emotion</a>`n\n        <div id='emotionSub' class='submenu'>`n\n          <a data-tag='crying'>crying</a>`n\n          <a data-tag='fear'>fear</a>`n\n          <a data-tag='angry'>angry</a>`n\n          <a data-tag='surprised'>surprised</a>`n\n          <a data-tag='whispering'>whispering</a>`n\n          <a data-tag='sarcastic'>sarcastic</a>`n\n          <a data-tag='happy'>happy</a>`n\n          <a data-tag='dramatic'>dramatic</a>`n\n        </div>\n      <a id='mySounds'>Reactions</a>`n\n        <div id='soundsSub' class='submenu'>`n\n          <a data-tag='clear throat'>clear throat</a>`n\n          <a data-tag='sniff'>sniff</a>`n\n          <a data-tag='groan'>groan</a>`n\n          <a data-tag='shush'>shush</a>`n\n          <a data-tag='gasp'>gasp</a>`n\n          <a data-tag='cough'>cough</a>`n\n          <a data-tag='sigh'>sigh</a>`n\n          <a data-tag='chuckle'>chuckle</a>`n\n          <a data-tag='laugh'>laugh</a>`n\n        </div>\n      <a id='myChatterbox'>Chatterbox</a>`n\n      <a id='myKitten'>Kitten</a>`n\n ;     <a id='myQwen'>Qwen</a>`n\n      <a id='myElevenLabs'>Elevenlabs</a>`n\n      <a id='myExport'>Export</a>`n\n    </div>\n    <div class=\"menu default\">`n\n      <a id=\"mySelect\">Select</a>`n\n      <a id=\"myDelete\">Delete</a>`n\n      <a id=\"myFavorite\">Fav</a>`n\n      <a id=\"myMute\">Mute</a>`n\n      <a id=\"myPause\">Pause</a>`n\n      <a id=\"myPitch\">Pitch</a>`n\n      <a id=\"mySpeed\"></a>`n\n      <a id=\"mySkinny\"></a>`n\n      <a id=\"myFlip\">Flip</a>`n\n      <a id=\"myCue\">Cue</a>`n\n      <a id=\"myCap\">Caption</a>`n\n    </div>\n  </div>\n</div>`n`n\n\n<div id='myMenu'>\n  <div id='z1' class='fade'></div><div id='z2' class='fade'></div>`n\n  <div id='myPanel' class='myPanel' data-music=\"%pdMusic%\" data-sub=\"%pdSub%\" data-fol=\"%pdFol%\" data-fav=\"%pdFav%\" data-search=\"%pdSearch%\" data-cur=\"%pdCur%\" data-term=\"%pdTerm%\"><div class='panel'><div class='innerPanel'></div></div>`n`n\n\n<div id='myRibbon1'>`n\n  <a id='myBack' onmousedown='window.history.back()'>&#129028;</a>`n\n  <a id='myMusic' onwheel=\"wheelEvent(event)\" onmousedown=\"inca('Path','','','music|1')\">&#x266B;</a>`n\n  <a id='mySub' onwheel=\"wheelEvent(event)\" onmousedown=\"inca('Recurse')\">%subs%</a>`n\n  <a id='myFol' onwheel=\"wheelEvent(event)\" onmousedown=\"inca('Path','','','fol|2')\">&#x1F4BB;&#xFE0E;</a>`n\n  <a id='myFav' onwheel=\"wheelEvent(event)\" onmousedown=\"inca('Path','','','fav|1')\">&#10084;</a>`n\n  <a id='mySearch' onwheel=\"wheelEvent(event)\" onmousedown=\"inca('SearchBox','','',myInput.value)\">&#x1F50D;&#xFE0E;</a>`n\n  <input id='myInput' class='searchbox' type='search' autocomplete='off' placeholder='%heading%' value='%st%' onclick=\"if (this.value=='%st%') {this.value='%lastSearch%'; this.select()}\" onmouseover=\"overText=1; this.focus()\" onmouseout='overText=0'>\n  <a id='Add' onmousedown=\"inca('Add','','',myInput.value)\">%add%</a>`n\n  <a id='myList'>%listSize%</a>`n\n  </div>`n`n\n\n  <div id='myRibbon2' class='ribbon' style='width: 100`%; background:#ffc0cb06' onwheel=\"wheelEvent(event)\">`n\n  <a id='myWidth' style='padding-left: 2em; width: 2.6em'>|&harr;|</a>\n  <a id='myThumbs' style='width: 2.6em'><svg width=\"0.9em\" height=\"0.9em\" viewBox=\"0 0 24 24\" fill=\"currentColor\" style=\"pointer-events:none\"><path d=\"M0 0h10v10H0zM14 0h10v10H14zM0 14h10v10H0zM14 14h10v10H14z\"/></svg></a>`n \n  <a id='myPlaylist' onmousedown=\"inca('Playlist')\">%pl%</a>`n\n  <a id='myDate' style='width: 3.5em' onmousedown=\"inca('Date', filt)\">Date</a>`n\n  <a id='myLength' style='width: 5em' onmousedown=\"inca('Length', filt)\">Length</a>`n\n  <a id='mySize' style='width: 3.5em' onmousedown=\"inca('Size', filt)\">Size</a>`n\n  <a id='myType' style='width: 3.5em' onmousedown=\"inca('Type', filt)\">%type%</a>`n\n  <a id='myShuffle' onmousedown=\"inca('Shuffle')\">Shuffle</a>`n\n  <a id='myAlpha' onmousedown=\"inca('Alpha', filt)\">Alpha</a>`n\n  <a style='width: 2.5em'></a>\n  <a id='mySpeed2' style='width: 1em; color: red; translate:-1em 0.1em'></a>\n  <a id='myPause2' style='width: 1em; color: red'></a>\n  <a id='myMute2' style='width: 1em; color: red'></a>\n  <a id='myPitch2' style='width: 1em; color: red'></a>\n  <a id='myHelp'>?</a>`n\n  </div></div></div>`n`n\n  <a style='width: 1.5em'></a></div></div></div>`n`n\n<div id='myMask' class=\"mask\" onwheel=\"wheelEvent(event)\"></div>`n`n";
const ROW_TPL = "%mediaList%%foldr%<div id='entry%j%' class='entry-row' data-params='%type%,%start%,%dur%,%size%' onmouseenter='if (gesture) sel(%j%)' onmouseover='Param(%j%); thumb%j%.style.opacity=1'`n onmouseout=\"thumb%j%.style.opacity=0\"><div class=\"thumb-wrap\"><video id='thumb%j%' class='thumb2' onwheel='if (zoom > 1) wheelEvent(event)'`n %poster% preload=%preload% muted loop disableRemotePlayback type=\"video/mp4\"></video><video id=\"vid%j%\" style='display: none'`n src=%src% preload='none' type='video/mp4'></video>`n </div><div>%j%</div><div>%size%</div><div>%ext%</div><div>%date%</div><div>%durT%</div><div id='myFavicon%j%' class='favicon %favj%' style='position: relative; text-align: right; translate:1.6em 0.4em'>%favicon%</div><div class='title-cell'><textarea id=\"title%j%\" class='title' style='top:0.1em' autocomplete='off' onmouseenter='Param(%j%)'>`n %media_s%</textarea></div>%fo%</div>`n %caption%<span id='cues%j%' style='display: none'>%cues%</span>`n`n";
const GRID_TPL = "%mediaList%<div id=\"entry%j%\" class='entry' data-params='%type%,%start%,%dur%,%size%'>`n <span id='myFavicon%j%' onmouseenter='Param(%j%)' class='favicon %favj%'>%favicon%</span>`n <textarea id='title%j%' class='title' style='opacity:0.7' type='text'`n onmouseenter='Param(%j%)'>%media_s%</textarea>`n <div class=\"thumb-wrap\">`n <video id=\"thumb%j%\" class='thumb' onwheel='if (zoom > 1) wheelEvent(event)' onmouseenter=\"Param(%j%); if (gesture && !playing) sel(%j%)\"`n onmouseout=\"thumb.pause()\"`n %poster%`n preload=%preload% loop muted disableRemotePlayback type='video/mp4'></video></div>`n <video id=\"vid%j%\" style='display: none' src=%src% preload='none' type='video/mp4'></video>%noIndex%`n <span id='cues%j%' style='display: none'>%cues%</span></div>`n %caption%`n";

function ahkTrue(v) {
    if (v === undefined || v === null || v === false || v === '') return false;
    if (typeof v === 'number') return v !== 0;
    const s = String(v).trim();
    if (s === '' || /^[-+]?0+(\.0+)?$/.test(s)) return false;
    return true;
}

function expandAhk(str, vars) {
    str = String(str ?? '');
    let out = '';
    for (let i = 0; i < str.length; i++) {
        if (str[i] === '`' && i + 1 < str.length) {
            const e = str[i + 1];
            out += ({ n: '\n', r: '\r', t: '\t', '%': '%', '`': '`' }[e] || e);
            i++;
            continue;
        }
        if (str[i] === '%') {
            const j = str.indexOf('%', i + 1);
            if (j < 0) { out += str[i]; continue; }
            const name = str.slice(i + 1, j);
            if (/^[A-Za-z_]\w*$/.test(name)) {
                const v = vars[name];
                out += (v === undefined || v === null) ? '' : String(v);
                i = j;
                continue;
            }
            out += '%';
            continue;
        }
        out += str[i];
    }
    return out;
}

function loadSettings() {
    const iniPath = path.join(INCA, 'ini.ini');
    let raw = '';
    try { raw = fs.readFileSync(iniPath, 'utf8').replace(/^\uFEFF/, ''); } catch (e) {}
    const section = {};
    let cur = '';
    for (const line of raw.split(/\r?\n/)) {
        const s = line.trim();
        const sec = s.match(/^\[([^\]]+)\]$/);
        if (sec) { cur = sec[1]; continue; }
        const eq = line.indexOf('=');
        if (eq > 0 && cur) {
            if (!section[cur]) section[cur] = {};
            section[cur][line.slice(0, eq).trim()] = line.slice(eq + 1);
        }
    }
    const S = section.Settings || {};
    const pick = k => (S[k] === undefined || S[k] === 'ERROR') ? '' : S[k];
    let config = pick('config');
    let searchFolders = pick('searchFolders');
    let indexFolders = pick('indexFolders');
    let fol = pick('Fol');
    let search = pick('Search');
    let fav = pick('Fav');
    let music = pick('Music');
    fav = String(fav).split('|').join('|' + INCA + '\\');
    fav = INCA + '\\' + fav;
    music = String(music).split('|').join('|' + INCA + '\\');
    music = INCA + '\\' + music;
    const prof = PROFILE || '';
    fol = prof + '\\Pictures\\|' + prof + '\\Downloads\\|' + fol;
    return {
        config, searchFolders, indexFolders, fol, search, fav, music,
        sortList: 'Shuffle|Alpha|Length|Date|Size|Type|Reverse|Recurse|Video|Image|Audio|Fav|Playlist',
    };
}

function setting(config, key) {
    for (const field of String(config || '').split('|')) {
        const k = field.split('/')[0];
        if (A.inStr(k, key)) return field.split('/').slice(1).join('/');
    }
    return '';
}

// Phase 7 (switch Titles). GetBrowser() in ahk.ahk (Keith's, untouched) reads the folder back from the window title
// "Inca - <folder> - <browser>". Escape & and < so the browser shows the name literally, and tell whether that
// name survives GetBrowser's clean-up (names ending in a dash/space or containing " - Google Chrome" etc. do not).
function htmlText(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
function titleRoundTrips(folder) {
    let t = 'Inca - ' + folder + ' \u2014 Mozilla Firefox';				// same three RegExReplace + RegExMatch as GetBrowser()
    t = t.replace(/\s*[\-\u2013\u2014]\s*(Mozilla Firefox|Nightly|Firefox Developer Edition|Google Chrome|Microsoft[\u200B\s]*Edge|Opera|Brave).*$/i, '');
    t = t.replace(/\s*[\-\u2013\u2014]\s*(Profile \d+|Personal|and \d+ more pages?).*$/i, '');
    t = t.replace(/[\s\-\u2013\u2014]+$/, '');
    const m = /^Inca - \s*(.+)$/.exec(t);
    return !!m && m[1].trim() === String(folder);
}

function readAllFav() {
    const dest = path.join(INCA, 'fav', 'all fav.m3u');
    if (fs.existsSync(dest)) return A.fileRead(dest);
    // read-only stand-in: concatenate fav\*.m3u except History (do not write all fav.m3u)
    let out = '';
    const walk = (dir) => {
        let names = [];
        try { names = fs.readdirSync(dir); } catch (e) { return; }
        for (const name of names) {
            const full = path.join(dir, name);
            let st;
            try { st = fs.statSync(full); } catch (e) { continue; }
            if (st.isDirectory()) { walk(full); continue; }
            if (!/\.m3u$/i.test(name)) continue;
            if (A.inStr(full, '\\History.m3u') || A.inStr(full, '/History.m3u')) continue;
            out += A.fileRead(full);
        }
    };
    walk(path.join(INCA, 'fav'));
    return out;
}

function timeFmt(seconds) {
    const x = Number(seconds) || 0;
    const total = Math.floor(x);
    const pad = n => String(n).padStart(2, '0');
    if (x < 600) return Math.floor(total / 60) + ':' + pad(total % 60);
    if (x < 3600) return pad(Math.floor(total / 60)) + ':' + pad(total % 60);
    const d = new Date(2017, 0, 1, 0, 0, 0);
    d.setSeconds(d.getSeconds() + total);
    return d.getHours() + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function attr(s) {
    return String(s ?? '').split('&').join('&amp;').split('<').join('&lt;').split('"').join('&quot;');
}

function fileTimeStamp(p) {
    const st = fs.statSync(toLocal(p));
    const d = st.mtime;
    const pad = n => String(n).padStart(2, '0');
    return String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate()) +
        pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}

function daysBetweenStamp(stamp) {
    const p = String(stamp);
    const d = new Date(+p.slice(0, 4), +p.slice(4, 6) - 1, +p.slice(6, 8),
        +p.slice(8, 10) || 0, +p.slice(10, 12) || 0, +p.slice(12, 14) || 0);
    return Math.floor((Date.now() - d.getTime()) / 86400000);
}

function sizeK(p) {
    try { return Math.floor(fs.statSync(toLocal(p)).size / 1024); } catch (e) { return 0; }
}

function existsLocal(p) {
    try { return fs.existsSync(toLocal(p)); } catch (e) { return false; }
}

function readDur(filen) {
    return String(A.fileRead(path.join(INCA, 'cache', 'durations', filen + '.txt'))).trim();
}

function resolveLnk(input) {
    if (process.platform !== 'win32') return input;
    // best-effort; shadow logs a gap if this fails
    return input;
}

// AHK Round(x, 3) stringifies with exactly 3 decimals (24.020, 0.000, 21.300).
function formatStart(st) {
    const n = Math.round((Number(st) + Number.EPSILON) * 1000) / 1000;
    if (!Number.isFinite(n)) return '0.000';
    return n.toFixed(3);
}

// AHK continuation section defaults: RTrim (trailing spaces/tabs), LTrim (leading
// spaces/tabs), lines that then start with `;` are comments and are omitted
// (including any `n on that line), and Join is a single space.
function joinAhkContinuation(tpl) {
    const parts = [];
    for (let line of String(tpl).replace(/\r\n/g, '\n').split('\n')) {
        line = line.replace(/[ \t]+$/, '').replace(/^[ \t]+/, '');
        if (!line || line.charAt(0) === ';') continue;	// blank lines are omitted (not a Join space)
        parts.push(line);
    }
    return parts.join(' ');
}

const { execFileSync, execFile } = require('child_process');
const attribDirCache = new Map();

function parseAttribLine(line) {
    // "A    H          C:\path\file" or "     H                C:\hidden-dir"
    const m = String(line).match(/^(.*?)\s+([A-Za-z]:\\.*|\\\\[^\\].*)$/);
    if (!m) return null;
    return { flags: m[1].replace(/[^A-Za-z]/g, '').toUpperCase(), path: m[2].trim() };
}

function attribFlags(fullLocal) {
    if (process.platform !== 'win32') return '';
    const dir = path.dirname(fullLocal);
    const base = path.basename(fullLocal);
    let map = attribDirCache.get(dir);
    if (!map) {
        map = new Map();
        try {
            const out = execFileSync('cmd.exe', ['/d', '/c', 'attrib', '*'], {
                cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 20000
            });
            for (const line of String(out).split(/\r?\n/)) {
                const p = parseAttribLine(line);
                if (p) map.set(path.basename(p.path).toLowerCase(), p.flags);
            }
        } catch (e) {}
        attribDirCache.set(dir, map);
    }
    if (map.has(base.toLowerCase())) return map.get(base.toLowerCase());
    // attrib * often omits subdirectories; query the path itself (needed so we
    // do not recurse into hidden/system folders the way AHK Loop Files would skip them).
    try {
        const out = execFileSync('cmd.exe', ['/d', '/c', 'attrib', fullLocal], {
            encoding: 'utf8', windowsHide: true, timeout: 8000
        });
        const p = parseAttribLine(String(out).split(/\r?\n/).find(l => l.trim()) || '');
        const flags = p ? p.flags : '';
        map.set(base.toLowerCase(), flags);
        return flags;
    } catch (e) {
        return '';
    }
}

function fileIsHiddenOrSystem(fullLocal) {
    const f = attribFlags(fullLocal);
    return f.includes('H') || f.includes('S');
}

function execFileAsync(cmd, args, opts) {
    return new Promise((resolve, reject) => {
        execFile(cmd, args, opts, (err, stdout) => { if (err) reject(err); else resolve(stdout); });
    });
}

// Async attrib so a hung cmd.exe cannot block the event loop (and the compare timeout).
async function attribFlagsAsync(fullLocal) {
    if (process.platform !== 'win32') return '';
    const dir = path.dirname(fullLocal);
    const base = path.basename(fullLocal);
    let map = attribDirCache.get(dir);
    if (!map) {
        map = new Map();
        try {
            const out = await execFileAsync('cmd.exe', ['/d', '/c', 'attrib', '*'], {
                cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 2000
            });
            for (const line of String(out).split(/\r?\n/)) {
                const p = parseAttribLine(line);
                if (p) map.set(path.basename(p.path).toLowerCase(), p.flags);
            }
        } catch (e) {}
        attribDirCache.set(dir, map);
    }
    if (map.has(base.toLowerCase())) return map.get(base.toLowerCase());
    try {
        const out = await execFileAsync('cmd.exe', ['/d', '/c', 'attrib', fullLocal], {
            encoding: 'utf8', windowsHide: true, timeout: 2000
        });
        const p = parseAttribLine(String(out).split(/\r?\n/).find(l => l.trim()) || '');
        const flags = p ? p.flags : '';
        map.set(base.toLowerCase(), flags);
        return flags;
    } catch (e) {
        map.set(base.toLowerCase(), '');
        return '';
    }
}

async function fileIsHiddenOrSystemAsync(fullLocal) {
    const f = await attribFlagsAsync(fullLocal);
    return f.includes('H') || f.includes('S');
}

let testIncludeDirRoot = false;
function _setIncludeDirRoot(on) { testIncludeDirRoot = !!on; }

// AHK Loop, Files can yield the search folder itself as a no-ext "image"
// (DecodeExt("") is image via InStr) when Windows reports it as a file-like
// entry — a junction/symlink or a directory with size > 0. Pictures stayed
// at 2 entries; Downloads (often a redirected folder) gained the folder row.
function extraRootCandidate(entry) {
    const raw = String(entry || '');
    const trimmed = raw.replace(/[\\/]+$/, '');
    if (!trimmed) return null;
    const local = toLocal(trimmed);
    let st;
    try { st = fs.lstatSync(local); } catch (e) { return null; }
    if (!(st.isDirectory() || st.isSymbolicLink())) return null;
    if (process.platform !== 'win32' && !testIncludeDirRoot) return null;
    if (!testIncludeDirRoot && !(st.size > 0 || st.isSymbolicLink())) return null;
    return { local, win: asWin(trimmed) };
}

function extraRootFile(entry) {
    const c = extraRootCandidate(entry);
    if (!c) return null;
    if (fileIsHiddenOrSystem(c.local)) return null;
    return c.win;
}

// Async twin for createListAsync. The sync version ran `attrib *` in the PARENT folder (the user profile
// for Downloads) with execFileSync: up to 28s with the whole server frozen on a cold start.
// Here: one async `attrib "<folder>"`, 1.5s cap, and it runs alongside the file walk.
const rootAttrCache = new Map();
async function extraRootFileAsync(entry) {
    const c = extraRootCandidate(entry);
    if (!c) return null;
    if (process.platform !== 'win32') return testIncludeDirRoot ? c.win : null;
    let f = rootAttrCache.get(c.local);
    if (f === undefined) {
        f = '';
        try {
            const out = await execFileAsync('cmd.exe', ['/d', '/c', 'attrib', c.local], { encoding: 'utf8', windowsHide: true, timeout: 1500 });
            const p = parseAttribLine(String(out).split(/\r?\n/).find(l => l.trim()) || '');
            f = p ? p.flags : '';
        } catch (e) {}
        rootAttrCache.set(c.local, f);
    }
    return (f.includes('H') || f.includes('S')) ? null : c.win;
}

// Live hit count for the page (popup / list size): search hits are counted while the folders are walked (a file name that
// holds every term), then the real list takes over. Throttled to one update per ~40 ms so it costs nothing.
function scanTick(state, n, force) {
    if (!state || !state.onScan) return;
    const now = Date.now();
    if (!force && state._scanT && now - state._scanT < 40) return;
    state._scanT = now;
    try { state.onScan(n); } catch (e) {}
}
function walkHit(state, name) {
    if (!state || !state.onScan || !state.searchTerm || state.playlist) return;
    const base = String(name).replace(/\.[^.]*$/, '');
    for (const term of String(state.searchTerm).split('+')) if (term && !A.inStr(base, term)) return;
    state.walkHits = (state.walkHits || 0) + 1;
    scanTick(state, state.walkHits);
}

function listFiles(dirWin, recurse) {
    let dir = toLocal(dirWin);
    if (dir.endsWith(path.sep) || dir.endsWith('/') || dir.endsWith('\\')) dir = dir.slice(0, -1);
    const out = [];
    const walk = (d) => {
        let names;
        try { names = fs.readdirSync(d); } catch (e) { return; }
        names.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
        for (const name of names) {
            if (name === '.' || name === '..') continue;
            const full = path.join(d, name);
            let st;
            try { st = fs.lstatSync(full); } catch (e) { continue; }
            if (fileIsHiddenOrSystem(full)) continue;
            if (st.isDirectory()) {
                if (recurse && name[0] !== '.') walk(full);
                continue;
            }
            if (name[0] === '.' || name === 'desktop.ini' || name === 'Thumbs.db') continue;
            if (st.isFile() && st.size > 0) out.push(full);
        }
    };
    walk(dir);
    return out;
}

function yieldTick() { return new Promise(r => setImmediate(r)); }

// Test hook: shadow latency. delayMs>0 waits that long at the start of createListAsync.
// block=true busy-waits (old shadow behaviour); block=false uses setTimeout so the event loop stays free.
let testWalkDelay = 0;
let testWalkBlock = false;
function _setWalkDelay(ms, block) {
    testWalkDelay = Number(ms) || 0;
    testWalkBlock = !!block;
}

function cancelled(state) { return !!(state && typeof state.cancelled === 'function' && state.cancelled()); }

function throwIfCancelled(state) {
    if (cancelled(state)) {
        const err = new Error('shadow-cancelled');
        err.code = 'SHADOW_CANCELLED';
        throw err;
    }
}

const WALK_TTL_MS = 30000;
const walkCache = new Map();		// key -> { files, t }
const hiddenCache = new Map();		// key -> { set, t }
function _clearWalkCache() { walkCache.clear(); hiddenCache.clear(); }

function walkCacheKey(dir, recurse) {
    const n = path.resolve(dir);
    return (recurse ? 'R:' : 'P:') + (process.platform === 'win32' ? n.toLowerCase() : n);
}

function normHiddenPath(p) {
    let s = path.resolve(String(p || '')).replace(/\//g, '\\');
    if (s.endsWith('\\') && !/^[A-Za-z]:\\$/.test(s)) s = s.slice(0, -1);
    return process.platform === 'win32' ? s.toLowerCase() : s;
}

async function hiddenPathsForRoot(root, recurse, state) {
    if (process.platform !== 'win32') return new Set();
    const key = walkCacheKey(root, recurse);
    const hit = hiddenCache.get(key);
    if (hit && (Date.now() - hit.t) < WALK_TTL_MS) return hit.set;
    throwIfCancelled(state);
    const q = String(root).replace(/"/g, '');
    const flags = recurse ? '/s /b' : '/b';
    const script = 'dir ' + flags + ' /a:h "' + q + '" 2>nul & dir ' + flags + ' /a:s "' + q + '" 2>nul';
    const set = new Set();
    try {
        const out = await execFileAsync('cmd.exe', ['/d', '/c', script], {
            encoding: 'utf8', windowsHide: true, timeout: 8000, maxBuffer: 64 * 1024 * 1024,
            cwd: recurse ? undefined : q
        });
        for (const raw of String(out || '').split(/\r?\n/)) {
            const line = raw.trim();
            if (!line) continue;
            const full = (path.isAbsolute(line) || /^[A-Za-z]:[\\/]/.test(line)) ? line : path.join(root, line);
            set.add(normHiddenPath(full));
        }
    } catch (e) {}
    hiddenCache.set(key, { set, t: Date.now() });
    return set;
}

async function listFilesAsync(dirWin, recurse, state) {
    let dir = toLocal(dirWin);
    if (dir.endsWith(path.sep) || dir.endsWith('/') || dir.endsWith('\\')) dir = dir.slice(0, -1);
    const key = walkCacheKey(dir, recurse);
    const hit = walkCache.get(key);
    if (hit && (Date.now() - hit.t) < WALK_TTL_MS) return hit.files.slice();

    const hidden = await hiddenPathsForRoot(dir, recurse, state);
    const cand = [];
    let n = 0;
    async function walk(d) {
        throwIfCancelled(state);
        let ents;
        try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { return; }
        ents.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        const subdirs = [];
        for (const ent of ents) {
            const name = ent.name;
            if (name === '.' || name === '..') continue;
            const full = path.join(d, name);
            if (hidden.size && hidden.has(normHiddenPath(full))) continue;
            if (ent.isDirectory()) {
                if (recurse && name[0] !== '.') subdirs.push(full);
                continue;
            }
            if (name[0] === '.' || name === 'desktop.ini' || name === 'Thumbs.db') continue;
            if (ent.isFile()) { cand.push(full); walkHit(state, name); }
        }
        if ((n++ % 20) === 0) await yieldTick();
        for (const sub of subdirs) await walk(sub);
    }
    await walk(dir);
    if (state && state.walkHits) scanTick(state, state.walkHits, true);

    const out = [];
    for (let i = 0; i < cand.length; i += 200) {
        throwIfCancelled(state);
        const chunk = cand.slice(i, i + 200);
        const sts = await Promise.all(chunk.map(f => fs.promises.lstat(f).then(st => st, () => null)));
        for (let j = 0; j < chunk.length; j++) {
            const st = sts[j];
            if (st && st.isFile() && st.size > 0) out.push(chunk[j]);
        }
        await yieldTick();
    }
    if (!cancelled(state)) walkCache.set(key, { files: out.slice(), t: Date.now() });
    return out;
}

function folderNameFromPath(p) {
    const parts = String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/);
    return parts[parts.length - 1] || '';
}

function parentFolderName(searchEntry) {
    // SplitPath, A_LoopField,, fold  then SplitPath, fold,,,, fold
    // Do not strip a trailing slash first: AHK SplitPath on "C:\Pictures\"
    // yields OutDir "C:\Pictures", then the folder name "Pictures".
    const s = asWin(searchEntry);
    return A.splitPath(A.splitPath(s).dir).nameNoExt;
}

function sortEntries(list, options) {
    if (!list) return '';
    const lines = String(list).split('\r\n');
    const random = /Random/i.test(options);
    const reverse = !random && (/(?:^|\s)R(?:\s|$)/.test(options) || options.trim() === 'R' || / R /.test(' ' + options + ' '));
    const numeric = /(?:^|\s)N(?:\s|$)/.test(options);
    const bySlash = options.includes('\\');
    const keyOf = s => {
        if (bySlash) {
            const i = s.lastIndexOf('\\');
            return i >= 0 ? s.slice(i + 1) : s;
        }
        return s;
    };
    if (random) {
        for (let i = lines.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = lines[i]; lines[i] = lines[j]; lines[j] = tmp;
        }
        return lines.join('\r\n');
    }
    const lower = s => String(s).replace(/[A-Z]/g, c => c.toLowerCase());
    lines.sort((a, b) => {
        const ka = keyOf(a), kb = keyOf(b);
        if (numeric) {
            const na = parseFloat(ka), nb = parseFloat(kb);
            const aN = Number.isFinite(na) && /^\s*[-+]?\d/.test(ka);
            const bN = Number.isFinite(nb) && /^\s*[-+]?\d/.test(kb);
            if (aN && bN && na !== nb) return na - nb;
        }
        const la = lower(ka), lb = lower(kb);
        return la < lb ? -1 : la > lb ? 1 : (ka < kb ? -1 : ka > kb ? 1 : 0);
    });
    if (reverse) lines.reverse();
    return lines.join('\r\n');
}

function spool(state, input, count, start, fold) {
    const { toggles, searchTerm, sort, filt, playlist, allFav } = state;
    if (A.splitPath(input).ext.toLowerCase() === 'lnk') input = resolveLnk(input);
    const sp = A.splitPath(input);
    const ex = sp.ext, filen = sp.nameNoExt;
    const med = A.decodeExt(ex);
    if (!med) return '';
    if (A.inStr(toggles, 'Video') && med !== 'video') return '';
    if (A.inStr(toggles, 'Image') && med !== 'image') return '';
    if (A.inStr(toggles, 'Audio') && med !== 'audio') return '';
    if (searchTerm) {
        const parts = String(searchTerm).split('+');
        for (const term of parts) {
            if (term && !A.inStr(filen, term)) return '';
        }
    }
    let listId = state.listSize;
    if (sort === 'Type') listId = ex;
    if (sort === 'Alpha') {
        const win = asWin(input);
        const pos = win.lastIndexOf('\\');
        const first = win.slice(pos + 1, pos + 2);		// StringMid after last \, 1 char
        const f = Number(filt) || 0;
        const lo = s => String(s).replace(/[A-Z]/g, c => c.toLowerCase());
        if (!A.inStr(toggles, 'Reverse') && ahkTrue(filt) && sort === 'Alpha' && lo(first) < lo(String.fromCharCode(f + 64)))
            return '';
        else if (A.inStr(toggles, 'Reverse') && ahkTrue(filt) && sort === 'Alpha' && lo(first) > lo(String.fromCharCode(f + 63)))
            return '';
    } else if (sort === 'Date') {
        if (!existsLocal(input)) return '';
        listId = fileTimeStamp(input);
        const sort_date = daysBetweenStamp(listId);
        const f = Number(filt) || 0;
        if (!A.inStr(toggles, 'Reverse') && ahkTrue(filt) && sort_date / 30 < f) return '';
        else if (A.inStr(toggles, 'Reverse') && ahkTrue(filt) && sort_date / 30 > f) return '';
    } else if (sort === 'Size') {
        listId = sizeK(input);
        const f = Number(filt) || 0;
        if (!A.inStr(toggles, 'Reverse') && ahkTrue(filt) && listId < f * 10000) return '';
        else if (A.inStr(toggles, 'Reverse') && ahkTrue(filt) && listId > f * 10000) return '';
    } else if (sort === 'Length') {
        listId = readDur(filen) || 0;
        const f = Number(filt) || 0;
        if (!A.inStr(toggles, 'Reverse') && ahkTrue(filt) && Number(listId) / 60 < f) return '';
        else if (A.inStr(toggles, 'Reverse') && ahkTrue(filt) && Number(listId) / 60 > f) return '';
    }
    if (A.inStr(toggles, 'Fav') && !A.inStr(allFav, filen)) return '';
    state.listSize += 1;
    if (state.onScan) {								// non-search folders: every 1000; search through playlists: every hit (throttled); folder searches were counted while walking
      if (state.searchTerm && state.playlist) scanTick(state, state.listSize);
      else if (!state.searchTerm && !(state.listSize % 1000)) scanTick(state, state.listSize, true)}
    let st = start;
    if (!playlist) {
        st = 0;
        const dur = readDur(filen);
        if (dur && med === 'video') {
            const d = Number(dur) || 0;
            if (d > 61) st = 20.1 + (4 * (d - 20) / 200);
            else st = 4 * d / 200;
        }
    }
    const stStr = formatStart(st);
    const win = asWin(input);
    return listId + '/' + win + '/' + med + '/' + stStr + '/' + fold + '\r\n';
}

// Same file? NTFS is case-blind and the ini may spell a playlist differently from the file name (all fav.m3u is
// written by Inca itself, in lower case, while the ini entry was typed by hand), so compare without case.
function samePath(a, b) {
    return path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();
}

function createList(state) {
    let searchPath = state.searchPath;
    if (!searchPath) searchPath = state.path;
    let path_ = state.path;
    if (path_ && !existsLocal(path_)) {
        if (state.searchTerm) path_ = state.searchTerm + '\\';
        else path_ = (PROFILE || '') + '\\Pictures\\';
        state.path = path_;
    }
    let list = '';
    state.listSize = 0;
    state.walkHits = 0;
    const recurse = A.inStr(state.toggles, 'Recurse') || state.searchTerm;
    if (state.playlist) {
        const folders = [path.join(INCA, 'fav'), path.join(INCA, 'music'), path.join(INCA, 'cache', 'temp')];
        for (const f of folders) {
            let names = [];
            try { names = fs.readdirSync(f); } catch (e) { continue; }
            for (const name of names) {
                if (!/\.m3u$/i.test(name)) continue;
                const full = path.join(f, name);
                if (state.searchTerm && A.inStr(name, '-history.m3u')) continue;
                if (!state.searchTerm && !samePath(full, toLocal(state.playlist))) continue;
                if (state.searchTerm && samePath(full, path.join(INCA, 'fav', 'all fav.m3u'))) continue;
                const fold = A.splitPath(asWin(full)).nameNoExt;
                const str = A.fileRead(full);
                let idx = 0;
                for (const line of str.split(/\r?\n/)) {
                    idx++;
                    if (!line) continue;
                    const source = line.split('|')[0];
                    const start = line.split('|')[1];
                    if (source.slice(0, 1) === '#') continue;
                    if (!state.searchTerm || A.inStr(source, state.searchTerm))
                        list += spool(state, source, idx, start, fold);
                }
            }
        }
    } else {
        for (const entry of String(searchPath || path_ || '').split('|')) {
            if (!entry) continue;
            const fold = parentFolderName(entry);
            const files = listFiles(entry, recurse);
            const root = extraRootFile(entry);
            if (root) files.unshift(root);
            let idx = 0;
            for (const full of files) {
                idx++;
                if (state.listSize >= 350000) break;
                list += spool(state, asWin(full), idx, state.start, fold);
            }
        }
    }
    if (list.endsWith('\r\n')) list = list.slice(0, -2);		// StringTrimRight, list, 2
    let sort = state.sort;
    if (A.inStr(state.playlist, '\\cache\\temp\\') || A.inStr(state.playlist, '/cache/temp/'))
        sort = 'Playlist';
    let reverse = '';
    if (A.inStr(state.toggles, 'Reverse') && sort !== 'Date' && sort !== 'Playlist') reverse = 'R';
    if (!A.inStr(state.toggles, 'Reverse') && (sort === 'Date' || sort === 'Playlist')) reverse = 'R';
    if (A.inStr(state.playlist, '-history.m3u')) reverse = '';
    if (sort === 'Playlist' && !state.playlist) sort = 'Shuffle';
    state.sort = sort;
    if (sort === 'Type') list = sortEntries(list, reverse + ' Z');
    else if (sort !== 'Shuffle') list = sortEntries(list, reverse + ' Z N');
    if (sort === 'Shuffle') list = sortEntries(list, 'Random Z');
    if (sort === 'Alpha' && state.playlist) list = sortEntries(list, reverse + ' Z \\');
    return list;
}

async function createListAsync(state) {
    const delay = testWalkDelay || Number(process.env.INCA_SHADOW_WALK_DELAY || 0) || 0;
    if (delay) {
        if (testWalkBlock) { const t0 = Date.now(); while (Date.now() - t0 < delay) {} }
        else await new Promise(r => setTimeout(r, delay));
    }
    throwIfCancelled(state);
    let searchPath = state.searchPath;
    if (!searchPath) searchPath = state.path;
    let path_ = state.path;
    if (path_ && !existsLocal(path_)) {
        if (state.searchTerm) path_ = state.searchTerm + '\\';
        else path_ = (PROFILE || '') + '\\Pictures\\';
        state.path = path_;
    }
    let list = '';
    state.listSize = 0;
    state.walkHits = 0;
    const recurse = A.inStr(state.toggles, 'Recurse') || state.searchTerm;
    if (state.playlist) {
        const folders = [path.join(INCA, 'fav'), path.join(INCA, 'music'), path.join(INCA, 'cache', 'temp')];
        for (const f of folders) {
            let names = [];
            try { names = await fs.promises.readdir(f); } catch (e) { continue; }
            let n = 0;
            for (const name of names) {
                if (!/\.m3u$/i.test(name)) continue;
                const full = path.join(f, name);
                if (state.searchTerm && A.inStr(name, '-history.m3u')) continue;
                if (!state.searchTerm && !samePath(full, toLocal(state.playlist))) continue;
                if (state.searchTerm && samePath(full, path.join(INCA, 'fav', 'all fav.m3u'))) continue;
                const fold = A.splitPath(asWin(full)).nameNoExt;
                const str = A.fileRead(full);
                let idx = 0;
                for (const line of str.split(/\r?\n/)) {
                    idx++;
                    if (!line) continue;
                    const source = line.split('|')[0];
                    const start = line.split('|')[1];
                    if (source.slice(0, 1) === '#') continue;
                    if (!state.searchTerm || A.inStr(source, state.searchTerm))
                        list += spool(state, source, idx, start, fold);
                    throwIfCancelled(state);
                    if (++n % 40 === 0) await yieldTick();
                }
            }
        }
    } else {
        for (const entry of String(searchPath || path_ || '').split('|')) {
            if (!entry) continue;
            const fold = parentFolderName(entry);
            throwIfCancelled(state);
            const t0 = Date.now();
            const rootP = extraRootFileAsync(entry);
            const files = await listFilesAsync(entry, recurse, state);
            const root = await rootP;
            state.walkMs = Date.now() - t0;
            if (root) files.unshift(root);
            let idx = 0;
            for (const full of files) {
                idx++;
                if (state.listSize >= 350000) break;
                list += spool(state, asWin(full), idx, state.start, fold);
                throwIfCancelled(state);
                if (idx % 40 === 0) await yieldTick();
            }
        }
    }
    if (list.endsWith('\r\n')) list = list.slice(0, -2);
    let sort = state.sort;
    if (A.inStr(state.playlist, '\\cache\\temp\\') || A.inStr(state.playlist, '/cache/temp/'))
        sort = 'Playlist';
    let reverse = '';
    if (A.inStr(state.toggles, 'Reverse') && sort !== 'Date' && sort !== 'Playlist') reverse = 'R';
    if (!A.inStr(state.toggles, 'Reverse') && (sort === 'Date' || sort === 'Playlist')) reverse = 'R';
    if (A.inStr(state.playlist, '-history.m3u')) reverse = '';
    if (sort === 'Playlist' && !state.playlist) sort = 'Shuffle';
    state.sort = sort;
    if (sort === 'Type') list = sortEntries(list, reverse + ' Z');
    else if (sort !== 'Shuffle') list = sortEntries(list, reverse + ' Z N');
    if (sort === 'Shuffle') list = sortEntries(list, 'Random Z');
    if (sort === 'Alpha' && state.playlist) list = sortEntries(list, reverse + ' Z \\');
    return list;
}

function writeUtf8Bom(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = String(text).replace(/(?<!\r)\n/g, '\r\n');
    fs.writeFileSync(file, '\uFEFF' + body, 'utf8');
}

let noIndex = '';							// AHK mediaList: undeclared, leaks between items in the same run

function mediaList(state, j, input, start, fold) {
    let poster = '';
    if (A.inStr(state.transcoding, input) || (state.transcoding && A.inStr(input, 'temp_')))
        input = '';
    const sp0 = A.splitPath(asWin(input));
    const ext = (sp0.ext || '').toLowerCase();
    const media = sp0.nameNoExt;
    const type = state._type || A.decodeExt(ext);
    const srcPath = input;
    let thumb = '';
    if (existsLocal(input) && input) thumb = srcPath;

    let fo = '';
    if (state.searchTerm || A.inStr(state.toggles, 'Recurse'))
        fo = "<div style='overflow: hidden; text-overflow: ellipsis; width: 8em'>" + fold + '</div>';

    let dur = readDur(media);
    const durT = timeFmt(dur);
    if (type === 'document' || type === 'image' || !dur) dur = 0;

    const cues = A.fileRead(path.join(INCA, 'cache', 'cues', media + '.txt'));
    let favicon = '&#8203';
    const x = media + '.' + ext;
    if (!state.playlist) {
        if (state._favSrc !== state.allFav) {			// lower-case the fav lines once per render, not once per entry (was seconds on big pages)
            state._favSrc = state.allFav;
            state._favLines = String(state.allFav || '').split(/\r?\n/).map(l => ({ l, k: A.lowerAZ(l) }));
        }
        const xk = A.lowerAZ(x);
        for (const e of state._favLines) {
            if (e.k.includes(xk)) {
                favicon = '&#x2764';
                start = (e.l.split('|')[1] ?? start);
                break;
            }
        }
    }
    const seek = (Math.round((Number(start) || 0) * 10) / 10).toFixed(1);   // AHK Round(x,1) keeps one decimal: 24.0
    if (type === 'video') {
        const favPoster = path.join(INCA, 'cache', 'posters', media + ' ' + seek + '.jpg');
        const defPoster = path.join(INCA, 'cache', 'posters', media + '.jpg');
        if (existsLocal(favPoster)) thumb = favPoster;
        else if (existsLocal(defPoster)) thumb = defPoster;
        else thumb = path.join(INCA, 'cache', 'icons', 'no link.png');
    }
    let size = sizeK(srcPath);
    if (type === 'document') size = Math.round(size);
    else if (size < 9900) size = (Math.round((size / 1000) * 10) / 10).toFixed(1);   // AHK Round(x,1): 2.0 not 2
    else size = Math.round(size / 1000);

    let date = 'today';
    if (existsLocal(srcPath)) {
        const stamp = fileTimeStamp(srcPath);
        const sort_date = daysBetweenStamp(stamp);
        const years = Math.floor(sort_date / 365);
        if (years) date = years + ' y';
        else if (sort_date) date = sort_date + ' d';
    }

    if (type === 'audio' || type === 'm3u')
        thumb = path.join(INCA, 'cache', 'icons', 'music.png');
    if (type === 'document' || A.inStr(media, '-history'))
        thumb = path.join(INCA, 'cache', 'icons', 'ebook.png');
    if (type === 'document' && ahkTrue(state.listView))
        thumb = '';

    let preload = "'auto'";
    poster = '';
    if (thumb && existsLocal(thumb)) {
        preload = "'none'";
        let t = asWin(thumb).split('%').join('%25').split('#').join('%23');
        poster = t;
    }
    start = formatStart(start);

    let data = '';
    if (ext === 'txt') data = srcPath;
    else if (existsLocal(path.join(INCA, 'cache', 'srt', media + '.srt')))
        data = INCA.replace(/\\/g, '/') + '/cache/srt/' + media + '.srt';
    if (existsLocal(path.join(INCA, 'cache', 'json', media + '.json')))
        data = INCA.replace(/\\/g, '/') + '/cache/json/' + media + '.json';
    if (data) favicon = favicon + ' &#169';
    if (!existsLocal(srcPath)) noIndex = "<span class='warning'>disk ?</span>";
    let src = asWin(srcPath);
    src = src.split('%').join('%25').split('#').join('%23');
    data = String(data).split('%').join('%25').split('#').join('%23');
    const media_s = String(media).split("'").join('&apos;');
    if (!Number(size)) size = 0;   // AHK: "0.0" counts as zero
    src = '"' + SERVER + src + '"';
    poster = 'poster = "' + SERVER + poster + '"';
    data = '"' + SERVER + data + '"';
    const favj = existsLocal(path.join(INCA, 'cache', 'json', media + '.json')) ? 'fj' : '';
    const caption = '<pre id="dat' + j + '" style=\'display: none\' type="text/plain" data=' + data + '></pre>\n';

    const vars = {
        mediaList: '', foldr: '', j, type, start, dur, size,
        poster, preload, src, favicon, favj, media_s, fo, caption, cues, noIndex,
        ext, date, durT, fold,
    };
    // caption and cues are inserted via %caption% / %cues% in the templates
    vars.caption = caption;
    const tpl = ahkTrue(state.listView) ? ROW_TPL : GRID_TPL;
    // templates already start with %mediaList%...
    state.mediaList = (state.mediaList || '') + expandAhk(tpl, vars);		// the template's own %mediaList% is empty now: append, don't re-copy the whole page per entry
}

function discoverSubfolders(state) {
    let subfolders = state.subfolders || '';
    let showSubs = '';
    const x = (state.folder || '') + '\\';
    if (A.inStr(state.fol, x) || state.playlist) showSubs = '';
    if (A.inStr(subfolders, x)) showSubs = 'true';
    if (A.inStr(state.fol, x) || A.inStr(subfolders, x)) {
        if (!showSubs) subfolders = '';
        let newSubs = '';
        const dir = toLocal(state.path);
        let names = [];
        try { names = fs.readdirSync(dir); } catch (e) { names = []; }
        for (const name of names) {
            const full = path.join(dir, name);
            try { if (!fs.statSync(full).isDirectory()) continue; } catch (e) { continue; }
            if (name[0] === '.') continue;
            const win = asWin(full) + '\\';
            if (!A.inStr(subfolders, win)) newSubs += win + '|';
        }
        subfolders = (newSubs + subfolders).replace(/^\|+|\|+$/g, '');
    }
    if (state.playlist || state.searchTerm) subfolders = '';
    if (A.inStr(state.fol, x)) showSubs = '';
    state.subfolders = subfolders;
    state.showSubs = showSubs;
}

function renderPage(state, list) {
    if (!state.path) return { htm: '', mediaList: '', skipped: 'no-path' };
    if (!ahkTrue(state.index)) state.index = 0;
    state.mediaList = '';
    noIndex = '';
    const pathParts = String(state.path).split('\\').filter(Boolean);
    let heading = pathParts[pathParts.length - 1] || '';
    // str[str.MaxIndex()-1] — last segment if path has trailing slash was already in MaxIndex-1
    // AHK: str := StrSplit(path, "\"), heading := str[str.MaxIndex()-1]
    // For "C:\Videos\" SplitPath-like: trailing empty element, MaxIndex-1 is Videos. Good if we don't filter empties...
    const rawParts = String(state.path).split('\\');
    heading = rawParts[rawParts.length - 2] !== undefined && rawParts[rawParts.length - 1] === ''
        ? rawParts[rawParts.length - 2]
        : rawParts[rawParts.length - 1];
    if (state.searchTerm) heading = '';
    if (state.playlist) heading = A.splitPath(asWin(state.playlist)).nameNoExt;
    let lastIndex = state.command === 'More' ? (Number(state.value) || 0) - 1 : 0;
    let page;
    if (Number(state.index) > 32) page = Number(state.index);
    else if (state.folder === 'History') page = 300;
    else page = 32;
    const lines = String(list || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.replace(/\r$/, '') !== '');
    let n = 0;
    for (const line of lines) {
        n++;
        if (!(n > lastIndex && n < lastIndex + page + 1)) continue;
        const item = line.replace(/\r$/, '').split('/');
        const src = item[1] || '';
        const typ = item[2] || '';
        const seek = item[3];
        const fold = item[4] || '';
        state._type = typ;
        // shadow: do not Index() and do not append -history.m3u / History()
        try { mediaList(state, n, src, seek, fold); }
        catch (e) {								// one odd entry (a 5000-line playlist has them) must not blank the page
            try { fs.appendFileSync(path.join(INCA, 'cache', 'apps', 'node-nav-error.log'), new Date().toLocaleString('sv') + '\trender entry ' + n + '\t' + String(src) + '\t' + String((e && e.stack) || e).replace(/\r?\n/g, ' | ') + '\r\n'); } catch (e2) {}
        }
    }
    if (state.command === 'More') {
        if (lastIndex + page >= state.listSize || !state.mediaList) {
            // lastIndex := listSize  (AHK memory only)
        }
        return { htm: '', mediaList: state.mediaList, more: true };
    }
    discoverSubfolders(state);
    const title = state.safeTitle ? htmlText(state.folder) : state.folder;	// Phase 7 Titles: the tab title shows exactly the folder name
    let typ = 'Type';
    if (A.inStr(state.toggles, 'Fav')) typ = 'Fav';
    else if (A.inStr(state.toggles, 'Audio')) typ = 'Audio';
    else if (A.inStr(state.toggles, 'Image')) typ = 'Image';
    else if (A.inStr(state.toggles, 'Video')) typ = 'Video';
    let lit = '';
    if (state.searchTerm) lit += 'Search ';
    if (A.inStr(state.toggles, 'Recurse')) lit += 'Sub ';
    if (!state.playlist && A.inStr(state.fol, state.folder)) lit += 'Fol ';
    else if (state.playlist && A.inStr(state.path, '\\music\\')) lit += 'Music ';
    else if (state.playlist && A.inStr(state.path, '\\fav\\')) lit += 'Fav ';
    const pl = !state.playlist ? '' : (A.inStr(state.path, '\\music\\') ? '&#x266B;' : '&#10084;');
    let scroll = 'Fol';
    let st = '';
    if (state.searchTerm) {
        st = String(state.searchTerm).split('#').join('%23').split("'").join('&apos;');
        scroll = 'Fol';
    } else if (Number(state.silent) !== 999) {
        if (A.inStr(state.path, '\\inca\\fav\\')) scroll = 'Fav';
        if (A.inStr(state.path, '\\inca\\music\\')) scroll = 'Music';
        if (state.showSubs) scroll = 'Sub';
    }
    let x = String(state.searchTerm || '').slice(0, 1).toUpperCase();
    if (/^[A-Z]$/.test(x) && state.searchTerm) scroll = 'my' + x;

    const pdMusic = attr(state.music), pdSub = attr(state.subfolders), pdFol = attr(state.fol);
    const pdFav = attr(state.fav), pdSearch = attr(state.search), pdCur = attr(state.folder);
    const pdTerm = attr(state.searchTerm);
    let add = '', subs = '';
    if (state.searchTerm && !A.inStr(state.search, state.searchTerm + '|')) add = '&#xFF0B;';
    if (state.subfolders) subs = '&#x1F5C1;';
    const folder_s = String(state.folder || '').split("'").join('&apos');	// no semicolon, as AHK
    const mute = ahkTrue(Number(setting(state.config, 'Mute')) * 1) ? 'yes' : 'no';
    const wheelDir = ahkTrue(Number(setting(state.config, 'WheelDir')) * 1) ? 1 : -1;
    const keepSelected = state.command === 'View' ? (state.selected || state.keepSelected || '') : (state.keepSelected || '');

    const vars = {
        sort: state.sort || '', toggles: state.toggles || '', listView: state.listView || 0,
        playlist: state.playlist || '', path: state.path || '', searchPath: state.searchPath || '',
        searchTerm: state.searchTerm || '', subfolders: state.subfolders || '', defPause: state.defPause || 0,
        title, folder_s, wheelDir, mute, filt: state.filt || 0, keepSelected,
        index: state.index || 0, listSize: state.listSize || 0, scroll, server: SERVER, inca: INCA,
        lit, heading, st, lastSearch: state.lastSearch || '', add, subs, pl, type: typ,
        pdMusic, pdSub, pdFol, pdFav, pdSearch, pdCur, pdTerm, mediaList: state.mediaList || '',
    };
    let header = expandAhk(HEADER_TPL, vars);
    // AHK continuation: default RTrim + LTrim, drop `;` comments, Join with a space.
    // `n still becomes a newline in expandAhk. Auto-concat after body adds the same Join space.
    let body = expandAhk(BODY1_TPL, vars) + ' ' + expandAhk(joinAhkContinuation(CHROME_TPL), vars);
    header = header.split('\\').join('/');
    body = body.split('\\').join('/');
    const script = expandAhk(
        '<script src="%server%%inca%/cache/apps/pitch.js"></script>\n' +
        '<script src="%server%%inca%/cache/apps/osk.js"></script>\n' +
        '<script src="%server%%inca%/java.js"></script>\n', vars);
    const htm = header + body + script + '\n</body>\n</html>\n';
    return { htm, mediaList: state.mediaList || '', header, body, script, more: false };
}

function tabStateFromHeader(folder) {
    const parsed = parseTabSettings(folder);
    if (parsed == null) return null;
    return parsed;
}

module.exports = {
    loadSettings, setting, readAllFav, htmlText, titleRoundTrips, timeFmt, attr, createList, createListAsync, spool, renderPage,
    mediaList, sortEntries, expandAhk, writeUtf8Bom, listFiles, listFilesAsync, ahkTrue, daysBetweenStamp, fileTimeStamp,
    parentFolderName, _setWalkDelay, _setIncludeDirRoot, _clearWalkCache, formatStart, joinAhkContinuation, extraRootFile, extraRootFileAsync,
};
