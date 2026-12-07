// Page theme: one background colour (hue + strength over black), one text colour (hue + strength) and one root font size, from the config line of settings.ini.
//   BgHue/0-359  BgTint/0-24 (percent of the colour over black, so it always stays dark)  FontSize/10-32 (px, one decimal; 16 is normal)
//   FgHue/0-359  FgTint/20-100 (text colour: hue at a fixed softness, strength = brightness). Defaults 23 / 51 are exactly the original text colour #826858.
// Defaults reproduce the original look exactly (--bg #0a0804). Every dark panel colour in css.css is --bg plus a fixed step,
// so the whole page follows one setting. css.css is served with this :root block appended (server.js), so every page picks it up on reload.
const DEF = { FontSize: 16, BgHue: 40, BgTint: 4, FgHue: 23, FgTint: 51 };
const LIM = { FontSize: [10, 32], BgHue: [0, 359], BgTint: [0, 24], FgHue: [0, 359], FgTint: [20, 100] };

// Pure functions, also pasted into the setup page for the live preview (keep them self-contained).
const PURE = `
const BASE = [10, 8, 4];
const PANELS = { 'bg-a': '#0a0a0a', 'bg-b': '#0f0e0e', 'bg-c': '#121010', 'bg-d': '#141414', 'bg-e': '#141211', 'bg-f': '#121212', 'bg-g': '#1a1a1a', 'bg-h': '#1b1814' };
const hx = n => ('0' + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2);
function hsv(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  const t = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return t.map(k => (k + m) * 255);
}
function bgRgb(hue, tint) { return hsv(hue, 0.6, 1).map(k => Math.round(k * tint / 100)); }
function fgRgb(hue, tint) { return hsv(hue, 42 / 130, tint / 100).map(Math.round); }		// 23 / 51 -> 130,104,88 = #826858
function themeVars(hue, tint, size, fgHue, fgTint) {
  const bg = bgRgb(hue, tint), out = { '--bg': '#' + bg.map(hx).join('') };
  const fg = '#' + fgRgb(fgHue == null ? 23 : fgHue, fgTint == null ? 51 : fgTint).map(hx).join('');
  out['--fg'] = fg;
  for (const a of ['cc', 'b0', '80', '70']) out['--fg-' + a] = fg + a;					// the alpha steps css.css and the setup page use
  for (const k in PANELS) {
    const d = [1, 3, 5].map((i, n) => parseInt(PANELS[k].slice(i, i + 2), 16) - BASE[n]);
    out['--' + k] = '#' + bg.map((c, n) => hx(c + d[n])).join('');
  }
  out['--bg-c'] += 'f0'; out['--bg-h'] += 'ff';
  out['--fs'] = size + 'px';
  return out;
}
`;
const api = new Function(PURE + '; return { hsv, bgRgb, fgRgb, themeVars };')();

function parse(config) {
    // token map, lower-case keys
    const map = {};
    for (const t of String(config || '').split('|')) {
        const i = t.indexOf('/');
        if (i > 0) map[t.slice(0, i).trim().toLowerCase()] = t.slice(i + 1);
    }
    return map;
}
function clamp(k, v) {
    const n = k == 'FontSize' ? parseFloat(v) : Number(v);
    if (v === '' || v == null || !Number.isFinite(n)) return DEF[k];
    const x = Math.max(LIM[k][0], Math.min(LIM[k][1], n));
    return k == 'FontSize' ? Math.round(x * 10) / 10 : Math.round(x);
}
function values(config) {
    const m = parse(config),
        out = {};
    for (const k of Object.keys(DEF)) out[k] = clamp(k, m[k.toLowerCase()]);
    return out;
}
function css(config) {
    // ':root{...}' for these settings
    const v = values(config),
        vars = api.themeVars(v.BgHue, v.BgTint, v.FontSize, v.FgHue, v.FgTint);
    return (
        ':root{' +
        Object.entries(vars)
            .map(([k, x]) => k + ':' + x)
            .join(';') +
        '}'
    );
}

module.exports = { DEF, LIM, PURE, values, css, clamp, themeVars: api.themeVars };
