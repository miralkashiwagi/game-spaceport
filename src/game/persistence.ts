import { normalizeState, type GameState } from './model.ts';
import { SAVE_KEY, SAVE_VERSION } from './rules.ts';

export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadedGame {
  state: GameState;
  recovered: boolean;
}

const requiredSaveFields = [
  'day', 'credits', 'debt', 'phase', 'cleared', 'totalSales', 'inventory', 'discovered', 'sold', 'shelf',
  'facilities', 'saturation', 'newsId', 'log', 'marketStock', 'traderRoute', 'traderStock', 'traderVisits',
  'salvageMissions', 'salvageDock', 'energy', 'xp', 'dayRevenue', 'dayExpense', 'mutOff', 'droneOff',
  'morningAuto', 'realtimeAuto',
] as const;

function browserStorage(): StoragePort | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function saveGame(state: GameState, storage = browserStorage()): boolean {
  try {
    storage?.setItem(SAVE_KEY, JSON.stringify(state));
    return Boolean(storage);
  } catch {
    return false;
  }
}

export function loadGame(storage = browserStorage()): LoadedGame {
  let raw: string | null;
  try {
    raw = storage?.getItem(SAVE_KEY) ?? null;
  } catch {
    return { state: normalizeState(null), recovered: true };
  }
  if (!raw) return { state: normalizeState(null), recovered: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isCurrentSave(parsed)) return { state: normalizeState(null), recovered: true };
    return { state: normalizeState(parsed), recovered: false };
  } catch {
    return { state: normalizeState(null), recovered: true };
  }
}

export function parseSaveFile(text: string): { state: GameState | null; message: string } {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isCurrentSave(parsed)) return { state: null, message: '対応していないセーブ形式またはバージョンです。' };
    return { state: normalizeState(parsed), message: 'セーブデータを読み込みました。' };
  } catch {
    return { state: null, message: 'JSONを読み取れませんでした。ファイルの内容を確認してください。' };
  }
}

export function exportSave(state: GameState): string {
  return JSON.stringify(state, null, 2);
}

export function clearNewSave(storage = browserStorage()): void {
  try {
    storage?.removeItem(SAVE_KEY);
  } catch {
    // Saving is optional; the game can continue in memory.
  }
}

function isCurrentSave(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && 'version' in value && value.version === SAVE_VERSION
    && requiredSaveFields.every((field) => field in value);
}