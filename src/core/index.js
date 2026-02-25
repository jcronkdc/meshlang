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
} from './compression-dictionary.js';

export { BytecodeVM, OpCode, Template } from './bytecode-vm.js';
export { NLCompiler } from './nl-compiler.js';
export { NLExpander } from './nl-expander.js';
export { MeshLangGateway } from './gateway.js';
export { MeshLangComplete } from './meshlang-complete.js';
