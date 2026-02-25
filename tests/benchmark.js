/**
 * MeshLang Compression Benchmark
 * ================================
 * 
 * Demonstrates MeshLang's compression capabilities with realistic messages.
 * Run: node tests/benchmark.js
 */

import { NLCompiler } from '../src/core/nl-compiler.js';
import { NLExpander } from '../src/core/nl-expander.js';

// Suppress default logger output for clean benchmark
process.env.MESHLANG_LOG_LEVEL = 'ERROR';

const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: 'medium', nodeId: 'benchmark' });

const LORA_MAX_BYTES = 200;

const messages = [
  // Template matches (best case — 1 byte)
  { category: 'Template', text: 'all good' },
  { category: 'Template', text: 'deployment successful' },
  { category: 'Template', text: 'hello' },
  { category: 'Template', text: 'emergency' },

  // Commands
  { category: 'Command', text: 'deploy my-website to production' },
  { category: 'Command', text: 'status nginx' },
  { category: 'Command', text: 'restart database-service' },
  { category: 'Command', text: 'fix broken-api' },

  // Natural text (common words)
  { category: 'Text', text: 'the system is running and the service is connected' },
  { category: 'Text', text: 'I need you to check the status of the server and fix any issues' },
  { category: 'Text', text: 'the deployment failed and we need to restart the service' },

  // Natural text (mixed known/unknown)
  { category: 'Mixed', text: 'the kubernetes cluster is healthy but prometheus is showing warnings' },
  { category: 'Mixed', text: 'please update the firewall configuration and verify the certificates' },
];

console.log('');
console.log('╔══════════════════════════════════════════════════════════════════════╗');
console.log('║                   MeshLang Compression Benchmark                    ║');
console.log('║          Semantic compression for LoRa mesh networks                ║');
console.log('╚══════════════════════════════════════════════════════════════════════╝');
console.log('');

const results = [];
let totalOriginal = 0;
let totalCompressed = 0;

for (const { category, text } of messages) {
  const originalBytes = Buffer.byteLength(text, 'utf8');
  const bytecode = compiler.compile(text);
  const compressedBytes = bytecode.length;
  const ratio = ((1 - compressedBytes / originalBytes) * 100).toFixed(1);
  const expanded = expander.expand(bytecode);
  const expandedBytes = Buffer.byteLength(expanded, 'utf8');
  const expansionRatio = (expandedBytes / compressedBytes).toFixed(1);

  totalOriginal += originalBytes;
  totalCompressed += compressedBytes;

  results.push({ category, text, originalBytes, compressedBytes, ratio, expanded, expandedBytes, expansionRatio });
}

// Print results
console.log('┌─────────┬────────────────────────────────────────────┬───────┬──────┬────────┐');
console.log('│ Type    │ Message                                    │ Orig  │ Comp │ Ratio  │');
console.log('├─────────┼────────────────────────────────────────────┼───────┼──────┼────────┤');

for (const r of results) {
  const type = r.category.padEnd(8);
  const msg = r.text.length > 42 ? r.text.substring(0, 39) + '...' : r.text.padEnd(42);
  const orig = String(r.originalBytes).padStart(5);
  const comp = String(r.compressedBytes).padStart(4);
  const ratio = (r.ratio + '%').padStart(6);
  console.log(`│ ${type}│ ${msg} │ ${orig} │ ${comp} │ ${ratio} │`);
}

console.log('└─────────┴────────────────────────────────────────────┴───────┴──────┴────────┘');

// Summary
const overallRatio = ((1 - totalCompressed / totalOriginal) * 100).toFixed(1);
console.log('');
console.log('── Summary ──────────────────────────────────────────────────────────────');
console.log(`  Messages tested:        ${results.length}`);
console.log(`  Total original bytes:   ${totalOriginal}`);
console.log(`  Total compressed bytes:  ${totalCompressed}`);
console.log(`  Overall compression:     ${overallRatio}%`);
console.log(`  Average per message:     ${(totalOriginal / results.length).toFixed(0)} → ${(totalCompressed / results.length).toFixed(0)} bytes`);
console.log('');

// LoRa fit analysis
const fitsInOnePacket = results.filter(r => r.compressedBytes <= LORA_MAX_BYTES).length;
console.log('── LoRa Compatibility (200-byte limit) ──────────────────────────────────');
console.log(`  Messages fitting in 1 packet:  ${fitsInOnePacket}/${results.length}`);
console.log(`  Messages per packet (avg):     ${Math.floor(LORA_MAX_BYTES / (totalCompressed / results.length))}`);
console.log('');

// Expansion demo
console.log('── Expansion Examples ────────────────────────────────────────────────────');
console.log('');
for (const r of results.slice(0, 5)) {
  console.log(`  Input:    "${r.text}"`);
  console.log(`  Bytes:    ${r.originalBytes} → ${r.compressedBytes} (${r.ratio}% compression)`);
  console.log(`  Expanded: "${r.expanded}"`);
  console.log(`  Gain:     ${r.compressedBytes} bytes → ${r.expandedBytes} chars (${r.expansionRatio}x expansion)`);
  console.log('');
}

console.log('══════════════════════════════════════════════════════════════════════════');
console.log('');
