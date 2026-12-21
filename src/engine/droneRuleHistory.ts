/**
 * 自動陳列ドローン陳列ルール設定の Undo / Redo 履歴管理（DOM非依存）。
 */
import { UI_CONFIG } from '../config/balance.ts';
import type {
  ActionResult,
  AutoShelfOverride,
  DroneProtectConfig,
  GameState,
} from '../types.ts';

export interface DroneRuleSnapshot {
  readonly droneProtect: DroneProtectConfig;
  readonly autoShelfOverride: Record<string, AutoShelfOverride>;
}

export interface DroneRuleHistoryEntry {
  readonly snapshot: DroneRuleSnapshot;
  readonly label: string;
}

export interface DroneRuleHistoryState {
  past: DroneRuleHistoryEntry[];
  future: DroneRuleHistoryEntry[];
}

export interface DroneRuleHistoryCounts {
  readonly undoCount: number;
  readonly redoCount: number;
  readonly nextUndoLabel: string | null;
  readonly nextRedoLabel: string | null;
}

export function createDroneRuleHistory(): DroneRuleHistoryState {
  return { past: [], future: [] };
}

export function captureDroneRuleSnapshot(state: GameState): DroneRuleSnapshot {
  const autoShelfOverride: Record<string, AutoShelfOverride> = {};
  for (const [itemId, mode] of Object.entries(state.autoShelfOverride ?? {})) {
    if (mode === 'lock' || mode === 'allow') {
      autoShelfOverride[itemId] = mode;
    }
  }
  return {
    droneProtect: {
      gateParts: Boolean(state.droneProtect?.gateParts ?? true),
      rebuildable: state.droneProtect?.rebuildable ?? 'efficient',
    },
    autoShelfOverride,
  };
}

export function areDroneRuleSnapshotsEqual(
  a: DroneRuleSnapshot,
  b: DroneRuleSnapshot
): boolean {
  if (
    a.droneProtect.gateParts !== b.droneProtect.gateParts ||
    a.droneProtect.rebuildable !== b.droneProtect.rebuildable
  ) {
    return false;
  }
  const keysA = Object.keys(a.autoShelfOverride);
  const keysB = Object.keys(b.autoShelfOverride);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    if (a.autoShelfOverride[key] !== b.autoShelfOverride[key]) {
      return false;
    }
  }
  return true;
}

export function recordDroneRuleChange(
  history: DroneRuleHistoryState,
  before: DroneRuleSnapshot,
  after: DroneRuleSnapshot,
  label: string,
  maxEntries: number = UI_CONFIG.droneRuleHistoryLimit
): boolean {
  if (areDroneRuleSnapshotsEqual(before, after)) {
    return false;
  }
  history.past.push({ snapshot: before, label });
  const limit = Math.max(1, Math.floor(maxEntries));
  if (history.past.length > limit) {
    history.past.splice(0, history.past.length - limit);
  }
  history.future = [];
  return true;
}

export function undoDroneRuleChange(
  state: GameState,
  history: DroneRuleHistoryState
): ActionResult {
  if ((state.lv.drone || 0) <= 0 || history.past.length === 0) {
    return { ok: false };
  }
  const entry = history.past.pop()!;
  const current = captureDroneRuleSnapshot(state);
  history.future.push({ snapshot: current, label: entry.label });
  state.droneProtect = { ...entry.snapshot.droneProtect };
  state.autoShelfOverride = { ...entry.snapshot.autoShelfOverride };
  return {
    ok: true,
    toast: entry.label ? `元に戻しました: ${entry.label}` : '陳列ルールを元に戻しました',
  };
}

export function redoDroneRuleChange(
  state: GameState,
  history: DroneRuleHistoryState
): ActionResult {
  if ((state.lv.drone || 0) <= 0 || history.future.length === 0) {
    return { ok: false };
  }
  const entry = history.future.pop()!;
  const current = captureDroneRuleSnapshot(state);
  history.past.push({ snapshot: current, label: entry.label });
  state.droneProtect = { ...entry.snapshot.droneProtect };
  state.autoShelfOverride = { ...entry.snapshot.autoShelfOverride };
  return {
    ok: true,
    toast: entry.label ? `やり直しました: ${entry.label}` : '陳列ルールをやり直しました',
  };
}

export function clearDroneRuleHistory(history: DroneRuleHistoryState): void {
  history.past = [];
  history.future = [];
}

export function getDroneRuleHistoryCounts(
  history: DroneRuleHistoryState
): DroneRuleHistoryCounts {
  return {
    undoCount: history.past.length,
    redoCount: history.future.length,
    nextUndoLabel:
      history.past.length > 0 ? history.past[history.past.length - 1].label : null,
    nextRedoLabel:
      history.future.length > 0 ? history.future[history.future.length - 1].label : null,
  };
}
