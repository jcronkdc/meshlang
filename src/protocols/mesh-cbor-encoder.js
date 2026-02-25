/**
 * MESH CBOR ENCODER
 * =================
 *
 * Lightweight CBOR (Concise Binary Object Representation) encoder/decoder
 * optimized for Meshtastic mesh networks.
 *
 * CBOR is 40-60% more efficient than JSON for structured data.
 * Perfect for AI agent state synchronization over LoRa.
 *
 * Features:
 * - Compact binary encoding
 * - Type preservation (numbers, strings, booleans, arrays, objects)
 * - Smaller than JSON or MessagePack
 * - Native Node.js implementation (no dependencies)
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { log, LogLevel } from "../utils/logger.js";

const CBOR_ICON = "📦";

// CBOR major types
const MAJOR_TYPE = {
  UNSIGNED: 0, // Positive integers
  NEGATIVE: 1, // Negative integers
  BYTES: 2, // Byte strings
  TEXT: 3, // UTF-8 strings
  ARRAY: 4, // Arrays
  MAP: 5, // Maps/Objects
  TAG: 6, // Tagged values
  SIMPLE: 7, // Simple values (bool, null, undefined, etc.)
};

// Simple values
const SIMPLE_VALUE = {
  FALSE: 20,
  TRUE: 21,
  NULL: 22,
  UNDEFINED: 23,
};

export class MeshCBOREncoder {
  constructor() {
    // Statistics
    this.stats = {
      encoded: 0,
      decoded: 0,
      bytesJSON: 0,
      bytesCBOR: 0,
    };

    log(`${CBOR_ICON} CBOR Encoder initialized`, LogLevel.INFO);
  }

  // ===========================================================================
  // ENCODING
  // ===========================================================================

  /**
   * Encode JavaScript value to CBOR
   * @param {any} value - Value to encode
   * @returns {Buffer} CBOR-encoded buffer
   */
  encode(value) {
    const buffers = [];
    this.encodeValue(value, buffers);
    const result = Buffer.concat(buffers);

    // Track stats
    this.stats.encoded++;
    this.stats.bytesCBOR += result.length;
    this.stats.bytesJSON += Buffer.byteLength(JSON.stringify(value), "utf8");

    return result;
  }

  /**
   * Encode a single value
   */
  encodeValue(value, buffers) {
    // Handle different types
    if (value === null) {
      this.encodeSimple(SIMPLE_VALUE.NULL, buffers);
    } else if (value === undefined) {
      this.encodeSimple(SIMPLE_VALUE.UNDEFINED, buffers);
    } else if (value === true) {
      this.encodeSimple(SIMPLE_VALUE.TRUE, buffers);
    } else if (value === false) {
      this.encodeSimple(SIMPLE_VALUE.FALSE, buffers);
    } else if (typeof value === "number") {
      this.encodeNumber(value, buffers);
    } else if (typeof value === "string") {
      this.encodeString(value, buffers);
    } else if (Buffer.isBuffer(value)) {
      this.encodeBytes(value, buffers);
    } else if (Array.isArray(value)) {
      this.encodeArray(value, buffers);
    } else if (typeof value === "object") {
      this.encodeObject(value, buffers);
    } else {
      throw new Error(`Unsupported type: ${typeof value}`);
    }
  }

  /**
   * Encode initial byte with major type and additional info
   */
  encodeInitialByte(majorType, additionalInfo, buffers) {
    const initialByte = (majorType << 5) | additionalInfo;
    buffers.push(Buffer.from([initialByte]));
  }

  /**
   * Encode number
   */
  encodeNumber(num, buffers) {
    // Handle integers
    if (Number.isInteger(num)) {
      if (num >= 0) {
        this.encodeUnsigned(num, buffers);
      } else {
        this.encodeNegative(num, buffers);
      }
    } else {
      // Handle floats
      this.encodeFloat(num, buffers);
    }
  }

  /**
   * Encode unsigned integer
   */
  encodeUnsigned(num, buffers) {
    if (num < 24) {
      this.encodeInitialByte(MAJOR_TYPE.UNSIGNED, num, buffers);
    } else if (num < 256) {
      this.encodeInitialByte(MAJOR_TYPE.UNSIGNED, 24, buffers);
      buffers.push(Buffer.from([num]));
    } else if (num < 65536) {
      this.encodeInitialByte(MAJOR_TYPE.UNSIGNED, 25, buffers);
      const buf = Buffer.allocUnsafe(2);
      buf.writeUInt16BE(num);
      buffers.push(buf);
    } else if (num < 4294967296) {
      this.encodeInitialByte(MAJOR_TYPE.UNSIGNED, 26, buffers);
      const buf = Buffer.allocUnsafe(4);
      buf.writeUInt32BE(num);
      buffers.push(buf);
    } else {
      this.encodeInitialByte(MAJOR_TYPE.UNSIGNED, 27, buffers);
      const buf = Buffer.allocUnsafe(8);
      buf.writeBigUInt64BE(BigInt(num));
      buffers.push(buf);
    }
  }

  /**
   * Encode negative integer
   */
  encodeNegative(num, buffers) {
    const value = -1 - num; // CBOR encodes -N as -(value + 1)

    if (value < 24) {
      this.encodeInitialByte(MAJOR_TYPE.NEGATIVE, value, buffers);
    } else if (value < 256) {
      this.encodeInitialByte(MAJOR_TYPE.NEGATIVE, 24, buffers);
      buffers.push(Buffer.from([value]));
    } else if (value < 65536) {
      this.encodeInitialByte(MAJOR_TYPE.NEGATIVE, 25, buffers);
      const buf = Buffer.allocUnsafe(2);
      buf.writeUInt16BE(value);
      buffers.push(buf);
    } else if (value < 4294967296) {
      this.encodeInitialByte(MAJOR_TYPE.NEGATIVE, 26, buffers);
      const buf = Buffer.allocUnsafe(4);
      buf.writeUInt32BE(value);
      buffers.push(buf);
    } else {
      this.encodeInitialByte(MAJOR_TYPE.NEGATIVE, 27, buffers);
      const buf = Buffer.allocUnsafe(8);
      buf.writeBigUInt64BE(BigInt(value));
      buffers.push(buf);
    }
  }

  /**
   * Encode floating point number
   */
  encodeFloat(num, buffers) {
    // Use double precision (8 bytes)
    this.encodeInitialByte(MAJOR_TYPE.SIMPLE, 27, buffers);
    const buf = Buffer.allocUnsafe(8);
    buf.writeDoubleBE(num);
    buffers.push(buf);
  }

  /**
   * Encode string
   */
  encodeString(str, buffers) {
    const strBuf = Buffer.from(str, "utf8");
    const length = strBuf.length;

    if (length < 24) {
      this.encodeInitialByte(MAJOR_TYPE.TEXT, length, buffers);
    } else if (length < 256) {
      this.encodeInitialByte(MAJOR_TYPE.TEXT, 24, buffers);
      buffers.push(Buffer.from([length]));
    } else if (length < 65536) {
      this.encodeInitialByte(MAJOR_TYPE.TEXT, 25, buffers);
      const buf = Buffer.allocUnsafe(2);
      buf.writeUInt16BE(length);
      buffers.push(buf);
    } else {
      this.encodeInitialByte(MAJOR_TYPE.TEXT, 26, buffers);
      const buf = Buffer.allocUnsafe(4);
      buf.writeUInt32BE(length);
      buffers.push(buf);
    }

    buffers.push(strBuf);
  }

  /**
   * Encode byte buffer
   */
  encodeBytes(bytes, buffers) {
    const length = bytes.length;

    if (length < 24) {
      this.encodeInitialByte(MAJOR_TYPE.BYTES, length, buffers);
    } else if (length < 256) {
      this.encodeInitialByte(MAJOR_TYPE.BYTES, 24, buffers);
      buffers.push(Buffer.from([length]));
    } else if (length < 65536) {
      this.encodeInitialByte(MAJOR_TYPE.BYTES, 25, buffers);
      const buf = Buffer.allocUnsafe(2);
      buf.writeUInt16BE(length);
      buffers.push(buf);
    } else {
      this.encodeInitialByte(MAJOR_TYPE.BYTES, 26, buffers);
      const buf = Buffer.allocUnsafe(4);
      buf.writeUInt32BE(length);
      buffers.push(buf);
    }

    buffers.push(bytes);
  }

  /**
   * Encode array
   */
  encodeArray(arr, buffers) {
    const length = arr.length;

    if (length < 24) {
      this.encodeInitialByte(MAJOR_TYPE.ARRAY, length, buffers);
    } else if (length < 256) {
      this.encodeInitialByte(MAJOR_TYPE.ARRAY, 24, buffers);
      buffers.push(Buffer.from([length]));
    } else if (length < 65536) {
      this.encodeInitialByte(MAJOR_TYPE.ARRAY, 25, buffers);
      const buf = Buffer.allocUnsafe(2);
      buf.writeUInt16BE(length);
      buffers.push(buf);
    } else {
      this.encodeInitialByte(MAJOR_TYPE.ARRAY, 26, buffers);
      const buf = Buffer.allocUnsafe(4);
      buf.writeUInt32BE(length);
      buffers.push(buf);
    }

    // Encode each element
    for (const item of arr) {
      this.encodeValue(item, buffers);
    }
  }

  /**
   * Encode object/map
   */
  encodeObject(obj, buffers) {
    const keys = Object.keys(obj);
    const length = keys.length;

    if (length < 24) {
      this.encodeInitialByte(MAJOR_TYPE.MAP, length, buffers);
    } else if (length < 256) {
      this.encodeInitialByte(MAJOR_TYPE.MAP, 24, buffers);
      buffers.push(Buffer.from([length]));
    } else if (length < 65536) {
      this.encodeInitialByte(MAJOR_TYPE.MAP, 25, buffers);
      const buf = Buffer.allocUnsafe(2);
      buf.writeUInt16BE(length);
      buffers.push(buf);
    } else {
      this.encodeInitialByte(MAJOR_TYPE.MAP, 26, buffers);
      const buf = Buffer.allocUnsafe(4);
      buf.writeUInt32BE(length);
      buffers.push(buf);
    }

    // Encode each key-value pair
    for (const key of keys) {
      this.encodeString(key, buffers);
      this.encodeValue(obj[key], buffers);
    }
  }

  /**
   * Encode simple value
   */
  encodeSimple(value, buffers) {
    this.encodeInitialByte(MAJOR_TYPE.SIMPLE, value, buffers);
  }

  // ===========================================================================
  // DECODING
  // ===========================================================================

  /**
   * Decode CBOR buffer to JavaScript value
   * @param {Buffer} buffer - CBOR-encoded buffer
   * @returns {any} Decoded value
   */
  decode(buffer) {
    if (!Buffer.isBuffer(buffer)) {
      throw new Error("Input must be a Buffer");
    }

    const context = { buffer, offset: 0 };
    const value = this.decodeValue(context);

    this.stats.decoded++;

    return value;
  }

  /**
   * Decode a single value
   */
  decodeValue(ctx) {
    const initialByte = ctx.buffer.readUInt8(ctx.offset++);
    const majorType = initialByte >> 5;
    const additionalInfo = initialByte & 0x1f;

    switch (majorType) {
      case MAJOR_TYPE.UNSIGNED:
        return this.decodeUnsigned(additionalInfo, ctx);

      case MAJOR_TYPE.NEGATIVE:
        return this.decodeNegative(additionalInfo, ctx);

      case MAJOR_TYPE.BYTES:
        return this.decodeBytes(additionalInfo, ctx);

      case MAJOR_TYPE.TEXT:
        return this.decodeString(additionalInfo, ctx);

      case MAJOR_TYPE.ARRAY:
        return this.decodeArray(additionalInfo, ctx);

      case MAJOR_TYPE.MAP:
        return this.decodeObject(additionalInfo, ctx);

      case MAJOR_TYPE.SIMPLE:
        return this.decodeSimple(additionalInfo, ctx);

      default:
        throw new Error(`Unsupported major type: ${majorType}`);
    }
  }

  /**
   * Decode length/value from additional info
   */
  decodeLength(additionalInfo, ctx) {
    if (additionalInfo < 24) {
      return additionalInfo;
    } else if (additionalInfo === 24) {
      return ctx.buffer.readUInt8(ctx.offset++);
    } else if (additionalInfo === 25) {
      const value = ctx.buffer.readUInt16BE(ctx.offset);
      ctx.offset += 2;
      return value;
    } else if (additionalInfo === 26) {
      const value = ctx.buffer.readUInt32BE(ctx.offset);
      ctx.offset += 4;
      return value;
    } else if (additionalInfo === 27) {
      const value = ctx.buffer.readBigUInt64BE(ctx.offset);
      ctx.offset += 8;
      return Number(value);
    }

    throw new Error(`Invalid additional info: ${additionalInfo}`);
  }

  decodeUnsigned(additionalInfo, ctx) {
    return this.decodeLength(additionalInfo, ctx);
  }

  decodeNegative(additionalInfo, ctx) {
    const value = this.decodeLength(additionalInfo, ctx);
    return -1 - value;
  }

  decodeBytes(additionalInfo, ctx) {
    const length = this.decodeLength(additionalInfo, ctx);
    const bytes = ctx.buffer.slice(ctx.offset, ctx.offset + length);
    ctx.offset += length;
    return bytes;
  }

  decodeString(additionalInfo, ctx) {
    const length = this.decodeLength(additionalInfo, ctx);
    const str = ctx.buffer.toString("utf8", ctx.offset, ctx.offset + length);
    ctx.offset += length;
    return str;
  }

  decodeArray(additionalInfo, ctx) {
    const length = this.decodeLength(additionalInfo, ctx);
    const arr = [];

    for (let i = 0; i < length; i++) {
      arr.push(this.decodeValue(ctx));
    }

    return arr;
  }

  decodeObject(additionalInfo, ctx) {
    const length = this.decodeLength(additionalInfo, ctx);
    const obj = {};

    for (let i = 0; i < length; i++) {
      const key = this.decodeValue(ctx);
      const value = this.decodeValue(ctx);
      obj[key] = value;
    }

    return obj;
  }

  decodeSimple(additionalInfo, ctx) {
    if (additionalInfo === SIMPLE_VALUE.FALSE) return false;
    if (additionalInfo === SIMPLE_VALUE.TRUE) return true;
    if (additionalInfo === SIMPLE_VALUE.NULL) return null;
    if (additionalInfo === SIMPLE_VALUE.UNDEFINED) return undefined;
    if (additionalInfo === 27) {
      // Double precision float
      const value = ctx.buffer.readDoubleBE(ctx.offset);
      ctx.offset += 8;
      return value;
    }

    throw new Error(`Unsupported simple value: ${additionalInfo}`);
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Get statistics
   */
  getStats() {
    const savings =
      this.stats.bytesJSON > 0
        ? ((1 - this.stats.bytesCBOR / this.stats.bytesJSON) * 100).toFixed(1)
        : 0;

    return {
      ...this.stats,
      spaceSavings: `${savings}%`,
      avgCBORSize:
        this.stats.encoded > 0
          ? Math.round(this.stats.bytesCBOR / this.stats.encoded)
          : 0,
      avgJSONSize:
        this.stats.encoded > 0
          ? Math.round(this.stats.bytesJSON / this.stats.encoded)
          : 0,
    };
  }

  /**
   * Compare sizes: JSON vs CBOR
   */
  compareWithJSON(obj) {
    const jsonSize = Buffer.byteLength(JSON.stringify(obj), "utf8");
    const cborSize = this.encode(obj).length;
    const savings = ((1 - cborSize / jsonSize) * 100).toFixed(1);

    return {
      json: jsonSize,
      cbor: cborSize,
      savings: `${savings}%`,
      ratio: (cborSize / jsonSize).toFixed(2),
    };
  }
}

export default MeshCBOREncoder;
