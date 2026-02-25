/**
 * MeshLang Pipeline Tests
 * Tests for the full gateway and complete system pipeline.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NLCompiler } from '../src/core/nl-compiler.js';
import { NLExpander } from '../src/core/nl-expander.js';

describe('NLCompiler', () => {
  it('should initialize without errors', () => {
    const compiler = new NLCompiler();
    assert.ok(compiler);
  });

  it('should compile text and return a Buffer', () => {
    const compiler = new NLCompiler();
    const result = compiler.compile('hello');
    assert.ok(Buffer.isBuffer(result));
  });

  it('should track stats', () => {
    const compiler = new NLCompiler();
    compiler.compile('hello');
    compiler.compile('deploy my-app to staging');
    const stats = compiler.getStats();
    assert.equal(stats.compiled, 2);
    assert.ok(stats.originalBytes > 0);
    assert.ok(stats.compiledBytes > 0);
  });
});

describe('NLExpander', () => {
  it('should initialize without errors', () => {
    const expander = new NLExpander({ nodeId: 'test-node' });
    assert.ok(expander);
  });

  it('should expand a template byte to a string', () => {
    const expander = new NLExpander({ verbosity: 'medium' });
    const result = expander.expand(Buffer.from([0x74])); // STATUS_OK
    assert.ok(typeof result === 'string');
    assert.ok(result.length > 5);
  });

  it('should track stats', () => {
    const expander = new NLExpander();
    expander.expand(Buffer.from([0x74]));
    expander.expand(Buffer.from([0x79]));
    const stats = expander.getStats();
    assert.equal(stats.expanded, 2);
    assert.ok(stats.bytesReceived > 0);
    assert.ok(stats.charactersGenerated > 0);
  });
});

describe('Compiler + Expander Integration', () => {
  it('should compress and expand a deploy command', () => {
    const compiler = new NLCompiler();
    const expander = new NLExpander({ verbosity: 'medium' });

    const bytecode = compiler.compile('deploy website to production');
    const expanded = expander.expand(bytecode);

    assert.ok(expanded.includes('website'), 'Expansion should contain project name');
    assert.ok(expanded.includes('production'), 'Expansion should contain environment');
  });

  it('should compress and expand a status command', () => {
    const compiler = new NLCompiler();
    const expander = new NLExpander({ verbosity: 'short' });

    const bytecode = compiler.compile('status nginx');
    const expanded = expander.expand(bytecode);

    assert.ok(expanded.toLowerCase().includes('nginx') || expanded.toLowerCase().includes('status'),
      `Expected status-related expansion, got: "${expanded}"`);
  });

  it('should handle text with mixed known and unknown words', () => {
    const compiler = new NLCompiler();
    const expander = new NLExpander();

    const text = 'the server is running but the database is offline';
    const bytecode = compiler.compile(text);
    const expanded = expander.expand(bytecode);

    // Should reconstruct the words
    assert.ok(expanded.includes('server'), 'Should contain "server"');
    assert.ok(expanded.includes('running'), 'Should contain "running"');
    assert.ok(expanded.includes('offline'), 'Should contain "offline"');
  });
});

describe('Verbosity Levels', () => {
  it('should produce different length outputs for short/medium/long', () => {
    const compiler = new NLCompiler();

    const shortExp = new NLExpander({ verbosity: 'short' });
    const mediumExp = new NLExpander({ verbosity: 'medium' });
    const longExp = new NLExpander({ verbosity: 'long' });

    const bytecode = compiler.compile('deploy myapp to production');

    const shortResult = shortExp.expand(bytecode);
    const mediumResult = mediumExp.expand(bytecode);
    const longResult = longExp.expand(bytecode);

    assert.ok(shortResult.length < mediumResult.length,
      `Short (${shortResult.length}) should be shorter than medium (${mediumResult.length})`);
    assert.ok(mediumResult.length < longResult.length,
      `Medium (${mediumResult.length}) should be shorter than long (${longResult.length})`);
  });

  it('should produce different length for status template', () => {
    const shortExp = new NLExpander({ verbosity: 'short' });
    const longExp = new NLExpander({ verbosity: 'long' });

    // STATUS_OK template
    const bytecode = Buffer.from([0x74]);

    const shortResult = shortExp.expand(bytecode);
    const longResult = longExp.expand(bytecode);

    assert.ok(longResult.length > shortResult.length,
      `Long (${longResult.length}) should be longer than short (${shortResult.length})`);
  });
});

describe('Context Preservation', () => {
  it('should preserve context across compilations', () => {
    const compiler = new NLCompiler();

    // First compile sets context
    compiler.compile('deploy my-site to production', { PROJECT: 'my-site', ENVIRONMENT: 'production' });

    // Verify context was stored
    assert.equal(compiler.context.get('PROJECT'), 'my-site');
    assert.equal(compiler.context.get('ENVIRONMENT'), 'production');
  });

  it('should inject context into long-form expansions', () => {
    const expander = new NLExpander({ verbosity: 'long' });
    expander.setContext('PROJECT', 'test-app');
    expander.setContext('ENVIRONMENT', 'staging');

    // Expand a deployment template with context
    const expanded = expander.expand(Buffer.from([0x78]), {
      PROJECT: 'test-app',
      ENVIRONMENT: 'staging',
    });

    assert.ok(expanded.includes('test-app') || expanded.includes('staging'),
      `Expected context vars in expansion, got: "${expanded}"`);
  });
});
