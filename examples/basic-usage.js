/**
 * MeshLang Basic Usage Example
 * =============================
 *
 * Demonstrates the core compile/expand pipeline, bigram compression,
 * and Meshtastic protocol awareness.
 *
 * Run: node examples/basic-usage.js
 */

import {
  NLCompiler,
  NLExpander,
  estimateCompression,
  bigramCompress,
  bigramDecompress,
  analyzePacketFit,
  estimateAirtime,
  MAX_PAYLOAD_BYTES,
} from "../src/index.js";

// Suppress info logs for clean output
process.env.MESHLANG_LOG_LEVEL = "ERROR";

const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: "medium", nodeId: "demo-node" });

console.log("");
console.log("╔════════════════════════════════════════════════════════╗");
console.log("║              MeshLang Basic Usage Demo                 ║");
console.log("╚════════════════════════════════════════════════════════╝");
console.log("");

// ─── 1. Template Compression (1 byte!) ──────────────────────────────

console.log("── 1. Template Compression (1 byte) ───────────────────");
const templates = [
  "all good",
  "deployment successful",
  "emergency",
  "hello",
  "roger that",
  "copy that",
  "SOS",
];
for (const phrase of templates) {
  const bc = compiler.compile(phrase);
  const exp = expander.expand(bc);
  const orig = Buffer.byteLength(phrase);
  console.log(`  "${phrase}" (${orig}B) → ${bc.length} byte → "${exp}"`);
}
console.log("");

// ─── 2. Command Compression ─────────────────────────────────────────

console.log("── 2. Command Compression ──────────────────────────────");
const commands = [
  "deploy my-website to production",
  "status nginx",
  "restart mesh-relay",
];
for (const cmd of commands) {
  const bc = compiler.compile(cmd);
  const exp = expander.expand(bc);
  const orig = Buffer.byteLength(cmd);
  const ratio = ((1 - bc.length / orig) * 100).toFixed(0);
  console.log(`  "${cmd}" → ${bc.length} bytes (${ratio}% smaller)`);
  console.log(`    ↳ "${exp}"`);
}
console.log("");

// ─── 3. Natural Text with Bigram Compression ────────────────────────

console.log("── 3. Natural Text (Bigram + Word Compression) ────────");
const texts = [
  "trail is blocked by fallen tree near mile marker 7",
  "missing hiker last seen near the north ridge trailhead",
  "sensor reading: temperature 72F, humidity 45%, wind 12mph NW",
  "All teams report to checkpoint alpha for briefing",
];
for (const text of texts) {
  const bc = compiler.compile(text);
  const exp = expander.expand(bc);
  const orig = Buffer.byteLength(text);
  const ratio = ((1 - bc.length / orig) * 100).toFixed(0);
  console.log(`  "${text.substring(0, 55)}${text.length > 55 ? "..." : ""}"`);
  console.log(`    ${orig} → ${bc.length} bytes (${ratio}% compression)`);
}
console.log("");

// ─── 4. Verbosity Levels ────────────────────────────────────────────

console.log("── 4. Verbosity Levels ─────────────────────────────────");
const shortExp = new NLExpander({ verbosity: "short" });
const longExp = new NLExpander({ verbosity: "long" });
const bc = compiler.compile("all good");
console.log(`  Short:  "${shortExp.expand(bc)}"`);
console.log(`  Medium: "${expander.expand(bc)}"`);
console.log(`  Long:   "${longExp.expand(bc)}"`);
console.log("");

// ─── 5. Bigram Encoder (standalone) ─────────────────────────────────

console.log("── 5. Bigram Encoder (SMAZ2-inspired) ─────────────────");
const bigramText = "Emergency evacuation required at base camp immediately";
const compressed = bigramCompress(bigramText);
const decompressed = bigramDecompress(compressed);
console.log(`  Original:     "${bigramText}" (${bigramText.length} bytes)`);
console.log(
  `  Compressed:   ${compressed.length} bytes (${((1 - compressed.length / bigramText.length) * 100).toFixed(0)}% smaller)`,
);
console.log(`  Decompressed: "${decompressed}"`);
console.log("");

// ─── 6. Meshtastic Packet Analysis ──────────────────────────────────

console.log("── 6. Meshtastic Packet Analysis ──────────────────────");
console.log(`  Max Meshtastic payload: ${MAX_PAYLOAD_BYTES} bytes`);
console.log("");
const messages = [
  "all good",
  "deploy field-ops to production",
  "missing hiker last seen near the north ridge trailhead",
];
for (const msg of messages) {
  const bytecode = compiler.compile(msg);
  const fit = analyzePacketFit(bytecode.length);
  const airtime = estimateAirtime(bytecode.length, "LONG_FAST");
  console.log(`  "${msg.substring(0, 50)}${msg.length > 50 ? "..." : ""}"`);
  console.log(
    `    ${bytecode.length} bytes, fits: ${fit.fits ? "✓" : "✗"}, utilization: ${fit.utilization}, airtime: ${airtime.airtimeMs}ms`,
  );
}
console.log("");

// ─── 7. Context Variables ───────────────────────────────────────────

console.log("── 7. Context Variables (never retransmitted) ─────────");
const ctxExpander = new NLExpander({ verbosity: "long" });
ctxExpander.setContext("PROJECT", "field-ops");
ctxExpander.setContext("ENVIRONMENT", "staging");
const deployBc = compiler.compile("deploying");
const ctxExpanded = ctxExpander.expand(deployBc, {
  PROJECT: "field-ops",
  ENVIRONMENT: "staging",
});
console.log(`  Context: PROJECT=field-ops, ENVIRONMENT=staging`);
console.log(`  "deploying" → "${ctxExpanded}"`);
console.log("");

console.log("════════════════════════════════════════════════════════");
console.log("");
