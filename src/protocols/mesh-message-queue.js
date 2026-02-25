/**
 * MESH MESSAGE QUEUE
 * ==================
 *
 * Size-aware priority queue for Meshtastic mesh networks.
 * Intelligently queues and schedules messages based on:
 * - Priority (critical, high, normal, low)
 * - Message size (small messages first when congested)
 * - Retry logic with exponential backoff
 * - Deduplication
 *
 * Perfect for AI agent coordination where some messages are more urgent.
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const QUEUE_ICON = "📮";

// Message priorities
export const MessagePriority = {
  CRITICAL: 0, // Emergency messages - send immediately
  HIGH: 1, // Important - send soon
  NORMAL: 2, // Regular messages
  LOW: 3, // Background sync, can wait
};

// Queue strategies
export const QueueStrategy = {
  PRIORITY_FIRST: "priority", // Highest priority first
  SIZE_FIRST: "size", // Smallest messages first (maximizes throughput)
  ADAPTIVE: "adaptive", // Mix of priority and size based on congestion
  FIFO: "fifo", // First in, first out
};

export class MeshMessageQueue extends EventEmitter {
  constructor(options = {}) {
    super();

    this.maxQueueSize = options.maxQueueSize || 1000;
    this.maxRetries = options.maxRetries || 3;
    this.retryDelay = options.retryDelay || 5000; // 5 seconds
    this.strategy = options.strategy || QueueStrategy.ADAPTIVE;
    this.congestionThreshold = options.congestionThreshold || 0.7; // 70% full = congested

    // Priority queues (one per priority level)
    this.queues = {
      [MessagePriority.CRITICAL]: [],
      [MessagePriority.HIGH]: [],
      [MessagePriority.NORMAL]: [],
      [MessagePriority.LOW]: [],
    };

    // Message tracking
    this.messageIds = new Set(); // For deduplication
    this.pendingRetries = new Map(); // messageId -> { timeoutId, ... }

    // Statistics
    this.stats = {
      enqueued: 0,
      dequeued: 0,
      sent: 0,
      failed: 0,
      retried: 0,
      duplicatesSkipped: 0,
      queueOverflows: 0,
      avgQueueTime: 0,
      totalQueueTime: 0,
    };

    log(
      `${QUEUE_ICON} Message Queue initialized (strategy: ${this.strategy})`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // ENQUEUE
  // ===========================================================================

  /**
   * Add message to queue
   * @param {object} message - Message to enqueue
   * @param {number} priority - Message priority
   * @returns {boolean} True if enqueued, false if rejected
   */
  enqueue(message, priority = MessagePriority.NORMAL) {
    // Validate priority
    if (!(priority in this.queues)) {
      throw new Error(`Invalid priority: ${priority}`);
    }

    // Check for duplicates
    if (message.id && this.messageIds.has(message.id)) {
      this.stats.duplicatesSkipped++;
      log(
        `${QUEUE_ICON} Skipping duplicate message: ${message.id}`,
        LogLevel.DEBUG,
      );
      return false;
    }

    // Check queue size
    const currentSize = this.size();
    if (currentSize >= this.maxQueueSize) {
      // Try to make room by dropping lowest priority messages
      if (
        priority < MessagePriority.LOW &&
        this.queues[MessagePriority.LOW].length > 0
      ) {
        const dropped = this.queues[MessagePriority.LOW].shift();
        log(
          `${QUEUE_ICON} Dropped low-priority message to make room`,
          LogLevel.WARN,
        );
        this.emit("dropped", dropped);
      } else {
        this.stats.queueOverflows++;
        log(
          `${QUEUE_ICON} Queue full, rejecting message (${currentSize}/${this.maxQueueSize})`,
          LogLevel.WARN,
        );
        return false;
      }
    }

    // Add metadata
    const queueEntry = {
      ...message,
      priority,
      enqueuedAt: Date.now(),
      size: message.data ? Buffer.byteLength(JSON.stringify(message.data)) : 0,
      retries: 0,
    };

    // Add to appropriate queue
    this.queues[priority].push(queueEntry);

    if (message.id) {
      this.messageIds.add(message.id);
    }

    this.stats.enqueued++;

    this.emit("enqueued", {
      messageId: message.id,
      priority,
      queueSize: this.size(),
    });

    log(
      `${QUEUE_ICON} Enqueued message (priority: ${priority}, queue: ${this.size()}/${this.maxQueueSize})`,
      LogLevel.DEBUG,
    );

    return true;
  }

  // ===========================================================================
  // DEQUEUE
  // ===========================================================================

  /**
   * Get next message from queue based on strategy
   * @returns {object|null} Next message or null if queue empty
   */
  dequeue() {
    const message = this.peek();

    if (!message) {
      return null;
    }

    // Remove from queue
    this.queues[message.priority].shift();

    // Update stats
    this.stats.dequeued++;
    const queueTime = Date.now() - message.enqueuedAt;
    this.stats.totalQueueTime += queueTime;
    this.stats.avgQueueTime = Math.round(
      this.stats.totalQueueTime / this.stats.dequeued,
    );

    this.emit("dequeued", {
      messageId: message.id,
      priority: message.priority,
      queueTime,
    });

    log(
      `${QUEUE_ICON} Dequeued message (queued for ${queueTime}ms, remaining: ${this.size()})`,
      LogLevel.DEBUG,
    );

    return message;
  }

  /**
   * Peek at next message without removing it
   */
  peek() {
    switch (this.strategy) {
      case QueueStrategy.PRIORITY_FIRST:
        return this.peekPriorityFirst();

      case QueueStrategy.SIZE_FIRST:
        return this.peekSizeFirst();

      case QueueStrategy.ADAPTIVE:
        return this.peekAdaptive();

      case QueueStrategy.FIFO:
        return this.peekFIFO();

      default:
        return this.peekPriorityFirst();
    }
  }

  /**
   * Get highest priority message
   */
  peekPriorityFirst() {
    for (const priority of [
      MessagePriority.CRITICAL,
      MessagePriority.HIGH,
      MessagePriority.NORMAL,
      MessagePriority.LOW,
    ]) {
      if (this.queues[priority].length > 0) {
        return this.queues[priority][0];
      }
    }
    return null;
  }

  /**
   * Get smallest message (maximizes throughput on congested networks)
   */
  peekSizeFirst() {
    let smallest = null;

    for (const priority in this.queues) {
      for (const msg of this.queues[priority]) {
        if (!smallest || msg.size < smallest.size) {
          smallest = msg;
        }
      }
    }

    return smallest;
  }

  /**
   * Adaptive strategy: priority when uncongested, size when congested
   */
  peekAdaptive() {
    const congestionLevel = this.size() / this.maxQueueSize;

    // Congested - prioritize small messages
    if (congestionLevel > this.congestionThreshold) {
      // But still prioritize CRITICAL messages
      if (this.queues[MessagePriority.CRITICAL].length > 0) {
        return this.queues[MessagePriority.CRITICAL][0];
      }
      return this.peekSizeFirst();
    }

    // Not congested - use priority
    return this.peekPriorityFirst();
  }

  /**
   * First in, first out (ignoring priority)
   */
  peekFIFO() {
    let oldest = null;

    for (const priority in this.queues) {
      for (const msg of this.queues[priority]) {
        if (!oldest || msg.enqueuedAt < oldest.enqueuedAt) {
          oldest = msg;
        }
      }
    }

    return oldest;
  }

  // ===========================================================================
  // RETRY LOGIC
  // ===========================================================================

  /**
   * Mark message as sent successfully
   */
  markSent(messageId) {
    this.messageIds.delete(messageId);
    const pending = this.pendingRetries.get(messageId);
    if (pending?.timeoutId) {
      clearTimeout(pending.timeoutId);
    }
    this.pendingRetries.delete(messageId);
    this.stats.sent++;

    this.emit("sent", { messageId });
  }

  /**
   * Mark message as failed and schedule retry if applicable
   */
  markFailed(message, error) {
    if (message.retries < this.maxRetries) {
      // Schedule retry
      message.retries++;
      const delay = this.retryDelay * Math.pow(2, message.retries - 1); // Exponential backoff

      // Clear any existing pending retry
      const existing = this.pendingRetries.get(message.id);
      if (existing?.timeoutId) {
        clearTimeout(existing.timeoutId);
      }

      const timeoutId = setTimeout(() => {
        this.enqueue(message, message.priority);
        this.stats.retried++;
        this.pendingRetries.delete(message.id);

        log(
          `${QUEUE_ICON} Retrying message ${message.id} (attempt ${message.retries}/${this.maxRetries})`,
          LogLevel.INFO,
        );
      }, delay);
      timeoutId.unref?.();

      this.pendingRetries.set(message.id, {
        timeoutId,
        delay,
        scheduledAt: Date.now(),
      });

      log(
        `${QUEUE_ICON} Scheduling retry for message ${message.id} in ${delay}ms`,
        LogLevel.DEBUG,
      );
    } else {
      // Max retries exceeded
      this.messageIds.delete(message.id);
      const pending = this.pendingRetries.get(message.id);
      if (pending?.timeoutId) {
        clearTimeout(pending.timeoutId);
      }
      this.pendingRetries.delete(message.id);
      this.stats.failed++;

      log(
        `${QUEUE_ICON} Message ${message.id} failed after ${message.retries} retries`,
        LogLevel.ERROR,
      );

      this.emit("failed", {
        messageId: message.id,
        retries: message.retries,
        error,
      });
    }
  }

  // ===========================================================================
  // QUEUE MANAGEMENT
  // ===========================================================================

  /**
   * Get total queue size
   */
  size() {
    return Object.values(this.queues).reduce(
      (sum, queue) => sum + queue.length,
      0,
    );
  }

  /**
   * Get size by priority
   */
  sizeByPriority() {
    return {
      critical: this.queues[MessagePriority.CRITICAL].length,
      high: this.queues[MessagePriority.HIGH].length,
      normal: this.queues[MessagePriority.NORMAL].length,
      low: this.queues[MessagePriority.LOW].length,
    };
  }

  /**
   * Check if queue is empty
   */
  isEmpty() {
    return this.size() === 0;
  }

  /**
   * Check if queue is congested
   */
  isCongested() {
    return this.size() / this.maxQueueSize > this.congestionThreshold;
  }

  /**
   * Clear all queues
   */
  clear() {
    for (const priority in this.queues) {
      this.queues[priority] = [];
    }
    this.messageIds.clear();
    for (const [, pending] of this.pendingRetries) {
      if (pending?.timeoutId) {
        clearTimeout(pending.timeoutId);
      }
    }
    this.pendingRetries.clear();

    log(`${QUEUE_ICON} Queue cleared`, LogLevel.INFO);
  }

  /**
   * Stop/cleanup timers and listeners (ServiceRegistry-compatible hook)
   */
  stop() {
    try {
      this.clear();
    } catch {
      // Ignore
    }
    this.removeAllListeners();
  }

  /**
   * Remove specific message by ID
   */
  remove(messageId) {
    for (const priority in this.queues) {
      const index = this.queues[priority].findIndex(
        (msg) => msg.id === messageId,
      );
      if (index !== -1) {
        this.queues[priority].splice(index, 1);
        this.messageIds.delete(messageId);
        log(
          `${QUEUE_ICON} Removed message ${messageId} from queue`,
          LogLevel.DEBUG,
        );
        return true;
      }
    }
    return false;
  }

  // ===========================================================================
  // STATISTICS & MONITORING
  // ===========================================================================

  /**
   * Get queue statistics
   */
  getStats() {
    return {
      ...this.stats,
      currentSize: this.size(),
      maxSize: this.maxQueueSize,
      utilization: `${((this.size() / this.maxQueueSize) * 100).toFixed(1)}%`,
      congested: this.isCongested(),
      byPriority: this.sizeByPriority(),
      successRate:
        this.stats.sent > 0
          ? `${((this.stats.sent / (this.stats.sent + this.stats.failed)) * 100).toFixed(1)}%`
          : "N/A",
    };
  }

  /**
   * Get queue health status
   */
  getHealth() {
    const utilization = this.size() / this.maxQueueSize;
    const successRate =
      this.stats.sent / (this.stats.sent + this.stats.failed || 1);

    let status = "healthy";
    const issues = [];

    if (utilization > 0.9) {
      status = "critical";
      issues.push("Queue nearly full");
    } else if (utilization > this.congestionThreshold) {
      status = "degraded";
      issues.push("Queue congested");
    }

    if (successRate < 0.8) {
      status = "degraded";
      issues.push("High failure rate");
    }

    if (this.stats.queueOverflows > 0) {
      issues.push(`${this.stats.queueOverflows} messages dropped`);
    }

    return {
      status,
      issues,
      utilization: `${(utilization * 100).toFixed(1)}%`,
      successRate: `${(successRate * 100).toFixed(1)}%`,
      avgQueueTime: `${this.stats.avgQueueTime}ms`,
    };
  }

  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      enqueued: 0,
      dequeued: 0,
      sent: 0,
      failed: 0,
      retried: 0,
      duplicatesSkipped: 0,
      queueOverflows: 0,
      avgQueueTime: 0,
      totalQueueTime: 0,
    };
  }
}

export default MeshMessageQueue;
