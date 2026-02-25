/**
 * MESHTASTIC PROTOCOL CONSTANTS
 * ==============================
 * 
 * Real Meshtastic protocol specifications derived from the official
 * protobufs and firmware source code.
 * 
 * References:
 * - https://github.com/meshtastic/protobufs/blob/master/meshtastic/mesh.proto
 * - https://buf.build/meshtastic/protobufs/docs/main:meshtastic
 * - https://meshtastic.org/docs/development/firmware/portnum/
 * - https://deepwiki.com/meshtastic/protobufs/2.1-meshpacket-structure
 * 
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

// ─── Packet Size Constraints ─────────────────────────────────────────

/**
 * Maximum payload bytes in a Meshtastic Data.payload field.
 * Source: meshtastic/mesh.options — max_size:237 for Data.payload
 * Updated to 233 in recent firmware versions.
 */
export const MAX_PAYLOAD_BYTES = 233;

/**
 * Maximum encrypted payload bytes (includes block cipher padding).
 */
export const MAX_ENCRYPTED_BYTES = 256;

/**
 * Packet header overhead in bytes.
 * Header: from(4) + to(4) + id(4) + flags(1) + channel(1) + padding = 16 bytes
 */
export const HEADER_OVERHEAD = 16;

/**
 * Practical payload after accounting for protobuf Data wrapper overhead.
 * Data fields: portnum(varint ~2) + payload(length-delimited ~2) ≈ 4 bytes overhead
 */
export const EFFECTIVE_PAYLOAD = MAX_PAYLOAD_BYTES - 4; // ~229 bytes

// ─── Port Numbers ────────────────────────────────────────────────────

/**
 * Meshtastic port number assignments.
 * 0-63:    Core Meshtastic (do NOT use)
 * 64-127:  Registered 3rd party (needs PR to register)
 * 128-255: Reserved
 * 256-511: Private applications (use freely, no registration)
 */
export const PortNum = {
  // Core Meshtastic ports (reference only — do not use)
  UNKNOWN_APP: 0,
  TEXT_MESSAGE_APP: 1,
  REMOTE_HARDWARE_APP: 2,
  POSITION_APP: 3,
  NODEINFO_APP: 4,
  ROUTING_APP: 5,
  ADMIN_APP: 6,
  TEXT_MESSAGE_COMPRESSED_APP: 7,
  WAYPOINT_APP: 8,
  AUDIO_APP: 9,
  DETECTION_SENSOR_APP: 10,
  REPLY_APP: 32,
  IP_TUNNEL_APP: 33,
  PAXCOUNTER_APP: 34,
  SERIAL_APP: 64,
  STORE_FORWARD_APP: 65,
  RANGE_TEST_APP: 66,
  TELEMETRY_APP: 67,
  ZPS_APP: 68,
  SIMULATOR_APP: 69,
  TRACEROUTE_APP: 70,
  NEIGHBORINFO_APP: 71,
  ATAK_PLUGIN: 72,
  MAP_REPORT_APP: 73,
  POWERSTRESS_APP: 74,

  // ─── MeshLang private port ─────────────────────────────────
  // Use 256-511 range for private apps (no registration needed)
  MESHLANG_APP: 320,
  MESHLANG_ACK: 321,
  MESHLANG_CONTEXT: 322,
};

// ─── Channel / Radio Configuration ───────────────────────────────────

/**
 * Standard Meshtastic modem presets and their characteristics.
 * These determine data rate, range, and effective payload capacity.
 */
export const ModemPreset = {
  SHORT_FAST: {
    name: 'SHORT_FAST',
    bandwidth: 250,     // kHz
    spreadFactor: 7,
    codingRate: '4/5',
    dataRate: 6.8,      // kbps
    maxRange: '3 km',
    airtime200b: 0.07,  // seconds for 200-byte packet
    description: 'Short range, fastest data rate',
  },
  SHORT_SLOW: {
    name: 'SHORT_SLOW',
    bandwidth: 250,
    spreadFactor: 8,
    codingRate: '4/5',
    dataRate: 3.9,
    maxRange: '5 km',
    airtime200b: 0.12,
    description: 'Short range, moderate speed',
  },
  MEDIUM_FAST: {
    name: 'MEDIUM_FAST',
    bandwidth: 250,
    spreadFactor: 9,
    codingRate: '4/5',
    dataRate: 2.2,
    maxRange: '8 km',
    airtime200b: 0.22,
    description: 'Medium range, faster',
  },
  MEDIUM_SLOW: {
    name: 'MEDIUM_SLOW',
    bandwidth: 250,
    spreadFactor: 10,
    codingRate: '4/5',
    dataRate: 1.2,
    maxRange: '12 km',
    airtime200b: 0.39,
    description: 'Medium range, moderate speed',
  },
  LONG_FAST: {
    name: 'LONG_FAST',
    bandwidth: 250,
    spreadFactor: 11,
    codingRate: '4/5',
    dataRate: 0.67,
    maxRange: '20 km',
    airtime200b: 0.72,
    description: 'Long range, default Meshtastic preset',
  },
  LONG_MODERATE: {
    name: 'LONG_MODERATE',
    bandwidth: 125,
    spreadFactor: 11,
    codingRate: '4/8',
    dataRate: 0.34,
    maxRange: '30 km',
    airtime200b: 1.4,
    description: 'Long range, moderate speed',
  },
  LONG_SLOW: {
    name: 'LONG_SLOW',
    bandwidth: 125,
    spreadFactor: 12,
    codingRate: '4/8',
    dataRate: 0.18,
    maxRange: '40 km',
    airtime200b: 2.8,
    description: 'Maximum range, very slow',
  },
  VERY_LONG_SLOW: {
    name: 'VERY_LONG_SLOW',
    bandwidth: 62.5,
    spreadFactor: 12,
    codingRate: '4/8',
    dataRate: 0.09,
    maxRange: '50+ km',
    airtime200b: 5.5,
    description: 'Extreme range, very slow — every byte counts',
  },
};

// ─── Message Priority (matches Meshtastic MeshPacket.Priority) ───────

export const MeshtasticPriority = {
  UNSET: 0,
  MIN: 1,
  BACKGROUND: 10,
  DEFAULT: 64,
  RELIABLE: 70,
  ACK: 120,
  MAX: 127,
};

// ─── Hop Limits ──────────────────────────────────────────────────────

export const HopLimit = {
  LOCAL: 0,      // Only local node (no rebroadcast)
  MINIMAL: 1,    // One hop
  DEFAULT: 3,    // Meshtastic default
  EXTENDED: 5,   // Extended reach
  MAXIMUM: 7,    // Maximum hops allowed
};

// ─── Utility Functions ───────────────────────────────────────────────

/**
 * Calculate how many MeshLang messages fit in one Meshtastic packet.
 * @param {number} compressedBytes - Size of compressed MeshLang payload
 * @param {boolean} encrypted - Whether Meshtastic encryption is on
 * @returns {object} Fit analysis
 */
export function analyzePacketFit(compressedBytes, encrypted = false) {
  const available = encrypted ? MAX_ENCRYPTED_BYTES - 29 : EFFECTIVE_PAYLOAD;
  const fits = compressedBytes <= available;
  const chunksNeeded = Math.ceil(compressedBytes / available);
  const utilization = Math.min(compressedBytes / available, 1);

  return {
    fits,
    availableBytes: available,
    usedBytes: compressedBytes,
    remainingBytes: Math.max(available - compressedBytes, 0),
    utilization: `${(utilization * 100).toFixed(1)}%`,
    chunksNeeded,
  };
}

/**
 * Estimate airtime for a compressed MeshLang message.
 * @param {number} bytes - Total bytes to transmit
 * @param {string} presetName - Modem preset name
 * @returns {object} Airtime estimate
 */
export function estimateAirtime(bytes, presetName = 'LONG_FAST') {
  const preset = ModemPreset[presetName];
  if (!preset) return { error: `Unknown preset: ${presetName}` };

  // Rough estimate: airtime scales linearly with payload size
  const ratio = bytes / 200;
  const airtimeSeconds = preset.airtime200b * ratio;

  return {
    preset: preset.name,
    bytes,
    airtimeSeconds: parseFloat(airtimeSeconds.toFixed(3)),
    airtimeMs: Math.round(airtimeSeconds * 1000),
    maxRange: preset.maxRange,
    dataRate: `${preset.dataRate} kbps`,
  };
}

/**
 * Build a MeshLang-compatible packet header.
 * This is NOT a full Meshtastic MeshPacket — it's a minimal header
 * for the MeshLang payload within Data.payload.
 * 
 * Format: [VERSION:1][FLAGS:1][PAYLOAD...]
 * 
 * FLAGS:
 *   bit 0:   hasContext (context sync follows payload)
 *   bit 1:   isChunked (part of multi-chunk message)
 *   bit 2:   isCompressed (bigram compression applied)
 *   bit 3:   isEncrypted (MeshLang encryption, separate from Meshtastic)
 *   bit 4-5: verbosity hint (0=short, 1=medium, 2=long, 3=raw)
 *   bit 6-7: reserved
 */
export const MESHLANG_VERSION = 1;

export const PacketFlags = {
  HAS_CONTEXT: 0x01,
  IS_CHUNKED: 0x02,
  IS_COMPRESSED: 0x04,
  IS_ENCRYPTED: 0x08,
  VERBOSITY_SHORT: 0x00,
  VERBOSITY_MEDIUM: 0x10,
  VERBOSITY_LONG: 0x20,
  VERBOSITY_RAW: 0x30,
  VERBOSITY_MASK: 0x30,
};

/**
 * Create a MeshLang packet header.
 */
export function createPacketHeader(flags = 0) {
  return Buffer.from([MESHLANG_VERSION, flags]);
}

/**
 * Parse a MeshLang packet header.
 */
export function parsePacketHeader(data) {
  if (!Buffer.isBuffer(data) || data.length < 2) {
    return null;
  }
  const version = data[0];
  const flags = data[1];
  return {
    version,
    hasContext: !!(flags & PacketFlags.HAS_CONTEXT),
    isChunked: !!(flags & PacketFlags.IS_CHUNKED),
    isCompressed: !!(flags & PacketFlags.IS_COMPRESSED),
    isEncrypted: !!(flags & PacketFlags.IS_ENCRYPTED),
    verbosity: (flags & PacketFlags.VERBOSITY_MASK) >> 4,
    payload: data.slice(2),
  };
}

export default {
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
};
