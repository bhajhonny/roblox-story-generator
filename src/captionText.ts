// Grapheme-safe caption text helpers.
//
// Hindi (Devanagari) matras, virama conjuncts, nukta and ZWJ sequences are
// combining marks: they only render correctly when the whole grapheme
// cluster reaches the text shaper intact. Splitting a word by UTF-16 code
// units (split(''), slice(), .length-based trimming) or styling it with
// letter-spacing breaks shaping in Chromium and matras vanish or detach
// (e.g. "शहर" rendered without its vowel signs). Everything caption-related
// goes through here so a cluster is never cut and shaping stays enabled.

export const DEVANAGARI_FONT_STACK =
  "'Noto Sans Devanagari', 'Noto Sans', sans-serif";

const DEVANAGARI_RE = /[\u0900-\u097F]/;

export function hasDevanagari(text: string): boolean {
  return DEVANAGARI_RE.test(text);
}

// Fallback cluster splitter for engines without Intl.Segmenter: a base
// code point plus following combining marks (Mn/Mc/Me), virama-linked
// consonants (क् + ष), ZWJ/ZWNJ sequences and variation selectors stay
// in one cluster.
const COMBINING_RE = /[\p{Mn}\p{Mc}\p{Me}\u200C\u200D\uFE00-\uFE0F]/u;
const VIRAMA = '\u094D';

export function graphemeClusters(text: string): string[] {
  const normalized = text.normalize('NFC');
  const SegmenterCtor = (
    Intl as unknown as {
      Segmenter?: new (
        locale: string,
        options: {granularity: 'grapheme'},
      ) => {segment: (input: string) => Iterable<{segment: string}>};
    }
  ).Segmenter;
  if (SegmenterCtor) {
    const segmenter = new SegmenterCtor('hi', {granularity: 'grapheme'});
    return Array.from(segmenter.segment(normalized), (part) => part.segment);
  }
  const clusters: string[] = [];
  let joinNext = false;
  for (const ch of normalized) {
    if (
      clusters.length > 0 &&
      (joinNext || COMBINING_RE.test(ch) || ch === VIRAMA)
    ) {
      clusters[clusters.length - 1] += ch;
    } else {
      clusters.push(ch);
    }
    joinNext = ch === VIRAMA || ch === '\u200D';
  }
  return clusters;
}

export function graphemeLength(text: string): number {
  return graphemeClusters(text).length;
}

/**
 * Clean one caption word for display: NFC-normalize (so decomposed matras
 * recompose before shaping) and strip trailing punctuation only. The word
 * itself is never upper-cased, sliced or re-spaced.
 */
export function cleanCaptionWord(text: string): string {
  return text.normalize('NFC').trim().replace(/[.,!?…।॥]+$/u, '');
}

/**
 * Font size by grapheme count, not UTF-16 length: "टेलीपोर्ट" is 9 code
 * units but 4 clusters, and sizing by code units shrank Hindi captions.
 */
export function captionFontSize(text: string): number {
  const clusters = graphemeLength(text);
  if (clusters > 9) {
    return 88;
  }
  if (clusters > 7) {
    return 104;
  }
  return 128;
}

/**
 * Style fragment that keeps complex-script shaping intact. letterSpacing
 * must stay 0 for Devanagari (non-zero spacing disables conjunct/matra
 * shaping in Chromium); Latin-only text may keep its tracking.
 */
export function shapingSafeTextStyle(text: string): {
  fontFamily: string;
  letterSpacing: number;
  textTransform: 'none' | 'uppercase';
} {
  const devanagari = hasDevanagari(text);
  return {
    fontFamily: DEVANAGARI_FONT_STACK,
    letterSpacing: 0,
    textTransform: devanagari ? 'none' : 'uppercase',
  };
}
