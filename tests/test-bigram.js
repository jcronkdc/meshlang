/**
 * MeshLang Bigram Encoder Tests
 * Tests for the SMAZ2-inspired bigram compression layer.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { bigramCompress, bigramDecompress, getWordTable, getBigramTable } from '../src/core/bigram-encoder.js';

describe('Bigram Tables', () => {
  it('should have 128 bigrams (256 bytes)', () => {
    const table = getBigramTable();
    assert.equal(table.length, 256); // 128 bigrams * 2 chars each
  });

  it('should have 256 words', () => {
    const words = getWordTable();
    assert.equal(words.length, 256);
  });

  it('should have words of length >= 4', () => {
    const words = getWordTable();
    for (const w of words) {
      assert.ok(w.length >= 4, `Word "${w}" is shorter than 4 chars`);
    }
  });
});

describe('Bigram Compression', () => {
  it('should compress English text to fewer bytes', () => {
    const text = 'the quick brown fox jumps over the lazy dog';
    const compressed = bigramCompress(text);
    assert.ok(compressed.length < text.length, `Expected ${compressed.length} < ${text.length}`);
  });

  it('should compress common words efficiently', () => {
    const text = 'this is information about the network status';
    const compressed = bigramCompress(text);
    const ratio = compressed.length / text.length;
    assert.ok(ratio < 0.8, `Expected <80% size, got ${(ratio * 100).toFixed(1)}%`);
  });

  it('should return a Buffer', () => {
    const compressed = bigramCompress('hello world');
    assert.ok(Buffer.isBuffer(compressed));
  });

  it('should handle empty string', () => {
    const compressed = bigramCompress('');
    assert.ok(Buffer.isBuffer(compressed));
    assert.equal(compressed.length, 0);
  });

  it('should handle single character', () => {
    const compressed = bigramCompress('a');
    assert.ok(compressed.length >= 1);
  });

  it('should never increase size for normal ASCII text significantly', () => {
    const texts = [
      'Hello',
      'Test message',
      'All systems operational',
      'Weather is clear today',
    ];
    for (const text of texts) {
      const compressed = bigramCompress(text);
      // Allow at most 20% expansion (for very short strings)
      assert.ok(compressed.length <= text.length * 1.2,
        `"${text}": ${compressed.length} > ${text.length} * 1.2`);
    }
  });
});

describe('Bigram Decompression', () => {
  it('should decompress back to the original text (case-insensitive)', () => {
    const text = 'the system is running normally';
    const compressed = bigramCompress(text);
    const decompressed = bigramDecompress(compressed);
    assert.equal(decompressed.toLowerCase(), text.toLowerCase());
  });

  it('should handle numbers and symbols', () => {
    const text = 'temperature is 72F and wind is 12mph';
    const compressed = bigramCompress(text);
    const decompressed = bigramDecompress(compressed);
    assert.equal(decompressed.toLowerCase(), text.toLowerCase());
  });

  it('should round-trip multiple sentences', () => {
    const text = 'team alpha is at checkpoint. proceeding north to the river.';
    const compressed = bigramCompress(text);
    const decompressed = bigramDecompress(compressed);
    assert.equal(decompressed.toLowerCase(), text.toLowerCase());
  });

  it('should handle a Buffer input', () => {
    const compressed = bigramCompress('hello world');
    const decompressed = bigramDecompress(Buffer.from(compressed));
    assert.ok(decompressed.includes('hello'));
  });
});

describe('Bigram Compression Ratios', () => {
  const tests = [
    { text: 'Emergency evacuation required at base camp immediately', minRatio: 20 },
    { text: 'The weather conditions are deteriorating rapidly with high winds', minRatio: 25 },
    { text: 'All search and rescue teams report to staging area', minRatio: 20 },
    { text: 'Sensor readings indicate temperature is dropping below threshold', minRatio: 25 },
    { text: 'Missing hiker last seen near the north ridge trailhead yesterday afternoon', minRatio: 30 },
  ];

  for (const { text, minRatio } of tests) {
    it(`should achieve >${minRatio}% compression for "${text.substring(0, 40)}..."`, () => {
      const compressed = bigramCompress(text);
      const ratio = (1 - compressed.length / text.length) * 100;
      assert.ok(ratio >= minRatio,
        `Expected >=${minRatio}%, got ${ratio.toFixed(1)}% (${text.length} → ${compressed.length})`);
    });
  }
});

describe('Bigram Round-Trip Integrity', () => {
  const texts = [
    'hello',
    'all good',
    'the quick brown fox',
    'deploy my-website to production',
    'mesh node 7 offline since yesterday',
    'GPS coordinates: 38.8977 -77.0365',
    'URGENT: need immediate medical assistance',
    'weather: clear skies, temp 68F, wind 5mph NE',
  ];

  for (const text of texts) {
    it(`should round-trip "${text.substring(0, 40)}..."`, () => {
      const compressed = bigramCompress(text);
      const decompressed = bigramDecompress(compressed);
      assert.equal(decompressed.toLowerCase(), text.toLowerCase(),
        `Mismatch: "${decompressed}" vs "${text}"`);
    });
  }
});
