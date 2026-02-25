/**
 * MeshLang Lightweight Logger
 * Replaces the external logger dependency with a minimal built-in.
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

export const LogLevel = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
};

const LEVEL_NAMES = ['DEBUG', 'INFO', 'WARN', 'ERROR'];

const configuredLevel = (() => {
  const env = typeof process !== 'undefined' && process.env?.MESHLANG_LOG_LEVEL;
  if (env && LogLevel[env.toUpperCase()] !== undefined) return LogLevel[env.toUpperCase()];
  return LogLevel.INFO;
})();

export function log(message, level = LogLevel.INFO) {
  if (level < configuredLevel) return;
  const tag = `[MESHLANG] [${LEVEL_NAMES[level] || 'INFO'}]`;
  if (level >= LogLevel.ERROR) return console.error(`${tag} ${message}`);
  if (level >= LogLevel.WARN) return console.warn(`${tag} ${message}`);
  console.log(`${tag} ${message}`);
}
