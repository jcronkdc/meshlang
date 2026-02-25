/**
 * MeshLang Meshtastic Constants & Utilities Tests
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PAYLOAD_BYTES, MAX_ENCRYPTED_BYTES, EFFECTIVE_PAYLOAD, HEADER_OVERHEAD,
  PortNum, ModemPreset, MeshtasticPriority, HopLimit,
  PacketFlags, MESHLANG_VERSION,
  analyzePacketFit, estimateAirtime, createPacketHeader, parsePacketHeader,
} from '../src/core/meshtastic.js';

describe('Meshtastic Constants', () => {
  it('should have correct payload limits', () => {
    assert.equal(MAX_PAYLOAD_BYTES, 233);
    assert.equal(MAX_ENCRYPTED_BYTES, 256);
    assert.ok(EFFECTIVE_PAYLOAD < MAX_PAYLOAD_BYTES);
    assert.ok(EFFECTIVE_PAYLOAD > 200);
  });

  it('should have MeshLang port in private range (256-511)', () => {
    assert.ok(PortNum.MESHLANG_APP >= 256);
    assert.ok(PortNum.MESHLANG_APP <= 511);
  });

  it('should have core Meshtastic ports for reference', () => {
    assert.equal(PortNum.TEXT_MESSAGE_APP, 1);
    assert.equal(PortNum.POSITION_APP, 3);
    assert.equal(PortNum.TELEMETRY_APP, 67);
  });

  it('should define all modem presets', () => {
    const presets = Object.keys(ModemPreset);
    assert.ok(presets.includes('LONG_FAST'));
    assert.ok(presets.includes('LONG_SLOW'));
    assert.ok(presets.includes('SHORT_FAST'));
    assert.ok(presets.length >= 7);
  });

  it('should have preset data with airtime info', () => {
    const lf = ModemPreset.LONG_FAST;
    assert.ok(lf.bandwidth > 0);
    assert.ok(lf.spreadFactor > 0);
    assert.ok(lf.dataRate > 0);
    assert.ok(lf.airtime200b > 0);
    assert.ok(lf.maxRange);
  });
});

describe('analyzePacketFit', () => {
  it('should confirm small messages fit', () => {
    const result = analyzePacketFit(10);
    assert.ok(result.fits);
    assert.ok(result.remainingBytes > 200);
    assert.equal(result.chunksNeeded, 1);
  });

  it('should detect messages too large for one packet', () => {
    const result = analyzePacketFit(500);
    assert.ok(!result.fits);
    assert.ok(result.chunksNeeded > 1);
  });

  it('should account for encryption overhead', () => {
    const plain = analyzePacketFit(200, false);
    const encrypted = analyzePacketFit(200, true);
    assert.ok(encrypted.availableBytes < plain.availableBytes);
  });
});

describe('estimateAirtime', () => {
  it('should estimate airtime for LONG_FAST', () => {
    const result = estimateAirtime(100, 'LONG_FAST');
    assert.ok(result.airtimeSeconds > 0);
    assert.ok(result.airtimeMs > 0);
    assert.equal(result.preset, 'LONG_FAST');
  });

  it('should show longer airtime for LONG_SLOW', () => {
    const fast = estimateAirtime(100, 'LONG_FAST');
    const slow = estimateAirtime(100, 'LONG_SLOW');
    assert.ok(slow.airtimeSeconds > fast.airtimeSeconds);
  });

  it('should return error for unknown preset', () => {
    const result = estimateAirtime(100, 'NONEXISTENT');
    assert.ok(result.error);
  });
});

describe('Packet Header', () => {
  it('should create a 2-byte header', () => {
    const header = createPacketHeader(0);
    assert.equal(header.length, 2);
    assert.equal(header[0], MESHLANG_VERSION);
    assert.equal(header[1], 0);
  });

  it('should encode and decode flags', () => {
    const flags = PacketFlags.IS_COMPRESSED | PacketFlags.VERBOSITY_LONG;
    const header = createPacketHeader(flags);
    const payload = Buffer.concat([header, Buffer.from([0xAA, 0xBB])]);
    const parsed = parsePacketHeader(payload);

    assert.equal(parsed.version, MESHLANG_VERSION);
    assert.ok(parsed.isCompressed);
    assert.ok(!parsed.isEncrypted);
    assert.ok(!parsed.hasContext);
    assert.equal(parsed.verbosity, 2); // LONG = 0x20 >> 4 = 2
    assert.equal(parsed.payload.length, 2);
  });

  it('should return null for invalid input', () => {
    assert.equal(parsePacketHeader(Buffer.from([0x01])), null);
    assert.equal(parsePacketHeader(null), null);
  });
});
