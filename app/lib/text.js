// Small string and value helpers shared by the server modules.
// Matching here is case-insensitive for A-Z only (not other letters), which is how Inca has always compared
// names, folders and commands; String.toLowerCase() would also fold accented letters and change some matches.

const lowerAscii = s => String(s).replace(/[A-Z]/g, c => c.toLowerCase());
const includesCI = (haystack, needle) => lowerAscii(haystack).includes(lowerAscii(needle));

const NUMERIC = /^\s*[-+]?(0x[0-9a-f]+|(\d+\.?\d*|\.\d+)(e[-+]?\d+)?)\s*$/i;
const isNumeric = s => NUMERIC.test(String(s));
const toNumber = s => (isNumeric(s) ? Number(String(s).trim()) : null); // null when s is not numeric

// Loose equality: a numeric compare when both sides look numeric ('1.0' equals 1), else a string compare.
const looseEquals = (a, b) =>
    isNumeric(a) && isNumeric(b) ? toNumber(a) === toNumber(b) : lowerAscii(a) === lowerAscii(b);
const looseEqualsCase = (a, b) =>
    isNumeric(a) && isNumeric(b) ? toNumber(a) === toNumber(b) : String(a) === String(b);

// Values from the page, the tab header and settings arrive as strings, so '', '0' and '0.0' count as off,
// as do undefined, null, false and the number 0. Everything else counts as on.
function truthy(v) {
    if (v === undefined || v === null || v === false || v === '') return false;
    if (typeof v === 'number') return v !== 0;
    const s = String(v).trim();
    if (s === '' || /^[-+]?0+(\.0+)?$/.test(s)) return false;
    return true;
}

const firstSelected = sel => String(sel ?? '').split(',')[0]; // "3,7,9" -> "3"

module.exports = { lowerAscii, includesCI, isNumeric, toNumber, looseEquals, looseEqualsCase, truthy, firstSelected };
