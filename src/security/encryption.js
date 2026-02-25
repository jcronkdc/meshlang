/**
 * MESHLANG ENCRYPTION LAYER
 * ==========================
 *
 * Secure encryption for mesh network communication.
 * Uses AES-256-GCM for authenticated encryption.
 *
 * Features:
 * - AES-256-GCM authenticated encryption
 * - Key derivation from passwords (PBKDF2)
 * - Pre-shared keys for mesh groups
 * - Per-message nonces (no replay attacks)
 * - Compact format for mesh transmission
 *
 * Message Format:
 * [VERSION:1][NONCE:12][CIPHERTEXT:N][AUTH_TAG:16]
 *
 * Overhead: 29 bytes per message
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  pbkdf2Sync,
  createHash,
} from "crypto";
import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const ENCRYPTION_ICON = "🔐";

// Constants
const ALGORITHM = "aes-256-gcm";
const KEY_LENGTH = 32; // 256 bits
const NONCE_LENGTH = 12; // 96 bits (GCM standard)
const AUTH_TAG_LENGTH = 16; // 128 bits
const SALT_LENGTH = 16;
const PBKDF2_ITERATIONS = 100000;
const PROTOCOL_VERSION = 0x01;

// Header size: version (1) + nonce (12) = 13 bytes
// Footer size: auth tag (16) = 16 bytes
// Total overhead: 29 bytes
const HEADER_SIZE = 1 + NONCE_LENGTH;
const FOOTER_SIZE = AUTH_TAG_LENGTH;
const TOTAL_OVERHEAD = HEADER_SIZE + FOOTER_SIZE;

/**
 * Mesh Encryption Manager
 */
export class MeshEncryption extends EventEmitter {
  constructor(options = {}) {
    super();

    this.nodeId = options.nodeId || "unknown";

    // Key storage
    this.keys = new Map(); // keyId -> { key, name, created, expires }
    this.defaultKeyId = null;

    // Nonce tracking (prevent replay)
    this.usedNonces = new Set();
    this.maxNonceHistory = options.maxNonceHistory || 10000;

    // Statistics
    this.stats = {
      encrypted: 0,
      decrypted: 0,
      failed: 0,
      replayAttempts: 0,
    };

    log(`${ENCRYPTION_ICON} Mesh Encryption initialized`, LogLevel.INFO);
  }

  // ===========================================================================
  // KEY MANAGEMENT
  // ===========================================================================

  /**
   * Generate a new random encryption key
   * @returns {object} { keyId, key }
   */
  generateKey() {
    const key = randomBytes(KEY_LENGTH);
    const keyId = this.generateKeyId(key);

    this.keys.set(keyId, {
      key,
      name: `key-${Date.now()}`,
      created: Date.now(),
      expires: null,
    });

    if (!this.defaultKeyId) {
      this.defaultKeyId = keyId;
    }

    log(`${ENCRYPTION_ICON} Generated key: ${keyId}`, LogLevel.INFO);

    return { keyId, key: key.toString("hex") };
  }

  /**
   * Derive key from password/passphrase
   * @param {string} password - Password or passphrase
   * @param {string} salt - Optional salt (use consistent salt for group)
   * @returns {object} { keyId, key }
   */
  deriveKeyFromPassword(password, salt = "meshlang-default-salt") {
    const saltBuffer = Buffer.from(salt, "utf8");
    const key = pbkdf2Sync(
      password,
      saltBuffer,
      PBKDF2_ITERATIONS,
      KEY_LENGTH,
      "sha256",
    );
    const keyId = this.generateKeyId(key);

    this.keys.set(keyId, {
      key,
      name: `derived-${Date.now()}`,
      created: Date.now(),
      expires: null,
      derived: true,
    });

    if (!this.defaultKeyId) {
      this.defaultKeyId = keyId;
    }

    log(
      `${ENCRYPTION_ICON} Derived key from password: ${keyId}`,
      LogLevel.INFO,
    );

    return { keyId, key: key.toString("hex") };
  }

  /**
   * Import an existing key
   * @param {string|Buffer} keyHex - Key in hex format or Buffer
   * @param {string} name - Optional key name
   * @returns {string} keyId
   */
  importKey(keyHex, name = null) {
    const key = Buffer.isBuffer(keyHex) ? keyHex : Buffer.from(keyHex, "hex");

    if (key.length !== KEY_LENGTH) {
      throw new Error(
        `Invalid key length: ${key.length} (expected ${KEY_LENGTH})`,
      );
    }

    const keyId = this.generateKeyId(key);

    this.keys.set(keyId, {
      key,
      name: name || `imported-${Date.now()}`,
      created: Date.now(),
      expires: null,
      imported: true,
    });

    if (!this.defaultKeyId) {
      this.defaultKeyId = keyId;
    }

    log(`${ENCRYPTION_ICON} Imported key: ${keyId}`, LogLevel.INFO);

    return keyId;
  }

  /**
   * Set the default encryption key
   */
  setDefaultKey(keyId) {
    if (!this.keys.has(keyId)) {
      throw new Error(`Key not found: ${keyId}`);
    }

    this.defaultKeyId = keyId;
    log(`${ENCRYPTION_ICON} Default key set to: ${keyId}`, LogLevel.INFO);
  }

  /**
   * Generate short key ID from key
   */
  generateKeyId(key) {
    return createHash("sha256").update(key).digest("hex").slice(0, 8);
  }

  /**
   * Get a key by ID
   */
  getKey(keyId) {
    const entry = this.keys.get(keyId);
    return entry ? entry.key : null;
  }

  /**
   * Remove a key
   */
  removeKey(keyId) {
    if (this.defaultKeyId === keyId) {
      this.defaultKeyId = null;
    }
    return this.keys.delete(keyId);
  }

  /**
   * List all keys (without revealing key material)
   */
  listKeys() {
    return Array.from(this.keys.entries()).map(([keyId, entry]) => ({
      keyId,
      name: entry.name,
      created: entry.created,
      expires: entry.expires,
      isDefault: keyId === this.defaultKeyId,
    }));
  }

  // ===========================================================================
  // ENCRYPTION
  // ===========================================================================

  /**
   * Encrypt a message
   * @param {Buffer|string} plaintext - Message to encrypt
   * @param {string} keyId - Optional key ID (uses default if not specified)
   * @returns {Buffer} Encrypted message with headers
   */
  encrypt(plaintext, keyId = null) {
    const useKeyId = keyId || this.defaultKeyId;

    if (!useKeyId) {
      throw new Error(
        "No encryption key available. Generate or import a key first.",
      );
    }

    const key = this.getKey(useKeyId);
    if (!key) {
      throw new Error(`Key not found: ${useKeyId}`);
    }

    // Convert plaintext to buffer if needed
    const plaintextBuffer = Buffer.isBuffer(plaintext)
      ? plaintext
      : Buffer.from(plaintext, "utf8");

    // Generate random nonce
    const nonce = randomBytes(NONCE_LENGTH);

    // Create cipher
    const cipher = createCipheriv(ALGORITHM, key, nonce);

    // Encrypt
    const encrypted = Buffer.concat([
      cipher.update(plaintextBuffer),
      cipher.final(),
    ]);

    // Get auth tag
    const authTag = cipher.getAuthTag();

    // Build final message: [VERSION:1][NONCE:12][CIPHERTEXT:N][AUTH_TAG:16]
    const message = Buffer.allocUnsafe(
      HEADER_SIZE + encrypted.length + FOOTER_SIZE,
    );

    let offset = 0;
    message.writeUInt8(PROTOCOL_VERSION, offset++);
    nonce.copy(message, offset);
    offset += NONCE_LENGTH;
    encrypted.copy(message, offset);
    offset += encrypted.length;
    authTag.copy(message, offset);

    this.stats.encrypted++;

    log(
      `${ENCRYPTION_ICON} Encrypted ${plaintextBuffer.length} -> ${message.length} bytes`,
      LogLevel.DEBUG,
    );

    return message;
  }

  /**
   * Decrypt a message
   * @param {Buffer} ciphertext - Encrypted message with headers
   * @param {string} keyId - Optional key ID (tries all keys if not specified)
   * @returns {Buffer} Decrypted message
   */
  decrypt(ciphertext, keyId = null) {
    if (!Buffer.isBuffer(ciphertext)) {
      throw new Error("Ciphertext must be a Buffer");
    }

    if (ciphertext.length < TOTAL_OVERHEAD) {
      throw new Error(
        `Message too short: ${ciphertext.length} bytes (min: ${TOTAL_OVERHEAD})`,
      );
    }

    // Parse header
    let offset = 0;
    const version = ciphertext.readUInt8(offset++);

    if (version !== PROTOCOL_VERSION) {
      throw new Error(`Unsupported protocol version: ${version}`);
    }

    // Extract components
    const nonce = ciphertext.slice(offset, offset + NONCE_LENGTH);
    offset += NONCE_LENGTH;

    const encrypted = ciphertext.slice(offset, ciphertext.length - FOOTER_SIZE);
    const authTag = ciphertext.slice(ciphertext.length - FOOTER_SIZE);

    // Check for replay attack
    const nonceHex = nonce.toString("hex");
    if (this.usedNonces.has(nonceHex)) {
      this.stats.replayAttempts++;
      log(
        `${ENCRYPTION_ICON} Replay attack detected! Nonce: ${nonceHex}`,
        LogLevel.ERROR,
      );
      throw new Error("Replay attack detected: nonce already used");
    }

    // Try specified key or all keys
    const keysToTry = keyId
      ? [[keyId, this.keys.get(keyId)]]
      : Array.from(this.keys.entries());

    for (const [tryKeyId, entry] of keysToTry) {
      if (!entry) continue;

      try {
        const decipher = createDecipheriv(ALGORITHM, entry.key, nonce);
        decipher.setAuthTag(authTag);

        const decrypted = Buffer.concat([
          decipher.update(encrypted),
          decipher.final(),
        ]);

        // Mark nonce as used (after successful decrypt)
        this.trackNonce(nonceHex);

        this.stats.decrypted++;

        log(
          `${ENCRYPTION_ICON} Decrypted ${ciphertext.length} -> ${decrypted.length} bytes (key: ${tryKeyId})`,
          LogLevel.DEBUG,
        );

        return decrypted;
      } catch (err) {
        // Try next key
        continue;
      }
    }

    this.stats.failed++;
    throw new Error("Decryption failed: invalid key or corrupted message");
  }

  /**
   * Track used nonces to prevent replay
   */
  trackNonce(nonceHex) {
    this.usedNonces.add(nonceHex);

    // Prune old nonces if too many
    if (this.usedNonces.size > this.maxNonceHistory) {
      const toDelete = this.usedNonces.size - this.maxNonceHistory;
      let deleted = 0;
      for (const nonce of this.usedNonces) {
        if (deleted >= toDelete) break;
        this.usedNonces.delete(nonce);
        deleted++;
      }
    }
  }

  // ===========================================================================
  // SECURE GROUP KEYS
  // ===========================================================================

  /**
   * Create a shared group key from a passphrase
   * All nodes in the group use the same passphrase
   * @param {string} groupName - Name of the group
   * @param {string} passphrase - Shared passphrase
   * @returns {string} keyId
   */
  createGroupKey(groupName, passphrase) {
    // Use group name as salt for consistency
    const salt = `meshlang-group-${groupName}`;
    const { keyId } = this.deriveKeyFromPassword(passphrase, salt);

    // Update metadata
    const entry = this.keys.get(keyId);
    entry.name = `group:${groupName}`;
    entry.groupName = groupName;

    log(
      `${ENCRYPTION_ICON} Created group key for "${groupName}": ${keyId}`,
      LogLevel.INFO,
    );

    return keyId;
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Check if a message is encrypted (has valid header)
   */
  isEncrypted(message) {
    if (!Buffer.isBuffer(message) || message.length < TOTAL_OVERHEAD) {
      return false;
    }

    const version = message.readUInt8(0);
    return version === PROTOCOL_VERSION;
  }

  /**
   * Get encryption overhead
   */
  getOverhead() {
    return TOTAL_OVERHEAD;
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      ...this.stats,
      keysLoaded: this.keys.size,
      noncesTracked: this.usedNonces.size,
      defaultKey: this.defaultKeyId,
    };
  }

  /**
   * Export group key for sharing (encrypted with a transfer password)
   */
  exportKey(keyId, transferPassword) {
    const key = this.getKey(keyId);
    if (!key) {
      throw new Error(`Key not found: ${keyId}`);
    }

    // Encrypt the key with the transfer password
    const salt = randomBytes(SALT_LENGTH);
    const transferKey = pbkdf2Sync(
      transferPassword,
      salt,
      PBKDF2_ITERATIONS,
      KEY_LENGTH,
      "sha256",
    );

    const nonce = randomBytes(NONCE_LENGTH);
    const cipher = createCipheriv(ALGORITHM, transferKey, nonce);

    const encrypted = Buffer.concat([cipher.update(key), cipher.final()]);

    const authTag = cipher.getAuthTag();

    // Format: salt + nonce + encrypted + authTag (all hex)
    return Buffer.concat([salt, nonce, encrypted, authTag]).toString("hex");
  }

  /**
   * Import a shared key that was exported
   */
  importSharedKey(exportedHex, transferPassword, name = null) {
    const data = Buffer.from(exportedHex, "hex");

    if (
      data.length !==
      SALT_LENGTH + NONCE_LENGTH + KEY_LENGTH + AUTH_TAG_LENGTH
    ) {
      throw new Error("Invalid exported key format");
    }

    let offset = 0;
    const salt = data.slice(offset, offset + SALT_LENGTH);
    offset += SALT_LENGTH;
    const nonce = data.slice(offset, offset + NONCE_LENGTH);
    offset += NONCE_LENGTH;
    const encrypted = data.slice(offset, offset + KEY_LENGTH);
    offset += KEY_LENGTH;
    const authTag = data.slice(offset);

    // Derive transfer key
    const transferKey = pbkdf2Sync(
      transferPassword,
      salt,
      PBKDF2_ITERATIONS,
      KEY_LENGTH,
      "sha256",
    );

    // Decrypt the key
    const decipher = createDecipheriv(ALGORITHM, transferKey, nonce);
    decipher.setAuthTag(authTag);

    const key = Buffer.concat([decipher.update(encrypted), decipher.final()]);

    return this.importKey(key, name);
  }

  /**
   * Clear all keys and reset
   */
  reset() {
    this.keys.clear();
    this.usedNonces.clear();
    this.defaultKeyId = null;
    this.stats = {
      encrypted: 0,
      decrypted: 0,
      failed: 0,
      replayAttempts: 0,
    };
  }
}

export default MeshEncryption;
