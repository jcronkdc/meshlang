/**
 * MeshLang - Semantic Compression for Mesh Networks
 * ==================================================
 *
 * Rich human communication over ultra-constrained LoRa/Meshtastic
 * channels (200-byte packets).
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

// Core
export {
  TIER1_WORDS,
  PHRASE_TEMPLATES,
  SENTENCE_TEMPLATES,
  CONTEXT_VARS,
  getWordIndex,
  getWordFromIndex,
  getPhraseTemplate,
  getTemplateExpansion,
  estimateCompression,
  BytecodeVM,
  OpCode,
  Template,
  NLCompiler,
  NLExpander,
  MeshLangGateway,
  MeshLangComplete,
  bigramCompress,
  bigramDecompress,
  getWordTable,
  getBigramTable,
  MAX_PAYLOAD_BYTES,
  MAX_ENCRYPTED_BYTES,
  EFFECTIVE_PAYLOAD,
  HEADER_OVERHEAD,
  PortNum,
  ModemPreset,
  MeshtasticPriority,
  HopLimit,
  PacketFlags,
  MESHLANG_VERSION,
  analyzePacketFit,
  estimateAirtime,
  createPacketHeader,
  parsePacketHeader,
} from "./core/index.js";

// Protocols
export {
  MeshOptimizer,
  MessageType,
  MeshChunkingProtocol,
  MeshCompression,
  CompressionType,
  MeshCBOREncoder,
  MeshDeltaEncoder,
  DeltaOp,
  MeshMessageQueue,
  MessagePriority,
  QueueStrategy,
} from "./protocols/index.js";

// Security
export {
  MeshEncryption,
  ReliabilityProtocol,
  MessageState,
  AckType,
  ProtocolVersionManager,
  PROTOCOL_VERSION,
  DICTIONARY_VERSION,
  Features,
  ALL_FEATURES,
  ContextSync,
  StoreForward,
  StoragePriority,
} from "./security/index.js";

// Logger utility
export { log, LogLevel } from "./utils/logger.js";

/**
 * Create a configured MeshLang instance.
 *
 * @param {object} options
 * @param {string} options.nodeId - Unique node identifier
 * @param {string} options.verbosity - 'short' | 'medium' | 'long'
 * @param {number} options.maxRetries - Max delivery retries (default 3)
 * @param {number} options.ackTimeout - ACK timeout in ms (default 10000)
 * @param {boolean} options.enableEncryption - Enable AES-256-GCM encryption
 * @param {string} options.encryptionKey - Pre-shared key for encryption
 * @returns {object} Configured MeshLang instance with helper methods
 */
export function createMeshLang(options = {}) {
  const {
    nodeId = `meshlang-${Date.now().toString(36)}`,
    verbosity = "medium",
    maxRetries = 3,
    ackTimeout = 10000,
    enableEncryption = false,
    encryptionKey,
  } = options;

  const complete = new MeshLangComplete({
    nodeId,
    verbosity,
    maxRetries,
    ackTimeout,
  });

  let encryption = null;
  if (enableEncryption && encryptionKey) {
    encryption = new MeshEncryption({ nodeId });
    encryption.setKey(encryptionKey);
  }

  return {
    instance: complete,
    encryption,

    /** Send a human message over mesh */
    async send(message, opts = {}) {
      return complete.sendMessage(message, opts);
    },

    /** Receive a chunk from mesh */
    async receive(chunk) {
      return complete.receiveChunk(chunk);
    },

    /** Update context variable */
    setContext(key, value) {
      complete.setContext(key, value);
    },

    /** Set verbosity level */
    setVerbosity(level) {
      complete.setVerbosity(level);
    },

    /** Get stats */
    getStats() {
      return complete.getStats();
    },

    /** Get health */
    getHealth() {
      return complete.getHealth();
    },

    /** Destroy and cleanup */
    destroy() {
      complete.destroy();
    },

    /** Listen for events */
    on(event, handler) {
      complete.on(event, handler);
      return this;
    },
  };
}

export default { createMeshLang };
