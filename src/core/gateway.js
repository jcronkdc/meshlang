/**
 * MESHLANG GATEWAY SERVICE
 * =========================
 * 
 * The "Rosetta Stone" for mesh networks - bridges human communication
 * with ultra-compact mesh transmission.
 * 
 * Architecture:
 * [Human] <-> [Gateway] <-> [Mesh Optimizer] <-> [Mesh Network]
 *         Natural Language       Bytecode          200 bytes
 * 
 * Gateway Functions:
 * - Compress: Natural language -> bytecode -> optimized -> chunked
 * - Expand: Chunks -> reassemble -> decompress -> natural language
 * - Context: Track conversation state (no retransmission)
 * - Intelligence: Generate rich responses from minimal input
 * 
 * Deployment: Raspberry Pi 4/5 with Meshtastic device
 * 
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from 'events';
import { NLCompiler } from './nl-compiler.js';
import { NLExpander } from './nl-expander.js';
import { BytecodeVM } from './bytecode-vm.js';
import { MeshOptimizer, MessageType } from '../protocols/mesh-optimizer.js';
import { MessagePriority } from '../protocols/mesh-message-queue.js';
import { log, LogLevel } from '../utils/logger.js';

const GATEWAY_ICON = '🌉';

/**
 * MeshLang Gateway Service
 */
export class MeshLangGateway extends EventEmitter {
  constructor(options = {}) {
    super();
    
    this.nodeId = options.nodeId || `gateway-${Date.now().toString(36)}`;
    this.verbosity = options.verbosity || 'medium';
    
    // Initialize sub-systems
    this.compiler = new NLCompiler({ verbosity: this.verbosity });
    this.expander = new NLExpander({ verbosity: this.verbosity, nodeId: this.nodeId });
    this.vm = new BytecodeVM({ nodeId: this.nodeId });
    this.optimizer = new MeshOptimizer({ 
      nodeId: this.nodeId,
      enableCompression: true,
      enableCBOR: true,
      enableChunking: true,
      enableQueue: true,
    });
    
    // Conversation context (shared between compiler and expander)
    this.context = new Map();
    this.context.set('GATEWAY_ID', this.nodeId);
    this.context.set('START_TIME', new Date().toISOString());
    
    // Message history (for context awareness)
    this.messageHistory = [];
    this.maxHistorySize = options.maxHistorySize || 100;
    
    // Statistics
    this.stats = {
      messagesSent: 0,
      messagesReceived: 0,
      humanInputBytes: 0,
      meshOutputBytes: 0,
      meshInputBytes: 0,
      humanOutputBytes: 0,
      averageCompressionRatio: 0,
      averageExpansionRatio: 0,
    };
    
    log(`${GATEWAY_ICON} MeshLang Gateway initialized (node: ${this.nodeId})`, LogLevel.INFO);
  }

  // ===========================================================================
  // HUMAN -> MESH (Compression Pipeline)
  // ===========================================================================

  /**
   * Send human message over mesh
   * @param {string} humanMessage - Natural language input from human
   * @param {object} options - Transmission options
   * @returns {Promise<object>} Send result
   */
  async sendHuman(humanMessage, options = {}) {
    const {
      recipient = 'broadcast',
      priority = MessagePriority.NORMAL,
      verbosity = this.verbosity,
    } = options;
    
    const humanBytes = Buffer.byteLength(humanMessage, 'utf8');
    this.stats.humanInputBytes += humanBytes;
    
    log(`${GATEWAY_ICON} Human -> Mesh: "${humanMessage.substring(0, 50)}..." (${humanBytes} bytes)`, LogLevel.INFO);
    
    try {
      // STEP 1: Compile natural language to bytecode
      const bytecode = this.compiler.compile(humanMessage, Object.fromEntries(this.context));
      
      log(`${GATEWAY_ICON} Compiled to bytecode: ${humanBytes} -> ${bytecode.length} bytes`, LogLevel.DEBUG);
      
      // STEP 2: Optimize bytecode for mesh transmission
      const optimized = await this.optimizer.optimize(bytecode, {
        type: MessageType.BINARY,
        priority,
      });
      
      log(`${GATEWAY_ICON} Optimized: ${bytecode.length} -> ${optimized.length} bytes`, LogLevel.DEBUG);
      
      // STEP 3: Chunk if necessary
      const chunks = this.optimizer.chunk(optimized);
      
      this.stats.meshOutputBytes += chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      this.stats.messagesSent++;
      
      const compressionRatio = ((1 - this.stats.meshOutputBytes / this.stats.humanInputBytes) * 100).toFixed(1);
      this.stats.averageCompressionRatio = parseFloat(compressionRatio);
      
      log(
        `${GATEWAY_ICON} Ready to send: ${humanBytes} bytes -> ${chunks.length} chunk(s), ${this.stats.meshOutputBytes} total bytes (${compressionRatio}% compression)`,
        LogLevel.INFO
      );
      
      // Add to message history
      this.addToHistory({
        direction: 'outbound',
        human: humanMessage,
        bytecode,
        chunks: chunks.length,
        timestamp: new Date().toISOString(),
      });
      
      // Emit event for actual transmission
      this.emit('send', {
        chunks,
        recipient,
        priority,
        originalMessage: humanMessage,
        stats: {
          humanBytes,
          meshBytes: this.stats.meshOutputBytes,
          compressionRatio: `${compressionRatio}%`,
        },
      });
      
      return {
        success: true,
        chunks,
        stats: {
          input: humanBytes,
          output: this.stats.meshOutputBytes,
          compression: `${compressionRatio}%`,
          chunkCount: chunks.length,
        },
      };
      
    } catch (err) {
      log(`${GATEWAY_ICON} Send error: ${err.message}`, LogLevel.ERROR);
      throw err;
    }
  }

  // ===========================================================================
  // MESH -> HUMAN (Expansion Pipeline)
  // ===========================================================================

  /**
   * Receive mesh message and expand to human language
   * @param {Buffer} chunk - Mesh network chunk
   * @returns {Promise<object|null>} Expanded message if complete, null if waiting
   */
  async receiveChunk(chunk) {
    this.stats.meshInputBytes += chunk.length;
    
    log(`${GATEWAY_ICON} Received chunk: ${chunk.length} bytes`, LogLevel.DEBUG);
    
    try {
      // STEP 1: Reassemble chunks
      const reassembled = this.optimizer.processChunk(chunk);
      
      if (!reassembled) {
        log(`${GATEWAY_ICON} Waiting for more chunks...`, LogLevel.DEBUG);
        return null; // Incomplete message
      }
      
      log(`${GATEWAY_ICON} Message reassembled: ${reassembled.length} bytes`, LogLevel.DEBUG);
      
      // STEP 2: Deoptimize (decompress)
      const bytecode = await this.optimizer.deoptimize(reassembled, {
        type: MessageType.BINARY,
      });
      
      log(`${GATEWAY_ICON} Deoptimized: ${reassembled.length} -> ${bytecode.length} bytes`, LogLevel.DEBUG);
      
      // STEP 3: Expand bytecode to natural language
      const humanMessage = this.expander.expand(bytecode, Object.fromEntries(this.context));
      
      const humanBytes = Buffer.byteLength(humanMessage, 'utf8');
      this.stats.humanOutputBytes += humanBytes;
      this.stats.messagesReceived++;
      
      const expansionRatio = (this.stats.humanOutputBytes / this.stats.meshInputBytes).toFixed(1);
      this.stats.averageExpansionRatio = parseFloat(expansionRatio);
      
      log(
        `${GATEWAY_ICON} Mesh -> Human: ${chunk.length} bytes -> "${humanMessage.substring(0, 50)}..." (${humanBytes} bytes, ${expansionRatio}x expansion)`,
        LogLevel.INFO
      );
      
      // Add to message history
      this.addToHistory({
        direction: 'inbound',
        human: humanMessage,
        bytecode,
        chunks: 1,
        timestamp: new Date().toISOString(),
      });
      
      // Emit event for human display
      this.emit('receive', {
        message: humanMessage,
        stats: {
          meshBytes: chunk.length,
          humanBytes,
          expansionRatio: `${expansionRatio}x`,
        },
      });
      
      return {
        message: humanMessage,
        stats: {
          input: chunk.length,
          output: humanBytes,
          expansion: `${expansionRatio}x`,
        },
      };
      
    } catch (err) {
      log(`${GATEWAY_ICON} Receive error: ${err.message}`, LogLevel.ERROR);
      return {
        error: true,
        message: '[Error: Unable to decode message]',
      };
    }
  }

  // ===========================================================================
  // CONTEXT MANAGEMENT
  // ===========================================================================

  /**
   * Update context variable
   */
  setContext(key, value) {
    this.context.set(key, value);
    this.expander.setContext(key, value);
    log(`${GATEWAY_ICON} Context updated: ${key} = ${value}`, LogLevel.DEBUG);
  }

  /**
   * Get context variable
   */
  getContext(key) {
    return this.context.get(key);
  }

  /**
   * Update multiple context variables
   */
  updateContext(contextObj) {
    for (const [key, value] of Object.entries(contextObj)) {
      this.setContext(key, value);
    }
  }

  /**
   * Get conversation context from history
   */
  getConversationContext() {
    return {
      messageCount: this.messageHistory.length,
      lastMessage: this.messageHistory[this.messageHistory.length - 1],
      context: Object.fromEntries(this.context),
    };
  }

  /**
   * Add message to history
   */
  addToHistory(message) {
    this.messageHistory.push(message);
    
    // Trim history if too long
    if (this.messageHistory.length > this.maxHistorySize) {
      this.messageHistory.shift();
    }
  }

  // ===========================================================================
  // VERBOSITY CONTROL
  // ===========================================================================

  /**
   * Set verbosity level (affects expansion detail)
   */
  setVerbosity(level) {
    if (!['short', 'medium', 'long'].includes(level)) {
      log(`${GATEWAY_ICON} Invalid verbosity: ${level}`, LogLevel.WARN);
      return false;
    }
    
    this.verbosity = level;
    this.expander.setVerbosity(level);
    
    log(`${GATEWAY_ICON} Verbosity set to: ${level}`, LogLevel.INFO);
    return true;
  }

  // ===========================================================================
  // STATISTICS & MONITORING
  // ===========================================================================

  /**
   * Get comprehensive statistics
   */
  getStats() {
    return {
      gateway: {
        ...this.stats,
        messagesInHistory: this.messageHistory.length,
        contextVariables: this.context.size,
      },
      compiler: this.compiler.getStats(),
      expander: this.expander.getStats(),
      optimizer: this.optimizer.getStats(),
    };
  }

  /**
   * Get efficiency metrics
   */
  getEfficiency() {
    const compressionRatio = this.stats.humanInputBytes > 0
      ? ((1 - this.stats.meshOutputBytes / this.stats.humanInputBytes) * 100).toFixed(1)
      : 0;
    
    const expansionRatio = this.stats.meshInputBytes > 0
      ? (this.stats.humanOutputBytes / this.stats.meshInputBytes).toFixed(1)
      : 0;
    
    return {
      compression: `${compressionRatio}% size reduction`,
      expansion: `${expansionRatio}x information gain`,
      bandwidthSaved: `${this.stats.humanInputBytes - this.stats.meshOutputBytes} bytes`,
      messagesHandled: this.stats.messagesSent + this.stats.messagesReceived,
    };
  }

  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      messagesSent: 0,
      messagesReceived: 0,
      humanInputBytes: 0,
      meshOutputBytes: 0,
      meshInputBytes: 0,
      humanOutputBytes: 0,
      averageCompressionRatio: 0,
      averageExpansionRatio: 0,
    };
  }

  /**
   * Clear message history
   */
  clearHistory() {
    this.messageHistory = [];
    log(`${GATEWAY_ICON} Message history cleared`, LogLevel.INFO);
  }
}

export default MeshLangGateway;
