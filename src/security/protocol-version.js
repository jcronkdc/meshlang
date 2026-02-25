/**
 * MESHLANG PROTOCOL VERSIONING
 * =============================
 *
 * Handles protocol version negotiation and compatibility.
 * Ensures different MeshLang versions can communicate safely.
 *
 * Features:
 * - Semantic versioning (major.minor.patch)
 * - Version negotiation handshake
 * - Backward compatibility detection
 * - Dictionary version tracking
 * - Feature flags for optional capabilities
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const VERSION_ICON = "🏷️";

// Current protocol version
export const PROTOCOL_VERSION = {
  major: 1,
  minor: 0,
  patch: 0,
  string: "1.0.0",
};

// Dictionary version (increment when TIER1_WORDS changes)
export const DICTIONARY_VERSION = 1;

// Feature flags
export const Features = {
  COMPRESSION: 0x01, // Supports compression
  CBOR: 0x02, // Supports CBOR encoding
  CHUNKING: 0x04, // Supports message chunking
  ENCRYPTION: 0x08, // Supports encryption
  DELTA_SYNC: 0x10, // Supports delta encoding
  TEMPLATES: 0x20, // Supports template expansion
  RELIABILITY: 0x40, // Supports reliability protocol
  TRON_COMMANDS: 0x80, // Supports Tron command mode
};

// All features enabled
export const ALL_FEATURES = Object.values(Features).reduce((a, b) => a | b, 0);

/**
 * Protocol Version Manager
 */
export class ProtocolVersionManager extends EventEmitter {
  constructor(options = {}) {
    super();

    this.nodeId = options.nodeId || "unknown";
    this.features = options.features || ALL_FEATURES;

    // Known peers and their versions
    this.peers = new Map(); // nodeId -> { version, features, dictVersion, lastSeen }

    // Compatibility cache
    this.compatibilityCache = new Map();

    log(
      `${VERSION_ICON} Protocol Version Manager initialized (v${PROTOCOL_VERSION.string})`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // VERSION HANDSHAKE
  // ===========================================================================

  /**
   * Create version handshake message
   * @returns {Buffer} Handshake message
   */
  createHandshake() {
    // Format: [MSG_TYPE:1][MAJOR:1][MINOR:1][PATCH:1][DICT_VER:2][FEATURES:2][NODE_ID_LEN:1][NODE_ID:N]
    const nodeIdBuffer = Buffer.from(this.nodeId, "utf8");
    const message = Buffer.allocUnsafe(9 + nodeIdBuffer.length);

    let offset = 0;
    message.writeUInt8(0x01, offset++); // Handshake message type
    message.writeUInt8(PROTOCOL_VERSION.major, offset++);
    message.writeUInt8(PROTOCOL_VERSION.minor, offset++);
    message.writeUInt8(PROTOCOL_VERSION.patch, offset++);
    message.writeUInt16BE(DICTIONARY_VERSION, offset);
    offset += 2;
    message.writeUInt16BE(this.features, offset);
    offset += 2;
    message.writeUInt8(nodeIdBuffer.length, offset++);
    nodeIdBuffer.copy(message, offset);

    return message;
  }

  /**
   * Process incoming handshake
   * @param {Buffer} handshake - Handshake message
   * @returns {object} Peer info and compatibility
   */
  processHandshake(handshake) {
    if (handshake.length < 9) {
      throw new Error("Invalid handshake: too short");
    }

    let offset = 0;
    const msgType = handshake.readUInt8(offset++);

    if (msgType !== 0x01) {
      throw new Error(`Invalid handshake: wrong message type (${msgType})`);
    }

    const major = handshake.readUInt8(offset++);
    const minor = handshake.readUInt8(offset++);
    const patch = handshake.readUInt8(offset++);
    const dictVersion = handshake.readUInt16BE(offset);
    offset += 2;
    const features = handshake.readUInt16BE(offset);
    offset += 2;
    const nodeIdLen = handshake.readUInt8(offset++);
    const peerId = handshake.toString("utf8", offset, offset + nodeIdLen);

    const peerVersion = {
      major,
      minor,
      patch,
      string: `${major}.${minor}.${patch}`,
    };

    // Store peer info
    this.peers.set(peerId, {
      version: peerVersion,
      features,
      dictVersion,
      lastSeen: Date.now(),
    });

    // Check compatibility
    const compatibility = this.checkCompatibility(
      peerVersion,
      dictVersion,
      features,
    );

    log(
      `${VERSION_ICON} Handshake from ${peerId} v${peerVersion.string} - ${compatibility.status}`,
      compatibility.status === "compatible" ? LogLevel.INFO : LogLevel.WARN,
    );

    this.emit("peerDiscovered", {
      peerId,
      version: peerVersion,
      features,
      dictVersion,
      compatibility,
    });

    return {
      peerId,
      version: peerVersion,
      features,
      dictVersion,
      compatibility,
    };
  }

  /**
   * Check compatibility with peer version
   */
  checkCompatibility(peerVersion, peerDictVersion, peerFeatures) {
    const cacheKey = `${peerVersion.string}-${peerDictVersion}-${peerFeatures}`;

    if (this.compatibilityCache.has(cacheKey)) {
      return this.compatibilityCache.get(cacheKey);
    }

    const result = {
      status: "compatible",
      warnings: [],
      errors: [],
      commonFeatures: this.features & peerFeatures,
      missingFeatures: [],
    };

    // Check major version (breaking changes)
    if (peerVersion.major !== PROTOCOL_VERSION.major) {
      result.status = "incompatible";
      result.errors.push(
        `Major version mismatch: ${peerVersion.major} vs ${PROTOCOL_VERSION.major}`,
      );
    }

    // Check dictionary version (word encoding changes)
    if (peerDictVersion !== DICTIONARY_VERSION) {
      if (peerDictVersion < DICTIONARY_VERSION) {
        result.warnings.push(
          `Peer has older dictionary v${peerDictVersion}. Some words may not decode correctly.`,
        );
      } else {
        result.warnings.push(
          `Peer has newer dictionary v${peerDictVersion}. Consider upgrading.`,
        );
      }
    }

    // Check feature differences
    for (const [name, flag] of Object.entries(Features)) {
      const weHave = (this.features & flag) !== 0;
      const theyHave = (peerFeatures & flag) !== 0;

      if (weHave && !theyHave) {
        result.missingFeatures.push(name);
        result.warnings.push(`Peer doesn't support ${name}`);
      }
    }

    // Downgrade status based on warnings
    if (result.warnings.length > 0 && result.status === "compatible") {
      result.status = "degraded";
    }

    this.compatibilityCache.set(cacheKey, result);
    return result;
  }

  /**
   * Get negotiated feature set with peer
   */
  getNegotiatedFeatures(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return this.features;

    return this.features & peer.features;
  }

  /**
   * Check if specific feature is supported by peer
   */
  peerSupports(peerId, feature) {
    const peer = this.peers.get(peerId);
    if (!peer) return true; // Assume supported if unknown

    return (peer.features & feature) !== 0;
  }

  // ===========================================================================
  // PEER MANAGEMENT
  // ===========================================================================

  /**
   * Get peer info
   */
  getPeer(peerId) {
    return this.peers.get(peerId);
  }

  /**
   * Get all known peers
   */
  getAllPeers() {
    return Array.from(this.peers.entries()).map(([id, info]) => ({
      id,
      ...info,
    }));
  }

  /**
   * Remove stale peers (not seen in timeout period)
   */
  pruneStale(timeout = 3600000) {
    // 1 hour default
    const now = Date.now();
    let pruned = 0;

    for (const [peerId, info] of this.peers.entries()) {
      if (now - info.lastSeen > timeout) {
        this.peers.delete(peerId);
        pruned++;
      }
    }

    if (pruned > 0) {
      log(`${VERSION_ICON} Pruned ${pruned} stale peers`, LogLevel.DEBUG);
    }

    return pruned;
  }

  // ===========================================================================
  // MESSAGE WRAPPING
  // ===========================================================================

  /**
   * Add version header to message
   * @param {Buffer} message - Message to wrap
   * @returns {Buffer} Message with version header
   */
  wrapMessage(message) {
    // Format: [VERSION_BYTE:1][MESSAGE:N]
    // Version byte encodes major.minor in one byte: (major << 4) | minor
    const versionByte =
      (PROTOCOL_VERSION.major << 4) | (PROTOCOL_VERSION.minor & 0x0f);

    const wrapped = Buffer.allocUnsafe(1 + message.length);
    wrapped.writeUInt8(versionByte, 0);
    message.copy(wrapped, 1);

    return wrapped;
  }

  /**
   * Extract version from message
   * @param {Buffer} message - Wrapped message
   * @returns {object} { version, payload }
   */
  unwrapMessage(message) {
    if (message.length < 1) {
      throw new Error("Message too short");
    }

    const versionByte = message.readUInt8(0);
    const major = (versionByte >> 4) & 0x0f;
    const minor = versionByte & 0x0f;

    return {
      version: { major, minor, string: `${major}.${minor}` },
      payload: message.slice(1),
    };
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Get current version info
   */
  getVersion() {
    return {
      protocol: PROTOCOL_VERSION,
      dictionary: DICTIONARY_VERSION,
      features: this.features,
      featureNames: Object.entries(Features)
        .filter(([, flag]) => (this.features & flag) !== 0)
        .map(([name]) => name),
    };
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      version: PROTOCOL_VERSION.string,
      dictionaryVersion: DICTIONARY_VERSION,
      knownPeers: this.peers.size,
      features: this.features,
    };
  }
}

export default ProtocolVersionManager;
