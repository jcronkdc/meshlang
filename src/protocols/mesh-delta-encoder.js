/**
 * MESH DELTA ENCODER
 * ==================
 *
 * Delta encoding for AI agent state synchronization over mesh networks.
 * Only transmits changes (deltas) rather than full state snapshots.
 *
 *
 * Features:
 * - Efficient delta calculation for objects/arrays
 * - Patch application with conflict detection
 * - Vector clock support for distributed synchronization
 * - Small delta size (perfect for LoRa constraints)
 *
 * Delta Format:
 * {
 *   version: vector_clock,
 *   ops: [
 *     { op: 'set', path: ['key'], value: 'new' },
 *     { op: 'delete', path: ['key'] },
 *     { op: 'push', path: ['array'], value: item },
 *     { op: 'splice', path: ['array'], index: 0, count: 1 }
 *   ]
 * }
 *
 * @author Justin Cronk
 * @license MIT
 * @copyright © 2025 Justin Cronk. MIT License.
 */

import { log, LogLevel } from "../utils/logger.js";

const DELTA_ICON = "🔄";

// Operation types
export const DeltaOp = {
  SET: "set",
  DELETE: "delete",
  PUSH: "push",
  SPLICE: "splice",
  INCREMENT: "inc",
};

export class MeshDeltaEncoder {
  constructor(options = {}) {
    this.nodeId = options.nodeId || "unknown";
    this.enableVectorClocks = options.enableVectorClocks !== false;

    // State tracking
    this.lastStates = new Map(); // stateId -> last known state
    this.vectorClocks = new Map(); // stateId -> { nodeId: version }

    // Statistics
    this.stats = {
      deltasCreated: 0,
      deltasApplied: 0,
      conflicts: 0,
      bytesFullState: 0,
      bytesDelta: 0,
    };

    log(
      `${DELTA_ICON} Delta Encoder initialized (node: ${this.nodeId})`,
      LogLevel.INFO,
    );
  }

  // ===========================================================================
  // DELTA CREATION
  // ===========================================================================

  /**
   * Create delta between old and new state
   * @param {string} stateId - Unique identifier for this state
   * @param {object} newState - New state
   * @param {object} oldState - Previous state (optional, will use cached if available)
   * @returns {object} Delta object
   */
  createDelta(stateId, newState, oldState = null) {
    // Use cached old state if not provided
    if (!oldState) {
      oldState = this.lastStates.get(stateId) || {};
    }

    // Calculate operations
    const ops = this.diffObjects(oldState, newState, []);

    // Create delta
    const delta = {
      stateId,
      ops,
      timestamp: Date.now(),
    };

    // Add vector clock if enabled
    if (this.enableVectorClocks) {
      delta.vectorClock = this.incrementVectorClock(stateId);
    }

    // Cache new state
    this.lastStates.set(stateId, this.deepClone(newState));

    // Update stats
    this.stats.deltasCreated++;
    this.stats.bytesFullState += Buffer.byteLength(JSON.stringify(newState));
    this.stats.bytesDelta += Buffer.byteLength(JSON.stringify(delta));

    log(
      `${DELTA_ICON} Created delta for ${stateId} with ${ops.length} operations (${this.getSavings()}% smaller)`,
      LogLevel.DEBUG,
    );

    return delta;
  }

  /**
   * Diff two objects and generate operations
   */
  diffObjects(oldObj, newObj, path) {
    const ops = [];

    // Handle null/undefined
    if (oldObj === newObj) return ops;
    if (oldObj == null && newObj != null) {
      ops.push({ op: DeltaOp.SET, path, value: newObj });
      return ops;
    }
    if (newObj == null && oldObj != null) {
      ops.push({ op: DeltaOp.DELETE, path });
      return ops;
    }

    // Handle primitives
    if (typeof newObj !== "object" || typeof oldObj !== "object") {
      if (oldObj !== newObj) {
        ops.push({ op: DeltaOp.SET, path, value: newObj });
      }
      return ops;
    }

    // Handle arrays
    if (Array.isArray(newObj) && Array.isArray(oldObj)) {
      return this.diffArrays(oldObj, newObj, path);
    }

    // Handle objects
    const oldKeys = new Set(Object.keys(oldObj));
    const newKeys = new Set(Object.keys(newObj));

    // Check for changed/new keys
    for (const key of newKeys) {
      if (!oldKeys.has(key)) {
        // New key
        ops.push({ op: DeltaOp.SET, path: [...path, key], value: newObj[key] });
      } else if (!this.deepEqual(oldObj[key], newObj[key])) {
        // Changed key - recurse
        ops.push(...this.diffObjects(oldObj[key], newObj[key], [...path, key]));
      }
    }

    // Check for deleted keys
    for (const key of oldKeys) {
      if (!newKeys.has(key)) {
        ops.push({ op: DeltaOp.DELETE, path: [...path, key] });
      }
    }

    return ops;
  }

  /**
   * Diff arrays (optimized for common patterns)
   */
  diffArrays(oldArr, newArr, path) {
    const ops = [];

    // Special case: array push (common for logs, events)
    if (newArr.length > oldArr.length) {
      const allOldMatch = oldArr.every((item, i) =>
        this.deepEqual(item, newArr[i]),
      );
      if (allOldMatch) {
        // Just appended items
        for (let i = oldArr.length; i < newArr.length; i++) {
          ops.push({ op: DeltaOp.PUSH, path, value: newArr[i] });
        }
        return ops;
      }
    }

    // Special case: array truncation
    if (newArr.length < oldArr.length) {
      const allNewMatch = newArr.every((item, i) =>
        this.deepEqual(item, oldArr[i]),
      );
      if (allNewMatch) {
        // Just removed items from end
        ops.push({
          op: DeltaOp.SPLICE,
          path,
          index: newArr.length,
          count: oldArr.length - newArr.length,
        });
        return ops;
      }
    }

    // General case: item-by-item diff
    const maxLen = Math.max(oldArr.length, newArr.length);
    for (let i = 0; i < maxLen; i++) {
      if (i >= oldArr.length) {
        // New item
        ops.push({ op: DeltaOp.SET, path: [...path, i], value: newArr[i] });
      } else if (i >= newArr.length) {
        // Deleted item
        ops.push({ op: DeltaOp.DELETE, path: [...path, i] });
      } else if (!this.deepEqual(oldArr[i], newArr[i])) {
        // Changed item
        ops.push(...this.diffObjects(oldArr[i], newArr[i], [...path, i]));
      }
    }

    return ops;
  }

  // ===========================================================================
  // DELTA APPLICATION
  // ===========================================================================

  /**
   * Apply delta to state
   * @param {object} state - Current state
   * @param {object} delta - Delta to apply
   * @returns {object} New state with delta applied
   */
  applyDelta(state, delta) {
    // Clone state to avoid mutations
    const newState = this.deepClone(state);

    // Check vector clock for conflicts
    if (this.enableVectorClocks && delta.vectorClock) {
      const conflict = this.detectConflict(delta.stateId, delta.vectorClock);
      if (conflict) {
        log(
          `${DELTA_ICON} Conflict detected for ${delta.stateId} - ${conflict}`,
          LogLevel.WARN,
        );
        this.stats.conflicts++;
        // Could implement conflict resolution strategy here
      }

      // Update vector clock
      this.mergeVectorClock(delta.stateId, delta.vectorClock);
    }

    // Apply each operation
    for (const op of delta.ops) {
      this.applyOperation(newState, op);
    }

    // Cache new state
    this.lastStates.set(delta.stateId, this.deepClone(newState));

    this.stats.deltasApplied++;

    log(
      `${DELTA_ICON} Applied delta to ${delta.stateId} (${delta.ops.length} operations)`,
      LogLevel.DEBUG,
    );

    return newState;
  }

  /**
   * Apply single operation to state
   */
  applyOperation(state, op) {
    const { path, value } = op;

    // Navigate to parent object
    let current = state;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i];
      if (!(key in current)) {
        // Create intermediate objects/arrays
        current[key] = typeof path[i + 1] === "number" ? [] : {};
      }
      current = current[key];
    }

    const lastKey = path[path.length - 1];

    switch (op.op) {
      case DeltaOp.SET:
        current[lastKey] = value;
        break;

      case DeltaOp.DELETE:
        if (Array.isArray(current)) {
          current.splice(lastKey, 1);
        } else {
          delete current[lastKey];
        }
        break;

      case DeltaOp.PUSH:
        if (!Array.isArray(current[lastKey])) {
          current[lastKey] = [];
        }
        current[lastKey].push(value);
        break;

      case DeltaOp.SPLICE:
        if (Array.isArray(current[lastKey])) {
          current[lastKey].splice(op.index, op.count);
        }
        break;

      case DeltaOp.INCREMENT:
        current[lastKey] = (current[lastKey] || 0) + (value || 1);
        break;

      default:
        log(`${DELTA_ICON} Unknown operation: ${op.op}`, LogLevel.WARN);
    }
  }

  // ===========================================================================
  // VECTOR CLOCKS
  // ===========================================================================

  /**
   * Increment vector clock for this node
   */
  incrementVectorClock(stateId) {
    let clock = this.vectorClocks.get(stateId);
    if (!clock) {
      clock = { [this.nodeId]: 0 };
      this.vectorClocks.set(stateId, clock);
    }

    clock[this.nodeId] = (clock[this.nodeId] || 0) + 1;

    return { ...clock };
  }

  /**
   * Merge incoming vector clock
   */
  mergeVectorClock(stateId, incomingClock) {
    let clock = this.vectorClocks.get(stateId);
    if (!clock) {
      clock = {};
      this.vectorClocks.set(stateId, clock);
    }

    // Take max of each node's version
    for (const nodeId in incomingClock) {
      clock[nodeId] = Math.max(clock[nodeId] || 0, incomingClock[nodeId]);
    }
  }

  /**
   * Detect conflicts using vector clocks
   */
  detectConflict(stateId, incomingClock) {
    const localClock = this.vectorClocks.get(stateId);
    if (!localClock) return null;

    // Check if incoming clock is concurrent with local clock
    let incomingAhead = false;
    let localAhead = false;

    const allNodes = new Set([
      ...Object.keys(localClock),
      ...Object.keys(incomingClock),
    ]);

    for (const nodeId of allNodes) {
      const localVersion = localClock[nodeId] || 0;
      const incomingVersion = incomingClock[nodeId] || 0;

      if (incomingVersion > localVersion) incomingAhead = true;
      if (localVersion > incomingVersion) localAhead = true;
    }

    // Concurrent updates = conflict
    if (incomingAhead && localAhead) {
      return "concurrent updates detected";
    }

    return null;
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Deep equality check
   */
  deepEqual(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return false;
    if (typeof a !== "object" || typeof b !== "object") return false;

    const keysA = Object.keys(a);
    const keysB = Object.keys(b);

    if (keysA.length !== keysB.length) return false;

    for (const key of keysA) {
      if (!keysB.includes(key)) return false;
      if (!this.deepEqual(a[key], b[key])) return false;
    }

    return true;
  }

  /**
   * Deep clone object
   */
  deepClone(obj) {
    if (obj == null || typeof obj !== "object") return obj;
    if (Array.isArray(obj)) return obj.map((item) => this.deepClone(item));

    const clone = {};
    for (const key in obj) {
      clone[key] = this.deepClone(obj[key]);
    }
    return clone;
  }

  /**
   * Get compression savings percentage
   */
  getSavings() {
    if (this.stats.bytesFullState === 0) return 0;
    return (
      (1 - this.stats.bytesDelta / this.stats.bytesFullState) *
      100
    ).toFixed(1);
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      ...this.stats,
      spaceSavings: `${this.getSavings()}%`,
      cachedStates: this.lastStates.size,
      vectorClocks: this.vectorClocks.size,
    };
  }

  /**
   * Clear cached states (free memory)
   */
  clearCache(stateId = null) {
    if (stateId) {
      this.lastStates.delete(stateId);
      this.vectorClocks.delete(stateId);
    } else {
      this.lastStates.clear();
      this.vectorClocks.clear();
    }
  }
}

export default MeshDeltaEncoder;
