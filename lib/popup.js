// Phase 9: live user messages for the Inca page (stand-in for AHK PopUp / Indexer).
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
    until = (!sticky && ms) ? Date.now() + ms : 0;
}

function clear() {
    if (text || sticky || until) {
        text = '';
        gen++;
    }
    sticky = false;
    until = 0;
}

function current() {
    if (!sticky && until && Date.now() > until) {
        text = '';
        until = 0;
    }
    return { text, sticky, gen };
}

module.exports = { set, clear, current };
