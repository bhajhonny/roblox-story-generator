// Node test for src/captionText.ts (type-stripping, no build step).
// Run: node tests/captionText.test.mjs
import assert from 'node:assert';
import {
  captionFontSize,
  cleanCaptionWord,
  graphemeClusters,
  graphemeLength,
  shapingSafeTextStyle,
} from '../src/captionText.ts';

assert.deepStrictEqual(graphemeClusters('शहर'), ['श', 'ह', 'र']);
assert.strictEqual('टेलीपोर्ट'.length, 9);
assert.strictEqual(graphemeLength('टेलीपोर्ट'), 4);
assert.deepStrictEqual(graphemeClusters('क्ष'), ['क्ष']);
assert.deepStrictEqual(graphemeClusters('धड़ाम'), ['ध', 'ड़ा', 'म']);
assert.strictEqual(cleanCaptionWord('शहर।'), 'शहर');
assert.strictEqual(cleanCaptionWord('पॉप!'), 'पॉप');
// Hindi word sized by clusters, not code units: stays big.
assert.strictEqual(captionFontSize('टेलीपोर्ट'), 128);
const hindi = shapingSafeTextStyle('शहर');
assert.strictEqual(hindi.letterSpacing, 0);
assert.strictEqual(hindi.textTransform, 'none');
assert.match(hindi.fontFamily, /Noto Sans Devanagari/);
console.log('captionText.test.mjs: all assertions passed');
