/**
 * MeshLang + Meshtastic Integration Example
 * ===========================================
 * 
 * Shows how MeshLang would integrate with a Meshtastic radio.
 * This is a pseudocode-style example — replace the Meshtastic API
 * calls with your actual radio connection.
 * 
 * Run: node examples/meshtastic-integration.js
 */

import { NLCompiler, NLExpander } from '../src/index.js';

// Suppress info logs for clean output
process.env.MESHLANG_LOG_LEVEL = 'ERROR';

// ─── Setup ──────────────────────────────────────────────────────────

const LORA_MAX_BYTES = 200;

// Node A: "Base Station" — compresses and sends
const nodeA = {
  compiler: new NLCompiler(),
  expander: new NLExpander({ verbosity: 'medium', nodeId: 'base-station' }),
};

// Node B: "Field Unit" — receives and expands
const nodeB = {
  compiler: new NLCompiler(),
  expander: new NLExpander({ verbosity: 'medium', nodeId: 'field-unit' }),
};

// ─── Simulated Meshtastic Radio ─────────────────────────────────────

// In real code, this would be:
//   import { HttpConnection } from '@meshtastic/js';
//   const connection = new HttpConnection();
//   await connection.connect({ address: 'http://meshtastic.local' });

const simulatedRadio = {
  buffer: [],

  // Simulates: connection.sendData(chunk, { portnum: 256 })
  send(chunk, fromNode) {
    console.log(`  📡 [${fromNode}] Transmitting ${chunk.length} bytes over LoRa...`);
    if (chunk.length > LORA_MAX_BYTES) {
      console.log(`  ⚠️  Warning: ${chunk.length} bytes exceeds ${LORA_MAX_BYTES}-byte LoRa limit!`);
    }
    this.buffer.push({ data: chunk, from: fromNode });
  },

  // Simulates: connection.onFromRadio((packet) => ...)
  receive(toNode) {
    const packet = this.buffer.shift();
    if (packet) {
      console.log(`  📡 [${toNode}] Received ${packet.data.length} bytes from ${packet.from}`);
    }
    return packet;
  },
};

// ─── Conversation Simulation ────────────────────────────────────────

console.log('');
console.log('╔══════════════════════════════════════════════════════════════╗');
console.log('║         MeshLang + Meshtastic Integration Demo              ║');
console.log('╚══════════════════════════════════════════════════════════════╝');
console.log('');

// Set shared context (both nodes know this — never retransmitted)
for (const node of [nodeA, nodeB]) {
  node.expander.setContext('PROJECT', 'field-ops');
  node.expander.setContext('ENVIRONMENT', 'production');
  node.expander.setContext('NODE_COUNT', '5');
}

// ─── Message 1: Base → Field ────────────────────────────────────────

console.log('── Message 1: Base Station → Field Unit ──');
{
  const humanMessage = 'deploy field-ops to production';
  const originalBytes = Buffer.byteLength(humanMessage, 'utf8');

  // Compress
  const bytecode = nodeA.compiler.compile(humanMessage);
  console.log(`  Human:      "${humanMessage}" (${originalBytes} bytes)`);
  console.log(`  Compressed: ${bytecode.length} bytes (${((1 - bytecode.length / originalBytes) * 100).toFixed(0)}% smaller)`);

  // Send over radio
  simulatedRadio.send(bytecode, 'base-station');

  // Receive on other side
  const packet = simulatedRadio.receive('field-unit');
  const expanded = nodeB.expander.expand(packet.data, { PROJECT: 'field-ops', ENVIRONMENT: 'production' });
  console.log(`  Expanded:   "${expanded}"`);
}
console.log('');

// ─── Message 2: Field → Base (acknowledgment) ──────────────────────

console.log('── Message 2: Field Unit → Base Station ──');
{
  const humanMessage = 'all good';
  const originalBytes = Buffer.byteLength(humanMessage, 'utf8');

  const bytecode = nodeB.compiler.compile(humanMessage);
  console.log(`  Human:      "${humanMessage}" (${originalBytes} bytes)`);
  console.log(`  Compressed: ${bytecode.length} byte (${((1 - bytecode.length / originalBytes) * 100).toFixed(0)}% smaller)`);

  simulatedRadio.send(bytecode, 'field-unit');

  const packet = simulatedRadio.receive('base-station');
  const expanded = nodeA.expander.expand(packet.data);
  console.log(`  Expanded:   "${expanded}"`);
}
console.log('');

// ─── Message 3: Base → Field (emergency) ────────────────────────────

console.log('── Message 3: Base Station → Field Unit (Emergency) ──');
{
  const humanMessage = 'emergency';
  const originalBytes = Buffer.byteLength(humanMessage, 'utf8');

  const bytecode = nodeA.compiler.compile(humanMessage);
  console.log(`  Human:      "${humanMessage}" (${originalBytes} bytes)`);
  console.log(`  Compressed: ${bytecode.length} byte`);

  simulatedRadio.send(bytecode, 'base-station');

  const packet = simulatedRadio.receive('field-unit');
  const expanded = nodeB.expander.expand(packet.data);
  console.log(`  Expanded:   "${expanded}"`);
}
console.log('');

// ─── Message 4: Natural text ────────────────────────────────────────

console.log('── Message 4: Field Unit → Base Station (Natural Text) ──');
{
  const humanMessage = 'the system is running but the network is disconnected and I need help';
  const originalBytes = Buffer.byteLength(humanMessage, 'utf8');

  const bytecode = nodeB.compiler.compile(humanMessage);
  console.log(`  Human:      "${humanMessage}"`);
  console.log(`  Original:   ${originalBytes} bytes`);
  console.log(`  Compressed: ${bytecode.length} bytes (${((1 - bytecode.length / originalBytes) * 100).toFixed(0)}% smaller)`);
  console.log(`  Fits LoRa:  ${bytecode.length <= LORA_MAX_BYTES ? 'Yes' : 'No'}`);

  simulatedRadio.send(bytecode, 'field-unit');

  const packet = simulatedRadio.receive('base-station');
  const expanded = nodeA.expander.expand(packet.data);
  console.log(`  Expanded:   "${expanded}"`);
}
console.log('');

// ─── Summary ────────────────────────────────────────────────────────

console.log('── Integration Notes ──────────────────────────────────────────');
console.log('  To use with a real Meshtastic radio:');
console.log('  1. npm install @meshtastic/js');
console.log('  2. Connect via HTTP, BLE, or Serial');
console.log('  3. Replace simulatedRadio.send() with connection.sendData()');
console.log('  4. Replace simulatedRadio.receive() with connection.onFromRadio()');
console.log('  5. Use portnum 256+ (private app ports) for MeshLang data');
console.log('');
