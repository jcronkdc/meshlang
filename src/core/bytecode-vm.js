/**
 * MESHLANG BYTECODE VIRTUAL MACHINE
 * ==================================
 *
 * Ultra-compact bytecode language for mesh networks.
 * Enables complex operations and rich communication with minimal bandwidth.
 *
 * Design Philosophy:
 * - Single-byte opcodes for maximum efficiency
 * - Context-aware execution (don't retransmit known information)
 * - Template-based expansion (1 byte → full paragraph)
 * - Semantic compression (compress meaning, not just text)
 *
 * Instruction Set:
 * 0x00-0x0F: Control flow (if, loop, call, return, etc.)
 * 0x10-0x2F: Operations (deploy, status, fix, restart, etc.)
 * 0x30-0x4F: Data operations (get, set, update, delete, etc.)
 * 0x50-0x6F: Communication (send, receive, broadcast, etc.)
 * 0x70-0x8F: Templates (common phrases, 128 templates)
 * 0x90-0xFF: Extended opcodes & custom macros (112 slots)
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { EventEmitter } from "events";
import { log, LogLevel } from "../utils/logger.js";

const VM_ICON = "🤖";

// Opcode categories
export const OpCode = {
  // Control Flow (0x00-0x0F)
  NOP: 0x00, // No operation
  HALT: 0x01, // Stop execution
  JUMP: 0x02, // Jump to address
  JUMP_IF: 0x03, // Conditional jump
  CALL: 0x04, // Call subroutine
  RETURN: 0x05, // Return from subroutine
  LOOP: 0x06, // Loop N times
  BREAK: 0x07, // Break from loop

  // System Operations (0x10-0x2F)
  DEPLOY: 0x10, // Deploy project
  STATUS: 0x11, // Get status
  FIX: 0x12, // Auto-fix issues
  RESTART: 0x13, // Restart service
  ROLLBACK: 0x14, // Rollback deployment
  UPDATE: 0x15, // Pull latest code
  BUILD: 0x16, // Build project
  TEST: 0x17, // Run tests
  LOGS: 0x18, // Get logs
  EXEC: 0x19, // Execute command
  HEALTH: 0x1a, // Health check
  BACKUP: 0x1b, // Create backup
  RESTORE: 0x1c, // Restore from backup

  // Data Operations (0x30-0x4F)
  GET: 0x30, // Get variable
  SET: 0x31, // Set variable
  PUSH: 0x32, // Push to stack
  POP: 0x33, // Pop from stack
  LOAD: 0x34, // Load from memory
  STORE: 0x35, // Store to memory
  UPDATE: 0x36, // Update value
  DELETE: 0x37, // Delete value
  QUERY: 0x38, // Query database

  // Communication (0x50-0x6F)
  SEND: 0x50, // Send message
  RECEIVE: 0x51, // Receive message
  BROADCAST: 0x52, // Broadcast to all
  REPLY: 0x53, // Reply to message
  NOTIFY: 0x54, // Send notification
  ALERT: 0x55, // Send alert
  ACK: 0x56, // Acknowledge
  REQUEST: 0x57, // Request data
  RESPOND: 0x58, // Respond to request

  // Templates (0x70-0x8F) - Common phrases
  // These are expanded by the gateway
  TEMPLATE_START: 0x70,
  TEMPLATE_END: 0x8f,

  // Extended/Custom (0x90-0xFF)
  MACRO_START: 0x90,
  MACRO_END: 0xff,
};

// Template IDs (0x70-0x8F = 32 built-in templates)
export const Template = {
  // Acknowledgments
  ACK_RECEIVED: 0x70, // "Message received and understood"
  ACK_PROCESSING: 0x71, // "Processing your request"
  ACK_COMPLETE: 0x72, // "Task completed successfully"
  ACK_FAILED: 0x73, // "Task failed with errors"

  // Status responses
  STATUS_OK: 0x74, // "All systems operational"
  STATUS_WARNING: 0x75, // "Warning: potential issues detected"
  STATUS_ERROR: 0x76, // "Error: immediate attention required"
  STATUS_UNKNOWN: 0x77, // "Status unknown, gathering information"

  // Deployment
  DEPLOY_START: 0x78, // "Deployment initiated"
  DEPLOY_SUCCESS: 0x79, // "Deployment completed successfully"
  DEPLOY_FAILED: 0x7a, // "Deployment failed, rolling back"

  // Common phrases
  GREETING: 0x7b, // "Hello! How can I assist you?"
  GOODBYE: 0x7c, // "Goodbye! Standing by for further instructions"
  HELP: 0x7d, // "Available commands: [list]"
  ERROR: 0x7e, // "An error occurred: [details]"
  UNKNOWN: 0x7f, // "Unknown command or request"

  // Information
  INFO_LOCATION: 0x80, // "Current location: [coordinates]"
  INFO_TIME: 0x81, // "Current time: [timestamp]"
  INFO_BATTERY: 0x82, // "Battery level: [percentage]"
  INFO_NETWORK: 0x83, // "Network status: [details]"

  // Actions
  ACTION_CONFIRM: 0x84, // "Please confirm: [action]"
  ACTION_CANCEL: 0x85, // "Action cancelled"
  ACTION_RETRY: 0x86, // "Retrying action"
  ACTION_WAIT: 0x87, // "Please wait, processing"

  // Emergency
  EMERGENCY: 0x88, // "EMERGENCY: Immediate assistance required"
  CRITICAL: 0x89, // "CRITICAL: System failure detected"

  // Coordination
  COORD_REQUEST: 0x8a, // "Requesting coordination with other agents"
  COORD_AGREE: 0x8b, // "Agreement reached, proceeding"
  COORD_DISAGREE: 0x8c, // "Unable to reach consensus"

  // Reserved for future use
  RESERVED_1: 0x8d,
  RESERVED_2: 0x8e,
  RESERVED_3: 0x8f,
};

/**
 * MeshLang Bytecode Virtual Machine
 */
export class BytecodeVM extends EventEmitter {
  constructor(options = {}) {
    super();

    this.nodeId = options.nodeId || "unknown";
    this.maxStackSize = options.maxStackSize || 256;
    this.maxCallDepth = options.maxCallDepth || 32;

    // Execution state
    this.reset();

    // Macro registry
    this.macros = new Map();

    // Context variables (shared state)
    this.context = new Map();
    this.context.set("NODE_ID", this.nodeId);
    this.context.set("TIMESTAMP", Date.now());

    // Statistics
    this.stats = {
      instructionsExecuted: 0,
      macrosExecuted: 0,
      templatesExpanded: 0,
      errorsEncountered: 0,
    };

    log(
      `${VM_ICON} MeshLang VM initialized (node: ${this.nodeId})`,
      LogLevel.INFO,
    );
  }

  /**
   * Reset VM state
   */
  reset() {
    this.stack = [];
    this.callStack = [];
    this.memory = new Array(65536).fill(0); // 64KB addressable memory
    this.pc = 0; // Program counter
    this.running = false;
    this.output = [];
  }

  /**
   * Execute bytecode program
   * @param {Buffer} bytecode - Compiled bytecode
   * @returns {Promise<any>} Execution result
   */
  async execute(bytecode) {
    if (!Buffer.isBuffer(bytecode)) {
      bytecode = Buffer.from(bytecode);
    }

    this.reset();
    this.bytecode = bytecode;
    this.running = true;

    log(
      `${VM_ICON} Executing bytecode (${bytecode.length} bytes)`,
      LogLevel.DEBUG,
    );

    try {
      while (this.running && this.pc < bytecode.length) {
        await this.step();
      }

      return this.getResult();
    } catch (err) {
      this.stats.errorsEncountered++;
      log(`${VM_ICON} Execution error: ${err.message}`, LogLevel.ERROR);
      throw err;
    }
  }

  /**
   * Execute single instruction
   */
  async step() {
    if (this.pc >= this.bytecode.length) {
      this.running = false;
      return;
    }

    const opcode = this.bytecode[this.pc];
    this.pc++;

    this.stats.instructionsExecuted++;

    // Decode and execute instruction
    await this.executeInstruction(opcode);
  }

  /**
   * Execute single instruction by opcode
   */
  async executeInstruction(opcode) {
    // Control flow
    if (opcode <= 0x0f) {
      return this.executeControlFlow(opcode);
    }

    // System operations
    if (opcode >= 0x10 && opcode <= 0x2f) {
      return this.executeSystemOp(opcode);
    }

    // Data operations
    if (opcode >= 0x30 && opcode <= 0x4f) {
      return this.executeDataOp(opcode);
    }

    // Communication
    if (opcode >= 0x50 && opcode <= 0x6f) {
      return this.executeCommunicationOp(opcode);
    }

    // Templates
    if (opcode >= OpCode.TEMPLATE_START && opcode <= OpCode.TEMPLATE_END) {
      return this.expandTemplate(opcode);
    }

    // Macros
    if (opcode >= OpCode.MACRO_START && opcode <= OpCode.MACRO_END) {
      return this.executeMacro(opcode);
    }

    log(`${VM_ICON} Unknown opcode: 0x${opcode.toString(16)}`, LogLevel.WARN);
  }

  /**
   * Execute control flow instruction
   */
  async executeControlFlow(opcode) {
    switch (opcode) {
      case OpCode.NOP:
        // No operation
        break;

      case OpCode.HALT:
        this.running = false;
        break;

      case OpCode.JUMP:
        {
          const addr = this.readUInt16();
          this.pc = addr;
        }
        break;

      case OpCode.JUMP_IF:
        {
          const addr = this.readUInt16();
          const condition = this.pop();
          if (condition) {
            this.pc = addr;
          }
        }
        break;

      case OpCode.CALL:
        {
          const addr = this.readUInt16();
          if (this.callStack.length >= this.maxCallDepth) {
            throw new Error("Call stack overflow");
          }
          this.callStack.push(this.pc);
          this.pc = addr;
        }
        break;

      case OpCode.RETURN:
        if (this.callStack.length === 0) {
          this.running = false;
        } else {
          this.pc = this.callStack.pop();
        }
        break;

      case OpCode.LOOP:
        {
          const count = this.readUInt8();
          const addr = this.readUInt16();
          // Simple loop implementation
          for (let i = 0; i < count; i++) {
            const savedPc = this.pc;
            this.pc = addr;
            while (this.pc < savedPc) {
              await this.step();
            }
          }
        }
        break;
    }
  }

  /**
   * Execute system operation
   */
  async executeSystemOp(opcode) {
    const operation = {
      type: "system",
      opcode,
      timestamp: Date.now(),
    };

    switch (opcode) {
      case OpCode.DEPLOY:
        operation.action = "deploy";
        operation.project = this.readString();
        operation.environment = this.readString();
        break;

      case OpCode.STATUS:
        operation.action = "status";
        operation.target = this.readString();
        break;

      case OpCode.FIX:
        operation.action = "fix";
        operation.target = this.readString();
        break;

      case OpCode.RESTART:
        operation.action = "restart";
        operation.service = this.readString();
        break;

      case OpCode.LOGS:
        operation.action = "logs";
        operation.service = this.readString();
        operation.lines = this.readUInt8();
        break;

      case OpCode.EXEC:
        operation.action = "exec";
        operation.command = this.readString();
        break;

      default:
        operation.action = "unknown";
    }

    this.output.push(operation);
    this.emit("operation", operation);
  }

  /**
   * Execute data operation
   */
  async executeDataOp(opcode) {
    switch (opcode) {
      case OpCode.GET:
        {
          const key = this.readString();
          const value = this.context.get(key);
          this.push(value);
        }
        break;

      case OpCode.SET:
        {
          const key = this.readString();
          const value = this.pop();
          this.context.set(key, value);
        }
        break;

      case OpCode.PUSH:
        {
          const value = this.readValue();
          this.push(value);
        }
        break;

      case OpCode.POP:
        this.pop();
        break;

      case OpCode.LOAD:
        {
          const addr = this.readUInt16();
          const value = this.memory[addr];
          this.push(value);
        }
        break;

      case OpCode.STORE:
        {
          const addr = this.readUInt16();
          const value = this.pop();
          this.memory[addr] = value;
        }
        break;
    }
  }

  /**
   * Execute communication operation
   */
  async executeCommunicationOp(opcode) {
    const comm = {
      type: "communication",
      opcode,
      timestamp: Date.now(),
    };

    switch (opcode) {
      case OpCode.SEND:
        comm.action = "send";
        comm.recipient = this.readString();
        comm.message = this.pop();
        break;

      case OpCode.BROADCAST:
        comm.action = "broadcast";
        comm.message = this.pop();
        break;

      case OpCode.REPLY:
        comm.action = "reply";
        comm.message = this.pop();
        break;

      case OpCode.NOTIFY:
        comm.action = "notify";
        comm.message = this.readString();
        break;

      case OpCode.ACK:
        comm.action = "acknowledge";
        break;
    }

    this.output.push(comm);
    this.emit("communication", comm);
  }

  /**
   * Expand template to full message
   */
  async expandTemplate(templateId) {
    this.stats.templatesExpanded++;

    const template = {
      type: "template",
      id: templateId,
      timestamp: Date.now(),
    };

    this.output.push(template);
    this.emit("template", template);
  }

  /**
   * Execute custom macro
   */
  async executeMacro(macroId) {
    const macro = this.macros.get(macroId);

    if (!macro) {
      log(`${VM_ICON} Unknown macro: 0x${macroId.toString(16)}`, LogLevel.WARN);
      return;
    }

    this.stats.macrosExecuted++;

    // Execute macro bytecode
    const savedPc = this.pc;
    const savedBytecode = this.bytecode;

    await this.execute(macro.bytecode);

    this.pc = savedPc;
    this.bytecode = savedBytecode;
  }

  /**
   * Register custom macro
   */
  registerMacro(id, bytecode, metadata = {}) {
    if (id < OpCode.MACRO_START || id > OpCode.MACRO_END) {
      throw new Error(`Invalid macro ID: 0x${id.toString(16)}`);
    }

    this.macros.set(id, {
      id,
      bytecode: Buffer.isBuffer(bytecode) ? bytecode : Buffer.from(bytecode),
      ...metadata,
    });

    log(
      `${VM_ICON} Registered macro 0x${id.toString(16)}: ${metadata.name || "unnamed"}`,
      LogLevel.INFO,
    );
  }

  // ============================================================================
  // STACK OPERATIONS
  // ============================================================================

  push(value) {
    if (this.stack.length >= this.maxStackSize) {
      throw new Error("Stack overflow");
    }
    this.stack.push(value);
  }

  pop() {
    if (this.stack.length === 0) {
      throw new Error("Stack underflow");
    }
    return this.stack.pop();
  }

  peek() {
    return this.stack[this.stack.length - 1];
  }

  // ============================================================================
  // BYTECODE READING
  // ============================================================================

  readUInt8() {
    const value = this.bytecode.readUInt8(this.pc);
    this.pc += 1;
    return value;
  }

  readUInt16() {
    const value = this.bytecode.readUInt16BE(this.pc);
    this.pc += 2;
    return value;
  }

  readUInt32() {
    const value = this.bytecode.readUInt32BE(this.pc);
    this.pc += 4;
    return value;
  }

  readString() {
    const length = this.readUInt8();
    const str = this.bytecode.toString("utf8", this.pc, this.pc + length);
    this.pc += length;
    return str;
  }

  readValue() {
    const type = this.readUInt8();

    switch (type) {
      case 0x00:
        return null;
      case 0x01:
        return this.readUInt8();
      case 0x02:
        return this.readUInt16();
      case 0x03:
        return this.readUInt32();
      case 0x04:
        return this.readString();
      case 0x05:
        return true;
      case 0x06:
        return false;
      default:
        throw new Error(`Unknown value type: 0x${type.toString(16)}`);
    }
  }

  // ============================================================================
  // RESULTS
  // ============================================================================

  getResult() {
    return {
      output: this.output,
      stack: [...this.stack],
      context: Object.fromEntries(this.context),
      stats: this.stats,
    };
  }

  getStats() {
    return { ...this.stats };
  }
}

export default BytecodeVM;
