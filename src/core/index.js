/**
 * MeshLang Core - Barrel Export
 * @license MIT
 */

export {
  TIER1_WORDS,
  PHRASE_TEMPLATES,
  SENTENCE_TEMPLATES,
  CONTEXT_VARS,
  getWordIndex,
  getWordFromIndex,
  getPhraseTemplate,
  getTemplateExpansion,
  estimateCompression,
} from "./compression-dictionary.js";

export { BytecodeVM, OpCode, Template } from "./bytecode-vm.js";
export { NLCompiler } from "./nl-compiler.js";
export { NLExpander } from "./nl-expander.js";
export { MeshLangGateway } from "./gateway.js";
export { MeshLangComplete } from "./meshlang-complete.js";
export {
  bigramCompress,
  bigramDecompress,
  getWordTable,
  getBigramTable,
} from "./bigram-encoder.js";
export {
  MAX_PAYLOAD_BYTES,
  MAX_ENCRYPTED_BYTES,
  EFFECTIVE_PAYLOAD,
  HEADER_OVERHEAD,
  PortNum,
  ModemPreset,
  MeshtasticPriority,
  HopLimit,
  PacketFlags,
  MESHLANG_VERSION,
  analyzePacketFit,
  estimateAirtime,
  createPacketHeader,
  parsePacketHeader,
} from "./meshtastic.js";
