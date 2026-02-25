/**
 * MESHLANG CONTEXT SYNCHRONIZATION
 * ==================================
 *
 * Keeps context synchronized between sender and receiver.
 * Context includes project names, locations, user IDs, etc.
 *
 * Without context sync, expansion may produce wrong output!
 *
 * Features:
 * - Context update broadcasting
 * - Delta sync for efficiency
 * - Vector clocks for ordering
 * - Conflict resolution
 * - Compact context transmission
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const CONTEXT_ICON = "🔄";

// Context message types
const ContextMsgType = {
  FULL_SYNC: 0x01, // Full context dump
  DELTA: 0x02, // Incremental update
  REQUEST: 0x03, // Request context from peer
  ACK: 0x04, // Context received acknowledgment
};

/**
 * Context Synchronization Manager
 */
export class ContextSync extends EventEmitter {
  constructor(options = {}) {
    super();

    this.nodeId = options.nodeId || "unknown";

    // Local context
    this.context = new Map();
    this.contextVersion = 0; // Local version counter

    // Vector clock for ordering
    this.vectorClock = new Map(); // nodeId -> version
    this.vectorClock.set(this.nodeId, 0);

    // Peer contexts (what we know about each peer)
    this.peerContexts = new Map(); // peerId -> { context, version, lastSync }

    // Pending syncs
    this.pendingSyncs = new Map();

    // Context history for undo
    this.history = [];
    this.maxHistory = options.maxHistory || 100;

    log(
      `${CONTEXT_ICON} Context Sync initialized (node: ${this.nodeId})`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // LOCAL CONTEXT MANAGEMENT
  // ===========================================================================

  /**
   * Set a context variable
   * @param {string} key - Variable name
   * @param {any} value - Variable value
   * @param {boolean} broadcast - Whether to broadcast to peers
   */
  set(key, value, broadcast = true) {
    const oldValue = this.context.get(key);

    if (oldValue === value) return; // No change

    // Save to history
    this.history.push({
      action: "set",
      key,
      oldValue,
      newValue: value,
      timestamp: Date.now(),
      version: this.contextVersion,
    });

    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    // Update context
    this.context.set(key, value);
    this.contextVersion++;
    this.vectorClock.set(this.nodeId, this.contextVersion);

    log(
      `${CONTEXT_ICON} Context set: ${key} = ${this.summarizeValue(value)}`,
      LogLevel.DEBUG,
    );

    // Emit update event
    this.emit("updated", { key, value, oldValue });

    // Broadcast to peers if requested
    if (broadcast) {
      this.broadcastDelta(key, value);
    }
  }

  /**
   * Get a context variable
   */
  get(key) {
    return this.context.get(key);
  }

  /**
   * Delete a context variable
   */
  delete(key, broadcast = true) {
    if (!this.context.has(key)) return false;

    const oldValue = this.context.get(key);

    this.history.push({
      action: "delete",
      key,
      oldValue,
      timestamp: Date.now(),
      version: this.contextVersion,
    });

    this.context.delete(key);
    this.contextVersion++;
    this.vectorClock.set(this.nodeId, this.contextVersion);

    this.emit("deleted", { key, oldValue });

    if (broadcast) {
      this.broadcastDelta(key, null, true);
    }

    return true;
  }

  /**
   * Bulk update context
   */
  update(updates, broadcast = true) {
    for (const [key, value] of Object.entries(updates)) {
      this.set(key, value, false); // Don't broadcast individually
    }

    if (broadcast) {
      this.broadcastFullSync();
    }
  }

  /**
   * Get all context as object
   */
  getAll() {
    return Object.fromEntries(this.context);
  }

  /**
   * Clear all context
   */
  clear(broadcast = true) {
    this.context.clear();
    this.contextVersion++;
    this.vectorClock.set(this.nodeId, this.contextVersion);

    if (broadcast) {
      this.broadcastFullSync();
    }
  }

  // ===========================================================================
  // SYNC MESSAGES
  // ===========================================================================

  /**
   * Create full sync message
   */
  createFullSyncMessage() {
    const contextObj = this.getAll();
    const contextJson = JSON.stringify(contextObj);
    const contextBuffer = Buffer.from(contextJson, "utf8");

    // Format: [TYPE:1][NODE_ID_LEN:1][NODE_ID:N][VERSION:4][CONTEXT_LEN:2][CONTEXT:N]
    const nodeIdBuffer = Buffer.from(this.nodeId, "utf8");
    const message = Buffer.allocUnsafe(
      8 + nodeIdBuffer.length + contextBuffer.length,
    );

    let offset = 0;
    message.writeUInt8(ContextMsgType.FULL_SYNC, offset++);
    message.writeUInt8(nodeIdBuffer.length, offset++);
    nodeIdBuffer.copy(message, offset);
    offset += nodeIdBuffer.length;
    message.writeUInt32BE(this.contextVersion, offset);
    offset += 4;
    message.writeUInt16BE(contextBuffer.length, offset);
    offset += 2;
    contextBuffer.copy(message, offset);

    return message;
  }

  /**
   * Create delta sync message
   */
  createDeltaMessage(key, value, isDelete = false) {
    const keyBuffer = Buffer.from(key, "utf8");
    const valueJson = isDelete ? "" : JSON.stringify(value);
    const valueBuffer = Buffer.from(valueJson, "utf8");

    // Format: [TYPE:1][NODE_ID_LEN:1][NODE_ID:N][VERSION:4][DELETE:1][KEY_LEN:1][KEY:N][VALUE_LEN:2][VALUE:N]
    const nodeIdBuffer = Buffer.from(this.nodeId, "utf8");
    const message = Buffer.allocUnsafe(
      10 + nodeIdBuffer.length + keyBuffer.length + valueBuffer.length,
    );

    let offset = 0;
    message.writeUInt8(ContextMsgType.DELTA, offset++);
    message.writeUInt8(nodeIdBuffer.length, offset++);
    nodeIdBuffer.copy(message, offset);
    offset += nodeIdBuffer.length;
    message.writeUInt32BE(this.contextVersion, offset);
    offset += 4;
    message.writeUInt8(isDelete ? 1 : 0, offset++);
    message.writeUInt8(keyBuffer.length, offset++);
    keyBuffer.copy(message, offset);
    offset += keyBuffer.length;
    message.writeUInt16BE(valueBuffer.length, offset);
    offset += 2;
    valueBuffer.copy(message, offset);

    return message;
  }

  /**
   * Create context request message
   */
  createRequestMessage() {
    const nodeIdBuffer = Buffer.from(this.nodeId, "utf8");
    const message = Buffer.allocUnsafe(2 + nodeIdBuffer.length);

    message.writeUInt8(ContextMsgType.REQUEST, 0);
    message.writeUInt8(nodeIdBuffer.length, 1);
    nodeIdBuffer.copy(message, 2);

    return message;
  }

  // ===========================================================================
  // RECEIVING SYNC
  // ===========================================================================

  /**
   * Process incoming sync message
   */
  processMessage(message) {
    if (!Buffer.isBuffer(message) || message.length < 2) {
      throw new Error("Invalid context sync message");
    }

    const msgType = message.readUInt8(0);

    switch (msgType) {
      case ContextMsgType.FULL_SYNC:
        return this.processFullSync(message);

      case ContextMsgType.DELTA:
        return this.processDelta(message);

      case ContextMsgType.REQUEST:
        return this.processRequest(message);

      case ContextMsgType.ACK:
        return this.processAck(message);

      default:
        throw new Error(`Unknown context message type: ${msgType}`);
    }
  }

  /**
   * Process full sync from peer
   */
  processFullSync(message) {
    let offset = 1;

    const nodeIdLen = message.readUInt8(offset++);
    const peerId = message.toString("utf8", offset, offset + nodeIdLen);
    offset += nodeIdLen;

    const version = message.readUInt32BE(offset);
    offset += 4;
    const contextLen = message.readUInt16BE(offset);
    offset += 2;
    const contextJson = message.toString("utf8", offset, offset + contextLen);
    const peerContext = JSON.parse(contextJson);

    // Store peer context
    this.peerContexts.set(peerId, {
      context: new Map(Object.entries(peerContext)),
      version,
      lastSync: Date.now(),
    });

    // Update vector clock
    const currentPeerVersion = this.vectorClock.get(peerId) || 0;
    if (version > currentPeerVersion) {
      this.vectorClock.set(peerId, version);
    }

    log(
      `${CONTEXT_ICON} Received full sync from ${peerId} v${version}`,
      LogLevel.INFO,
    );

    this.emit("peerSync", { peerId, context: peerContext, version });

    return { peerId, context: peerContext, version };
  }

  /**
   * Process delta update from peer
   */
  processDelta(message) {
    let offset = 1;

    const nodeIdLen = message.readUInt8(offset++);
    const peerId = message.toString("utf8", offset, offset + nodeIdLen);
    offset += nodeIdLen;

    const version = message.readUInt32BE(offset);
    offset += 4;
    const isDelete = message.readUInt8(offset++) === 1;
    const keyLen = message.readUInt8(offset++);
    const key = message.toString("utf8", offset, offset + keyLen);
    offset += keyLen;

    const valueLen = message.readUInt16BE(offset);
    offset += 2;
    let value = null;

    if (!isDelete && valueLen > 0) {
      const valueJson = message.toString("utf8", offset, offset + valueLen);
      value = JSON.parse(valueJson);
    }

    // Update peer context
    let peerCtx = this.peerContexts.get(peerId);
    if (!peerCtx) {
      peerCtx = { context: new Map(), version: 0, lastSync: Date.now() };
      this.peerContexts.set(peerId, peerCtx);
    }

    if (isDelete) {
      peerCtx.context.delete(key);
    } else {
      peerCtx.context.set(key, value);
    }

    peerCtx.version = version;
    peerCtx.lastSync = Date.now();

    // Update vector clock
    this.vectorClock.set(peerId, version);

    log(
      `${CONTEXT_ICON} Delta from ${peerId}: ${key} ${isDelete ? "deleted" : "= " + this.summarizeValue(value)}`,
      LogLevel.DEBUG,
    );

    this.emit("peerDelta", { peerId, key, value, isDelete, version });

    return { peerId, key, value, isDelete, version };
  }

  /**
   * Process context request from peer
   */
  processRequest(message) {
    const nodeIdLen = message.readUInt8(1);
    const peerId = message.toString("utf8", 2, 2 + nodeIdLen);

    log(`${CONTEXT_ICON} Context request from ${peerId}`, LogLevel.DEBUG);

    // Respond with full sync
    const response = this.createFullSyncMessage();
    this.emit("sendSync", { peerId, message: response });

    return { peerId, type: "request" };
  }

  /**
   * Process ACK
   */
  processAck(message) {
    // Currently unused but reserved for future
    return { type: "ack" };
  }

  // ===========================================================================
  // BROADCASTING
  // ===========================================================================

  /**
   * Broadcast delta update to all peers
   */
  broadcastDelta(key, value, isDelete = false) {
    const message = this.createDeltaMessage(key, value, isDelete);
    this.emit("broadcast", { message, type: "delta" });
  }

  /**
   * Broadcast full sync to all peers
   */
  broadcastFullSync() {
    const message = this.createFullSyncMessage();
    this.emit("broadcast", { message, type: "fullSync" });
  }

  /**
   * Request context from specific peer
   */
  requestContext(peerId) {
    const message = this.createRequestMessage();
    this.emit("sendSync", { peerId, message });
  }

  // ===========================================================================
  // PEER CONTEXT ACCESS
  // ===========================================================================

  /**
   * Get context for peer (what they've shared with us)
   */
  getPeerContext(peerId) {
    const peerCtx = this.peerContexts.get(peerId);
    if (!peerCtx) return null;

    return Object.fromEntries(peerCtx.context);
  }

  /**
   * Merge peer context with local (for message expansion)
   * Local context takes precedence
   */
  getMergedContext(peerId = null) {
    const merged = new Map();

    // Start with peer context (if specified)
    if (peerId) {
      const peerCtx = this.peerContexts.get(peerId);
      if (peerCtx) {
        for (const [key, value] of peerCtx.context) {
          merged.set(key, value);
        }
      }
    }

    // Override with local context
    for (const [key, value] of this.context) {
      merged.set(key, value);
    }

    return Object.fromEntries(merged);
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  summarizeValue(value) {
    if (value === null || value === undefined) return "null";
    if (typeof value === "string") {
      return value.length > 50 ? value.substring(0, 50) + "..." : value;
    }
    if (typeof value === "object") {
      return JSON.stringify(value).substring(0, 50) + "...";
    }
    return String(value);
  }

  /**
   * Get stats
   */
  getStats() {
    return {
      localContext: this.context.size,
      version: this.contextVersion,
      knownPeers: this.peerContexts.size,
      vectorClock: Object.fromEntries(this.vectorClock),
      historySize: this.history.length,
    };
  }

  /**
   * Get vector clock
   */
  getVectorClock() {
    return Object.fromEntries(this.vectorClock);
  }

  /**
   * Reset sync state
   */
  reset() {
    this.context.clear();
    this.peerContexts.clear();
    this.history = [];
    this.contextVersion = 0;
    this.vectorClock.clear();
    this.vectorClock.set(this.nodeId, 0);
  }
}

export default ContextSync;
