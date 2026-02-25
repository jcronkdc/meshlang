/**
 * MeshLang Compression Tests
 * Tests proving compression ratios and round-trip correctness.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NLCompiler } from '../src/core/nl-compiler.js';
import { NLExpander } from '../src/core/nl-expander.js';
import { estimateCompression, getWordIndex, getPhraseTemplate } from '../src/core/compression-dictionary.js';
import { Template } from '../src/core/bytecode-vm.js';

describe('Dictionary Lookup', () => {
  it('should find common words in Tier 1 dictionary', () => {
    assert.equal(getWordIndex('the'), 0);
    assert.equal(getWordIndex('you'), 4);
    assert.equal(getWordIndex('deploy'), 143);
    assert.equal(getWordIndex('mesh'), 142);
  });

  it('should be case-insensitive', () => {
    assert.equal(getWordIndex('The'), 0);
    assert.equal(getWordIndex('DEPLOY'), 143);
  });

  it('should return null for unknown words', () => {
    assert.equal(getWordIndex('xylophone'), null);
    assert.equal(getWordIndex('blockchain'), null);
  });

  it('should match phrase templates', () => {
    assert.equal(getPhraseTemplate('all good'), 0x74);
    assert.equal(getPhraseTemplate('deployment successful'), 0x79);
    assert.equal(getPhraseTemplate('hello'), 0x7B);
    assert.equal(getPhraseTemplate('emergency'), 0x88);
  });
});

describe('Template Compression', () => {
  const compiler = new NLCompiler();

  it('should compress "all good" to 1 byte', () => {
    const bytecode = compiler.compile('all good');
    assert.equal(bytecode.length, 1);
    assert.equal(bytecode[0], 0x74);
  });

  it('should compress "deployment successful" to 1 byte', () => {
    const bytecode = compiler.compile('deployment successful');
    assert.equal(bytecode.length, 1);
    assert.equal(bytecode[0], 0x79);
  });

  it('should compress "hello" to 1 byte', () => {
    const bytecode = compiler.compile('hello');
    assert.equal(bytecode.length, 1);
    assert.equal(bytecode[0], 0x7B);
  });

  it('should compress "emergency" to 1 byte', () => {
    const bytecode = compiler.compile('emergency');
    assert.equal(bytecode.length, 1);
    assert.equal(bytecode[0], 0x88);
  });
});

describe('Command Compression', () => {
  const compiler = new NLCompiler();

  it('should compress "deploy my-site to production" to fewer bytes', () => {
    const original = 'deploy my-site to production';
    const bytecode = compiler.compile(original);
    const originalBytes = Buffer.byteLength(original, 'utf8');
    assert.ok(bytecode.length < originalBytes, `Expected ${bytecode.length} < ${originalBytes}`);
  });

  it('should compress "status all" to fewer bytes', () => {
    const original = 'status all';
    const bytecode = compiler.compile(original);
    const originalBytes = Buffer.byteLength(original, 'utf8');
    assert.ok(bytecode.length < originalBytes, `Expected ${bytecode.length} < ${originalBytes}`);
  });

  it('should compress "restart nginx" to fewer bytes', () => {
    const original = 'restart nginx';
    const bytecode = compiler.compile(original);
    const originalBytes = Buffer.byteLength(original, 'utf8');
    assert.ok(bytecode.length < originalBytes, `Expected ${bytecode.length} < ${originalBytes}`);
  });
});

describe('Word-Level Compression', () => {
  const compiler = new NLCompiler();

  it('should compress a sentence with common words significantly', () => {
    const text = 'the system is running and the service is connected';
    const bytecode = compiler.compile(text);
    const originalBytes = Buffer.byteLength(text, 'utf8');
    const ratio = (1 - bytecode.length / originalBytes) * 100;
    assert.ok(ratio > 25, `Expected >25% compression, got ${ratio.toFixed(1)}%`);
  });

  it('should handle a mix of known and unknown words', () => {
    const text = 'the zeppelin is flying over the mountain';
    const bytecode = compiler.compile(text);
    const originalBytes = Buffer.byteLength(text, 'utf8');
    // Should still achieve some compression from known words
    assert.ok(bytecode.length < originalBytes, 'Should compress even with unknown words');
  });
});

describe('Round-Trip (Compile + Expand)', () => {
  const compiler = new NLCompiler();
  const expander = new NLExpander({ verbosity: 'medium' });

  it('should round-trip a template phrase to a meaningful expansion', () => {
    const bytecode = compiler.compile('all good');
    const expanded = expander.expand(bytecode);
    assert.ok(expanded.length > 0, 'Should produce non-empty expansion');
    assert.ok(expanded.toLowerCase().includes('system') || expanded.toLowerCase().includes('operational') || expanded.toLowerCase().includes('running'),
      `Expected meaningful status expansion, got: "${expanded}"`);
  });

  it('should round-trip a deploy command', () => {
    const bytecode = compiler.compile('deploy my-app to production');
    const expanded = expander.expand(bytecode);
    assert.ok(expanded.includes('my-app'), `Expected project name in expansion, got: "${expanded}"`);
    assert.ok(expanded.includes('production'), `Expected environment in expansion, got: "${expanded}"`);
  });

  it('should round-trip compressed text and reconstruct words', () => {
    const text = 'the system is good and the network is active';
    const bytecode = compiler.compile(text);
    const expanded = expander.expand(bytecode);
    // Words should be reconstructed from the dictionary
    assert.ok(expanded.includes('the'), 'Should contain "the"');
    assert.ok(expanded.includes('system'), 'Should contain "system"');
    assert.ok(expanded.includes('good'), 'Should contain "good"');
  });
});

describe('Compression Ratios', () => {
  const compiler = new NLCompiler();

  const messages = [
    { text: 'all good', expectedMinRatio: 80 },
    { text: 'deployment successful', expectedMinRatio: 90 },
    { text: 'deploy website to production', expectedMinRatio: 25 },
    { text: 'the system is running and the service is online', expectedMinRatio: 25 },
    { text: 'status all', expectedMinRatio: 25 },
  ];

  for (const { text, expectedMinRatio } of messages) {
    it(`should achieve >${expectedMinRatio}% compression for "${text}"`, () => {
      const bytecode = compiler.compile(text);
      const originalBytes = Buffer.byteLength(text, 'utf8');
      const ratio = (1 - bytecode.length / originalBytes) * 100;
      assert.ok(ratio >= expectedMinRatio,
        `Expected >=${expectedMinRatio}% compression for "${text}", got ${ratio.toFixed(1)}% (${originalBytes} -> ${bytecode.length} bytes)`);
    });
  }
});

describe('Context Variables', () => {
  it('should inject context into template expansion', () => {
    const compiler = new NLCompiler();
    const expander = new NLExpander({ verbosity: 'long' });

    // Set context
    expander.setContext('PROJECT', 'my-website');
    expander.setContext('ENVIRONMENT', 'staging');

    const bytecode = compiler.compile('deploying');
    const expanded = expander.expand(bytecode, { PROJECT: 'my-website', ENVIRONMENT: 'staging' });

    assert.ok(expanded.includes('my-website') || expanded.includes('staging'),
      `Expected context in expansion, got: "${expanded}"`);
  });
});

describe('estimateCompression utility', () => {
  it('should estimate compression for text', () => {
    const result = estimateCompression('the system is running and the service is good');
    assert.ok(result.originalBytes > 0);
    assert.ok(result.compressedBytes > 0);
    assert.ok(result.compressedBytes < result.originalBytes);
    assert.ok(result.tier1Coverage !== '0.0%');
  });
});
