/**
 * MESHLANG NATURAL LANGUAGE COMPILER
 * ===================================
 *
 * Compiles natural language text into ultra-compact MeshLang bytecode.
 *
 * Compilation Strategy (layered, picks smallest output):
 * 1. Detect common phrases → template IDs (1 byte)
 * 2. Detect commands/operations → opcodes (3-15 bytes)
 * 3. Try word-level dictionary compression (1 byte per known word)
 * 4. Try SMAZ2-inspired bigram compression (best for arbitrary text)
 * 5. Pick whichever encoding produces the smallest output
 *
 * The bigram layer (inspired by antirez's SMAZ2 for LoRa) gives
 * 40-55% compression on arbitrary English text, ensuring even
 * unknown vocabulary compresses well.
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { OpCode, Template } from "./bytecode-vm.js";
import {
  getWordIndex,
  getPhraseTemplate,
  TIER1_WORDS,
  PHRASE_TEMPLATES,
  CONTEXT_VARS,
} from "./compression-dictionary.js";
import { bigramCompress } from "./bigram-encoder.js";
import { log, LogLevel } from "../utils/logger.js";

const COMPILER_ICON = "📝";

/**
 * Natural Language to Bytecode Compiler
 */
export class NLCompiler {
  constructor(options = {}) {
    this.context = new Map();
    this.verbosity = options.verbosity || "medium"; // short, medium, long

    // Statistics
    this.stats = {
      compiled: 0,
      originalBytes: 0,
      compiledBytes: 0,
      templatesUsed: 0,
      tier1WordsUsed: 0,
      bigramUsed: 0,
      commandsUsed: 0,
    };

    log(`${COMPILER_ICON} NL Compiler initialized`, LogLevel.INFO);
  }

  /**
   * Compile natural language text to bytecode
   * @param {string} text - Natural language input
   * @param {object} context - Context variables
   * @returns {Buffer} Compiled bytecode
   */
  compile(text, context = {}) {
    const originalBytes = Buffer.byteLength(text, "utf8");
    this.stats.originalBytes += originalBytes;

    // Update context
    for (const [key, value] of Object.entries(context)) {
      this.context.set(key, value);
    }

    log(
      `${COMPILER_ICON} Compiling: "${text.substring(0, 50)}..."`,
      LogLevel.DEBUG,
    );

    // Compilation pipeline
    const bytecode = [];

    // 1. Try to match full phrases to templates
    const templateMatch = this.matchTemplate(text);
    if (templateMatch) {
      bytecode.push(templateMatch.templateId);
      this.stats.templatesUsed++;
      this.stats.compiled++;

      const compiled = Buffer.from(bytecode);
      this.stats.compiledBytes += compiled.length;

      log(
        `${COMPILER_ICON} Compiled via template: ${originalBytes} → ${compiled.length} bytes (${this.getCompressionRatio(originalBytes, compiled.length)}%)`,
        LogLevel.DEBUG,
      );

      return compiled;
    }

    // 2. Detect commands/operations
    const command = this.detectCommand(text);
    if (command) {
      this.compileCommand(command, bytecode);
      this.stats.compiled++;

      const compiled = Buffer.from(bytecode);
      this.stats.compiledBytes += compiled.length;

      log(
        `${COMPILER_ICON} Compiled as command: ${originalBytes} → ${compiled.length} bytes (${this.getCompressionRatio(originalBytes, compiled.length)}%)`,
        LogLevel.DEBUG,
      );

      return compiled;
    }

    // 3. Dual-path text compression: try both word-level and bigram, pick smallest
    const wordPath = [];
    this.compileText(text, wordPath);
    const wordResult = Buffer.from(wordPath);

    // 4. Bigram compression (SMAZ2-inspired)
    const bigramPrefix = Buffer.from([0xfe]); // Bigram marker
    const bigramBody = bigramCompress(text);
    const bigramResult = Buffer.concat([bigramPrefix, bigramBody]);

    // Pick the smallest
    let compiled;
    if (bigramResult.length < wordResult.length) {
      compiled = bigramResult;
      this.stats.bigramUsed++;
      log(
        `${COMPILER_ICON} Compiled via bigram: ${originalBytes} → ${compiled.length} bytes (${this.getCompressionRatio(originalBytes, compiled.length)}%)`,
        LogLevel.DEBUG,
      );
    } else {
      compiled = wordResult;
      log(
        `${COMPILER_ICON} Compiled via words: ${originalBytes} → ${compiled.length} bytes (${this.getCompressionRatio(originalBytes, compiled.length)}%)`,
        LogLevel.DEBUG,
      );
    }

    this.stats.compiled++;
    this.stats.compiledBytes += compiled.length;
    return compiled;
  }

  /**
   * Try to match text to a template
   */
  matchTemplate(text) {
    const normalized = text.toLowerCase().trim();

    // Check phrase templates
    const templateId = getPhraseTemplate(normalized);
    if (templateId) {
      return { templateId, type: "phrase" };
    }

    // Check for common patterns
    if (this.matchesPattern(normalized, /^(ok|okay|got it|understood)$/)) {
      return { templateId: Template.ACK_RECEIVED, type: "acknowledgment" };
    }

    if (this.matchesPattern(normalized, /^(deploying|starting deployment)/)) {
      return { templateId: Template.DEPLOY_START, type: "deployment" };
    }

    if (
      this.matchesPattern(
        normalized,
        /^(deployment (successful|complete|done))/,
      )
    ) {
      return { templateId: Template.DEPLOY_SUCCESS, type: "deployment" };
    }

    if (this.matchesPattern(normalized, /^(deployment failed|rollback)/)) {
      return { templateId: Template.DEPLOY_FAILED, type: "deployment" };
    }

    if (
      this.matchesPattern(normalized, /^(all good|everything.*ok|status.*good)/)
    ) {
      return { templateId: Template.STATUS_OK, type: "status" };
    }

    if (this.matchesPattern(normalized, /^(error|problem|issue)/)) {
      return { templateId: Template.ERROR, type: "error" };
    }

    // Emergency/outdoor patterns
    if (this.matchesPattern(normalized, /^(sos|mayday|need rescue)/)) {
      return { templateId: Template.EMERGENCY, type: "emergency" };
    }

    if (
      this.matchesPattern(
        normalized,
        /^(i'?m (ok|safe|fine)|we'?re (ok|safe|fine)|all safe)/,
      )
    ) {
      return { templateId: Template.STATUS_OK, type: "status" };
    }

    if (
      this.matchesPattern(
        normalized,
        /^(copy that|copy|roger|roger that|10-4|wilco)/,
      )
    ) {
      return { templateId: Template.ACK_RECEIVED, type: "acknowledgment" };
    }

    if (
      this.matchesPattern(
        normalized,
        /^(heading (back|home|out)|on my way|en route|moving out)/,
      )
    ) {
      return { templateId: Template.ACK_PROCESSING, type: "acknowledgment" };
    }

    if (
      this.matchesPattern(
        normalized,
        /^(arrived|made it|at (camp|base|checkpoint|destination)|here now)/,
      )
    ) {
      return { templateId: Template.ACK_COMPLETE, type: "acknowledgment" };
    }

    return null;
  }

  /**
   * Detect if text is a command
   */
  detectCommand(text) {
    const normalized = text.toLowerCase().trim();

    // Deploy patterns
    if (this.matchesPattern(normalized, /deploy\s+(\S+)/)) {
      const match = normalized.match(/deploy\s+(\S+)(?:\s+to\s+(\S+))?/);
      return {
        opcode: OpCode.DEPLOY,
        project: match[1],
        environment: match[2] || "production",
      };
    }

    // Status patterns
    if (this.matchesPattern(normalized, /status|check/)) {
      const match = normalized.match(/(?:status|check)\s+(?:of\s+)?(\S+)/);
      return {
        opcode: OpCode.STATUS,
        target: match ? match[1] : "all",
      };
    }

    // Fix patterns
    if (this.matchesPattern(normalized, /fix|repair/)) {
      const match = normalized.match(/(?:fix|repair)\s+(\S+)/);
      return {
        opcode: OpCode.FIX,
        target: match ? match[1] : "all",
      };
    }

    // Restart patterns
    if (this.matchesPattern(normalized, /restart|reboot/)) {
      const match = normalized.match(/(?:restart|reboot)\s+(\S+)/);
      return {
        opcode: OpCode.RESTART,
        service: match ? match[1] : "all",
      };
    }

    // Logs patterns
    if (this.matchesPattern(normalized, /logs|show logs/)) {
      const match = normalized.match(
        /(?:logs|show logs)\s+(?:for\s+)?(\S+)(?:\s+(\d+))?/,
      );
      return {
        opcode: OpCode.LOGS,
        service: match ? match[1] : "all",
        lines: match && match[2] ? parseInt(match[2]) : 50,
      };
    }

    return null;
  }

  /**
   * Compile command to bytecode
   */
  compileCommand(command, bytecode) {
    bytecode.push(command.opcode);

    switch (command.opcode) {
      case OpCode.DEPLOY:
        this.writeString(bytecode, command.project);
        this.writeString(bytecode, command.environment);
        this.context.set("PROJECT", command.project);
        this.context.set("ENVIRONMENT", command.environment);
        break;

      case OpCode.STATUS:
        this.writeString(bytecode, command.target);
        break;

      case OpCode.FIX:
        this.writeString(bytecode, command.target);
        break;

      case OpCode.RESTART:
        this.writeString(bytecode, command.service);
        break;

      case OpCode.LOGS:
        this.writeString(bytecode, command.service);
        bytecode.push(command.lines);
        break;
    }
  }

  /**
   * Compile text using word-level compression
   */
  compileText(text, bytecode) {
    // Indicate this is compressed text (special marker)
    bytecode.push(0xff); // Extended opcode: compressed text

    const words = text.split(/\s+/);
    const compressed = [];

    for (const word of words) {
      const index = getWordIndex(word);

      if (index !== null) {
        // Tier 1 word - single byte
        compressed.push(index);
        this.stats.tier1WordsUsed++;
      } else {
        // Unknown word - store literally with length prefix
        compressed.push(0xff); // Marker for literal string
        this.writeString(compressed, word);
      }
    }

    // Write compressed word count and data
    this.writeUInt16(bytecode, compressed.length);
    bytecode.push(...compressed);
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  matchesPattern(text, pattern) {
    return pattern.test(text);
  }

  writeString(bytecode, str) {
    // Convert string to UTF-8 bytes properly (handles emojis, Unicode, etc.)
    const strBuffer = Buffer.from(str, "utf8");
    const length = strBuffer.length;

    // Use 2 bytes for length if > 255 (extended length prefix)
    if (length > 255) {
      bytecode.push(0xff); // Extended length marker
      bytecode.push((length >> 8) & 0xff);
      bytecode.push(length & 0xff);
    } else {
      bytecode.push(length);
    }

    // Push each UTF-8 byte (not UTF-16 code units!)
    for (let i = 0; i < strBuffer.length; i++) {
      bytecode.push(strBuffer[i]);
    }
  }

  writeUInt16(bytecode, value) {
    bytecode.push((value >> 8) & 0xff);
    bytecode.push(value & 0xff);
  }

  getCompressionRatio(original, compressed) {
    return ((1 - compressed / original) * 100).toFixed(1);
  }

  /**
   * Get compilation statistics
   */
  getStats() {
    const avgCompression =
      this.stats.originalBytes > 0
        ? this.getCompressionRatio(
            this.stats.originalBytes,
            this.stats.compiledBytes,
          )
        : 0;

    return {
      ...this.stats,
      avgCompression: `${avgCompression}%`,
      avgOriginalSize: Math.round(
        this.stats.originalBytes / Math.max(this.stats.compiled, 1),
      ),
      avgCompiledSize: Math.round(
        this.stats.compiledBytes / Math.max(this.stats.compiled, 1),
      ),
    };
  }

  /**
   * Compile with full Meshtastic packet framing.
   * Returns a buffer ready to be sent as Data.payload on a Meshtastic radio.
   * @param {string} text - Natural language input
   * @param {object} context - Context variables
   * @returns {Buffer} Framed MeshLang packet
   */
  compileForMeshtastic(text, context = {}) {
    const payload = this.compile(text, context);

    // Determine flags
    let flags = 0x00;
    if (payload[0] === 0xfe) flags |= 0x04; // IS_COMPRESSED (bigram)

    // Verbosity hint
    const verbMap = { short: 0x00, medium: 0x10, long: 0x20 };
    flags |= verbMap[this.verbosity] || 0x10;

    // [VERSION:1][FLAGS:1][PAYLOAD...]
    const header = Buffer.from([0x01, flags]);
    return Buffer.concat([header, payload]);
  }
}

export default NLCompiler;
