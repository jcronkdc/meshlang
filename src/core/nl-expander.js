/**
 * MESHLANG NATURAL LANGUAGE EXPANDER
 * ===================================
 *
 * Expands ultra-compact MeshLang bytecode into rich natural language.
 * The "AI co-processor" that makes mesh communication human-friendly.
 *
 * Expansion Strategy:
 * 1. Detect template IDs → expand to full sentences with context
 * 2. Detect opcodes → convert to human-readable descriptions
 * 3. Decompress word streams → reconstruct sentences
 * 4. Inject context variables (location, time, status, etc.)
 * 5. Generate natural, conversational output
 *
 * Result: 3-byte message → 200-word detailed response
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { OpCode, Template } from "./bytecode-vm.js";
import {
  getWordFromIndex,
  getTemplateExpansion,
  SENTENCE_TEMPLATES,
} from "./compression-dictionary.js";
import { bigramDecompress } from "./bigram-encoder.js";
import { log, LogLevel } from "../utils/logger.js";

const EXPANDER_ICON = "💬";

/**
 * Bytecode to Natural Language Expander
 */
export class NLExpander {
  constructor(options = {}) {
    this.context = new Map();
    this.verbosity = options.verbosity || "medium"; // short, medium, long

    // Default context
    this.context.set("TIMESTAMP", new Date().toLocaleString());
    this.context.set("NODE_ID", options.nodeId || "unknown");

    // Statistics
    this.stats = {
      expanded: 0,
      bytesReceived: 0,
      charactersGenerated: 0,
      templatesExpanded: 0,
    };

    log(
      `${EXPANDER_ICON} NL Expander initialized (verbosity: ${this.verbosity})`,
      LogLevel.INFO,
    );
  }

  /**
   * Expand bytecode to natural language
   * @param {Buffer} bytecode - Compiled bytecode
   * @param {object} additionalContext - Additional context variables
   * @returns {string} Expanded natural language text
   */
  expand(bytecode, additionalContext = {}) {
    if (!Buffer.isBuffer(bytecode)) {
      bytecode = Buffer.from(bytecode);
    }

    this.stats.bytesReceived += bytecode.length;

    // Update context
    for (const [key, value] of Object.entries(additionalContext)) {
      this.context.set(key, value);
    }

    // Update timestamp
    this.context.set("TIMESTAMP", new Date().toLocaleString());

    log(
      `${EXPANDER_ICON} Expanding bytecode (${bytecode.length} bytes)`,
      LogLevel.DEBUG,
    );

    // Check if it's a single-byte template
    if (bytecode.length === 1) {
      const byte = bytecode[0];

      // Template range
      if (byte >= OpCode.TEMPLATE_START && byte <= OpCode.TEMPLATE_END) {
        const expanded = this.expandTemplate(byte);
        this.stats.templatesExpanded++;
        this.stats.expanded++;
        this.stats.charactersGenerated += expanded.length;

        log(
          `${EXPANDER_ICON} Expanded template: ${bytecode.length} bytes → "${expanded.substring(0, 50)}..." (${expanded.length} chars)`,
          LogLevel.DEBUG,
        );

        return expanded;
      }
    }

    // Parse first byte to determine type
    const firstByte = bytecode[0];

    // Check if it's an opcode
    if (this.isOpcode(firstByte)) {
      const expanded = this.expandOpcode(bytecode);
      this.stats.expanded++;
      this.stats.charactersGenerated += expanded.length;

      log(
        `${EXPANDER_ICON} Expanded opcode: ${bytecode.length} bytes → "${expanded.substring(0, 50)}..." (${expanded.length} chars)`,
        LogLevel.DEBUG,
      );

      return expanded;
    }

    // Check if it's compressed text (word-level)
    if (firstByte === 0xff) {
      const expanded = this.expandCompressedText(bytecode);
      this.stats.expanded++;
      this.stats.charactersGenerated += expanded.length;

      log(
        `${EXPANDER_ICON} Expanded text: ${bytecode.length} bytes → "${expanded.substring(0, 50)}..." (${expanded.length} chars)`,
        LogLevel.DEBUG,
      );

      return expanded;
    }

    // Check if it's bigram-compressed text
    if (firstByte === 0xfe) {
      const expanded = bigramDecompress(bytecode.slice(1));
      this.stats.expanded++;
      this.stats.charactersGenerated += expanded.length;

      log(
        `${EXPANDER_ICON} Expanded bigram: ${bytecode.length} bytes → "${expanded.substring(0, 50)}..." (${expanded.length} chars)`,
        LogLevel.DEBUG,
      );

      return expanded;
    }

    // Unknown format
    log(
      `${EXPANDER_ICON} Unknown bytecode format: 0x${firstByte.toString(16)}`,
      LogLevel.WARN,
    );
    return "[Unable to decode message]";
  }

  /**
   * Expand template to natural language
   */
  expandTemplate(templateId) {
    const contextObj = Object.fromEntries(this.context);
    const expansion = getTemplateExpansion(
      templateId,
      this.verbosity,
      contextObj,
    );

    if (!expansion) {
      return this.generateDefaultExpansion(templateId);
    }

    return expansion;
  }

  /**
   * Expand opcode to natural language description
   */
  expandOpcode(bytecode) {
    const opcode = bytecode[0];
    let offset = 1;

    const readString = () => {
      const length = bytecode[offset++];
      const str = bytecode.toString("utf8", offset, offset + length);
      offset += length;
      return str;
    };

    const readUInt8 = () => {
      return bytecode[offset++];
    };

    switch (opcode) {
      case OpCode.DEPLOY: {
        const project = readString();
        const environment = readString();

        // Update context
        this.context.set("PROJECT", project);
        this.context.set("ENVIRONMENT", environment);

        return this.generateDeploymentMessage(project, environment);
      }

      case OpCode.STATUS: {
        const target = readString();
        return this.generateStatusMessage(target);
      }

      case OpCode.FIX: {
        const target = readString();
        return this.generateFixMessage(target);
      }

      case OpCode.RESTART: {
        const service = readString();
        return this.generateRestartMessage(service);
      }

      case OpCode.LOGS: {
        const service = readString();
        const lines = readUInt8();
        return this.generateLogsMessage(service, lines);
      }

      case OpCode.ACK:
        return this.expandTemplate(Template.ACK_RECEIVED);

      case OpCode.NOTIFY: {
        const message = readString();
        return this.generateNotificationMessage(message);
      }

      default:
        return `[System operation: ${this.getOpcodeName(opcode)}]`;
    }
  }

  /**
   * Expand compressed text
   */
  expandCompressedText(bytecode) {
    let offset = 1; // Skip 0xFF marker

    // Read word count
    const count = (bytecode[offset] << 8) | bytecode[offset + 1];
    offset += 2;

    const words = [];

    for (let i = 0; i < count; i++) {
      const byte = bytecode[offset++];

      if (byte === 0xff) {
        // Literal string follows - check for extended length
        let length = bytecode[offset++];

        if (length === 0xff) {
          // Extended length: next 2 bytes are the actual length
          length = (bytecode[offset] << 8) | bytecode[offset + 1];
          offset += 2;
        }

        const word = bytecode.toString("utf8", offset, offset + length);
        offset += length;
        words.push(word);
      } else {
        // Tier 1 word
        const word = getWordFromIndex(byte);
        if (word) {
          words.push(word);
        }
      }
    }

    return words.join(" ");
  }

  // ===========================================================================
  // MESSAGE GENERATORS
  // ===========================================================================

  generateDeploymentMessage(project, environment) {
    switch (this.verbosity) {
      case "short":
        return `Deploying ${project} to ${environment}`;

      case "medium":
        return `Initiating deployment of "${project}" to ${environment} environment. Status will be provided upon completion.`;

      case "long":
        return `Deployment sequence initiated for project "${project}" to ${environment} environment at ${this.context.get("TIMESTAMP")}. Build process started. Running pre-deployment checks. Estimated completion time: 5-10 minutes. You will receive a notification when deployment is complete with status and any relevant details.`;

      default:
        return `Deploying ${project} to ${environment}`;
    }
  }

  generateStatusMessage(target) {
    switch (this.verbosity) {
      case "short":
        return `Checking status of ${target}`;

      case "medium":
        return `Performing status check on ${target === "all" ? "all systems" : target}. Results will be available shortly.`;

      case "long":
        return `Comprehensive status check initiated for ${target === "all" ? "all monitored systems and services" : target} at ${this.context.get("TIMESTAMP")}. Gathering metrics including: uptime, resource utilization, error rates, and connectivity. Full report will be generated and transmitted upon completion. Please standby.`;

      default:
        return `Checking ${target}`;
    }
  }

  generateFixMessage(target) {
    switch (this.verbosity) {
      case "short":
        return `Fixing ${target}`;

      case "medium":
        return `Initiating auto-fix procedure for ${target}. Analyzing issues and applying corrections.`;

      case "long":
        return `Automated fix procedure started for ${target} at ${this.context.get("TIMESTAMP")}. Running diagnostics to identify root cause. Applying known fixes for common issues. Testing solutions. Will provide detailed report of actions taken and results upon completion.`;

      default:
        return `Fixing ${target}`;
    }
  }

  generateRestartMessage(service) {
    switch (this.verbosity) {
      case "short":
        return `Restarting ${service}`;

      case "medium":
        return `Restarting service: ${service}. Brief downtime expected.`;

      case "long":
        return `Service restart initiated for ${service} at ${this.context.get("TIMESTAMP")}. Gracefully shutting down existing processes. Waiting for clean shutdown. Starting fresh instances. Running health checks. Service should be fully operational within 30-60 seconds.`;

      default:
        return `Restarting ${service}`;
    }
  }

  generateLogsMessage(service, lines) {
    switch (this.verbosity) {
      case "short":
        return `Retrieving logs for ${service}`;

      case "medium":
        return `Fetching last ${lines} lines of logs for ${service}.`;

      case "long":
        return `Log retrieval request received for service ${service}. Accessing log files. Extracting most recent ${lines} entries. Filtering for relevant information. Logs will be formatted and transmitted in the next message. Timestamp range: last 24 hours.`;

      default:
        return `Getting logs for ${service}`;
    }
  }

  generateNotificationMessage(message) {
    switch (this.verbosity) {
      case "short":
        return message;

      case "medium":
        return `Notification: ${message}`;

      case "long":
        return `System notification received at ${this.context.get("TIMESTAMP")}: ${message}. This notification has been logged and relevant parties have been alerted. No action required unless explicitly stated.`;

      default:
        return message;
    }
  }

  generateDefaultExpansion(templateId) {
    return `[Template ${templateId}: Message received and acknowledged]`;
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  isOpcode(byte) {
    // Opcodes: 0x00-0x0F (control), 0x10-0x2F (system), 0x30-0x4F (data), 0x50-0x6F (comm)
    // Templates: 0x70-0x8F
    // Macros: 0x90-0xFF
    return (byte >= 0x00 && byte <= 0x6f) || (byte >= 0x90 && byte <= 0xfe);
  }

  getOpcodeName(opcode) {
    const names = {
      [OpCode.DEPLOY]: "DEPLOY",
      [OpCode.STATUS]: "STATUS",
      [OpCode.FIX]: "FIX",
      [OpCode.RESTART]: "RESTART",
      [OpCode.LOGS]: "LOGS",
      [OpCode.EXEC]: "EXEC",
      [OpCode.ACK]: "ACK",
      [OpCode.NOTIFY]: "NOTIFY",
    };
    return names[opcode] || `0x${opcode.toString(16)}`;
  }

  /**
   * Update context variable
   */
  setContext(key, value) {
    this.context.set(key, value);
  }

  /**
   * Get context variable
   */
  getContext(key) {
    return this.context.get(key);
  }

  /**
   * Set verbosity level
   */
  setVerbosity(level) {
    if (["short", "medium", "long"].includes(level)) {
      this.verbosity = level;
      log(`${EXPANDER_ICON} Verbosity set to: ${level}`, LogLevel.INFO);
    }
  }

  /**
   * Get expansion statistics
   */
  getStats() {
    const avgExpansionRatio =
      this.stats.bytesReceived > 0
        ? (this.stats.charactersGenerated / this.stats.bytesReceived).toFixed(1)
        : 0;

    return {
      ...this.stats,
      avgExpansionRatio: `${avgExpansionRatio}x`,
      avgBytesReceived: Math.round(
        this.stats.bytesReceived / Math.max(this.stats.expanded, 1),
      ),
      avgCharsGenerated: Math.round(
        this.stats.charactersGenerated / Math.max(this.stats.expanded, 1),
      ),
    };
  }
}

export default NLExpander;
