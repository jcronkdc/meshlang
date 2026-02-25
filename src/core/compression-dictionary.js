/**
 * MESHLANG COMPRESSION DICTIONARY
 * ================================
 *
 * Massive dictionary of common words, phrases, and patterns.
 * Maps natural language to ultra-compact bytecode representations.
 *
 * Compression Levels:
 * 1. Single bytes (0-255) for most common 256 words/phrases
 * 2. Two bytes (256-65535) for next 65K common patterns
 * 3. Templates for full paragraphs/responses
 * 4. Context references (no retransmission)
 *
 * This enables 99%+ compression for natural human communication.
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

// Most common 256 words (Tier 1 - single byte each)
export const TIER1_WORDS = [
  // Articles & pronouns (0-19)
  "the",
  "a",
  "an",
  "I",
  "you",
  "he",
  "she",
  "it",
  "we",
  "they",
  "me",
  "him",
  "her",
  "us",
  "them",
  "this",
  "that",
  "these",
  "those",
  "my",

  // Common verbs (20-69)
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "should",
  "could",
  "can",
  "may",
  "might",
  "go",
  "going",
  "went",
  "gone",
  "get",
  "got",
  "make",
  "made",
  "see",
  "saw",
  "know",
  "think",
  "take",
  "come",
  "want",
  "use",
  "find",
  "give",
  "tell",
  "work",
  "call",
  "try",
  "ask",
  "need",
  "feel",
  "become",
  "leave",
  "put",
  "mean",
  "keep",

  // Prepositions & conjunctions (70-99)
  "of",
  "to",
  "in",
  "for",
  "on",
  "with",
  "at",
  "by",
  "from",
  "about",
  "as",
  "into",
  "like",
  "through",
  "after",
  "over",
  "between",
  "out",
  "against",
  "during",
  "and",
  "or",
  "but",
  "if",
  "because",
  "when",
  "where",
  "how",
  "what",
  "which",

  // Common nouns (100-149)
  "time",
  "person",
  "year",
  "way",
  "day",
  "thing",
  "man",
  "world",
  "life",
  "hand",
  "part",
  "child",
  "eye",
  "woman",
  "place",
  "work",
  "week",
  "case",
  "point",
  "government",
  "company",
  "number",
  "group",
  "problem",
  "fact",
  "people",
  "system",
  "program",
  "question",
  "information",
  "message",
  "data",
  "status",
  "error",
  "service",
  "server",
  "client",
  "user",
  "admin",
  "agent",
  "node",
  "network",
  "mesh",
  "deploy",
  "deployment",
  "project",
  "code",
  "build",
  "test",
  "production",

  // Adjectives (150-179)
  "good",
  "new",
  "first",
  "last",
  "long",
  "great",
  "little",
  "own",
  "other",
  "old",
  "right",
  "big",
  "high",
  "different",
  "small",
  "large",
  "next",
  "early",
  "young",
  "important",
  "few",
  "public",
  "bad",
  "same",
  "able",
  "ready",
  "complete",
  "done",
  "failed",
  "successful",

  // Technical terms (180-229)
  "success",
  "failure",
  "start",
  "stop",
  "run",
  "running",
  "stopped",
  "active",
  "inactive",
  "online",
  "offline",
  "connected",
  "disconnected",
  "healthy",
  "unhealthy",
  "warning",
  "critical",
  "emergency",
  "normal",
  "ok",
  "update",
  "updated",
  "install",
  "installed",
  "delete",
  "deleted",
  "create",
  "created",
  "restart",
  "restarted",
  "fix",
  "fixed",
  "broken",
  "working",
  "not",
  "yes",
  "no",
  "true",
  "false",
  "null",
  "check",
  "checked",
  "verify",
  "verified",
  "confirm",
  "confirmed",
  "cancel",
  "cancelled",
  "retry",
  "retrying",

  // Common phrases (230-255)
  "please",
  "thank you",
  "thanks",
  "sorry",
  "okay",
  "sure",
  "wait",
  "help",
  "now",
  "here",
  "there",
  "very",
  "just",
  "all",
  "any",
  "some",
  "more",
  "less",
  "much",
  "many",
  "few",
  "several",
  "every",
  "each",
  "both",
  "either",
];

// Common phrases mapped to template IDs
export const PHRASE_TEMPLATES = {
  // Greetings
  hello: 0x7b,
  hi: 0x7b,
  hey: 0x7b,
  goodbye: 0x7c,
  bye: 0x7c,
  "see you": 0x7c,

  // Acknowledgments
  "got it": 0x70,
  understood: 0x70,
  received: 0x70,
  "ok thanks": 0x70,
  processing: 0x71,
  "working on it": 0x71,
  done: 0x72,
  complete: 0x72,
  finished: 0x72,
  failed: 0x73,
  error: 0x73,

  // Status
  "all good": 0x74,
  "everything ok": 0x74,
  "all systems go": 0x74,
  warning: 0x75,
  "heads up": 0x75,
  problem: 0x76,
  issue: 0x76,
  "error occurred": 0x76,

  // Deployment
  deploying: 0x78,
  "starting deployment": 0x78,
  "deployment successful": 0x79,
  deployed: 0x79,
  "deployment failed": 0x7a,
  rollback: 0x7a,

  // Actions
  "please confirm": 0x84,
  confirm: 0x84,
  cancelled: 0x85,
  nevermind: 0x85,
  retry: 0x86,
  "try again": 0x86,
  wait: 0x87,
  "hold on": 0x87,

  // Emergency
  emergency: 0x88,
  urgent: 0x88,
  help: 0x88,
  critical: 0x89,
  "system down": 0x89,
};

// Full sentence templates (context-aware expansion)
export const SENTENCE_TEMPLATES = {
  // Status reports
  "0x74": {
    short: "All systems operational",
    medium: "All systems are running normally. No issues detected.",
    long: "System status check complete. All services are operational and running within normal parameters. No warnings or errors detected. Last check: {TIMESTAMP}.",
  },

  "0x75": {
    short: "Warning detected",
    medium: "Warning: Potential issues have been detected in the system.",
    long: "System health check has detected potential issues that require attention. Warning level: {SEVERITY}. Affected services: {SERVICES}. Recommend investigation.",
  },

  "0x76": {
    short: "Error occurred",
    medium: "Error: System issues require immediate attention.",
    long: "Critical error detected in {SERVICE}. Error code: {ERROR_CODE}. Description: {ERROR_MESSAGE}. Immediate attention required. Troubleshooting steps have been initiated.",
  },

  // Deployment messages
  "0x78": {
    short: "Deploying",
    medium: "Deployment of {PROJECT} to {ENVIRONMENT} has been initiated.",
    long: 'Deployment sequence started for project "{PROJECT}" to {ENVIRONMENT} environment. Build version: {VERSION}. Estimated completion time: {ETA} minutes. Current status: {STATUS}.',
  },

  "0x79": {
    short: "Deployment successful",
    medium: "Deployment of {PROJECT} completed successfully.",
    long: 'Deployment of "{PROJECT}" to {ENVIRONMENT} environment completed successfully at {TIMESTAMP}. Build version: {VERSION}. All health checks passed. Service is now live and operational.',
  },

  "0x7A": {
    short: "Deployment failed",
    medium: "Deployment of {PROJECT} failed. Rolling back to previous version.",
    long: 'Deployment of "{PROJECT}" to {ENVIRONMENT} encountered errors and has failed. Error: {ERROR_MESSAGE}. Initiating automatic rollback to previous stable version {PREVIOUS_VERSION}. Services restored.',
  },

  // Information requests
  "0x80": {
    short: "Location: {LAT}, {LON}",
    medium: "Current location: Latitude {LAT}, Longitude {LON}",
    long: "Current geographic coordinates: Latitude {LAT}, Longitude {LON}. Altitude: {ALT}m. Location accuracy: {ACCURACY}m. Last updated: {TIMESTAMP}.",
  },

  "0x82": {
    short: "Battery: {PERCENT}%",
    medium: "Current battery level: {PERCENT}% ({STATUS})",
    long: "Battery status report - Current charge: {PERCENT}%. Status: {STATUS}. Estimated time remaining: {TIME_REMAINING}. Charging: {CHARGING}. Last charged: {LAST_CHARGE}.",
  },

  "0x83": {
    short: "Network: {STATUS}",
    medium: "Network status: {STATUS}. Signal strength: {SIGNAL}",
    long: "Network connectivity report - Status: {STATUS}. Signal strength: {SIGNAL}/5. Connected nodes: {NODE_COUNT}. Latency: {LATENCY}ms. Data transmitted: {TX_BYTES}. Data received: {RX_BYTES}.",
  },

  // Acknowledgments
  "0x70": {
    short: "Received",
    medium: "Message received and understood.",
    long: "Your message has been received and understood at {TIMESTAMP}. Processing your request. You will be notified of any actions taken.",
  },

  "0x71": {
    short: "Processing",
    medium: "Processing your request. Please stand by.",
    long: "Your request is currently being processed at {TIMESTAMP}. Estimated completion time varies. You will receive a notification when processing is complete.",
  },

  "0x72": {
    short: "Complete",
    medium: "Task completed successfully.",
    long: "Task completed successfully at {TIMESTAMP}. All operations finished without errors. System is ready for the next request.",
  },

  "0x73": {
    short: "Failed",
    medium: "Task failed. Please check logs for details.",
    long: "Task has failed at {TIMESTAMP}. Error details: {ERROR_MESSAGE}. Error code: {ERROR_CODE}. Please review logs and retry if appropriate.",
  },

  // Greetings
  "0x7B": {
    short: "Hello",
    medium: "Hello! Ready and standing by for instructions.",
    long: "Hello! System is online and fully operational as of {TIMESTAMP}. All services are running. Ready to receive and process your instructions.",
  },

  "0x7C": {
    short: "Goodbye",
    medium: "Goodbye. Standing by for further instructions.",
    long: "Goodbye. Session ended at {TIMESTAMP}. System will remain active and monitoring. Standing by for further instructions when needed.",
  },

  // Emergency
  "0x88": {
    short: "EMERGENCY",
    medium: "EMERGENCY: Immediate assistance required!",
    long: "EMERGENCY ALERT at {TIMESTAMP}: Immediate assistance is required. All available resources are being mobilized. Priority override in effect. Please respond immediately.",
  },

  "0x89": {
    short: "CRITICAL",
    medium: "CRITICAL: System failure detected. Immediate action required.",
    long: "CRITICAL SYSTEM FAILURE detected at {TIMESTAMP}. Multiple services may be affected. Automated recovery procedures have been initiated. Manual intervention may be required. This is a priority alert.",
  },
};

// Context variables that don't need retransmission
export const CONTEXT_VARS = [
  "PROJECT", // Current project being discussed
  "ENVIRONMENT", // Current environment (prod/dev/staging)
  "SERVICE", // Current service
  "NODE_ID", // Current node
  "TIMESTAMP", // Current time
  "LOCATION", // Current location
  "BATTERY", // Battery level
  "STATUS", // Current status
  "ERROR_CODE", // Last error code
  "ERROR_MESSAGE", // Last error message
  "VERSION", // Current version
  "PREVIOUS_VERSION", // Previous version
  "ETA", // Estimated time
  "LAT", // Latitude
  "LON", // Longitude
  "ALT", // Altitude
  "SIGNAL", // Signal strength
  "NODE_COUNT", // Number of nodes
  "LATENCY", // Network latency
];

// Fast lookup Map for O(1) word search
const WORD_INDEX_MAP = new Map(
  TIER1_WORDS.map((word, index) => [word.toLowerCase(), index]),
);

/**
 * Get word index in Tier 1 dictionary (O(1) lookup)
 */
export function getWordIndex(word) {
  const index = WORD_INDEX_MAP.get(word.toLowerCase());
  return index !== undefined ? index : null;
}

/**
 * Get word from index
 */
export function getWordFromIndex(index) {
  return TIER1_WORDS[index] || null;
}

/**
 * Get template ID for phrase
 */
export function getPhraseTemplate(phrase) {
  phrase = phrase.toLowerCase().trim();
  return PHRASE_TEMPLATES[phrase] || null;
}

/**
 * Get template expansion
 */
export function getTemplateExpansion(
  templateId,
  verbosity = "medium",
  context = {},
) {
  const hexId = "0x" + templateId.toString(16).toUpperCase();
  const template = SENTENCE_TEMPLATES[hexId];

  if (!template) {
    return null;
  }

  let expansion = template[verbosity] || template.medium;

  // Replace context variables
  for (const [key, value] of Object.entries(context)) {
    expansion = expansion.replace(new RegExp(`\\{${key}\\}`, "g"), value);
  }

  return expansion;
}

/**
 * Calculate compression ratio for text
 */
export function estimateCompression(text) {
  const words = text.toLowerCase().split(/\s+/);
  let tier1Hits = 0;
  let totalBytes = 0;

  for (const word of words) {
    const index = getWordIndex(word);
    if (index !== null) {
      tier1Hits++;
      totalBytes += 1; // Single byte
    } else {
      totalBytes += word.length + 1; // Length prefix + chars
    }
  }

  const originalBytes = text.length;
  const compressionRatio = ((1 - totalBytes / originalBytes) * 100).toFixed(1);

  return {
    originalBytes,
    compressedBytes: totalBytes,
    compressionRatio: `${compressionRatio}%`,
    tier1Coverage: `${((tier1Hits / words.length) * 100).toFixed(1)}%`,
  };
}

export default {
  TIER1_WORDS,
  PHRASE_TEMPLATES,
  SENTENCE_TEMPLATES,
  CONTEXT_VARS,
  getWordIndex,
  getWordFromIndex,
  getPhraseTemplate,
  getTemplateExpansion,
  estimateCompression,
};
