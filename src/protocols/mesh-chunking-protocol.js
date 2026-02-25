/**
 * MESH CHUNKING PROTOCOL
 * ======================
 *
 * Automatic message fragmentation and reassembly for Meshtastic LoRa networks.
 * Handles messages larger than the 200-byte Meshtastic limit.
 *
 * Features:
 * - Automatic chunking with configurable chunk size
 * - CRC32 validation for data integrity
 * - Out-of-order chunk reassembly
 * - Timeout-based cleanup of incomplete messages
 * - Progress tracking and acknowledgments
 *
 * Chunk Format (binary-optimized):
 * [MSG_ID:6][TOTAL:1][SEQ:1][CRC:4][PAYLOAD:~185]
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { createHash } from "crypto";
import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const CHUNK_ICON = "📦";

// Protocol constants
const MAX_CHUNK_SIZE = 185; // Bytes available for payload after headers
const MAX_CHUNKS = 255; // Maximum chunks per message (1 byte)
const MAX_MESSAGE_SIZE = MAX_CHUNK_SIZE * MAX_CHUNKS; // ~47KB
const REASSEMBLY_TIMEOUT = 60000; // 60 seconds to receive all chunks
const CLEANUP_INTERVAL = 30000; // Clean up stale messages every 30s

// Precomputed CRC32 lookup table (IEEE 802.3 polynomial)
const CRC32_TABLE = new Uint32Array(256);
(() => {
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    CRC32_TABLE[i] = crc >>> 0;
  }
})();

export class MeshChunkingProtocol extends EventEmitter {
  constructor(options = {}) {
    super();

    this.chunkSize = options.chunkSize || MAX_CHUNK_SIZE;
    this.reassemblyTimeout = options.reassemblyTimeout || REASSEMBLY_TIMEOUT;

    // Reassembly buffer: messageId -> { chunks, totalChunks, receivedCount, timestamp }
    this.reassemblyBuffer = new Map();

    // Statistics
    this.stats = {
      chunkedMessages: 0,
      chunksCreated: 0,
      chunksSent: 0,
      chunksReceived: 0,
      messagesReassembled: 0,
      messagesFailed: 0,
      bytesOriginal: 0,
      bytesSent: 0,
    };

    // Start cleanup timer
    this.cleanupTimer = setInterval(() => this.cleanup(), CLEANUP_INTERVAL);

    log(
      `${CHUNK_ICON} Mesh Chunking Protocol initialized (chunk size: ${this.chunkSize} bytes)`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // CHUNKING (OUTBOUND)
  // ===========================================================================

  /**
   * Chunk a message if it exceeds size limit
   * @param {string|Buffer} message - Message to chunk
   * @param {number} maxSize - Maximum size before chunking (default: 200)
   * @returns {Array<Buffer>} Array of chunks (single item if no chunking needed)
   */
  chunk(message, maxSize = 200) {
    const messageBuffer = Buffer.isBuffer(message)
      ? message
      : Buffer.from(message, "utf8");

    // No chunking needed
    if (messageBuffer.length <= maxSize) {
      return [messageBuffer];
    }

    // Check message isn't too large
    if (messageBuffer.length > MAX_MESSAGE_SIZE) {
      throw new Error(
        `Message too large: ${messageBuffer.length} bytes (max: ${MAX_MESSAGE_SIZE})`,
      );
    }

    // Generate message ID
    const messageId = this.generateMessageId();

    // Calculate chunks needed
    const totalChunks = Math.ceil(messageBuffer.length / this.chunkSize);

    if (totalChunks > MAX_CHUNKS) {
      throw new Error(`Too many chunks: ${totalChunks} (max: ${MAX_CHUNKS})`);
    }

    // Create chunks
    const chunks = [];
    for (let seq = 0; seq < totalChunks; seq++) {
      const start = seq * this.chunkSize;
      const end = Math.min(start + this.chunkSize, messageBuffer.length);
      const payload = messageBuffer.slice(start, end);

      const chunk = this.createChunk(messageId, seq, totalChunks, payload);
      chunks.push(chunk);
    }

    // Update stats
    this.stats.chunkedMessages++;
    this.stats.chunksCreated += chunks.length;
    this.stats.bytesOriginal += messageBuffer.length;
    this.stats.bytesSent += chunks.reduce((sum, c) => sum + c.length, 0);

    log(
      `${CHUNK_ICON} Chunked message ${messageId} into ${totalChunks} chunks (${messageBuffer.length} -> ${this.stats.bytesSent} bytes with overhead)`,
      LogLevel.DEBUG,
    );

    return chunks;
  }

  /**
   * Create a single chunk with headers
   */
  createChunk(messageId, seq, totalChunks, payload) {
    // Allocate buffer: 6 (msgId) + 1 (total) + 1 (seq) + 4 (crc) + payload
    const chunk = Buffer.allocUnsafe(12 + payload.length);

    // Write message ID (6 bytes - base36 encoded timestamp + random)
    chunk.write(messageId, 0, 6, "ascii");

    // Write total chunks (1 byte)
    chunk.writeUInt8(totalChunks, 6);

    // Write sequence number (1 byte)
    chunk.writeUInt8(seq, 7);

    // Calculate and write CRC32 of payload (4 bytes)
    const crc = this.crc32(payload);
    chunk.writeUInt32BE(crc, 8);

    // Write payload
    payload.copy(chunk, 12);

    return chunk;
  }

  // ===========================================================================
  // REASSEMBLY (INBOUND)
  // ===========================================================================

  /**
   * Process incoming chunk and reassemble if complete
   * @param {Buffer} chunk - Incoming chunk
   * @returns {Buffer|null} Reassembled message if complete, null otherwise
   */
  processChunk(chunk) {
    if (!Buffer.isBuffer(chunk)) {
      throw new Error("Chunk must be a Buffer");
    }

    // If chunk is small, it's likely not a chunked message - return as-is
    // Chunked messages have 12-byte header minimum
    if (chunk.length < 12) {
      return chunk;
    }

    // Try to parse as chunk - if it fails validation, it's probably not chunked
    try {
      // Parse chunk headers
      const messageId = chunk.toString("ascii", 0, 6);
      const totalChunks = chunk.readUInt8(6);
      const seq = chunk.readUInt8(7);
      const crc = chunk.readUInt32BE(8);
      const payload = chunk.slice(12);

      // Validate reasonable values
      if (totalChunks === 0 || totalChunks > MAX_CHUNKS || seq >= totalChunks) {
        // Not a valid chunk - return as-is
        return chunk;
      }

      // Validate CRC
      const calculatedCrc = this.crc32(payload);
      if (crc !== calculatedCrc) {
        // CRC mismatch - likely not a chunked message, return as-is
        return chunk;
      }

      this.stats.chunksReceived++;

      // Single-chunk message (fast path)
      if (totalChunks === 1 && seq === 0) {
        this.stats.messagesReassembled++;
        return payload;
      }

      // Multi-chunk message - sum to reassembly buffer
      return this.addChunkToBuffer(messageId, seq, totalChunks, payload);
    } catch (err) {
      // Parsing failed - not a chunked message
      return chunk;
    }
  }

  /**
   * Add chunk to reassembly buffer and check if complete
   */
  addChunkToBuffer(messageId, seq, totalChunks, payload) {
    // Get or create reassembly entry
    let entry = this.reassemblyBuffer.get(messageId);

    if (!entry) {
      entry = {
        chunks: new Map(),
        totalChunks,
        receivedCount: 0,
        timestamp: Date.now(),
      };
      this.reassemblyBuffer.set(messageId, entry);
    }

    // Validate total chunks matches
    if (entry.totalChunks !== totalChunks) {
      log(
        `${CHUNK_ICON} Total chunks mismatch for message ${messageId}`,
        LogLevel.WARN,
      );
      this.reassemblyBuffer.delete(messageId);
      return null;
    }

    // Skip duplicate chunks
    if (entry.chunks.has(seq)) {
      log(
        `${CHUNK_ICON} Duplicate chunk ${seq} for message ${messageId}`,
        LogLevel.DEBUG,
      );
      return null;
    }

    // Add chunk
    entry.chunks.set(seq, payload);
    entry.receivedCount++;

    // Emit progress event
    this.emit("progress", {
      messageId,
      received: entry.receivedCount,
      total: totalChunks,
      progress: (entry.receivedCount / totalChunks) * 100,
    });

    // Check if complete
    if (entry.receivedCount === totalChunks) {
      return this.reassemble(messageId, entry);
    }

    return null;
  }

  /**
   * Reassemble complete message from chunks
   */
  reassemble(messageId, entry) {
    // Sort chunks by sequence number
    const sortedChunks = Array.from(entry.chunks.entries())
      .sort(([seqA], [seqB]) => seqA - seqB)
      .map(([, payload]) => payload);

    // Concatenate payloads
    const message = Buffer.concat(sortedChunks);

    // Clean up
    this.reassemblyBuffer.delete(messageId);

    this.stats.messagesReassembled++;

    log(
      `${CHUNK_ICON} Reassembled message ${messageId} from ${entry.totalChunks} chunks (${message.length} bytes)`,
      LogLevel.DEBUG,
    );

    this.emit("reassembled", {
      messageId,
      chunks: entry.totalChunks,
      size: message.length,
    });

    return message;
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Generate short unique message ID (6 bytes)
   */
  generateMessageId() {
    // Timestamp (base36) + random (2 chars) = 6 chars
    const timestamp = Date.now().toString(36).slice(-4);
    const random = Math.random().toString(36).slice(2, 4);
    return (timestamp + random).padEnd(6, "0");
  }

  /**
   * Calculate CRC32 checksum using precomputed table (O(n) with fast lookup)
   * @param {Buffer} buffer - Buffer to checksum
   * @returns {number} CRC32 value
   */
  crc32(buffer) {
    let crc = 0xffffffff;

    for (let i = 0; i < buffer.length; i++) {
      crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
    }

    return (crc ^ 0xffffffff) >>> 0;
  }

  /**
   * Clean up stale reassembly entries
   */
  cleanup() {
    const now = Date.now();
    let cleaned = 0;

    for (const [messageId, entry] of this.reassemblyBuffer.entries()) {
      if (now - entry.timestamp > this.reassemblyTimeout) {
        this.reassemblyBuffer.delete(messageId);
        cleaned++;

        log(
          `${CHUNK_ICON} Cleaned up stale message ${messageId} (${entry.receivedCount}/${entry.totalChunks} chunks)`,
          LogLevel.DEBUG,
        );
      }
    }

    if (cleaned > 0) {
      log(`${CHUNK_ICON} Cleaned up ${cleaned} stale messages`, LogLevel.INFO);
    }
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      ...this.stats,
      reassemblyBufferSize: this.reassemblyBuffer.size,
      compressionRatio:
        this.stats.bytesOriginal > 0
          ? (this.stats.bytesSent / this.stats.bytesOriginal).toFixed(2)
          : 1.0,
    };
  }

  /**
   * Check if message needs chunking
   */
  needsChunking(message, maxSize = 200) {
    const size = Buffer.isBuffer(message)
      ? message.length
      : Buffer.byteLength(message, "utf8");
    return size > maxSize;
  }

  /**
   * Destroy and cleanup
   */
  destroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }

    this.reassemblyBuffer.clear();
    this.removeAllListeners();
  }
}

export default MeshChunkingProtocol;
