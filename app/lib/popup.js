// Live user messages for the Inca page (popups and indexer progress).
// The page polls GET /popup and shows the text near the mouse. Sticky messages
// (scan counter, indexer progress) stay until clear(); timed ones expire.
let text = '';
let gen = 0;
let sticky = false;
let until = 0;

function set(msg, opts) {
    opts = opts || {};
    text = String(msg == null ? '' : msg);
    gen++;
    sticky = !!opts.sticky;
    const ms = opts.ms;
    until = !sticky && ms ? Date.now() + ms : 0;
}

function clear() {
    if (text || sticky || until) {
        text = '';
        gen++;
    }
    sticky = false;
    until = 0;
}

function clearIf(msg) {
    // a finished job clears its own progress text, not a newer message
    if (sticky && text === String(msg == null ? '' : msg)) clear();
}

function current() {
    if (!sticky && until && Date.now() > until) {
        text = '';
        until = 0;
    }
    return { text, sticky, gen };
}

module.exports = { set, clear, clearIf, current };
