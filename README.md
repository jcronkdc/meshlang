# MeshLang

**Rich communication over constrained mesh networks.**

MeshLang is a semantic compression library for LoRa/Meshtastic mesh networks. It compresses natural language into ultra-compact bytecode that fits within 200-byte LoRa packet limits, then expands it back into rich, context-aware text on the other side.

## The Problem

Meshtastic and other LoRa mesh networks are limited to ~200-byte packets. Networks get congested with just a few active users. Long messages are impossible. Communication is severely constrained.

## The Solution

MeshLang compresses *meaning*, not just bytes:

- **Template phrases** → 1 byte (`"all good"` → `0x74` → `"All systems are running normally. No issues detected."`)
- **Commands** → 3-15 bytes (`"deploy my-site to production"` → opcode + args)
- **Natural text** → dictionary-compressed word stream (common English words = 1 byte each)
- **Context variables** → never retransmitted (both sides already know them)

**Result:** 75-99% compression for typical human communication.

## Quick Start

```bash
npm install meshlang
```

```javascript
import { NLCompiler, NLExpander } from 'meshlang';

const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: 'medium' });

// Compress: 30 bytes → 1 byte
const bytecode = compiler.compile('deployment successful');
console.log(bytecode.length); // 1

// Expand: 1 byte → full sentence
const expanded = expander.expand(bytecode);
console.log(expanded); // "Deployment of {PROJECT} completed successfully."
```

## How It Works

```
Human Text ──→ NLCompiler ──→ Bytecode ──→ [LoRa Radio] ──→ NLExpander ──→ Rich Text
  30 bytes        ↓            1 byte         200-byte         ↓           80+ chars
              Templates,                       limit       Context-aware
              Dictionary,                                  expansion with
              Commands                                     verbosity control
```

**Compression pipeline:**
1. Match full phrases to 1-byte template IDs (32 built-in templates)
2. Detect commands (deploy, status, restart, etc.) → opcodes + compact args
3. Compress remaining text using a 256-word dictionary (1 byte per common word)
4. Context variables are stored locally and never retransmitted

**Expansion pipeline:**
1. Single-byte templates expand to full sentences with context injection
2. Opcodes expand to human-readable descriptions at configurable verbosity
3. Dictionary-compressed words are reconstructed into sentences

## Compression Results

| Message | Original | Compressed | Ratio |
|---------|----------|------------|-------|
| `"all good"` | 8 bytes | 1 byte | 87.5% |
| `"deployment successful"` | 21 bytes | 1 byte | 95.2% |
| `"deploy my-website to production"` | 31 bytes | ~18 bytes | 42% |
| `"the system is running and the service is connected"` | 51 bytes | ~14 bytes | 72% |
| `"emergency"` | 9 bytes | 1 byte | 88.9% |

Run `node tests/benchmark.js` for a full benchmark with 13 message types.

## API Reference

### NLCompiler

```javascript
const compiler = new NLCompiler({ verbosity: 'medium' });

// Compile text to bytecode
const bytecode = compiler.compile('deploy my-app to staging');

// Get stats
const stats = compiler.getStats();
// { compiled: 1, originalBytes: 24, compiledBytes: 15, ... }
```

### NLExpander

```javascript
const expander = new NLExpander({
  verbosity: 'medium', // 'short' | 'medium' | 'long'
  nodeId: 'my-node',
});

// Expand bytecode to natural language
const text = expander.expand(bytecode);

// Set context variables (injected into expansions)
expander.setContext('PROJECT', 'my-app');
expander.setContext('ENVIRONMENT', 'staging');

// Change verbosity
expander.setVerbosity('long');
```

### MeshLangGateway

Full send/receive pipeline with optimization, chunking, and statistics:

```javascript
import { MeshLangGateway } from 'meshlang';

const gateway = new MeshLangGateway({ nodeId: 'gateway-1' });

// Compress and chunk for mesh transmission
const result = await gateway.sendHuman('deploy my-app to production');
// result.chunks = [Buffer, ...] — ready to send over radio

// Receive chunks and expand
const message = await gateway.receiveChunk(chunk);
// message.message = "Initiating deployment of..."
```

### MeshLangComplete

Gateway + reliability protocol (ACK, retries, gap detection):

```javascript
import { MeshLangComplete } from 'meshlang';

const mesh = new MeshLangComplete({ nodeId: 'node-1', maxRetries: 3 });

mesh.on('transmit', ({ chunks }) => {
  // Send chunks over your radio
  for (const chunk of chunks) {
    radio.send(chunk);
  }
});

mesh.on('userAlert', (alert) => {
  console.log(alert.message); // Delivery status notifications
});

await mesh.sendMessage('deploy website to production');
```

### createMeshLang (Factory)

```javascript
import { createMeshLang } from 'meshlang';

const ml = createMeshLang({
  nodeId: 'my-node',
  verbosity: 'medium',
  maxRetries: 3,
  enableEncryption: true,
  encryptionKey: 'my-secret-key',
});

await ml.send('all good');
ml.setContext('PROJECT', 'my-app');
ml.destroy();
```

## Meshtastic Integration

```javascript
import { NLCompiler, NLExpander } from 'meshlang';
// import { HttpConnection } from '@meshtastic/js';

const compiler = new NLCompiler();
const expander = new NLExpander({ verbosity: 'medium' });

// Sending
const bytecode = compiler.compile('deploy field-ops to production');
// connection.sendData(bytecode, { portnum: 256 });

// Receiving
// connection.onFromRadio((packet) => {
//   const text = expander.expand(packet.data);
//   console.log(text);
// });
```

See `examples/meshtastic-integration.js` for a complete walkthrough.

## Architecture

```
meshlang/
├── src/
│   ├── core/           # Compiler, expander, dictionary, VM, gateway
│   ├── protocols/      # Chunking, compression, CBOR, delta encoding, queue
│   ├── security/       # Encryption, reliability, versioning, store-forward
│   └── utils/          # Logger
├── tests/              # Automated tests + benchmark
└── examples/           # Usage examples
```

**Zero npm dependencies.** Everything uses Node.js built-ins (crypto, zlib, events).

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Run tests (`npm test`)
4. Run benchmark (`npm run benchmark`)
5. Submit a pull request

## License

MIT License. See [LICENSE](LICENSE) for details.

Copyright (c) 2025 Justin Cronk
