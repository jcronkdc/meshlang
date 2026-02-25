/**
 * MeshLang Basic Usage Example
 * =============================
 * 
 * Demonstrates the core compile/expand pipeline.
 * Run: node examples/basic-usage.js
 */

import { NLCompiler, NLExpander, estimateCompression } from '../src/index.js';

// Suppress info logs for clean output
process.env.MESHLANG_LOG_LEVEL = 'ERROR';

// 1. Create compiler and expander
const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: 'medium', nodeId: 'demo-node' });

console.log('=== MeshLang Basic Usage ===\n');

// 2. Compile a human message to bytecode
const message = 'deploy my-website to production';
const bytecode = compiler.compile(message);

console.log(`Original:   "${message}" (${Buffer.byteLength(message)} bytes)`);
console.log(`Compressed: ${bytecode.length} bytes (${((1 - bytecode.length / Buffer.byteLength(message)) * 100).toFixed(1)}% reduction)`);
console.log(`Bytecode:   [${[...bytecode].map(b => '0x' + b.toString(16).padStart(2, '0')).join(', ')}]`);
console.log('');

// 3. Expand the bytecode back to natural language
const expanded = expander.expand(bytecode);
console.log(`Expanded:   "${expanded}"`);
console.log('');

// 4. Template compression (best case: 1 byte!)
console.log('--- Template Compression ---');
const templates = ['all good', 'deployment successful', 'emergency', 'hello'];
for (const phrase of templates) {
  const bc = compiler.compile(phrase);
  const exp = expander.expand(bc);
  console.log(`  "${phrase}" → ${bc.length} byte → "${exp}"`);
}
console.log('');

// 5. Verbosity levels
console.log('--- Verbosity Levels ---');
const shortExp = new NLExpander({ verbosity: 'short' });
const longExp = new NLExpander({ verbosity: 'long' });
const bc = compiler.compile('all good');
console.log(`  Short:  "${shortExp.expand(bc)}"`);
console.log(`  Medium: "${expander.expand(bc)}"`);
console.log(`  Long:   "${longExp.expand(bc)}"`);
console.log('');

// 6. Context variables
console.log('--- Context Variables ---');
const ctxExpander = new NLExpander({ verbosity: 'long' });
ctxExpander.setContext('PROJECT', 'my-api');
ctxExpander.setContext('ENVIRONMENT', 'staging');
const deployBc = compiler.compile('deploying');
const ctxExpanded = ctxExpander.expand(deployBc, { PROJECT: 'my-api', ENVIRONMENT: 'staging' });
console.log(`  With context: "${ctxExpanded}"`);
console.log('');

// 7. Estimate compression for arbitrary text
console.log('--- Compression Estimates ---');
const texts = [
  'the system is running and the service is connected',
  'please check the status of the server',
  'I need help with the deployment',
];
for (const t of texts) {
  const est = estimateCompression(t);
  console.log(`  "${t}"`);
  console.log(`    ${est.originalBytes} → ~${est.compressedBytes} bytes (${est.compressionRatio} savings, ${est.tier1Coverage} dictionary coverage)`);
}
console.log('');
console.log('=== Done ===');
