// Shared pure Unicode text measurement and conservative case-folding helpers
// for administrator question-bank validation (Step 8C-2).

/**
 * Count Unicode code points (matches Python len(str) for supplementary
 * characters such as emoji or mathematical symbols, unlike JS UTF-16 .length).
 */
export function codePointLength(value: string): number {
  let count = 0;
  for (const _ch of value) {
    count += 1;
    void _ch;
  }
  return count;
}

// Conservative explicit subset of Unicode CaseFolding.txt (Status F/C) where
// JavaScript String.prototype.toLowerCase() diverges from Python str.casefold().
// Does NOT claim full Unicode casefold parity across all scripts/versions;
// Python backend validation remains authoritative.
const EXTRA_CASEFOLD_MAP: Record<string, string> = {
  '\u00df': 'ss',     // Latin small letter sharp s (ß)
  '\u1e9e': 'ss',     // Latin capital letter sharp s (ẞ)
  '\u03c2': '\u03c3', // Greek small letter final sigma (ς -> σ)
  '\u0390': '\u03b9\u0308\u0301',
  '\u03b0': '\u03c5\u0308\u0301',
  '\u0149': '\u02bcn',
  '\u01f0': 'j\u030c',
  '\u1e96': 'h\u0331',
  '\u1e97': 't\u0308',
  '\u1e98': 'w\u030a',
  '\u1e99': 'y\u030a',
  '\u1e9a': 'a\u02be',
  '\u1f52': '\u03c5\u0313\u0300',
  '\u1f54': '\u03c5\u0313\u0301',
  '\u1f56': '\u03c5\u0313\u0342',
  '\u1fb6': '\u03b1\u0342',
  '\u1fc6': '\u03b7\u0342',
  '\u1fd2': '\u03b9\u0308\u0300',
  '\u1fd3': '\u03b9\u0308\u0301',
  '\u1fd6': '\u03b9\u0342',
  '\u1fd7': '\u03b9\u0308\u0342',
  '\u1fe2': '\u03c5\u0308\u0300',
  '\u1fe3': '\u03c5\u0308\u0301',
  '\u1fe4': '\u03c1\u0313',
  '\u1fe6': '\u03c5\u0342',
  '\u1fe7': '\u03c5\u0308\u0342',
  '\u1ff6': '\u03c9\u0342',
  '\ufb00': 'ff',
  '\ufb01': 'fi',
  '\ufb02': 'fl',
  '\ufb03': 'ffi',
  '\ufb04': 'ffl',
  '\ufb05': 'st',
  '\ufb06': 'st',
};

/**
 * Conservative client-side Unicode case-folding for duplicate-option checks.
 * Covers sharp s (ß/ẞ), Greek final sigma (ς/σ), and common ligature folds
 * on top of toLowerCase(). Avoids NFKC/NFC compatibility folding so distinct
 * strings are never falsely rejected. Backend Python str.casefold() remains
 * authoritative.
 */
export function foldForCaseInsensitiveMatch(value: string): string {
  let out = '';
  for (const ch of value) {
    const mapped = EXTRA_CASEFOLD_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
    } else {
      const lowered = ch.toLowerCase();
      out += EXTRA_CASEFOLD_MAP[lowered] ?? lowered;
    }
  }
  return out;
}
