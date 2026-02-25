/**
 * MESHLANG STORE-AND-FORWARD
 * ============================
 *
 * Critical for mesh networks where nodes go offline frequently.
 * Messages are stored on intermediate nodes and delivered when
 * the recipient comes back online.
 *
 * Features:
 * - Message caching with TTL
 * - Recipient presence detection
 * - Automatic delivery when online
 * - Deduplication
 * - Storage limits per recipient
 * - Priority-based storage (emergencies kept longer)
 *
 * Flow:
 * 1. Alice sends message to Bob
 * 2. Bob is offline
 * 3. Charlie (intermediate node) stores message
 * 4. Bob comes online, announces presence
 * 5. Charlie delivers stored messages to Bob
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const STORE_ICON = "📦";

// Storage limits
const MAX_MESSAGES_PER_RECIPIENT = 50;
const MAX_TOTAL_MESSAGES = 500;
const DEFAULT_TTL = 86400000; // 24 hours
const EMERGENCY_TTL = 604800000; // 7 days
const PRESENCE_TIMEOUT = 300000; // 5 minutes
const ANNOUNCE_INTERVAL = 60000; // 1 minute

// Message priority for storage
const StoragePriority = {
  EMERGENCY: 3, // Keep longest
  HIGH: 2,
  NORMAL: 1,
  LOW: 0, // Evict first
};

/**
 * Store-and-Forward Manager
 */
export class StoreForward extends EventEmitter {
  constructor(options = {}) {
    super();

    this.nodeId = options.nodeId || "unknown";

    // Message storage: recipientId -> [{ message, sender, timestamp, priority, ttl, id }]
    this.storage = new Map();

    // Known online nodes: nodeId -> { lastSeen, capabilities }
    this.onlineNodes = new Map();

    // Message deduplication: messageId -> timestamp
    this.seenMessages = new Map();

    // Stats
    this.stats = {
      stored: 0,
      delivered: 0,
      expired: 0,
      evicted: 0,
    };

    // Cleanup timer
    this.cleanupTimer = setInterval(() => this.cleanup(), 60000);

    // Presence announcement timer
    this.announceTimer = setInterval(
      () => this.announcePresence(),
      ANNOUNCE_INTERVAL,
    );

    log(`${STORE_ICON} Store-and-Forward initialized`, LogLevel.INFO);
  }

  // ===========================================================================
  // STORING MESSAGES
  // ===========================================================================

  /**
   * Store a message for later delivery
   * @param {string} recipientId - Target recipient
   * @param {Buffer} message - Message data
   * @param {object} options - Storage options
   * @returns {boolean} True if stored
   */
  store(recipientId, message, options = {}) {
    const {
      senderId = this.nodeId,
      priority = StoragePriority.NORMAL,
      ttl = DEFAULT_TTL,
      messageId = this.generateMessageId(),
    } = options;

    // Check if recipient is online
    if (this.isOnline(recipientId)) {
      log(
        `${STORE_ICON} Recipient ${recipientId} is online, not storing`,
        LogLevel.DEBUG,
      );
      return false; // Don't store, deliver directly
    }

    // Check deduplication
    if (this.seenMessages.has(messageId)) {
      log(
        `${STORE_ICON} Duplicate message ${messageId}, skipping`,
        LogLevel.DEBUG,
      );
      return false;
    }

    // Get or create recipient queue
    if (!this.storage.has(recipientId)) {
      this.storage.set(recipientId, []);
    }

    const queue = this.storage.get(recipientId);

    // Enforce per-recipient limit
    if (queue.length >= MAX_MESSAGES_PER_RECIPIENT) {
      // Evict lowest priority, oldest message
      this.evictOne(recipientId);
    }

    // Enforce total limit
    if (this.getTotalCount() >= MAX_TOTAL_MESSAGES) {
      this.evictGlobally();
    }

    // Store message
    const entry = {
      id: messageId,
      message: Buffer.isBuffer(message) ? message : Buffer.from(message),
      senderId,
      recipientId,
      priority,
      timestamp: Date.now(),
      expiresAt:
        Date.now() +
        (priority === StoragePriority.EMERGENCY ? EMERGENCY_TTL : ttl),
    };

    queue.push(entry);
    this.seenMessages.set(messageId, Date.now());
    this.stats.stored++;

    log(
      `${STORE_ICON} Stored message for ${recipientId} (${queue.length} pending)`,
      LogLevel.INFO,
    );

    this.emit("stored", entry);

    return true;
  }

  /**
   * Store for multiple recipients (broadcast)
   */
  storeForMany(recipientIds, message, options = {}) {
    let stored = 0;

    for (const recipientId of recipientIds) {
      if (this.store(recipientId, message, options)) {
        stored++;
      }
    }

    return stored;
  }

  // ===========================================================================
  // DELIVERING MESSAGES
  // ===========================================================================

  /**
   * Get all pending messages for a recipient
   * @param {string} recipientId - Recipient to get messages for
   * @returns {Array} Pending messages
   */
  getForRecipient(recipientId) {
    const queue = this.storage.get(recipientId);

    if (!queue || queue.length === 0) {
      return [];
    }

    // Sort by priority (high first), then timestamp (old first)
    return [...queue].sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority;
      }
      return a.timestamp - b.timestamp;
    });
  }

  /**
   * Mark message as delivered and remove from storage
   */
  markDelivered(messageId) {
    for (const [recipientId, queue] of this.storage.entries()) {
      const index = queue.findIndex((m) => m.id === messageId);

      if (index !== -1) {
        queue.splice(index, 1);
        this.stats.delivered++;

        log(
          `${STORE_ICON} Message ${messageId} delivered to ${recipientId}`,
          LogLevel.DEBUG,
        );

        // Clean up empty queues
        if (queue.length === 0) {
          this.storage.delete(recipientId);
        }

        this.emit("delivered", { messageId, recipientId });
        return true;
      }
    }

    return false;
  }

  /**
   * Deliver all pending messages to a recipient
   */
  deliverTo(recipientId) {
    const messages = this.getForRecipient(recipientId);

    if (messages.length === 0) {
      return [];
    }

    log(
      `${STORE_ICON} Delivering ${messages.length} stored messages to ${recipientId}`,
      LogLevel.INFO,
    );

    // Emit for transmission
    for (const msg of messages) {
      this.emit("deliver", {
        recipientId,
        message: msg.message,
        messageId: msg.id,
        senderId: msg.senderId,
        storedAt: msg.timestamp,
      });
    }

    return messages;
  }

  // ===========================================================================
  // PRESENCE DETECTION
  // ===========================================================================

  /**
   * Announce our presence to the network
   */
  announcePresence() {
    const announcement = this.createPresenceAnnouncement();

    this.emit("announce", {
      data: announcement,
      broadcast: true,
    });
  }

  /**
   * Create presence announcement message
   */
  createPresenceAnnouncement() {
    // Format: [TYPE:1][NODE_ID_LEN:1][NODE_ID:N][CAPABILITIES:1][PENDING_COUNT:2]
    const nodeIdBuf = Buffer.from(this.nodeId, "utf8");
    const buffer = Buffer.allocUnsafe(5 + nodeIdBuf.length);

    let offset = 0;
    buffer.writeUInt8(0x01, offset++); // Presence message type
    buffer.writeUInt8(nodeIdBuf.length, offset++);
    nodeIdBuf.copy(buffer, offset);
    offset += nodeIdBuf.length;
    buffer.writeUInt8(0xff, offset++); // Capabilities (all)
    buffer.writeUInt16BE(this.getPendingCount(this.nodeId), offset);

    return buffer;
  }

  /**
   * Process presence announcement from another node
   */
  processPresence(data) {
    if (data.length < 4) return null;

    let offset = 0;
    const type = data.readUInt8(offset++);

    if (type !== 0x01) return null;

    const nodeIdLen = data.readUInt8(offset++);
    const nodeId = data.toString("utf8", offset, offset + nodeIdLen);
    offset += nodeIdLen;

    const capabilities = data.readUInt8(offset++);
    const pendingForThem = data.readUInt16BE(offset);

    // Update online status
    this.onlineNodes.set(nodeId, {
      lastSeen: Date.now(),
      capabilities,
    });

    log(`${STORE_ICON} Node ${nodeId} is online`, LogLevel.DEBUG);

    // Check if we have messages for them
    const pending = this.getForRecipient(nodeId);

    if (pending.length > 0) {
      log(
        `${STORE_ICON} Have ${pending.length} stored messages for ${nodeId}`,
        LogLevel.INFO,
      );

      // Trigger delivery
      this.deliverTo(nodeId);
    }

    this.emit("presenceDetected", { nodeId, capabilities, pendingForThem });

    return { nodeId, capabilities };
  }

  /**
   * Check if a node is online
   */
  isOnline(nodeId) {
    const node = this.onlineNodes.get(nodeId);

    if (!node) return false;

    // Check if still within timeout
    return Date.now() - node.lastSeen < PRESENCE_TIMEOUT;
  }

  /**
   * Get all online nodes
   */
  getOnlineNodes() {
    const online = [];

    for (const [nodeId, info] of this.onlineNodes.entries()) {
      if (this.isOnline(nodeId)) {
        online.push({ nodeId, ...info });
      }
    }

    return online;
  }

  // ===========================================================================
  // STORAGE MANAGEMENT
  // ===========================================================================

  /**
   * Evict one message from recipient's queue (lowest priority, oldest)
   */
  evictOne(recipientId) {
    const queue = this.storage.get(recipientId);

    if (!queue || queue.length === 0) return;

    // Find lowest priority message
    queue.sort((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority - b.priority; // Low priority first
      }
      return a.timestamp - b.timestamp; // Oldest first
    });

    const evicted = queue.shift();
    this.stats.evicted++;

    log(
      `${STORE_ICON} Evicted message ${evicted.id} for ${recipientId}`,
      LogLevel.DEBUG,
    );

    this.emit("evicted", evicted);
  }

  /**
   * Evict globally to make room
   */
  evictGlobally() {
    // Find the lowest priority, oldest message across all recipients
    let oldest = null;
    let oldestRecipient = null;

    for (const [recipientId, queue] of this.storage.entries()) {
      for (const msg of queue) {
        if (
          !oldest ||
          msg.priority < oldest.priority ||
          (msg.priority === oldest.priority && msg.timestamp < oldest.timestamp)
        ) {
          oldest = msg;
          oldestRecipient = recipientId;
        }
      }
    }

    if (oldest && oldestRecipient) {
      const queue = this.storage.get(oldestRecipient);
      const index = queue.findIndex((m) => m.id === oldest.id);
      if (index !== -1) {
        queue.splice(index, 1);
        this.stats.evicted++;

        if (queue.length === 0) {
          this.storage.delete(oldestRecipient);
        }
      }
    }
  }

  /**
   * Cleanup expired messages and stale presence
   */
  cleanup() {
    const now = Date.now();
    let expired = 0;

    // Clean expired messages
    for (const [recipientId, queue] of this.storage.entries()) {
      const before = queue.length;

      // Remove expired
      const valid = queue.filter((msg) => msg.expiresAt > now);

      if (valid.length !== before) {
        expired += before - valid.length;
        this.storage.set(recipientId, valid);

        if (valid.length === 0) {
          this.storage.delete(recipientId);
        }
      }
    }

    if (expired > 0) {
      this.stats.expired += expired;
      log(
        `${STORE_ICON} Cleaned up ${expired} expired messages`,
        LogLevel.DEBUG,
      );
    }

    // Clean stale presence
    for (const [nodeId, info] of this.onlineNodes.entries()) {
      if (now - info.lastSeen > PRESENCE_TIMEOUT * 2) {
        this.onlineNodes.delete(nodeId);
      }
    }

    // Clean old deduplication entries
    for (const [messageId, timestamp] of this.seenMessages.entries()) {
      if (now - timestamp > DEFAULT_TTL) {
        this.seenMessages.delete(messageId);
      }
    }
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  generateMessageId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  getTotalCount() {
    let total = 0;
    for (const queue of this.storage.values()) {
      total += queue.length;
    }
    return total;
  }

  getPendingCount(recipientId) {
    const queue = this.storage.get(recipientId);
    return queue ? queue.length : 0;
  }

  getStats() {
    return {
      ...this.stats,
      totalStored: this.getTotalCount(),
      recipientsWithPending: this.storage.size,
      onlineNodes: this.onlineNodes.size,
      deduplicationEntries: this.seenMessages.size,
    };
  }

  /**
   * Destroy and cleanup
   */
  destroy() {
    clearInterval(this.cleanupTimer);
    clearInterval(this.announceTimer);
    this.storage.clear();
    this.onlineNodes.clear();
    this.seenMessages.clear();
    this.removeAllListeners();
  }
}

export { StoragePriority };
export default StoreForward;
