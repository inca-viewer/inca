// Help page, served by Node at GET /help, in the same presentation as /setup (fixed panel + bottom bar, live theme from css.css).
// The ? icon (myHelp in java.js) opens it in the same tab; the Back button returns to the folder page.
const { INCA } = require('./paths');

const art = (title, lines) =>
    '<article><h4>' + title + '</h4><ul>' + lines.map(l => '<li>' + l + '</li>').join('\n') + '</ul></article>\n';
const group = (title, extra) => '<h3 class="group' + (extra || '') + '">' + title + '</h3>\n';

const BODY =
    group('Not playing') +
    '<div class="lead-row">\n' +
    art('Click', [
        'over thumb, play media',
        'over title, open captions editor from player start',
        'over title, mouse right, play from last caption',
        'over title, mouse right then left, play from selected caption',
        'over thumb sheet, play from thumb',
        'over thumb seekbar, play from seekbar time',
        'over folder, selected items, move items to folder',
        'over ribbon, reverse filter, date, duration',
        'while drag, select items',
        'while wheel, zoom all thumbs',
        'right click, open context menu (leave it, menu closes and saves)',
        'YouTube page, Share, copy, download the clip'
    ]) +
    '<div class="mouse-box"><img class="logo" src="/inca/cache/icons/mouse.png" alt="mouse" onerror="this.parentElement.hidden=true"></div>\n</div>\n' +
    art('Long click', [
        'over thumb, pop thumb out of page flow',
        'and wheel, zoom',
        'over title, rename title',
        'over text or search box, on screen keyboard',
        'over selected text, find matching pc files',
        'over search box, exact word match',
        'over folders, open folder in Windows Explorer',
        'over captions symbol ©, open caption file in notepad',
        'over text file, open in notepad',
        'over folder, selected items, copy items to folder',
        'in playlist, selected items, move to new position'
    ]) +
    art('Double click', ['over video thumb, show 6 × 6 thumb sheet', 'over thumb sheet, return to previous time']) +
    art('Middle click', ['cycle thumb / list / sheet view', 'over folder, open in new tab']) +
    art('Back click', [
        'close osk, popped thumb, title renaming',
        'top of page',
        'reload page',
        'long back click, close tab or window'
    ]) +
    art('Wheel', [
        'over popped thumb, seek',
        'while click, zoom',
        'while click nothing, zoom all thumbs',
        'over htm ribbon, set duration, date, width'
    ]) +
    group('Playing media') +
    art('Click', [
        'toggle play / pause',
        'over seekbar, play at seekbar time',
        'long click over seekbar left 50%, start at 0',
        'long click over seekbar right 50%, start at default',
        'long click, over caption, caption full editor mode',
        'over ⌒, back to compact mode',
        'right click, open context menu (leave it, menu closes and saves)',
        'drag, move player, media, face, osk'
    ]) +
    art('Middle click', ['next media', 'long click, previous media']) +
    art('Back click', ['close player']) +
    art('Wheel', [
        'zoom images',
        'seek video',
        'click, zoom',
        'over editor search box, find bookmarks',
        'over editor search box, text selected, find matches',
        'over editor context menu time, nudge caption start time',
        'over editor left side, smooth scroll to next caption',
        'over editor face, zoom',
        'over editor |↔| beside cancel, editor width',
        'cues, set cue time for mp4 cuts'
    ]) +
    '<div class="pair">\n<section>\n' +
    group('On screen keyboard') +
    art('Keys', ['long click letter, capitalise', 'long click control, lock', 'back click, close keyboard']) +
    '</section>\n<section>\n' +
    group('Mouse gestures') +
    art('Drag', [
        'right click, master volume',
        'over thumbs, select',
        'over player, move',
        'over osk, even over keys, move keyboard'
    ]) +
    '</section>\n</div>\n' +
    group('How to', ' features') +
    art('Program', [
        'start Inca, click inca.exe (after editing ahk.ahk, run compile.cmd first)',
        'make changes to program, ask ai assistant',
        'close program, Ctrl + Esc or taskbar',
        'uninstall, delete Inca folder',
        'install Chatterbox and Parakeet, context → Inca → Voice models (Setup)'
    ]) +
    art('Setup', [
        'open Setup, context → Inca (⚙)',
        'media folders, favorite folders, search terms',
        'live theme swatches and font size, wheel over them',
        'auto index, Clean cache',
        'voice and transcription models, tick, Download ticked'
    ]) +
    art('Library', [
        'make thumbs, context, index',
        'add new search term, make search, press the red + in ribbon',
        'change playlist order, select items, long click over new position',
        'cycle thumb / list / sheet view, middle click',
        'return to last media and time, double click nothing',
        'show 6 × 6 thumb sheet, double click media',
        'make caption file, context, over media, srt',
        'see or edit caption file, long click © icon',
        'open txt files in notepad, long click',
        'restore old caption file, Recycle Bin, restore json',
        'restore original mp4 after transcode, Recycle Bin, restore it'
    ]) +
    art('Context menu', [
        'Skinny, wheel to adjust width, click to reset',
        'Flip, mirror the media',
        'Pitch, change pitch',
        'Fix volume, even out loudness',
        'New clone, make a voice clone from the media',
        'fav, add or remove favorite',
        'Show Cues, see the cue times, GoTo, jump to a cue',
        'leave the menu, it closes and saves'
    ]) +
    art('Panel', [
        'drag panel entries to reorder Fol / Fav / Music / Search',
        'Sub, browse subfolders',
        'Type → Fav, show favorites only'
    ]) +
    art('Find', [
        'search for file from outside website, select text, long click it',
        'search for files from title, long click any selected title text',
        'match search words together, long click the search icon',
        'see the original source file, long click the media or ©',
        'open folder in Windows Explorer, long click the folder',
        'open folder in new tab, middle click the folder'
    ]) +
    art('Selection', [
        'select media, context, select, or click and drag over media',
        'fast scan thumb sheets or media, play, context, wheel over select',
        'invert selection, context, select',
        'delete a selection, context, delete',
        'clear a selection, back click',
        'move a selection to a new folder, click folder',
        'copy a selection to a folder, long click folder'
    ]) +
    art('Make', [
        'create a voice face, select scene from image or video, context, jpg, rename, copy result to voices folder',
        'make video clip, play video, context, set cue, wheel, context, mp4',
        'new favorites, inca\\fav\\new',
        'conversions, downloads folder'
    ]) +
    art('Captions', [
        'add a new caption, enter at end of line',
        'split a caption, enter in the middle of a line',
        'merge with the caption before, backspace at start of line',
        'caption start time, faint time at left of each caption',
        'add a voice, make caption speak, long right click in the editor',
        'pick a voice or emotion tag, editor menu',
        'move the caption order, shift, up and down arrows',
        'change the caption time, over caption, context, wheel, start time',
        'delay a caption, context, wheel, delay',
        'set speech speed, over caption, context, speed, wheel',
        'set media speed, over media, context, speed, wheel',
        'set page default speed, over nothing, context, speed, wheel',
        'frame advance, pause, wheel'
    ]);

// Same look as setup.js STYLE (#setup / #setupBar), with #help / #helpBar
const STYLE = `
html, body.myBody.setup {height: 100%; overflow: hidden}		/* panel + one button row are fixed; the panel scrolls */
body.myBody.setup, #helpBar {font-family: 'Calibri Light', 'Segoe UI', system-ui, sans-serif}
body.myBody.setup {--bar-h: 0px; font-size: 0.935em}
#help {position: fixed; left: 50%; transform: translateX(-50%); width: min(52em, 94vw); box-sizing: border-box;
  padding: 0.65em 1.15em 0.45em; border: 1px solid #ffc0cb2a; border-radius: 1em; background: #ffc0cb05;
  overflow-y: auto; scrollbar-width: thin; scrollbar-color: #ddc0cb24 transparent}
#list .lead-row {grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: .55em .9em; align-items: stretch}
#list .lead-row[hidden] {display: none}
@media (max-width: 36em) {#list .lead-row {grid-template-columns: 1fr}}
#help .mouse-box {display: flex; align-items: center; justify-content: center; background: #0e0c05; border-radius: .7em; padding: .5em}
#help .logo {display: block; width: 16.5em; max-width: 100%; height: auto}
#help h3.group {text-align: center; margin: .9em 0 .35em; font-size: .7em; font-weight: bold; letter-spacing: .22em; text-transform: uppercase; color: #ffc0cb70}
#help h3.features {margin-top: 1.8em}
#list {display: grid; grid-template-columns: 1fr; gap: .55em .9em}
#list .pair {grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: .55em .9em}
#list .pair section {display: grid; gap: .55em; align-content: start}
@media (max-width: 36em) {#list .pair {grid-template-columns: 1fr}}
#help article {background: #ffc0cb05; border: 1px solid #ffc0cb18; border-radius: .7em; padding: .4em .8em .5em}
#help article h4 {margin: 0 0 .15em; font-size: .95em; font-weight: normal; color: pink}
#help ul {margin: 0; padding-left: 1.1em}
#help li {margin: .12em 0; font-size: .85em; color: var(--fg); line-height: 1.4}
#help mark {color: red; font-weight: 700; background: none}
#help .empty {text-align: center; color: #ffc0cb66; margin: .8em 0}
#helpBar {position: fixed; left: 50%; transform: translateX(-50%); bottom: 50px; width: min(52em, 94vw);
  display: flex; align-items: center; gap: .35em; box-sizing: border-box; z-index: 20; color: var(--fg)}
#helpBar a {color: inherit; text-decoration: none; cursor: pointer; padding: .28em .75em; border-radius: .5em; white-space: nowrap; transition: .2s}
#helpBar a:hover {color: pink}
#helpBar #myBack {padding-left: 0; font-size: 1.15em}
#helpBar .lbl {color: pink; padding: 0 .35em}
#helpBar .sp {flex: 1}
#helpBar #q {box-sizing: border-box; flex: 0 1 18em; min-width: 6em; background: #ffc0cb05; border: 1px solid #ffc0cb18; border-radius: .5em;
  color: #d8c8c0; font: inherit; padding: .22em .6em; outline: none; user-select: text; transition: .3s}
#helpBar #q:focus {border-color: #ffc0cb55; background: #ffc0cb0a}
#helpBar #q::placeholder {color: var(--fg-70)}
#helpBar #q::-webkit-search-cancel-button {-webkit-appearance: none; height: .8em; width: .8em; margin-left: .35em; cursor: pointer;
  background: linear-gradient(#ffc0cb, #ffc0cb), linear-gradient(#ffc0cb, #ffc0cb); background-size: 100% 1.5px, 1.5px 100%;
  background-position: center; background-repeat: no-repeat; transform: rotate(45deg)}
#helpBar #count {min-width: 3.2em; text-align: right; font-size: .78em; color: var(--fg-70); white-space: nowrap}
`;

const SCRIPT = `
const $ = id => document.getElementById(id);
const q = $('q');
const items = [...document.querySelectorAll('#list article')];
const heads = [...document.querySelectorAll('#list h3.group')];
const bits = [...document.querySelectorAll('#list h3, #list h4, #list li')];
const saved = new Map(bits.map(el => [el, el.textContent]));
const count = $('count'), empty = $('empty');
function paint(term) {
  let pat = '';
  for (const ch of term) pat += (ch.charCodeAt(0) == 92 || '^$.*+?()[]{}|'.includes(ch) ? String.fromCharCode(92) : '') + ch;
  const re = term.length >= 2 ? new RegExp(pat, 'ig') : null;
  bits.forEach(el => {
    const text = saved.get(el);
    el.textContent = text;
    if (!re) return;
    const frag = document.createDocumentFragment();
    let last = 0;
    text.replace(re, (m, i) => { frag.append(text.slice(last, i)); const mk = document.createElement('mark'); mk.textContent = m; frag.append(mk); last = i + m.length; return m; });
    frag.append(text.slice(last));
    el.replaceChildren(frag);
  });
}
function apply() {
  const term = q.value.trim().toLowerCase();
  paint(term);
  let n = 0;
  items.forEach(el => {
    const show = !term || saved.get(el.querySelector('h4')).toLowerCase().includes(term) || [...el.querySelectorAll('li')].some(li => saved.get(li).toLowerCase().includes(term));
    el.hidden = !show;
    if (show) n++;
  });
  const lead = document.querySelector('#list .lead-row');
  if (lead) lead.hidden = lead.querySelector('article').hidden;
  heads.forEach(h => {
    const box = h.parentElement.tagName === 'SECTION' ? h.parentElement : null;
    if (box) h.hidden = box.querySelector('article').hidden;
    else {
      let n2 = h.nextElementSibling, any = false;
      while (n2 && n2.tagName !== 'H3' && !n2.classList.contains('pair')) {
        if ((n2.tagName === 'ARTICLE' || n2.classList.contains('lead-row')) && !n2.hidden) any = true;
        n2 = n2.nextElementSibling;
      }
      h.hidden = !any;
    }
  });
  const pair = document.querySelector('#list .pair');
  if (pair) pair.hidden = ![...pair.querySelectorAll('article')].some(a => !a.hidden);
  count.textContent = n + ' / ' + items.length;
  empty.hidden = n !== 0;
}
q.addEventListener('input', apply);
q.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); q.value = ''; apply(); } });
q.addEventListener('search', apply);						// the clear (x) button
apply();
q.focus();
function here() {
  try {
    const u = new URL(document.referrer || '', location.href);
    if (u.origin !== location.origin) return '';
    if (/^\\/(setup|help)(\\/|$)/.test(u.pathname)) return '';
    return u.href;
  } catch (e) { return ''; }
}
function goBack() { const u = here(); if (u) location.href = u; else if (history.length > 1) history.back(); else location.href = '/'; }
$('myBack').addEventListener('mousedown', e => { e.preventDefault(); goBack(); });
function placeHelp() {
  const r = $('helpBar'), p = $('help'); if (!r || !p) return;
  const top = r.getBoundingClientRect().top, gap = 20;
  p.style.bottom = (innerHeight - top + gap) + 'px';
  p.style.maxHeight = Math.max(80, top - gap - 38) + 'px';
}
placeHelp(); addEventListener('resize', placeHelp);
// long-click the search box: open the page keyboard (osk.js), as on /setup
var xPos = 0, yPos = 0, overBlock = 0, blocks = [], captions = 0, gesture = 0, longClick = 0, predictBuffer = '', predictor = { words: {} };
var title = { blur() {} };							// osk.js reads these java.js globals
addEventListener('pointermove', e => { xPos = e.clientX; yPos = e.clientY; }, true);
let oskTimer = 0;
document.addEventListener('pointerdown', e => {
  clearTimeout(oskTimer);
  if (e.button != 0 || e.target !== q) return;
  xPos = e.clientX; yPos = e.clientY;
  oskTimer = setTimeout(() => { if (document.activeElement != q) q.focus({ preventScroll: true }); if (typeof osk == 'function') osk(); }, 280);
}, true);
document.addEventListener('pointerup', () => clearTimeout(oskTimer), true);
document.addEventListener('pointercancel', () => clearTimeout(oskTimer), true);
// back click: close OSK if open, otherwise return to the previous Inca page
function backClick(e) {
  e.preventDefault();
  if (typeof closeOsk == 'function' && closeOsk()) return;
  goBack();
}
document.addEventListener('keydown', e => { if (e.key == 'F24' || e.key == 'BrowserBack' || (e.key == 'Escape' && !e.ctrlKey && !e.repeat && e.target !== q)) backClick(e); }, true);
document.addEventListener('mousedown', e => { if (e.button == 3) backClick(e); }, true);
`;

function render() {
    const base = '/' + INCA.replace(/\\/g, '/').replace(/^\//, '') + '/';
    const css = (base + 'css.css').replace(/ /g, '%20');
    return (
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Inca - help</title><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<link rel="stylesheet" href="' +
        css +
        '"><style>' +
        STYLE +
        '</style></head>' +
        '<body id="myBody" class="myBody setup" onload="myBody.style.opacity=1">' +
        '<div id="help">' +
        '<div id="list">\n' +
        BODY +
        '<p class="empty" id="empty" hidden>nothing on this page</p>\n</div></div>' +
        '<div id="helpBar"><a id="myBack" title="back to Inca">&#129028;</a><span class="lbl">Help</span><span class="sp"></span>' +
        '<input id="q" type="search" placeholder="search this page" autocomplete="off" spellcheck="false"><span id="count"></span></div>' +
        '<script src="' +
        css.replace(/css\.css$/, 'cache/apps/osk.js') +
        '"></script><script>' +
        SCRIPT +
        '</script></body></html>'
    );
}

const local = req =>
    /^(localhost|127\.0\.0\.1)$/i.test(String(req.headers.host || '').replace(/:\d+$/, '')) &&
    (!req.headers.origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.origin));

// -> true when /help was answered here
function route(req, res) {
    if (req.url !== '/help' && !req.url.startsWith('/help?')) return false;
    if (!local(req)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('off');
        return true;
    }
    if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'text/plain' });
        res.end('no');
        return true;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(render());
    return true;
}

module.exports = { render, route };
