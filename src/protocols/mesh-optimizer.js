/**
 * MESH OPTIMIZER
 * ==============
 *
 * Unified mesh optimization system combining all advanced techniques:
 * - Automatic chunking for large messages
 * - Adaptive compression (deflate/gzip)
 * - CBOR binary encoding
 * - Delta encoding for state sync
 * - Priority message queueing
 *
 * This is the "super protocol" that makes AI coordination over LoRa practical.
 *
 * Usage:
 *   const optimizer = new MeshOptimizer();
 *   const optimized = await optimizer.optimize(data, { type: 'state', priority: 'high' });
 *   const chunks = optimizer.chunk(optimized);
 *   // Send chunks over mesh...
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { MeshChunkingProtocol } from "./mesh-chunking-protocol.js";
import { MeshCompression, CompressionType } from "./mesh-compression.js";
import { MeshCBOREncoder } from "./mesh-cbor-encoder.js";
import { MeshDeltaEncoder } from "./mesh-delta-encoder.js";
import { MeshMessageQueue, MessagePriority } from "./mesh-message-queue.js";
import { log, LogLevel } from "../utils/logger.js";

const OPTIMIZER_ICON = "⚡";

// Message types
export const MessageType = {
  TEXT: "text", // Plain text (use compression)
  JSON: "json", // JSON data (use CBOR + compression)
  STATE: "state", // State update (use delta encoding)
  BINARY: "binary", // Raw binary (compression only)
  COMMAND: "command", // Command (compact encoding)
};

export class MeshOptimizer {
  constructor(options = {}) {
    this.nodeId = options.nodeId || "unknown";
    this.maxChunkSize = options.maxChunkSize || 200;
    this.enableCompression = options.enableCompression !== false;
    this.enableCBOR = options.enableCBOR !== false;
    this.enableDelta = options.enableDelta !== false;
    this.enableChunking = options.enableChunking !== false;
    this.enableQueue = options.enableQueue !== false;

    // Initialize sub-systems
    this.chunker = new MeshChunkingProtocol({
      chunkSize: 185, // Leave room for mesh protocol overhead
    });

    this.compressor = new MeshCompression({
      compressionThreshold: 100,
      preferredMethod: CompressionType.DEFLATE,
    });

    this.cbor = new MeshCBOREncoder();

    this.delta = new MeshDeltaEncoder({
      nodeId: this.nodeId,
      enableVectorClocks: true,
    });

    this.queue = new MeshMessageQueue({
      maxQueueSize: 1000,
      strategy: "adaptive",
    });

    // Statistics
    this.stats = {
      messagesOptimized: 0,
      totalOriginalBytes: 0,
      totalOptimizedBytes: 0,
      byMessageType: {},
    };

    // Event forwarding
    this.setupEventForwarding();

    log(
      `${OPTIMIZER_ICON} Mesh Optimizer initialized (node: ${this.nodeId})`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // OPTIMIZATION PIPELINE
  // ===========================================================================

  /**
   * Optimize message for mesh transmission
   * @param {any} data - Data to optimize
   * @param {object} options - Optimization options
   * @returns {Promise<Buffer>} Optimized message
   */
  async optimize(data, options = {}) {
    const {
      type = MessageType.JSON,
      stateId = null,
      priority = MessagePriority.NORMAL,
      forceCompression = false,
      forceCBOR = false,
    } = options;

    const originalSize = this.estimateSize(data);
    let result = data;

    log(
      `${OPTIMIZER_ICON} Optimizing ${type} message (${originalSize} bytes)...`,
      LogLevel.DEBUG,
    );

    // Step 1: Delta encoding for state updates
    if (type === MessageType.STATE && this.enableDelta && stateId) {
      const delta = this.delta.createDelta(stateId, data);
      result = delta;
      log(
        `${OPTIMIZER_ICON} Applied delta encoding (${delta.ops.length} ops)`,
        LogLevel.DEBUG,
      );
    }

    // Step 2: CBOR encoding for structured data
    if (
      (type === MessageType.JSON || type === MessageType.STATE) &&
      (this.enableCBOR || forceCBOR)
    ) {
      const encoded = this.cbor.encode(result);
      result = encoded;
      log(`${OPTIMIZER_ICON} Applied CBOR encoding`, LogLevel.DEBUG);
    } else if (typeof result === "string") {
      result = Buffer.from(result, "utf8");
    } else if (!Buffer.isBuffer(result)) {
      result = Buffer.from(JSON.stringify(result), "utf8");
    }

    // Step 3: Compression
    if (this.enableCompression || forceCompression) {
      const compressed = await this.compressor.compress(result);
      result = compressed;
      log(`${OPTIMIZER_ICON} Applied compression`, LogLevel.DEBUG);
    }

    // Update stats
    const optimizedSize = result.length;
    this.stats.messagesOptimized++;
    this.stats.totalOriginalBytes += originalSize;
    this.stats.totalOptimizedBytes += optimizedSize;

    if (!this.stats.byMessageType[type]) {
      this.stats.byMessageType[type] = {
        count: 0,
        originalBytes: 0,
        optimizedBytes: 0,
      };
    }
    this.stats.byMessageType[type].count++;
    this.stats.byMessageType[type].originalBytes += originalSize;
    this.stats.byMessageType[type].optimizedBytes += optimizedSize;

    const savings = ((1 - optimizedSize / originalSize) * 100).toFixed(1);

    log(
      `${OPTIMIZER_ICON} Optimization complete: ${originalSize} -> ${optimizedSize} bytes (${savings}% savings)`,
      LogLevel.INFO,
    );

    return result;
  }

  /**
   * Deoptimize (reconstruct) message
   * @param {Buffer} data - Optimized data
   * @param {object} options - Deoptimization options
   * @returns {Promise<any>} Original data
   */
  async deoptimize(data, options = {}) {
    const {
      type = MessageType.JSON,
      stateId = null,
      currentState = null,
    } = options;

    let result = data;

    // Step 1: Decompression
    if (Buffer.isBuffer(result) && result.length > 0) {
      try {
        result = await this.compressor.decompress(result);
        log(`${OPTIMIZER_ICON} Decompressed message`, LogLevel.DEBUG);
      } catch (err) {
        // Not compressed or different format
        log(
          `${OPTIMIZER_ICON} Decompression skipped: ${err.message}`,
          LogLevel.DEBUG,
        );
      }
    }

    // Step 2: CBOR decoding
    if (
      (type === MessageType.JSON || type === MessageType.STATE) &&
      Buffer.isBuffer(result)
    ) {
      try {
        result = this.cbor.decode(result);
        log(`${OPTIMIZER_ICON} Decoded CBOR`, LogLevel.DEBUG);
      } catch (err) {
        // Not CBOR, might be JSON
        try {
          result = JSON.parse(result.toString("utf8"));
        } catch (jsonErr) {
          log(
            `${OPTIMIZER_ICON} CBOR/JSON decode failed, using raw buffer`,
            LogLevel.DEBUG,
          );
        }
      }
    }

    // Step 3: Delta application for state updates
    if (type === MessageType.STATE && stateId && result.ops) {
      if (!currentState) {
        throw new Error("Current state required to apply delta");
      }
      result = this.delta.applyDelta(currentState, result);
      log(
        `${OPTIMIZER_ICON} Applied delta (${result.ops?.length || 0} ops)`,
        LogLevel.DEBUG,
      );
    }

    return result;
  }

  // ===========================================================================
  // CHUNKING
  // ===========================================================================

  /**
   * Chunk optimized message if needed
   * @param {Buffer} data - Optimized data
   * @returns {Array<Buffer>} Array of chunks
   */
  chunk(data) {
    if (!this.enableChunking) {
      return [data];
    }

    return this.chunker.chunk(data, this.maxChunkSize);
  }

  /**
   * Process incoming chunk
   * @param {Buffer} chunk - Incoming chunk
   * @returns {Buffer|null} Reassembled message if complete
   */
  processChunk(chunk) {
    if (!this.enableChunking) {
      return chunk;
    }

    return this.chunker.processChunk(chunk);
  }

  // ===========================================================================
  // QUEUEING
  // ===========================================================================

  /**
   * Enqueue message for transmission
   * @param {object} message - Message to queue
   * @param {number} priority - Message priority
   * @returns {boolean} True if enqueued
   */
  enqueue(message, priority = MessagePriority.NORMAL) {
    if (!this.enableQueue) {
      return true;
    }

    return this.queue.enqueue(message, priority);
  }

  /**
   * Dequeue next message
   * @returns {object|null} Next message
   */
  dequeue() {
    if (!this.enableQueue) {
      return null;
    }

    return this.queue.dequeue();
  }

  /**
   * Mark message as sent
   */
  markSent(messageId) {
    if (this.enableQueue) {
      this.queue.markSent(messageId);
    }
  }

  /**
   * Mark message as failed
   */
  markFailed(message, error) {
    if (this.enableQueue) {
      this.queue.markFailed(message, error);
    }
  }

  // ===========================================================================
  // COMPLETE SEND/RECEIVE FLOW
  // ===========================================================================

  /**
   * Prepare message for transmission (complete pipeline)
   * @param {any} data - Data to send
   * @param {object} options - Options
   * @returns {Promise<Array<Buffer>>} Array of chunks ready to send
   */
  async prepareForSend(data, options = {}) {
    const {
      messageId = this.generateMessageId(),
      priority = MessagePriority.NORMAL,
      ...optimizeOptions
    } = options;

    // 1. Optimize
    const optimized = await this.optimize(data, optimizeOptions);

    // 2. Chunk
    const chunks = this.chunk(optimized);

    // 3. Queue (store metadata only, not binary chunks)
    if (this.enableQueue) {
      this.enqueue(
        {
          id: messageId,
          size: optimized.length,
          chunkCount: chunks.length,
          ...options,
        },
        priority,
      );
    }

    log(
      `${OPTIMIZER_ICON} Prepared message ${messageId} for send (${chunks.length} chunks)`,
      LogLevel.INFO,
    );

    return chunks;
  }

  /**
   * Process received chunk (complete pipeline)
   * @param {Buffer} chunk - Received chunk
   * @param {object} options - Options
   * @returns {Promise<any|null>} Reconstructed data if complete, null if waiting for more chunks
   */
  async processReceived(chunk, options = {}) {
    // 1. Reassemble
    const reassembled = this.processChunk(chunk);

    if (!reassembled) {
      // Waiting for more chunks
      return null;
    }

    // 2. Deoptimize
    const data = await this.deoptimize(reassembled, options);

    log(
      `${OPTIMIZER_ICON} Received and processed complete message`,
      LogLevel.INFO,
    );

    return data;
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Estimate size of data
   */
  estimateSize(data) {
    if (Buffer.isBuffer(data)) {
      return data.length;
    } else if (typeof data === "string") {
      return Buffer.byteLength(data, "utf8");
    } else {
      return Buffer.byteLength(JSON.stringify(data), "utf8");
    }
  }

  /**
   * Generate message ID
   */
  generateMessageId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /**
   * Get combined statistics
   */
  getStats() {
    const overallSavings =
      this.stats.totalOriginalBytes > 0
        ? (
            (1 -
              this.stats.totalOptimizedBytes / this.stats.totalOriginalBytes) *
            100
          ).toFixed(1)
        : 0;

    return {
      optimizer: {
        ...this.stats,
        overallSavings: `${overallSavings}%`,
      },
      chunker: this.chunker.getStats(),
      compressor: this.compressor.getStats(),
      cbor: this.cbor.getStats(),
      delta: this.delta.getStats(),
      queue: this.queue.getStats(),
    };
  }

  /**
   * Get health status
   */
  getHealth() {
    return {
      optimizer: "healthy",
      queue: this.queue.getHealth(),
      chunker: {
        status: "healthy",
        reassemblyBuffer: this.chunker.getStats().reassemblyBufferSize,
      },
    };
  }

  /**
   * Setup event forwarding from sub-systems
   */
  setupEventForwarding() {
    // Forward chunking events
    this.chunker.on("reassembled", (event) => {
      log(
        `${OPTIMIZER_ICON} Message reassembled: ${event.messageId}`,
        LogLevel.DEBUG,
      );
    });

    // Forward queue events
    this.queue.on("failed", (event) => {
      log(
        `${OPTIMIZER_ICON} Message failed: ${event.messageId}`,
        LogLevel.WARN,
      );
    });
  }

  /**
   * Destroy and cleanup
   */
  destroy() {
    this.chunker.destroy();
    this.queue.clear();
    this.delta.clearCache();
  }
}

export default MeshOptimizer;
