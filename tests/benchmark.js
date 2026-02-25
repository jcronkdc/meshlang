/**
 * MeshLang Compression Benchmark
 * ================================
 *
 * Comprehensive benchmark with real-world Meshtastic scenarios.
 * Demonstrates compression across SAR, hiking, off-grid, weather,
 * emergency, and technical operations use cases.
 *
 * Run: node tests/benchmark.js
 */

import { NLCompiler } from "../src/core/nl-compiler.js";
import { NLExpander } from "../src/core/nl-expander.js";
import {
  bigramCompress,
  bigramDecompress,
} from "../src/core/bigram-encoder.js";
import {
  MAX_PAYLOAD_BYTES,
  EFFECTIVE_PAYLOAD,
  analyzePacketFit,
  estimateAirtime,
} from "../src/core/meshtastic.js";

// Suppress logger for clean output
process.env.MESHLANG_LOG_LEVEL = "ERROR";

const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: "medium", nodeId: "benchmark" });

const messages = [
  // ─── Templates (1-byte compression) ──────────────────────────────
  { category: "Template", text: "all good" },
  { category: "Template", text: "deployment successful" },
  { category: "Template", text: "hello" },
  { category: "Template", text: "emergency" },
  { category: "Template", text: "roger that" },
  { category: "Template", text: "copy that" },
  { category: "Template", text: "SOS" },

  // ─── Commands ────────────────────────────────────────────────────
  { category: "Command", text: "deploy field-ops to production" },
  { category: "Command", text: "status nginx" },
  { category: "Command", text: "restart mesh-relay" },

  // ─── Outdoor / Hiking ────────────────────────────────────────────
  { category: "Outdoor", text: "heading back to camp before sunset" },
  {
    category: "Outdoor",
    text: "trail is blocked by fallen tree near mile marker 7",
  },
  {
    category: "Outdoor",
    text: "water source found at the river crossing about 2 miles north",
  },
  { category: "Outdoor", text: "weather looks clear for the next few hours" },
  {
    category: "Outdoor",
    text: "we made it to the summit, starting descent now",
  },

  // ─── Search and Rescue ───────────────────────────────────────────
  {
    category: "SAR",
    text: "missing hiker last seen near the north ridge trailhead",
  },
  { category: "SAR", text: "team alpha proceeding to search sector 4" },
  {
    category: "SAR",
    text: "subject found alive, requesting medical evacuation",
  },
  {
    category: "SAR",
    text: "visibility is deteriorating, switching to grid search pattern",
  },

  // ─── Emergency / Off-Grid ────────────────────────────────────────
  {
    category: "Emergency",
    text: "need medical help, injured hiker with broken leg at waypoint bravo",
  },
  {
    category: "Emergency",
    text: "flash flood warning, evacuate all personnel from the valley",
  },
  {
    category: "Emergency",
    text: "lost GPS signal, navigating by compass heading 270 degrees",
  },

  // ─── Technical / IoT ─────────────────────────────────────────────
  {
    category: "Tech",
    text: "solar panel voltage dropped below threshold, switching to battery",
  },
  {
    category: "Tech",
    text: "mesh node 7 is offline, last heartbeat was 45 minutes ago",
  },
  {
    category: "Tech",
    text: "sensor reading: temperature 72F, humidity 45%, wind 12mph NW",
  },

  // ─── Long Messages (stress test) ────────────────────────────────
  {
    category: "Long",
    text: "All teams report status. Team alpha is at checkpoint one and proceeding north. Team bravo has reached the river crossing and is waiting for further instructions. Weather conditions are stable but expected to deteriorate after midnight.",
  },
];

// ─── Run Benchmark ───────────────────────────────────────────────────

console.log("");
console.log(
  "╔══════════════════════════════════════════════════════════════════════════╗",
);
console.log(
  "║                     MeshLang Compression Benchmark                      ║",
);
console.log(
  "║           Semantic compression for LoRa / Meshtastic networks           ║",
);
console.log(
  "║                                                                         ║",
);
console.log(
  "║  Compression layers:                                                    ║",
);
console.log(
  "║    1. Template matching    →  1 byte  (common phrases)                  ║",
);
console.log(
  "║    2. Command detection    →  3-15 bytes (opcodes + args)               ║",
);
console.log(
  "║    3. Word dictionary      →  1 byte per common word (256 words)        ║",
);
console.log(
  "║    4. Bigram encoding      →  ~50% compression (SMAZ2-inspired)         ║",
);
console.log(
  "║    5. Best-path selection  →  smallest output wins                      ║",
);
console.log(
  "╚══════════════════════════════════════════════════════════════════════════╝",
);
console.log("");

const results = [];
let totalOriginal = 0;
let totalCompressed = 0;

for (const { category, text } of messages) {
  const originalBytes = Buffer.byteLength(text, "utf8");
  const bytecode = compiler.compile(text);
  const compressedBytes = bytecode.length;
  const ratio = ((1 - compressedBytes / originalBytes) * 100).toFixed(1);
  const expanded = expander.expand(bytecode);
  const expandedBytes = Buffer.byteLength(expanded, "utf8");
  const expansionRatio = (expandedBytes / compressedBytes).toFixed(1);
  const packetFit = analyzePacketFit(compressedBytes);

  totalOriginal += originalBytes;
  totalCompressed += compressedBytes;

  results.push({
    category,
    text,
    originalBytes,
    compressedBytes,
    ratio,
    expanded,
    expandedBytes,
    expansionRatio,
    packetFit,
  });
}

// ─── Results Table ───────────────────────────────────────────────────

console.log(
  "┌───────────┬────────────────────────────────────────────────────┬───────┬──────┬────────┬──────┐",
);
console.log(
  "│ Category  │ Message                                            │ Orig  │ Comp │ Ratio  │ Fits │",
);
console.log(
  "├───────────┼────────────────────────────────────────────────────┼───────┼──────┼────────┼──────┤",
);

for (const r of results) {
  const cat = r.category.padEnd(10);
  const msg =
    r.text.length > 50 ? r.text.substring(0, 47) + "..." : r.text.padEnd(50);
  const orig = String(r.originalBytes).padStart(5);
  const comp = String(r.compressedBytes).padStart(4);
  const ratio = (r.ratio + "%").padStart(6);
  const fits = r.packetFit.fits ? "  ✓ " : "  ✗ ";
  console.log(`│ ${cat}│ ${msg} │ ${orig} │ ${comp} │ ${ratio} │${fits}│`);
}

console.log(
  "└───────────┴────────────────────────────────────────────────────┴───────┴──────┴────────┴──────┘",
);

// ─── Category Breakdown ──────────────────────────────────────────────

const categories = {};
for (const r of results) {
  if (!categories[r.category])
    categories[r.category] = { original: 0, compressed: 0, count: 0 };
  categories[r.category].original += r.originalBytes;
  categories[r.category].compressed += r.compressedBytes;
  categories[r.category].count++;
}

console.log("");
console.log(
  "── Compression by Category ──────────────────────────────────────────────",
);
for (const [cat, data] of Object.entries(categories)) {
  const ratio = ((1 - data.compressed / data.original) * 100).toFixed(1);
  const avg = (data.original / data.count).toFixed(0);
  const avgComp = (data.compressed / data.count).toFixed(0);
  console.log(
    `  ${cat.padEnd(12)} ${data.count} msgs  avg ${avg} → ${avgComp} bytes  (${ratio}% compression)`,
  );
}

// ─── Overall Summary ─────────────────────────────────────────────────

const overallRatio = ((1 - totalCompressed / totalOriginal) * 100).toFixed(1);
const fitsInOnePacket = results.filter((r) => r.packetFit.fits).length;

console.log("");
console.log(
  "── Overall Summary ──────────────────────────────────────────────────────",
);
console.log(`  Messages tested:           ${results.length}`);
console.log(`  Total original bytes:      ${totalOriginal}`);
console.log(`  Total compressed bytes:    ${totalCompressed}`);
console.log(`  Overall compression:       ${overallRatio}%`);
console.log(`  Bytes saved:               ${totalOriginal - totalCompressed}`);
console.log(
  `  Average per message:       ${(totalOriginal / results.length).toFixed(0)} → ${(totalCompressed / results.length).toFixed(0)} bytes`,
);
console.log(
  `  Fit in single LoRa packet: ${fitsInOnePacket}/${results.length} (max ${MAX_PAYLOAD_BYTES} bytes)`,
);

// ─── Meshtastic Airtime Analysis ─────────────────────────────────────

console.log("");
console.log(
  "── Meshtastic Airtime Savings (LONG_FAST preset) ───────────────────────",
);
const uncompressedAirtime = estimateAirtime(totalOriginal, "LONG_FAST");
const compressedAirtime = estimateAirtime(totalCompressed, "LONG_FAST");
const airtimeSaved =
  uncompressedAirtime.airtimeSeconds - compressedAirtime.airtimeSeconds;
console.log(
  `  Without MeshLang:   ${uncompressedAirtime.airtimeSeconds.toFixed(2)}s airtime`,
);
console.log(
  `  With MeshLang:      ${compressedAirtime.airtimeSeconds.toFixed(2)}s airtime`,
);
console.log(
  `  Airtime saved:      ${airtimeSaved.toFixed(2)}s (${((airtimeSaved / uncompressedAirtime.airtimeSeconds) * 100).toFixed(0)}%)`,
);
console.log(
  `  More messages/hour: ${Math.floor(3600 / compressedAirtime.airtimeSeconds)} vs ${Math.floor(3600 / uncompressedAirtime.airtimeSeconds)}`,
);

// ─── Bigram vs Word-Level Comparison ─────────────────────────────────

console.log("");
console.log(
  "── Bigram Encoder Standalone Test ──────────────────────────────────────",
);
const bigramTests = [
  "The quick brown fox jumps over the lazy dog",
  "Emergency evacuation required at base camp immediately",
  "Sensor readings show temperature dropping rapidly",
  "All teams report to checkpoint alpha for briefing",
  "Weather forecast calls for heavy rain and high winds tonight",
];

for (const text of bigramTests) {
  const orig = Buffer.byteLength(text, "utf8");
  const compressed = bigramCompress(text);
  const decompressed = bigramDecompress(compressed);
  const ratio = ((1 - compressed.length / orig) * 100).toFixed(1);
  const roundTrip =
    decompressed.toLowerCase() === text.toLowerCase() ? "✓" : "≈";
  console.log(
    `  ${roundTrip} "${text.substring(0, 55)}${text.length > 55 ? "..." : ""}"`,
  );
  console.log(
    `    ${orig} → ${compressed.length} bytes (${ratio}% compression)`,
  );
}

// ─── Expansion Examples ──────────────────────────────────────────────

console.log("");
console.log(
  "── Expansion Examples (1 byte → full sentence) ─────────────────────────",
);
const expansionExamples = results
  .filter((r) => r.compressedBytes <= 2)
  .slice(0, 6);
for (const r of expansionExamples) {
  console.log(`  "${r.text}" → ${r.compressedBytes} byte`);
  console.log(`    ↳ "${r.expanded}"`);
}

console.log("");
console.log(
  "════════════════════════════════════════════════════════════════════════════",
);
console.log("");
