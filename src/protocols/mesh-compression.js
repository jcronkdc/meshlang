/**
 * MESH COMPRESSION
 * ================
 *
 * Adaptive compression for Meshtastic mesh networks.
 * Automatically selects best compression based on payload characteristics.
 *
 * Features:
 * - Adaptive compression (gzip, deflate, or none)
 * - Compression threshold (only compress if >100 bytes)
 * - Compression ratio tracking
 * - Format detection on decompression
 *
 * Format:
 * [FLAG:1][COMPRESSED_DATA:N]
 *
 * Flags:
 * 0x00 = No compression
 * 0x01 = Deflate (best for LoRa - smallest header)
 * 0x02 = Gzip
 * 0x03 = Brotli (future)
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import {
  deflate,
  inflate,
  gzip,
  gunzip,
  brotliCompress,
  brotliDecompress,
  deflateSync,
  inflateSync,
  gzipSync,
  gunzipSync,
  brotliCompressSync,
  brotliDecompressSync,
  constants,
} from "zlib";
import { promisify } from "util";
import { log, LogLevel } from "../utils/logger.js";

const COMPRESS_ICON = "🗜️";

// Promisify compression functions
const deflateAsync = promisify(deflate);
const inflateAsync = promisify(inflate);
const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
const brotliCompressAsync = promisify(brotliCompress);
const brotliDecompressAsync = promisify(brotliDecompress);

// Compression flags
export const CompressionType = {
  NONE: 0x00,
  DEFLATE: 0x01,
  GZIP: 0x02,
  BROTLI: 0x03,
};

// Compression options optimized for small payloads
const DEFLATE_OPTIONS = {
  level: 6, // Balance between speed and compression
  memLevel: 8,
  strategy: 0, // Default strategy
};

const GZIP_OPTIONS = {
  level: 6,
};

const BROTLI_OPTIONS = {
  params: {
    [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    [constants.BROTLI_PARAM_QUALITY]: 4, // Fast compression
    [constants.BROTLI_PARAM_SIZE_HINT]: 200, // Hint for small messages
  },
};

export class MeshCompression {
  constructor(options = {}) {
    this.compressionThreshold = options.compressionThreshold || 100; // Only compress if >100 bytes
    this.preferredMethod = options.preferredMethod || CompressionType.DEFLATE; // Deflate has smallest header
    this.enableBrotli = options.enableBrotli || false; // Brotli not widely supported yet

    // Statistics
    this.stats = {
      compressed: 0,
      decompressed: 0,
      bytesBeforeCompression: 0,
      bytesAfterCompression: 0,
      compressionSkipped: 0,
      compressionFailed: 0,
      byCompressionType: {
        [CompressionType.NONE]: 0,
        [CompressionType.DEFLATE]: 0,
        [CompressionType.GZIP]: 0,
        [CompressionType.BROTLI]: 0,
      },
    };

    log(
      `${COMPRESS_ICON} Mesh Compression initialized (threshold: ${this.compressionThreshold} bytes)`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // COMPRESSION
  // ===========================================================================

  /**
   * Compress data if beneficial
   * @param {string|Buffer} data - Data to compress
   * @param {object} options - Compression options
   * @returns {Promise<Buffer>} Compressed data with header
   */
  async compress(data, options = {}) {
    const input = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");

    // Skip compression for small messages
    if (input.length < this.compressionThreshold) {
      this.stats.compressionSkipped++;
      return this.addHeader(input, CompressionType.NONE);
    }

    const method = options.method || this.preferredMethod;

    try {
      let compressed;

      switch (method) {
        case CompressionType.DEFLATE:
          compressed = await deflateAsync(input, DEFLATE_OPTIONS);
          break;

        case CompressionType.GZIP:
          compressed = await gzipAsync(input, GZIP_OPTIONS);
          break;

        case CompressionType.BROTLI:
          if (this.enableBrotli) {
            compressed = await brotliCompressAsync(input, BROTLI_OPTIONS);
          } else {
            // Fall back to deflate
            compressed = await deflateAsync(input, DEFLATE_OPTIONS);
          }
          break;

        default:
          throw new Error(`Unknown compression method: ${method}`);
      }

      // Only use compression if it actually reduces size
      // (accounting for 1-byte header overhead)
      if (compressed.length + 1 < input.length) {
        this.stats.compressed++;
        this.stats.bytesBeforeCompression += input.length;
        this.stats.bytesAfterCompression += compressed.length + 1;
        this.stats.byCompressionType[method]++;

        log(
          `${COMPRESS_ICON} Compressed ${input.length} -> ${compressed.length + 1} bytes (${this.getCompressionRatio(input.length, compressed.length + 1)}% savings)`,
          LogLevel.DEBUG,
        );

        return this.addHeader(compressed, method);
      } else {
        // Compression didn't help - return uncompressed
        this.stats.compressionSkipped++;
        log(
          `${COMPRESS_ICON} Compression not beneficial, using uncompressed data`,
          LogLevel.DEBUG,
        );
        return this.addHeader(input, CompressionType.NONE);
      }
    } catch (err) {
      log(`${COMPRESS_ICON} Compression failed: ${err.message}`, LogLevel.WARN);
      this.stats.compressionFailed++;
      return this.addHeader(input, CompressionType.NONE);
    }
  }

  /**
   * Add compression type header to data
   */
  addHeader(data, compressionType) {
    const result = Buffer.allocUnsafe(1 + data.length);
    result.writeUInt8(compressionType, 0);
    data.copy(result, 1);
    return result;
  }

  // ===========================================================================
  // DECOMPRESSION
  // ===========================================================================

  /**
   * Decompress data
   * @param {Buffer} data - Compressed data with header
   * @returns {Promise<Buffer>} Decompressed data
   */
  async decompress(data) {
    if (!Buffer.isBuffer(data)) {
      throw new Error("Compressed data must be a Buffer");
    }

    if (data.length < 1) {
      throw new Error("Invalid compressed data: too short");
    }

    // Read compression type from header
    const compressionType = data.readUInt8(0);
    const payload = data.slice(1);

    // No compression - return as-is
    if (compressionType === CompressionType.NONE) {
      return payload;
    }

    try {
      let decompressed;

      switch (compressionType) {
        case CompressionType.DEFLATE:
          decompressed = await inflateAsync(payload);
          break;

        case CompressionType.GZIP:
          decompressed = await gunzipAsync(payload);
          break;

        case CompressionType.BROTLI:
          decompressed = await brotliDecompressAsync(payload);
          break;

        default:
          throw new Error(`Unknown compression type: ${compressionType}`);
      }

      this.stats.decompressed++;

      log(
        `${COMPRESS_ICON} Decompressed ${payload.length} -> ${decompressed.length} bytes`,
        LogLevel.DEBUG,
      );

      return decompressed;
    } catch (err) {
      log(
        `${COMPRESS_ICON} Decompression failed: ${err.message}`,
        LogLevel.ERROR,
      );
      throw err;
    }
  }

  // ===========================================================================
  // SYNC VARIANTS (for non-async contexts)
  // ===========================================================================

  /**
   * Synchronous compression (blocking - use sparingly)
   */
  compressSync(data, options = {}) {
    const input = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");

    if (input.length < this.compressionThreshold) {
      this.stats.compressionSkipped++;
      return this.addHeader(input, CompressionType.NONE);
    }

    const method = options.method || this.preferredMethod;

    try {
      let compressed;

      switch (method) {
        case CompressionType.DEFLATE:
          compressed = deflateSync(input, DEFLATE_OPTIONS);
          break;

        case CompressionType.GZIP:
          compressed = gzipSync(input, GZIP_OPTIONS);
          break;

        case CompressionType.BROTLI:
          if (this.enableBrotli) {
            compressed = brotliCompressSync(input, BROTLI_OPTIONS);
          } else {
            compressed = deflateSync(input, DEFLATE_OPTIONS);
          }
          break;

        default:
          throw new Error(`Unknown compression method: ${method}`);
      }

      if (compressed.length + 1 < input.length) {
        this.stats.compressed++;
        this.stats.bytesBeforeCompression += input.length;
        this.stats.bytesAfterCompression += compressed.length + 1;
        this.stats.byCompressionType[method]++;
        return this.addHeader(compressed, method);
      } else {
        this.stats.compressionSkipped++;
        return this.addHeader(input, CompressionType.NONE);
      }
    } catch (err) {
      this.stats.compressionFailed++;
      return this.addHeader(input, CompressionType.NONE);
    }
  }

  /**
   * Synchronous decompression (blocking - use sparingly)
   */
  decompressSync(data) {
    if (!Buffer.isBuffer(data)) {
      throw new Error("Compressed data must be a Buffer");
    }

    const compressionType = data.readUInt8(0);
    const payload = data.slice(1);

    if (compressionType === CompressionType.NONE) {
      return payload;
    }

    switch (compressionType) {
      case CompressionType.DEFLATE:
        return inflateSync(payload);

      case CompressionType.GZIP:
        return gunzipSync(payload);

      case CompressionType.BROTLI:
        return brotliDecompressSync(payload);

      default:
        throw new Error(`Unknown compression type: ${compressionType}`);
    }
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Get compression ratio as percentage saved
   */
  getCompressionRatio(original, compressed) {
    return ((1 - compressed / original) * 100).toFixed(1);
  }

  /**
   * Estimate compressed size (for planning)
   */
  estimateCompressedSize(data) {
    const size = Buffer.isBuffer(data)
      ? data.length
      : Buffer.byteLength(data, "utf8");

    // Rough estimates based on typical compression ratios
    if (size < this.compressionThreshold) {
      return size;
    }

    // Text typically compresses 50-70%
    // JSON typically compresses 60-80%
    // Binary data varies widely
    return Math.ceil(size * 0.4) + 1; // Assume ~60% compression + 1 byte header
  }

  /**
   * Get statistics
   */
  getStats() {
    const totalBytes = this.stats.bytesBeforeCompression;
    const avgCompressionRatio =
      totalBytes > 0
        ? ((1 - this.stats.bytesAfterCompression / totalBytes) * 100).toFixed(1)
        : 0;

    return {
      ...this.stats,
      avgCompressionRatio: `${avgCompressionRatio}%`,
      totalBytesSaved: totalBytes - this.stats.bytesAfterCompression,
    };
  }

  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      compressed: 0,
      decompressed: 0,
      bytesBeforeCompression: 0,
      bytesAfterCompression: 0,
      compressionSkipped: 0,
      compressionFailed: 0,
      byCompressionType: {
        [CompressionType.NONE]: 0,
        [CompressionType.DEFLATE]: 0,
        [CompressionType.GZIP]: 0,
        [CompressionType.BROTLI]: 0,
      },
    };
  }
}

export default MeshCompression;
