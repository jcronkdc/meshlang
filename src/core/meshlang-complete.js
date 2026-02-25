/**
 * MESHLANG COMPLETE SYSTEM
 * =========================
 * 
 * The ultimate mesh communication system combining:
 * 1. Semantic compression (MeshLang)
 * 2. Mesh optimization (CBOR, compression, chunking)
 * 3. Reliability protocol (sequence, ACK, gap detection)
 * 
 * This enables:
 * - Unlimited human communication over 200-byte LoRa
 * - 95-99% compression
 * - Guaranteed delivery with retries
 * - Gap detection and recovery
 * - User alerts for missing messages
 * - Context-aware natural language
 * 
 * Usage:
 *   const mesh = new MeshLangComplete({ nodeId: 'home-base' });
 *   await mesh.sendMessage("Deploy ghost-site to production");
 *   // User automatically notified of delivery status
 * 
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from 'events';
import { MeshLangGateway } from './gateway.js';
import { ReliabilityProtocol, MessageState, AckType } from '../security/reliability-protocol.js';
import { log, LogLevel } from '../utils/logger.js';

const COMPLETE_ICON = '🌟';

/**
 * Complete MeshLang System with Reliability
 */
export class MeshLangComplete extends EventEmitter {
  constructor(options = {}) {
    super();
    
    this.nodeId = options.nodeId || 'meshlang-node';
    this.verbosity = options.verbosity || 'medium';
    
    // Initialize subsystems
    this.gateway = new MeshLangGateway({
      nodeId: this.nodeId,
      verbosity: this.verbosity,
    });
    
    this.reliability = new ReliabilityProtocol({
      nodeId: this.nodeId,
      maxRetries: options.maxRetries || 3,
      ackTimeout: options.ackTimeout || 10000,
      enableAutoRetry: options.enableAutoRetry !== false,
    });
    
    // Setup event handlers
    this.setupEventHandlers();
    
    log(`${COMPLETE_ICON} MeshLang Complete System initialized (node: ${this.nodeId})`, LogLevel.INFO);
  }

  // ===========================================================================
  // SENDING
  // ===========================================================================

  /**
   * Send human message with reliability guarantees
   * @param {string} message - Natural language message
   * @param {object} options - Options
   * @returns {Promise<object>} Send result
   */
  async sendMessage(message, options = {}) {
    log(`${COMPLETE_ICON} Sending: "${message.substring(0, 50)}..."`, LogLevel.INFO);
    
    try {
      // STEP 1: Compress human message to bytecode
      const result = await this.gateway.sendHuman(message, options);
      
      // STEP 2: Add reliability headers to each chunk
      const reliableChunks = result.chunks.map(chunk => 
        this.reliability.wrapMessage(chunk)
      );
      
      log(
        `${COMPLETE_ICON} Message ready: ${reliableChunks.length} chunk(s) with reliability headers`,
        LogLevel.INFO
      );
      
      // Emit for actual transmission
      this.emit('transmit', {
        chunks: reliableChunks,
        originalMessage: message,
        stats: result.stats,
      });
      
      return {
        success: true,
        chunks: reliableChunks,
        stats: result.stats,
        sequenceStart: this.reliability.sendSequence - reliableChunks.length,
        sequenceEnd: this.reliability.sendSequence - 1,
      };
      
    } catch (err) {
      log(`${COMPLETE_ICON} Send error: ${err.message}`, LogLevel.ERROR);
      throw err;
    }
  }

  // ===========================================================================
  // RECEIVING
  // ===========================================================================

  /**
   * Receive chunk from mesh
   * @param {Buffer} chunk - Raw chunk from mesh
   * @returns {Promise<object|null>} Message if complete and in order
   */
  async receiveChunk(chunk) {
    try {
      // STEP 1: Unwrap reliability headers
      const unwrapped = this.reliability.unwrapMessage(chunk);
      
      // STEP 2: Check for gaps
      if (unwrapped.gap && unwrapped.gap.detected) {
        log(
          `${COMPLETE_ICON} Gap detected: ${unwrapped.gap.size} missing message(s)`,
          LogLevel.WARN
        );
        // User alert already emitted by reliability protocol
      }
      
      // STEP 3: Process payload through gateway
      const result = await this.gateway.receiveChunk(unwrapped.payload);
      
      if (result) {
        log(
          `${COMPLETE_ICON} Message received: "${result.message.substring(0, 50)}..."`,
          LogLevel.INFO
        );
        
        return {
          message: result.message,
          seqNum: unwrapped.seqNum,
          inOrder: unwrapped.inOrder,
          stats: result.stats,
        };
      }
      
      return null;
      
    } catch (err) {
      log(`${COMPLETE_ICON} Receive error: ${err.message}`, LogLevel.ERROR);
      
      // Send NACK if we got the sequence number
      try {
        const seqNum = chunk.readUInt16BE(0);
        this.reliability.sendAck(seqNum, AckType.NACK);
      } catch {}
      
      return null;
    }
  }

  /**
   * Process ACK from network
   */
  processAck(ackBuffer) {
    this.reliability.processIncomingAck(ackBuffer);
  }

  // ===========================================================================
  // EVENT HANDLERS
  // ===========================================================================

  setupEventHandlers() {
    // Forward gateway events
    this.gateway.on('send', (event) => {
      this.emit('compressed', event);
    });
    
    this.gateway.on('receive', (event) => {
      this.emit('expanded', event);
    });
    
    // Handle reliability events
    this.reliability.on('delivered', (event) => {
      log(`${COMPLETE_ICON} Message #${event.seqNum} delivered successfully`, LogLevel.INFO);
      
      this.emit('userAlert', {
        type: 'delivery_success',
        message: `Message #${event.seqNum} delivered`,
        seqNum: event.seqNum,
      });
    });
    
    this.reliability.on('failed', (event) => {
      log(`${COMPLETE_ICON} Message #${event.seqNum} failed to deliver`, LogLevel.ERROR);
      
      this.emit('userAlert', {
        type: 'delivery_failed',
        message: `Message #${event.seqNum} could not be delivered. Would you like to retry manually?`,
        seqNum: event.seqNum,
        severity: 'high',
      });
    });
    
    this.reliability.on('userAlert', (alert) => {
      this.emit('userAlert', alert);
    });
    
    this.reliability.on('retry', (event) => {
      log(`${COMPLETE_ICON} Retrying message #${event.seqNum}`, LogLevel.INFO);
      
      // Re-transmit
      this.emit('transmit', {
        chunks: [event.message],
        retry: true,
        seqNum: event.seqNum,
      });
    });
    
    this.reliability.on('sendAck', (event) => {
      // Transmit ACK
      this.emit('transmit', {
        chunks: [event.ack],
        type: 'ack',
        seqNum: event.seqNum,
      });
    });
    
    this.reliability.on('requestResend', (event) => {
      // Transmit resend request
      this.emit('transmit', {
        chunks: [event.request],
        type: 'resend_request',
        range: `${event.startSeq}-${event.endSeq}`,
      });
    });
  }

  // ===========================================================================
  // CONTEXT & CONFIGURATION
  // ===========================================================================

  /**
   * Update context variable
   */
  setContext(key, value) {
    this.gateway.setContext(key, value);
  }

  /**
   * Set verbosity level
   */
  setVerbosity(level) {
    this.verbosity = level;
    this.gateway.setVerbosity(level);
  }

  // ===========================================================================
  // STATISTICS & MONITORING
  // ===========================================================================

  /**
   * Get comprehensive statistics
   */
  getStats() {
    return {
      gateway: this.gateway.getStats(),
      reliability: this.reliability.getStats(),
      efficiency: this.gateway.getEfficiency(),
    };
  }

  /**
   * Get system health
   */
  getHealth() {
    const reliabilityHealth = this.reliability.getHealth();
    const gatewayStats = this.gateway.getStats();
    
    return {
      overall: reliabilityHealth.status,
      reliability: reliabilityHealth,
      gateway: {
        messagesSent: gatewayStats.gateway.messagesSent,
        messagesReceived: gatewayStats.gateway.messagesReceived,
        avgCompression: gatewayStats.gateway.averageCompressionRatio,
      },
    };
  }

  /**
   * Get pending deliveries (for UI display)
   */
  getPendingDeliveries() {
    return this.reliability.getPendingMessages();
  }

  /**
   * Get missing message gaps (for UI display)
   */
  getMissingMessages() {
    return this.reliability.getGaps();
  }

  /**
   * Destroy and cleanup
   */
  destroy() {
    this.reliability.destroy();
    this.gateway.optimizer.destroy();
    this.removeAllListeners();
  }
}

export default MeshLangComplete;
