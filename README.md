# MeshLang

**Semantic compression for LoRa mesh networks.** Turn 233-byte Meshtastic packets into rich, human-readable communication.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-green.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#architecture)

---

## The Problem

Meshtastic LoRa radios are limited to **233-byte** payloads. On the default LONG_FAST preset, a single packet takes **~0.7 seconds** of airtime. Networks with just a few active users get congested fast. Long messages? Impossible without fragmentation.

## The Solution

MeshLang compresses _meaning_, not just bytes. Five compression layers work together:

| Layer             | Technique                              | Compression | Example                             |
| ----------------- | -------------------------------------- | ----------- | ----------------------------------- |
| **1. Templates**  | Common phrases → 1-byte IDs            | 80-97%      | `"all good"` → 1 byte               |
| **2. Commands**   | Opcodes + compact args                 | 25-42%      | `"deploy X to Y"` → opcode + args   |
| **3. Dictionary** | 256 common words → 1 byte each         | 50-92%      | `"the system is running"` → 5 bytes |
| **4. Bigram**     | SMAZ2-inspired character-pair encoding | 35-67%      | Any English text                    |
| **5. Best-path**  | Automatically picks smallest output    | —           | Always optimal                      |

**Result: 57% average compression across real-world messages. Every message fits in a single LoRa packet.**

## Quick Start

```bash
npm install meshlang
```

```javascript
import { NLCompiler, NLExpander } from "meshlang";

const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: "medium" });

// "deployment successful" (21 bytes) → 1 byte (95.2% compression)
const bytecode = compiler.compile("deployment successful");
const expanded = expander.expand(bytecode);
// → "Deployment of {PROJECT} completed successfully."

// Works with any text — bigram compression handles unknown vocabulary
const bc2 = compiler.compile(
  "missing hiker last seen near the north ridge trailhead",
);
// 54 bytes → 30 bytes (44.4% compression)
```

## Benchmark Results

Tested across 26 real-world messages (SAR, hiking, emergency, technical):

```
┌───────────┬──────────────────────────────────────────┬───────┬──────┬────────┐
│ Category  │ Message                                  │ Orig  │ Comp │ Ratio  │
├───────────┼──────────────────────────────────────────┼───────┼──────┼────────┤
│ Template  │ all good                                 │     8 │    1 │  87.5% │
│ Template  │ deployment successful                    │    21 │    1 │  95.2% │
│ Template  │ roger that                               │    10 │    1 │  90.0% │
│ Template  │ SOS                                      │     3 │    1 │  66.7% │
│ Outdoor   │ heading back to camp before sunset       │    34 │    1 │  97.1% │
│ SAR       │ subject found, requesting medevac        │    50 │   25 │  50.0% │
│ Emergency │ need medical help, injured hiker...      │    66 │   34 │  48.5% │
│ Tech      │ mesh node 7 is offline, last heartbeat...│    57 │   34 │  40.4% │
└───────────┴──────────────────────────────────────────┴───────┴──────┴────────┘

Overall:  1162 bytes → 498 bytes (57.1% compression)
Airtime:  4.18s → 1.79s saved on LONG_FAST (57% less airtime)
Capacity: 2007 messages/hour vs 860 without MeshLang
```

Run `node tests/benchmark.js` for the full 26-message benchmark with airtime analysis.

## How It Works

```
                        ┌─────────────────────────────────────────────┐
                        │            MeshLang Pipeline                │
                        │                                             │
Human Text ──┬──→ Template Match? ──→ 1 byte                         │
  "all good" │                                                       │
  (8 bytes)  ├──→ Command Match?  ──→ opcode + args (3-15 bytes)     │
             │                                                       │
             ├──→ Word Dictionary ──→ 1 byte per known word          │──→ LoRa Radio
             │                                                       │    (233 bytes max)
             ├──→ Bigram Encoder  ──→ ~50% compression               │
             │                                                       │
             └──→ Best-Path Select ──→ smallest wins                 │
                        └─────────────────────────────────────────────┘

                        ┌─────────────────────────────────────────────┐
LoRa Radio ──→          │        NLExpander Pipeline                  │──→ Rich Text
  (1 byte)              │                                             │    "All systems
                        │  Template → context-aware sentence          │     are running
                        │  Opcode   → human-readable description      │     normally."
                        │  Words    → reconstructed sentence          │    (53 chars)
                        │  Bigram   → decompressed text               │
                        └─────────────────────────────────────────────┘
```

## Meshtastic Integration

MeshLang is built specifically for the Meshtastic protocol:

- **Payload limit**: 233 bytes (`Data.payload` max from mesh.proto)
- **Port number**: Uses `320` (private app range 256-511, no registration needed)
- **Packet framing**: `[VERSION:1][FLAGS:1][PAYLOAD...]`
- **Airtime aware**: Includes modem preset data for all 8 Meshtastic presets

```javascript
import {
  NLCompiler,
  NLExpander,
  PortNum,
  analyzePacketFit,
  estimateAirtime,
} from "meshlang";
// import { HttpConnection } from '@meshtastic/js';

const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: "medium" });

// Compress for transmission
const bytecode = compiler.compile(
  "trail blocked by fallen tree near mile marker 7",
);
// 50 bytes → 27 bytes (46% compression)

// Check it fits in a single Meshtastic packet
const fit = analyzePacketFit(bytecode.length);
console.log(fit.fits); // true
console.log(fit.utilization); // "11.8%"

// Estimate airtime on LONG_FAST
const airtime = estimateAirtime(bytecode.length, "LONG_FAST");
console.log(airtime.airtimeMs); // ~97ms

// Send via Meshtastic radio
// connection.sendData(bytecode, { portnum: PortNum.MESHLANG_APP });

// Receive and expand on the other side
// connection.onFromRadio((packet) => {
//   if (packet.portnum === PortNum.MESHLANG_APP) {
//     const message = expander.expand(packet.data);
//     console.log(message);
//   }
// });
```

See `examples/meshtastic-integration.js` for a full two-node conversation simulation.

## API Reference

### NLCompiler

```javascript
const compiler = new NLCompiler({ verbosity: "medium" });

// Compile text to bytecode (picks best compression automatically)
const bytecode = compiler.compile("deploy my-app to staging");

// Compile with Meshtastic packet framing
const packet = compiler.compileForMeshtastic("all good");
// Returns: [VERSION:1][FLAGS:1][PAYLOAD...]

// Get compilation stats
compiler.getStats();
// { compiled: 1, originalBytes: 24, compiledBytes: 15, bigramUsed: 0, ... }
```

### NLExpander

```javascript
const expander = new NLExpander({
  verbosity: "medium", // 'short' | 'medium' | 'long'
  nodeId: "field-unit",
});

// Expand bytecode back to natural language
const text = expander.expand(bytecode);

// Context variables — injected into expansions, never retransmitted
expander.setContext("PROJECT", "field-ops");
expander.setContext("ENVIRONMENT", "production");
```

### Bigram Encoder (standalone)

SMAZ2-inspired compression for arbitrary text:

```javascript
import { bigramCompress, bigramDecompress } from "meshlang";

const compressed = bigramCompress("Emergency evacuation required at base camp");
// 42 bytes → 18 bytes (57% compression)

const original = bigramDecompress(compressed);
// → "emergency evacuation required at base camp"
```

### Meshtastic Utilities

```javascript
import {
  analyzePacketFit,
  estimateAirtime,
  ModemPreset,
  PortNum,
} from "meshlang";

// Check if compressed data fits in one Meshtastic packet
analyzePacketFit(30);
// { fits: true, availableBytes: 229, usedBytes: 30, utilization: "13.1%", chunksNeeded: 1 }

// Estimate LoRa airtime
estimateAirtime(30, "LONG_FAST");
// { airtimeSeconds: 0.108, airtimeMs: 108, maxRange: "20 km", preset: "LONG_FAST" }

// All 8 Meshtastic modem presets with bandwidth, SF, data rate, range, airtime
ModemPreset.LONG_FAST; // Default: 250kHz BW, SF11, 20km range
ModemPreset.VERY_LONG_SLOW; // Extreme: 62.5kHz BW, SF12, 50+ km range
```

### MeshLangGateway

Full send/receive pipeline with optimization, chunking, and statistics:

```javascript
import { MeshLangGateway } from "meshlang";

const gateway = new MeshLangGateway({ nodeId: "base-station" });

const result = await gateway.sendHuman("deploy field-ops to production");
// result.chunks = [Buffer, ...] — ready to send over radio
// result.stats = { input: 30, output: 22, compression: "26.7%", chunkCount: 1 }
```

### MeshLangComplete

Gateway + reliability protocol (ACK, sequence numbers, retries, gap detection):

```javascript
import { MeshLangComplete } from "meshlang";

const mesh = new MeshLangComplete({ nodeId: "node-1", maxRetries: 3 });

mesh.on("transmit", ({ chunks }) => {
  for (const chunk of chunks) radio.send(chunk);
});

mesh.on("userAlert", (alert) => {
  console.log(alert.message); // "Message #42 delivered" or "Message #43 failed"
});

await mesh.sendMessage("subject found alive, requesting medical evacuation");
```

### createMeshLang (Factory)

```javascript
import { createMeshLang } from "meshlang";

const ml = createMeshLang({
  nodeId: "field-unit",
  verbosity: "medium",
  maxRetries: 3,
  enableEncryption: true,
  encryptionKey: "my-psk-256",
});

await ml.send("all good");
ml.setContext("TEAM", "alpha");
ml.destroy();
```

## Architecture

```
meshlang/
├── src/
│   ├── core/
│   │   ├── nl-compiler.js          # NL → bytecode (5-layer compression)
│   │   ├── nl-expander.js          # Bytecode → NL (context-aware expansion)
│   │   ├── bigram-encoder.js       # SMAZ2-inspired bigram + word tables
│   │   ├── compression-dictionary.js # 256 Tier-1 words + phrase templates
│   │   ├── bytecode-vm.js          # Stack-based VM with 256 opcodes
│   │   ├── meshtastic.js           # Protocol constants, packet framing, airtime
│   │   ├── gateway.js              # Full send/receive pipeline
│   │   └── meshlang-complete.js    # Gateway + reliability protocol
│   ├── protocols/
│   │   ├── mesh-optimizer.js       # CBOR + compression + chunking + queue
│   │   ├── mesh-chunking-protocol.js # Message fragmentation & reassembly
│   │   ├── mesh-compression.js     # Adaptive deflate/gzip/brotli
│   │   ├── mesh-cbor-encoder.js    # Compact binary encoding
│   │   ├── mesh-delta-encoder.js   # Delta encoding for state sync
│   │   └── mesh-message-queue.js   # Priority queue with retry logic
│   ├── security/
│   │   ├── encryption.js           # AES-256-GCM with per-message nonces
│   │   ├── reliability-protocol.js # ACK/NACK, sequence numbers, gap detection
│   │   ├── protocol-version.js     # Version negotiation
│   │   ├── context-sync.js         # CRDT-based context synchronization
│   │   └── store-forward.js        # Offline message persistence
│   └── utils/
│       └── logger.js               # Lightweight built-in logger
├── tests/
│   ├── test-compression.js         # 23 compression tests
│   ├── test-pipeline.js            # 13 pipeline tests
│   ├── test-bigram.js              # 26 bigram encoder tests
│   ├── test-meshtastic.js          # 14 Meshtastic constants tests
│   └── benchmark.js                # 26-message benchmark with airtime analysis
└── examples/
    ├── basic-usage.js              # All features walkthrough
    └── meshtastic-integration.js   # Two-node radio simulation
```

**Zero npm dependencies.** Node.js built-ins only (crypto, zlib, events).

## Use Cases

- **Search and Rescue**: Coordinate teams over long-range LoRa with rich messages that fit in single packets
- **Hiking / Backcountry**: Share trail conditions, weather, waypoints over Meshtastic
- **Emergency Comms**: Send detailed emergency messages when every byte of airtime counts
- **Off-Grid IoT**: Compress sensor readings and telemetry for mesh transmission
- **Field Operations**: Deploy, monitor, and coordinate remote infrastructure

## Technical Details

### Bigram Compression

Inspired by [SMAZ2](https://github.com/antirez/smaz2) by Salvatore Sanfilippo (creator of Redis), purpose-built for LoRa short messages. Uses:

- **128 bigram pairs** (most common English character pairs) → 1 byte each
- **256 word table** (mesh/IoT/emergency/outdoor vocabulary) → 2 bytes each
- **Literal pass-through** for ASCII (no expansion)
- **Verbatim escapes** for special/Unicode characters

### Meshtastic Protocol Awareness

Built from the [official Meshtastic protobufs](https://github.com/meshtastic/protobufs):

- `Data.payload` max: 233 bytes (from `mesh.options`)
- Port number: 320 (private app range, no registration)
- All 8 modem presets with airtime calculations
- Packet header: `[VERSION:1][FLAGS:1][PAYLOAD...]`

### Compression Dictionary

- **256 Tier-1 words**: Most common English words, each compressed to 1 byte
- **32+ phrase templates**: Common phrases with context-aware expansion at 3 verbosity levels
- **256 bigram word table**: Domain-specific vocabulary (mesh, radio, emergency, outdoor, SAR, IoT)

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Run tests: `npm test` (76 tests across 4 suites)
4. Run benchmark: `npm run benchmark`
5. Submit a pull request

## License

MIT License. See [LICENSE](LICENSE) for details.

Copyright (c) 2025 Justin Cronk
