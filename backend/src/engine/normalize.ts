/**
 * Unicode NFKC normalization with a maintained index map from
 * normalized characters to original-text offsets.
 *
 * - Smart quotes and dashes are converted to ASCII equivalents.
 * - Whitespace runs are collapsed.
 * - Output is lowercased.
 * - Offsets are end-exclusive: [start, end).
 */

export interface NormalizationResult {
  /** Lowercased, NFKC, collapsed, ASCII-friendly text used for matching. */
  normalized: string;
  /** Maps a normalized character index to its original-text offset. */
  indexMap: Uint32Array;
}

const SMART_QUOTES: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201A': "'",
  '\u201E': '"',
};

const SMART_DASHES: Record<string, string> = {
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
};

function mapAscii(input: string): string {
  let out = '';
  for (const ch of input) {
    if (Object.prototype.hasOwnProperty.call(SMART_QUOTES, ch)) {
      out += SMART_QUOTES[ch] ?? ch;
    } else if (Object.prototype.hasOwnProperty.call(SMART_DASHES, ch)) {
      out += SMART_DASHES[ch] ?? ch;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Produce a normalized representation of the input plus a Uint32Array that
 * maps each normalized character index to its offset in the original.
 */
export function normalize(input: string): NormalizationResult {
  // NFKC first; collapse whitespace and ASCII-map afterwards.
  const nfkc = input.normalize('NFKC');
  const mapped = mapAscii(nfkc);
  const lowered = mapped.toLowerCase();

  const indexMap: number[] = [];
  let buf = '';
  let lastWasSpace = true;

  for (let origIdx = 0; origIdx < lowered.length; origIdx++) {
    const ch = lowered.charCodeAt(origIdx);
    const isSpace = ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d;
    if (isSpace) {
      if (!lastWasSpace) {
        buf += ' ';
        indexMap.push(origIdx);
        lastWasSpace = true;
      }
    } else {
      buf += String.fromCharCode(ch);
      indexMap.push(origIdx);
      lastWasSpace = false;
    }
  }
  if (buf.endsWith(' ')) {
    buf = buf.slice(0, -1);
    indexMap.pop();
  }

  return {
    normalized: buf,
    indexMap: Uint32Array.from(indexMap),
  };
}

/**
 * Reconstruct a substring of the original text given normalized offsets.
 * Offsets are end-exclusive. Returns null if any offset is out of range.
 */
export function sliceByNormalized(
  original: string,
  norm: NormalizationResult,
  startNorm: number,
  endNorm: number,
): { text: string; start: number; end: number } | null {
  const map = norm.indexMap;
  if (startNorm < 0 || endNorm > map.length || startNorm >= endNorm) return null;
  const startOrig = map[startNorm];
  const endOrigBase = map[endNorm - 1];
  if (startOrig === undefined || endOrigBase === undefined) return null;
  const endOrig = endOrigBase + 1;
  return { text: original.slice(startOrig, endOrig), start: startOrig, end: endOrig };
}

/**
 * Locate an exact substring inside the normalized text and return the
 * original-text slice for that substring. Returns null if not found.
 */
export function findNormalized(
  original: string,
  norm: NormalizationResult,
  needle: string,
): { text: string; start: number; end: number } | null {
  const hay = norm.normalized;
  const ndl = needle.toLowerCase().trim();
  if (ndl.length === 0) return null;
  const idx = hay.indexOf(ndl);
  if (idx === -1) return null;
  return sliceByNormalized(original, norm, idx, idx + ndl.length);
}

/**
 * Locate all occurrences (non-overlapping) of a substring in the
 * normalized text and return original-text slices.
 */
export function findAllNormalized(
  original: string,
  norm: NormalizationResult,
  needle: string,
): Array<{ text: string; start: number; end: number }> {
  const hay = norm.normalized;
  const ndl = needle.toLowerCase().trim();
  if (ndl.length === 0) return [];
  const out: Array<{ text: string; start: number; end: number }> = [];
  let from = 0;
  while (from < hay.length) {
    const idx = hay.indexOf(ndl, from);
    if (idx === -1) break;
    const slice = sliceByNormalized(original, norm, idx, idx + ndl.length);
    if (slice) out.push(slice);
    from = idx + ndl.length;
  }
  return out;
}
