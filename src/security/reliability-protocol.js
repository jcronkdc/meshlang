/**
 * MESHLANG RELIABILITY PROTOCOL
 * ==============================
 *
 * Ultra-lightweight reliability layer for mesh networks.
 * Ensures message delivery without heavy overhead.
 *
 * Problems Solved:
 * - Messages lost on mesh (common with LoRa)
 * - Users don't know if message was received
 * - No way to detect missing messages in sequence
 * - Can't request retransmission
 *
 * Solution: Quantum-Lightweight Protocol
 * - 2-byte sequence numbers (65,535 messages)
 * - 1-byte ACK/NACK responses
 * - Gap detection (alerts user to missing messages)
 * - Auto-retry with exponential backoff
 * - Delivery tracking (pending/delivered/failed)
 * - Out-of-order delivery with resequencing
 *
 * Overhead: Just 2-3 bytes per message!
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const RELIABILITY_ICON = "🔒";

// Message states
export const MessageState = {
  PENDING: "pending", // Waiting to send
  SENT: "sent", // Transmitted, awaiting ACK
  DELIVERED: "delivered", // ACK received
  FAILED: "failed", // Max retries exceeded
  GAP: "gap", // Message missing in sequence
};

// ACK types
export const AckType = {
  ACK: 0x01, // Message received successfully
  NACK: 0x02, // Message received with errors
  RESEND: 0x03, // Request resend of specific message
  GAP: 0x04, // Gap detected, request missing messages
};

// Constants for memory management
const MAX_PENDING_MESSAGES = 1000; // Max pending before oldest are dropped
const MAX_DELIVERED_HISTORY = 5000; // Max delivered sequence numbers to track
const MAX_RECEIVED_BUFFER = 1000; // Max received messages in reorder buffer
const MAX_GAPS = 500; // Max gaps to track
const MESSAGE_TTL = 300000; // 5 minutes TTL for pending messages
const CLEANUP_INTERVAL = 30000; // Cleanup every 30 seconds
const MAX_SEQUENCE = 65535; // 16-bit max

/**
 * Message Reliability Protocol
 */
export class ReliabilityProtocol extends EventEmitter {
  constructor(options = {}) {
    super();

    this.nodeId = options.nodeId || "unknown";
    this.maxRetries = options.maxRetries || 3;
    this.ackTimeout = options.ackTimeout || 10000; // 10 seconds
    this.retryDelay = options.retryDelay || 2000; // 2 seconds
    this.enableAutoRetry = options.enableAutoRetry !== false;

    // Sequence tracking with rollover support
    this.sendSequence = 0; // Next sequence number to send
    this.receiveSequence = 0; // Next expected sequence number
    this.sequenceEpoch = 0; // Epoch counter for rollover detection

    // Message tracking with size limits
    this.pendingMessages = new Map(); // seqNum -> { message, retries, timestamp, timeout, epoch }
    this.deliveredMessages = new Map(); // seqNum -> timestamp (with TTL)
    this.receivedMessages = new Map(); // seqNum -> { payload, timestamp }
    this.gaps = new Map(); // seqNum -> { timestamp, requestCount }

    // Statistics
    this.stats = {
      sent: 0,
      received: 0,
      delivered: 0,
      failed: 0,
      retried: 0,
      gapsDetected: 0,
      acksReceived: 0,
      acksSent: 0,
      rollovers: 0,
      memoryPruned: 0,
    };

    // Start cleanup timer
    this.cleanupTimer = setInterval(() => this.cleanup(), CLEANUP_INTERVAL);

    log(
      `${RELIABILITY_ICON} Reliability Protocol initialized (node: ${this.nodeId})`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // MEMORY MANAGEMENT
  // ===========================================================================

  /**
   * Cleanup old entries to prevent memory leaks
   */
  cleanup() {
    const now = Date.now();
    let pruned = 0;

    // Prune expired pending messages
    for (const [seqNum, entry] of this.pendingMessages.entries()) {
      if (now - entry.timestamp > MESSAGE_TTL) {
        if (entry.timeout) clearTimeout(entry.timeout);
        this.pendingMessages.delete(seqNum);
        pruned++;

        // Emit failure for TTL expiration
        this.emit("failed", {
          seqNum,
          reason: "TTL_EXPIRED",
          message: "Message expired before delivery confirmation",
        });
      }
    }

    // Prune old delivered history
    if (this.deliveredMessages.size > MAX_DELIVERED_HISTORY) {
      const sortedEntries = Array.from(this.deliveredMessages.entries()).sort(
        ([, a], [, b]) => a - b,
      );

      const toDelete = this.deliveredMessages.size - MAX_DELIVERED_HISTORY;
      for (let i = 0; i < toDelete; i++) {
        this.deliveredMessages.delete(sortedEntries[i][0]);
        pruned++;
      }
    }

    // Prune old received messages
    for (const [seqNum, entry] of this.receivedMessages.entries()) {
      if (now - entry.timestamp > MESSAGE_TTL) {
        this.receivedMessages.delete(seqNum);
        pruned++;
      }
    }

    // Prune old gaps
    for (const [seqNum, entry] of this.gaps.entries()) {
      if (now - entry.timestamp > MESSAGE_TTL || entry.requestCount > 5) {
        this.gaps.delete(seqNum);
        pruned++;
      }
    }

    if (pruned > 0) {
      this.stats.memoryPruned += pruned;
      log(
        `${RELIABILITY_ICON} Pruned ${pruned} expired entries`,
        LogLevel.DEBUG,
      );
    }
  }

  /**
   * Enforce size limits on collections
   */
  enforceLimit(map, maxSize, name) {
    if (map.size <= maxSize) return 0;

    const toDelete = map.size - maxSize;
    const keys = Array.from(map.keys()).slice(0, toDelete);

    for (const key of keys) {
      const entry = map.get(key);
      if (entry?.timeout) clearTimeout(entry.timeout);
      map.delete(key);
    }

    log(
      `${RELIABILITY_ICON} Enforced ${name} limit: removed ${toDelete} entries`,
      LogLevel.DEBUG,
    );
    return toDelete;
  }

  /**
   * Handle sequence number rollover
   */
  nextSequence() {
    const seq = this.sendSequence;
    this.sendSequence = (this.sendSequence + 1) % (MAX_SEQUENCE + 1);

    if (this.sendSequence === 0) {
      this.sequenceEpoch++;
      this.stats.rollovers++;
      log(
        `${RELIABILITY_ICON} Sequence rollover! Epoch: ${this.sequenceEpoch}`,
        LogLevel.INFO,
      );
    }

    return seq;
  }

  /**
   * Check if sequence number is in valid range (handles rollover)
   */
  isValidSequence(seqNum, expectedSeq) {
    // Handle rollover: if expected is near max and received is near 0, it's valid
    const halfMax = MAX_SEQUENCE / 2;

    if (expectedSeq > halfMax && seqNum < halfMax) {
      // Likely rollover
      return seqNum < halfMax / 2;
    }

    if (seqNum > halfMax && expectedSeq < halfMax) {
      // Old message from before rollover
      return false;
    }

    return true;
  }

  // ===========================================================================
  // SENDING (Outbound Reliability)
  // ===========================================================================

  /**
   * Add sequence number and reliability headers to message
   * @param {Buffer} payload - Message payload
   * @returns {Buffer} Message with reliability headers
   */
  wrapMessage(payload) {
    // Enforce pending limit before adding new message
    this.enforceLimit(
      this.pendingMessages,
      MAX_PENDING_MESSAGES,
      "pendingMessages",
    );

    const seqNum = this.nextSequence();

    // Format: [SEQ_NUM:2][PAYLOAD:N]
    const message = Buffer.allocUnsafe(2 + payload.length);
    message.writeUInt16BE(seqNum, 0);
    payload.copy(message, 2);

    // Track for ACK
    if (this.enableAutoRetry) {
      this.pendingMessages.set(seqNum, {
        message,
        payload,
        retries: 0,
        timestamp: Date.now(),
        timeout: null,
        epoch: this.sequenceEpoch,
      });

      // Set ACK timeout
      const timeout = setTimeout(() => {
        this.handleAckTimeout(seqNum);
      }, this.ackTimeout);

      this.pendingMessages.get(seqNum).timeout = timeout;
    }

    this.stats.sent++;

    log(
      `${RELIABILITY_ICON} Wrapped message with sequence ${seqNum} (${message.length} bytes)`,
      LogLevel.DEBUG,
    );

    return message;
  }

  /**
   * Handle ACK timeout - retry or fail
   */
  handleAckTimeout(seqNum) {
    const entry = this.pendingMessages.get(seqNum);

    if (!entry) return; // Already ACK'd

    if (entry.retries < this.maxRetries) {
      // Retry
      entry.retries++;
      this.stats.retried++;

      log(
        `${RELIABILITY_ICON} Retrying message ${seqNum} (attempt ${entry.retries}/${this.maxRetries})`,
        LogLevel.INFO,
      );

      // Emit retry event
      this.emit("retry", {
        seqNum,
        retries: entry.retries,
        maxRetries: this.maxRetries,
      });

      // Set new timeout with exponential backoff
      const delay = this.retryDelay * Math.pow(2, entry.retries - 1);
      entry.timeout = setTimeout(() => {
        this.handleAckTimeout(seqNum);
      }, delay);
    } else {
      // Max retries exceeded - mark as failed
      this.stats.failed++;
      this.pendingMessages.delete(seqNum);

      log(
        `${RELIABILITY_ICON} Message ${seqNum} failed after ${this.maxRetries} retries`,
        LogLevel.ERROR,
      );

      // Alert user
      this.emit("failed", {
        seqNum,
        retries: entry.retries,
        message: "Message delivery failed after maximum retries",
      });

      // Emit user alert
      this.emit("userAlert", {
        type: "delivery_failed",
        message: `⚠️ Message #${seqNum} could not be delivered. Would you like to retry?`,
        seqNum,
      });
    }
  }

  /**
   * Process ACK for sent message
   */
  processAck(seqNum, ackType = AckType.ACK) {
    const entry = this.pendingMessages.get(seqNum);

    if (!entry) {
      log(
        `${RELIABILITY_ICON} ACK for unknown message: ${seqNum}`,
        LogLevel.WARN,
      );
      return;
    }

    // Clear timeout
    if (entry.timeout) {
      clearTimeout(entry.timeout);
    }

    // Remove from pending
    this.pendingMessages.delete(seqNum);
    this.deliveredMessages.set(seqNum, Date.now());

    // Enforce delivered history limit
    this.enforceLimit(
      this.deliveredMessages,
      MAX_DELIVERED_HISTORY,
      "deliveredMessages",
    );

    this.stats.delivered++;
    this.stats.acksReceived++;

    log(
      `${RELIABILITY_ICON} Message ${seqNum} delivered successfully`,
      LogLevel.DEBUG,
    );

    // Emit delivery confirmation
    this.emit("delivered", {
      seqNum,
      retries: entry.retries,
    });
  }

  // ===========================================================================
  // RECEIVING (Inbound Reliability)
  // ===========================================================================

  /**
   * Unwrap message and check sequence
   * @param {Buffer} message - Message with reliability headers
   * @returns {object} { payload, seqNum, gap }
   */
  unwrapMessage(message) {
    if (message.length < 2) {
      throw new Error("Message too short for reliability headers");
    }

    const seqNum = message.readUInt16BE(0);
    const payload = message.slice(2);

    this.stats.received++;

    log(
      `${RELIABILITY_ICON} Received message sequence ${seqNum}`,
      LogLevel.DEBUG,
    );

    // Check for gaps
    const gap = this.detectGap(seqNum);

    // Store message
    this.receivedMessages.set(seqNum, payload);

    // Send ACK
    this.sendAck(seqNum, AckType.ACK);

    return {
      payload,
      seqNum,
      gap,
      inOrder: seqNum === this.receiveSequence,
    };
  }

  /**
   * Detect gaps in message sequence
   */
  detectGap(receivedSeq) {
    // Check if we skipped any sequence numbers
    if (receivedSeq > this.receiveSequence) {
      const gapSize = receivedSeq - this.receiveSequence;

      log(
        `${RELIABILITY_ICON} Gap detected: missing ${gapSize} message(s) (${this.receiveSequence}-${receivedSeq - 1})`,
        LogLevel.WARN,
      );

      // Mark gaps
      for (let seq = this.receiveSequence; seq < receivedSeq; seq++) {
        this.gaps.add(seq);
        this.stats.gapsDetected++;
      }

      // Alert user
      this.emit("userAlert", {
        type: "messages_missing",
        message: `⚠️ ${gapSize} message(s) appear to be missing. Sequence ${this.receiveSequence}-${receivedSeq - 1}. Requesting retransmission...`,
        gapStart: this.receiveSequence,
        gapEnd: receivedSeq - 1,
      });

      // Request missing messages
      this.requestResend(this.receiveSequence, receivedSeq - 1);

      // Update expected sequence
      this.receiveSequence = receivedSeq + 1;

      return {
        detected: true,
        start: this.receiveSequence,
        end: receivedSeq - 1,
        size: gapSize,
      };
    } else if (receivedSeq === this.receiveSequence) {
      // In order - increment expected
      this.receiveSequence++;
      return { detected: false };
    } else {
      // Old message or duplicate
      log(
        `${RELIABILITY_ICON} Received old/duplicate message: ${receivedSeq}`,
        LogLevel.DEBUG,
      );
      return { detected: false, duplicate: true };
    }
  }

  /**
   * Send ACK back to sender
   */
  sendAck(seqNum, ackType = AckType.ACK) {
    // Ultra-lightweight ACK format: [ACK_TYPE:1][SEQ_NUM:2]
    const ack = Buffer.allocUnsafe(3);
    ack.writeUInt8(ackType, 0);
    ack.writeUInt16BE(seqNum, 1);

    this.stats.acksSent++;

    log(
      `${RELIABILITY_ICON} Sending ACK for message ${seqNum}`,
      LogLevel.DEBUG,
    );

    // Emit for transmission
    this.emit("sendAck", {
      ack,
      seqNum,
      ackType,
    });
  }

  /**
   * Request resend of missing messages
   */
  requestResend(startSeq, endSeq) {
    // Format: [RESEND:1][START_SEQ:2][END_SEQ:2]
    const request = Buffer.allocUnsafe(5);
    request.writeUInt8(AckType.RESEND, 0);
    request.writeUInt16BE(startSeq, 1);
    request.writeUInt16BE(endSeq, 3);

    log(
      `${RELIABILITY_ICON} Requesting resend: ${startSeq}-${endSeq}`,
      LogLevel.INFO,
    );

    // Emit for transmission
    this.emit("requestResend", {
      request,
      startSeq,
      endSeq,
      count: endSeq - startSeq + 1,
    });
  }

  /**
   * Process ACK from receiver
   */
  processIncomingAck(ackBuffer) {
    if (ackBuffer.length < 3) {
      log(`${RELIABILITY_ICON} Invalid ACK: too short`, LogLevel.WARN);
      return;
    }

    const ackType = ackBuffer.readUInt8(0);
    const seqNum = ackBuffer.readUInt16BE(1);

    switch (ackType) {
      case AckType.ACK:
        this.processAck(seqNum);
        break;

      case AckType.NACK:
        log(
          `${RELIABILITY_ICON} NACK received for ${seqNum}, retrying`,
          LogLevel.WARN,
        );
        this.retryMessage(seqNum);
        break;

      case AckType.RESEND:
        // Resend request received
        if (ackBuffer.length >= 5) {
          const startSeq = ackBuffer.readUInt16BE(1);
          const endSeq = ackBuffer.readUInt16BE(3);
          this.handleResendRequest(startSeq, endSeq);
        }
        break;
    }
  }

  /**
   * Handle request to resend messages
   */
  handleResendRequest(startSeq, endSeq) {
    log(
      `${RELIABILITY_ICON} Resend requested for ${startSeq}-${endSeq}`,
      LogLevel.INFO,
    );

    for (let seq = startSeq; seq <= endSeq; seq++) {
      const entry = this.pendingMessages.get(seq);
      if (entry) {
        this.emit("resend", {
          seqNum: seq,
          message: entry.message,
        });
      }
    }
  }

  /**
   * Retry specific message
   */
  retryMessage(seqNum) {
    const entry = this.pendingMessages.get(seqNum);

    if (!entry) {
      log(
        `${RELIABILITY_ICON} Cannot retry unknown message: ${seqNum}`,
        LogLevel.WARN,
      );
      return;
    }

    if (entry.retries < this.maxRetries) {
      entry.retries++;
      this.stats.retried++;

      log(
        `${RELIABILITY_ICON} Retrying message ${seqNum} (attempt ${entry.retries})`,
        LogLevel.INFO,
      );

      this.emit("retry", {
        seqNum,
        message: entry.message,
        retries: entry.retries,
      });
    } else {
      this.stats.failed++;
      log(
        `${RELIABILITY_ICON} Message ${seqNum} failed after max retries`,
        LogLevel.ERROR,
      );

      this.emit("failed", {
        seqNum,
        message: entry.message,
      });
    }
  }

  // ===========================================================================
  // GAP DETECTION & RECOVERY
  // ===========================================================================

  /**
   * Get next in-order message from buffer
   * @returns {Buffer|null} Next message payload or null
   */
  getNextMessage() {
    // Check if we have gaps
    if (this.gaps.size > 0) {
      // We're waiting for missing messages
      const sortedGaps = Array.from(this.gaps).sort((a, b) => a - b);

      log(
        `${RELIABILITY_ICON} Waiting for ${this.gaps.size} missing message(s): ${sortedGaps.slice(0, 5).join(", ")}...`,
        LogLevel.DEBUG,
      );

      return null;
    }

    // Check for next in-sequence message
    const nextSeq = this.receiveSequence - 1; // Last received
    const message = this.receivedMessages.get(nextSeq);

    if (message) {
      this.receivedMessages.delete(nextSeq);
      return message;
    }

    return null;
  }

  /**
   * Check if specific message was received
   */
  hasMessage(seqNum) {
    return this.receivedMessages.has(seqNum);
  }

  /**
   * Get all gaps in received sequence
   */
  getGaps() {
    return Array.from(this.gaps).sort((a, b) => a - b);
  }

  /**
   * Mark gap as filled
   */
  fillGap(seqNum) {
    this.gaps.delete(seqNum);

    if (this.gaps.size === 0) {
      log(
        `${RELIABILITY_ICON} All gaps filled - sequence complete`,
        LogLevel.INFO,
      );

      this.emit("userAlert", {
        type: "gaps_filled",
        message: "✅ All missing messages received. Conversation complete.",
      });
    }
  }

  // ===========================================================================
  // DELIVERY TRACKING
  // ===========================================================================

  /**
   * Get delivery status for message
   */
  getDeliveryStatus(seqNum) {
    if (this.deliveredMessages.has(seqNum)) {
      return MessageState.DELIVERED;
    }

    if (this.gaps.has(seqNum)) {
      return MessageState.GAP;
    }

    const pending = this.pendingMessages.get(seqNum);
    if (pending) {
      return MessageState.SENT;
    }

    return MessageState.PENDING;
  }

  /**
   * Get all pending messages
   */
  getPendingMessages() {
    return Array.from(this.pendingMessages.entries()).map(
      ([seqNum, entry]) => ({
        seqNum,
        retries: entry.retries,
        age: Date.now() - entry.timestamp,
        state: this.getDeliveryStatus(seqNum),
      }),
    );
  }

  /**
   * Get delivery statistics
   */
  getDeliveryStats() {
    const totalSent = this.stats.sent;
    const deliveryRate =
      totalSent > 0 ? ((this.stats.delivered / totalSent) * 100).toFixed(1) : 0;

    return {
      sent: totalSent,
      delivered: this.stats.delivered,
      failed: this.stats.failed,
      pending: this.pendingMessages.size,
      deliveryRate: `${deliveryRate}%`,
      avgRetries:
        totalSent > 0 ? (this.stats.retried / totalSent).toFixed(2) : 0,
    };
  }

  // ===========================================================================
  // USER ALERTS
  // ===========================================================================

  /**
   * Generate user-friendly alert for missing messages
   */
  generateMissingMessageAlert(gapStart, gapEnd) {
    const gapSize = gapEnd - gapStart + 1;

    let message;
    if (gapSize === 1) {
      message = `⚠️ One message appears to be missing (message #${gapStart}). Requesting retransmission...`;
    } else {
      message = `⚠️ ${gapSize} messages appear to be missing (#${gapStart}-#${gapEnd}). Requesting retransmission...`;
    }

    return {
      type: "warning",
      severity: gapSize > 5 ? "high" : "medium",
      message,
      action: "Requesting resend from sender",
      affectedRange: `${gapStart}-${gapEnd}`,
    };
  }

  /**
   * Generate user-friendly alert for delivery failure
   */
  generateDeliveryFailureAlert(seqNum) {
    return {
      type: "error",
      severity: "high",
      message: `❌ Your message (#${seqNum}) could not be delivered after multiple attempts. Network may be unavailable.`,
      action: "Message saved locally. Will retry when connection improves.",
      seqNum,
    };
  }

  // ===========================================================================
  // STATISTICS
  // ===========================================================================

  /**
   * Get comprehensive statistics
   */
  getStats() {
    return {
      ...this.stats,
      delivery: this.getDeliveryStats(),
      gaps: {
        current: this.gaps.size,
        detected: this.stats.gapsDetected,
        list: this.getGaps(),
      },
      pending: this.getPendingMessages().length,
    };
  }

  /**
   * Get health status
   */
  getHealth() {
    const deliveryRate =
      this.stats.sent > 0 ? this.stats.delivered / this.stats.sent : 1;

    const gapRate =
      this.stats.received > 0
        ? this.stats.gapsDetected / this.stats.received
        : 0;

    let status = "healthy";
    const issues = [];

    if (deliveryRate < 0.7) {
      status = "degraded";
      issues.push("Low delivery rate");
    }

    if (gapRate > 0.2) {
      status = "degraded";
      issues.push("High message loss");
    }

    if (this.gaps.size > 10) {
      status = "critical";
      issues.push(`${this.gaps.size} missing messages`);
    }

    return {
      status,
      issues,
      deliveryRate: `${(deliveryRate * 100).toFixed(1)}%`,
      messagesSent: this.stats.sent,
      messagesDelivered: this.stats.delivered,
      currentGaps: this.gaps.size,
    };
  }

  /**
   * Reset protocol state
   */
  reset() {
    // Clear timeouts
    for (const [, entry] of this.pendingMessages) {
      if (entry.timeout) {
        clearTimeout(entry.timeout);
      }
    }

    this.pendingMessages.clear();
    this.receivedMessages.clear();
    this.gaps.clear();
    this.deliveredMessages.clear();

    this.sendSequence = 0;
    this.receiveSequence = 0;

    log(`${RELIABILITY_ICON} Protocol reset`, LogLevel.INFO);
  }

  /**
   * Destroy and cleanup
   */
  destroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.reset();
    this.removeAllListeners();
  }
}

export default ReliabilityProtocol;
