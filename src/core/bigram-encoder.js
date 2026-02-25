/**
 * MESHLANG BIGRAM ENCODER
 * ========================
 *
 * SMAZ2-inspired bigram + word compression for ultra-short messages.
 * Based on research by Salvatore Sanfilippo (antirez) for LoRa devices.
 *
 * Encoding scheme:
 * - Byte 0x00:          Literal escape (next byte is verbatim)
 * - Bytes 0x01-0x05:    1-5 verbatim bytes follow
 * - Byte 0x06:          Word from table follows (next byte = word ID)
 * - Byte 0x07:          Word from table + trailing space
 * - Byte 0x08:          Leading space + word from table
 * - Bytes 0x09-0x7F:    Literal ASCII (pass-through)
 * - Bytes 0x80-0xFF:    Bigram ID (0-127, maps to common 2-char pairs)
 *
 * This gives excellent compression for natural English text at the
 * byte level — complementing MeshLang's semantic compression.
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

// ─── Top 128 English bigrams by frequency ────────────────────────────
// Derived from large English corpora analysis. Each bigram is 2 chars.
// Index 0-127 maps to bytes 0x80-0xFF.
const BIGRAMS =
  "in" +
  "th" +
  "er" +
  "re" +
  "he" +
  "an" +
  "on" +
  "es" +
  "or" +
  "te" +
  "at" +
  "ti" +
  "st" +
  "en" +
  "nt" +
  "ar" +
  "to" +
  "al" +
  "it" +
  "is" +
  "ed" +
  "nd" +
  "ha" +
  "se" +
  "ou" +
  "le" +
  "ng" +
  "ne" +
  "de" +
  "io" +
  "ra" +
  "ic" +
  "li" +
  "of" +
  "as" +
  "et" +
  "ve" +
  "ta" +
  "si" +
  "la" +
  "el" +
  "ll" +
  "ca" +
  "ur" +
  "ri" +
  "ch" +
  "hi" +
  "di" +
  "ro" +
  "me" +
  "co" +
  "ce" +
  "ge" +
  "pe" +
  "ma" +
  "ec" +
  "om" +
  "ni" +
  "un" +
  "us" +
  "ac" +
  "ct" +
  "ad" +
  "lo" +
  "ow" +
  "os" +
  "fi" +
  "ep" +
  "tt" +
  "mi" +
  "op" +
  "ia" +
  "we" +
  "ag" +
  "ei" +
  "ry" +
  "ly" +
  "tu" +
  "ul" +
  "iv" +
  "im" +
  "ab" +
  "ty" +
  "wa" +
  "ig" +
  "ew" +
  "po" +
  "ot" +
  "ay" +
  "su" +
  "id" +
  "do" +
  "oo" +
  "ir" +
  "sp" +
  "pl" +
  "sc" +
  "wi" +
  "da" +
  "ut" +
  "ol" +
  "pa" +
  "be" +
  "no" +
  "fo" +
  "ie" +
  "em" +
  "mo" +
  "pr" +
  "ke" +
  "so" +
  "tr" +
  "wh" +
  "am" +
  "bl" +
  "sh" +
  "yo" +
  "nt" +
  "fe" +
  "up" +
  "il" +
  "ld" +
  "ea" +
  "ss" +
  "gu" +
  "rt" +
  "ap" +
  "ee";

// ─── 256 most common short words (len >= 4) ──────────────────────────
// Optimized for mesh/IoT/emergency/outdoor communication.
const WORDS = [
  // General high-frequency (0-63)
  "that",
  "this",
  "with",
  "from",
  "your",
  "have",
  "more",
  "will",
  "home",
  "about",
  "page",
  "just",
  "free",
  "other",
  "information",
  "time",
  "they",
  "site",
  "what",
  "which",
  "their",
  "been",
  "there",
  "only",
  "when",
  "contact",
  "here",
  "some",
  "also",
  "help",
  "than",
  "them",
  "first",
  "into",
  "over",
  "these",
  "like",
  "back",
  "people",
  "name",
  "know",
  "could",
  "make",
  "after",
  "year",
  "most",
  "good",
  "work",
  "each",
  "very",
  "need",
  "many",
  "does",
  "then",
  "well",
  "should",
  "even",
  "much",
  "said",
  "made",
  "were",
  "such",
  "long",
  "find",

  // Mesh/radio/tech (64-95)
  "mesh",
  "node",
  "radio",
  "signal",
  "channel",
  "network",
  "packet",
  "data",
  "send",
  "receive",
  "frequency",
  "power",
  "battery",
  "device",
  "firmware",
  "update",
  "connected",
  "offline",
  "online",
  "status",
  "message",
  "location",
  "latitude",
  "longitude",
  "altitude",
  "heading",
  "speed",
  "range",
  "hops",
  "link",
  "quality",
  "rssi",

  // Emergency/SAR/outdoor (96-143)
  "emergency",
  "urgent",
  "assist",
  "rescue",
  "injured",
  "trapped",
  "missing",
  "found",
  "safe",
  "danger",
  "warning",
  "evacuation",
  "shelter",
  "water",
  "food",
  "medical",
  "fire",
  "flood",
  "earthquake",
  "storm",
  "weather",
  "clear",
  "rain",
  "snow",
  "wind",
  "temperature",
  "visibility",
  "trail",
  "camp",
  "summit",
  "river",
  "bridge",
  "road",
  "blocked",
  "open",
  "closed",
  "checkpoint",
  "waypoint",
  "marker",
  "north",
  "south",
  "east",
  "west",
  "miles",
  "kilometers",
  "meters",
  "feet",

  // Actions/coordination (144-191)
  "moving",
  "stopped",
  "waiting",
  "returning",
  "arrived",
  "departed",
  "copy",
  "roger",
  "affirmative",
  "negative",
  "confirmed",
  "denied",
  "request",
  "approved",
  "standby",
  "proceed",
  "abort",
  "retry",
  "deploy",
  "active",
  "inactive",
  "complete",
  "failed",
  "success",
  "check",
  "verify",
  "report",
  "refresh",
  "alert",
  "notify",
  "position",
  "bearing",
  "distance",
  "estimated",
  "arrival",
  "team",
  "group",
  "base",
  "outpost",
  "station",
  "point",
  "area",
  "zone",
  "sector",
  "route",
  "path",
  "destination",
  "origin",

  // Time/conditions (192-223)
  "minutes",
  "hours",
  "today",
  "tonight",
  "tomorrow",
  "morning",
  "afternoon",
  "evening",
  "sunrise",
  "sunset",
  "daylight",
  "dark",
  "conditions",
  "severe",
  "moderate",
  "light",
  "heavy",
  "critical",
  "stable",
  "improving",
  "deteriorating",
  "unknown",
  "normal",
  "above",
  "below",
  "level",
  "current",
  "previous",
  "next",
  "available",
  "required",

  // System/technical (224-255)
  "server",
  "client",
  "service",
  "system",
  "error",
  "timeout",
  "connection",
  "disconnect",
  "reconnect",
  "restart",
  "reboot",
  "configure",
  "settings",
  "enabled",
  "disabled",
  "version",
  "running",
  "halted",
  "healthy",
  "degraded",
  "down",
  "operational",
  "bandwidth",
  "latency",
  "throughput",
  "uptime",
  "memory",
  "storage",
  "sensor",
  "reading",
  "threshold",
  "exceeded",
  "compass",
  "elevation",
];

// Build fast lookup structures
const BIGRAM_MAP = new Map();
for (let i = 0; i < BIGRAMS.length; i += 2) {
  BIGRAM_MAP.set(BIGRAMS.substring(i, i + 2), i / 2);
}

const WORD_MAP = new Map();
for (let i = 0; i < WORDS.length; i++) {
  WORD_MAP.set(WORDS[i], i);
}

/**
 * Compress a string using bigram + word encoding.
 * @param {string} input - Text to compress
 * @returns {Buffer} Compressed bytes
 */
export function bigramCompress(input) {
  const result = [];
  const lower = input.toLowerCase();
  let i = 0;

  while (i < lower.length) {
    // 1. Try to match a word (with space boundaries)
    let matched = false;
    // Skip leading space — encode it separately so word matching is clean
    if (lower[i] === " ") {
      result.push(0x20); // space as literal ASCII
      i++;
      continue;
    }
    if (i === 0 || lower[i - 1] === " ") {
      const remaining = lower.substring(i);
      for (let wlen = Math.min(remaining.length, 20); wlen >= 4; wlen--) {
        const candidate = remaining.substring(0, wlen);
        // Check word boundary at end
        if (
          wlen < remaining.length &&
          remaining[wlen] !== " " &&
          remaining[wlen] !== undefined
        ) {
          continue;
        }
        const wordIdx = WORD_MAP.get(candidate);
        if (wordIdx !== undefined) {
          const hasTrailingSpace =
            i + wlen < input.length && input[i + wlen] === " ";

          if (hasTrailingSpace) {
            result.push(0x07); // word + trailing space
            result.push(wordIdx);
            i += wlen + 1; // skip word + space
          } else {
            result.push(0x06); // just word
            result.push(wordIdx);
            i += wlen;
          }
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;

    // 2. Try to match a bigram
    if (i + 1 < lower.length) {
      const pair = lower.substring(i, i + 2);
      const bigramIdx = BIGRAM_MAP.get(pair);
      if (bigramIdx !== undefined) {
        result.push(0x80 + bigramIdx); // bigram byte
        i += 2;
        continue;
      }
    }

    // 3. Pass-through for safe ASCII (0x09-0x7F)
    const code = input.charCodeAt(i);
    if (
      code >= 0x09 &&
      code <= 0x7f &&
      code !== 0x06 &&
      code !== 0x07 &&
      code !== 0x08
    ) {
      result.push(code);
      i++;
      continue;
    }

    // 4. Escape sequence for bytes in 0x00-0x08 or >= 0x80
    // Collect up to 5 verbatim bytes
    const verbatimStart = i;
    const verbatim = [];
    while (i < input.length && verbatim.length < 5) {
      const c = input.charCodeAt(i);
      if (c >= 0x09 && c <= 0x7f && c !== 0x06 && c !== 0x07 && c !== 0x08)
        break;
      // Push raw UTF-8 bytes
      const bytes = Buffer.from(input[i], "utf8");
      for (const b of bytes) {
        if (verbatim.length >= 5) break;
        verbatim.push(b);
      }
      i++;
    }
    if (verbatim.length > 0) {
      result.push(verbatim.length); // 0x01-0x05 = verbatim count
      result.push(...verbatim);
    }
  }

  return Buffer.from(result);
}

/**
 * Decompress bigram + word encoded bytes back to string.
 * @param {Buffer} data - Compressed bytes
 * @returns {string} Decompressed text
 */
export function bigramDecompress(data) {
  if (!Buffer.isBuffer(data)) data = Buffer.from(data);
  const parts = [];
  let i = 0;

  while (i < data.length) {
    const byte = data[i];

    if (byte >= 0x80) {
      // Bigram
      const idx = (byte - 0x80) * 2;
      if (idx + 1 < BIGRAMS.length) {
        parts.push(BIGRAMS[idx], BIGRAMS[idx + 1]);
      }
      i++;
    } else if (byte === 0x06) {
      // Word
      i++;
      if (i < data.length) {
        const wordIdx = data[i];
        parts.push(WORDS[wordIdx] || "?");
        i++;
      }
    } else if (byte === 0x07) {
      // Word + trailing space
      i++;
      if (i < data.length) {
        const wordIdx = data[i];
        parts.push(WORDS[wordIdx] || "?", " ");
        i++;
      }
    } else if (byte === 0x08) {
      // Leading space + word
      i++;
      if (i < data.length) {
        const wordIdx = data[i];
        parts.push(" ", WORDS[wordIdx] || "?");
        i++;
      }
    } else if (byte >= 0x01 && byte <= 0x05) {
      // Verbatim bytes
      const count = byte;
      i++;
      const verbatimBytes = data.slice(i, i + count);
      parts.push(verbatimBytes.toString("utf8"));
      i += count;
    } else if (byte === 0x00) {
      // Single verbatim byte
      i++;
      if (i < data.length) {
        parts.push(String.fromCharCode(data[i]));
        i++;
      }
    } else {
      // Pass-through ASCII (0x09-0x7F)
      parts.push(String.fromCharCode(byte));
      i++;
    }
  }

  return parts.join("");
}

/**
 * Get the word table (for external use)
 */
export function getWordTable() {
  return [...WORDS];
}

/**
 * Get the bigram table (for external use)
 */
export function getBigramTable() {
  return BIGRAMS;
}

export default {
  bigramCompress,
  bigramDecompress,
  getWordTable,
  getBigramTable,
};
