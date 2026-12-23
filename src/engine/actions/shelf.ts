/**
 * 棚・倉庫操作および自動陳列ドローンアクション（DOM非依存・在庫0自動消滅徹底）。
 */
import { GENRES, ITEMS, getItem } from '../../data/registry.ts';
import type {
  ActionResult,
  AutoShelfOverride,
  DroneRebuildProtectMode,
  GameState,
  GenreId,
  ShelfSlot,
} from '../../types.ts';
import { cleanupZeroInventory } from '../inventory.ts';
import {
  getCurrentPrice,
  getNewsDemandMultiplier,
  getStorageCapacity,
  getStorageUsed,
  getWarehouseItemIds,
  hasStorageSlot,
  isAnyAutoEnabled,
  isGenreNewsDebuffed,
  isOnShelf,
  isProtectedFromAutoShelf,
} from '../selectors.ts';
import { appendLog } from '../state.ts';

function clearAutoSupplyFlags(state: GameState, itemId: string): void {
  if (state.autoMorning[itemId]) state.autoMorning[itemId] = false;
  if (state.autoRealtime[itemId]) state.autoRealtime[itemId] = false;
}

export function setShelfSlot(
  state: GameState,
  slotIndex: number,
  nextItemId: string | null,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slot = state.shelf[slotIndex];
  if (!slot) return { ok: false };
  if (nextItemId && !getItem(nextItemId)) return { ok: false };

  const prevInv = { ...state.inv };
  const prevUsed = getStorageUsed(state);
  const prevId = slot.id;
  const prevQty = slot.q;

  // 在庫0の棚を戻すときは倉庫に0キーを作らない（ただし自動補充ONなら倉庫に0枠を残す）
  if (prevId && (prevQty > 0 || isAnyAutoEnabled(state, prevId))) {
    state.inv[prevId] = (state.inv[prevId] || 0) + prevQty;
  }

  slot.id = nextItemId || null;
  slot.q = 0;

  if (slot.id) {
    slot.q = state.inv[slot.id] || 0;
    delete state.inv[slot.id];
  }

  cleanupZeroInventory(state);

  const nextUsed = getStorageUsed(state);
  if (nextUsed > getStorageCapacity(state) && nextUsed > prevUsed) {
    state.inv = prevInv;
    slot.id = prevId;
    slot.q = prevQty;
    return { ok: false, toast: '倉庫の枠が足りません' };
  }

  return { ok: true };
}

export function removeShelfSlot(
  state: GameState,
  slotIndex: number,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slot = state.shelf[slotIndex];
  if (!slot || !slot.id) return { ok: false };

  const itemId = slot.id;
  if (slot.q <= 0) {
    slot.id = null;
    slot.q = 0;
    clearAutoSupplyFlags(state, itemId);
    return { ok: true };
  }

  const existingStorageSlot = hasStorageSlot(state, itemId);
  if (!existingStorageSlot && getStorageUsed(state) >= getStorageCapacity(state)) {
    return { ok: false, toast: '倉庫の枠が足りません' };
  }

  state.inv[itemId] = (state.inv[itemId] || 0) + slot.q;
  slot.id = null;
  slot.q = 0;
  return { ok: true };
}

export function discardInventoryItem(
  state: GameState,
  itemId: string,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return { ok: false };
  const qty = state.inv[itemId] || 0;
  delete state.inv[itemId];
  clearAutoSupplyFlags(state, itemId);
  appendLog(state, `${qty <= 0 ? '撤去' : '廃棄'}: ${item.name}`, 'sys');
  return { ok: true };
}

export function discardShelfSlot(
  state: GameState,
  slotIndex: number,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slot = state.shelf[slotIndex];
  if (!slot || !slot.id) return { ok: false };
  const itemId = slot.id;
  const item = getItem(itemId);
  const itemName = item?.name ?? itemId;
  const qty = slot.q;
  slot.id = null;
  slot.q = 0;
  clearAutoSupplyFlags(state, itemId);
  appendLog(state, `${qty <= 0 ? '撤去' : '廃棄'}: ${itemName}`, 'sys');
  return { ok: true };
}

const genreOrderMap = new Map<GenreId, number>(GENRES.map((genre, idx) => [genre.id, idx]));
const itemOrderMap = new Map<string, number>(ITEMS.map((item, idx) => [item.id, idx]));

export function sortWarehouseInventory(state: GameState): ActionResult {
  const keys = getWarehouseItemIds(state);
  if (keys.length === 0) {
    return { ok: false };
  }

  const sortedIds = [...keys].sort((a, b) => {
    const itemA = getItem(a);
    const itemB = getItem(b);
    const genreA = itemA
      ? (genreOrderMap.get(itemA.genre) ?? Number.MAX_SAFE_INTEGER)
      : Number.MAX_SAFE_INTEGER;
    const genreB = itemB
      ? (genreOrderMap.get(itemB.genre) ?? Number.MAX_SAFE_INTEGER)
      : Number.MAX_SAFE_INTEGER;
    if (genreA !== genreB) return genreA - genreB;

    const indexA = itemOrderMap.get(a) ?? Number.MAX_SAFE_INTEGER;
    const indexB = itemOrderMap.get(b) ?? Number.MAX_SAFE_INTEGER;
    return indexA - indexB;
  });

  const nextInv: Record<string, number> = {};
  for (const id of sortedIds) {
    nextInv[id] = state.inv[id];
  }
  state.inv = nextInv;
  return { ok: true, toast: '倉庫を整頓しました' };
}

export function setAutoShelfOverride(
  state: GameState,
  itemId: string,
  mode: AutoShelfOverride | 'auto'
): ActionResult {
  const item = getItem(itemId);
  if (!item) return { ok: false };
  if (mode !== 'auto' && mode !== 'lock' && mode !== 'allow') return { ok: false };
  if (!state.autoShelfOverride) {
    state.autoShelfOverride = {};
  }
  if (mode === 'auto') {
    delete state.autoShelfOverride[itemId];
  } else {
    state.autoShelfOverride[itemId] = mode;
  }
  return { ok: true };
}

function isValidDroneRebuildProtectMode(mode: unknown): mode is DroneRebuildProtectMode {
  return mode === 'off' || mode === 'unlocked' || mode === 'efficient';
}

export function setDroneProtectGateParts(state: GameState, enabled: boolean): ActionResult {
  if ((state.lv.drone || 0) <= 0) return { ok: false };
  state.droneProtect.gateParts = Boolean(enabled);
  return { ok: true };
}

export function setDroneProtectRebuildable(
  state: GameState,
  mode: DroneRebuildProtectMode
): ActionResult {
  if ((state.lv.drone || 0) <= 0 || !isValidDroneRebuildProtectMode(mode)) return { ok: false };
  state.droneProtect.rebuildable = mode;
  return { ok: true };
}

function getExpectedShelfScore(state: GameState, itemId: string, useNewsBonus: boolean): number {
  const item = getItem(itemId);
  if (!item) return 0;
  if (useNewsBonus) {
    return getCurrentPrice(state, itemId) * item.demand * getNewsDemandMultiplier(state, item.genre);
  }
  return item.sellPrice * item.demand;
}

export function tryDroneRestockSlot(state: GameState, slot: ShelfSlot): boolean {
  if (!(state.lv.drone > 0) || state.droneOff || !slot.id) return false;
  const currentItem = getItem(slot.id);
  if (!currentItem) return false;

  const inWarehouse = ITEMS.filter(
    (item) =>
      item.id !== currentItem.id &&
      (state.inv[item.id] || 0) > 0 &&
      !isOnShelf(state, item.id) &&
      !isProtectedFromAutoShelf(state, item.id)
  );
  if (inWarehouse.length === 0) return false;

  const useProfitPriority = state.lv.drone >= 1;
  const nonDebuffed = inWarehouse.filter((item) => !isGenreNewsDebuffed(state, item.genre));
  const candidates = nonDebuffed.length > 0 ? nonDebuffed : inWarehouse;

  const sorted = [...candidates].sort((a, b) => {
    const scoreDiff =
      getExpectedShelfScore(state, b.id, useProfitPriority) -
      getExpectedShelfScore(state, a.id, useProfitPriority);
    if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
    return b.sellPrice - a.sellPrice;
  });

  const next = sorted[0];
  if (!next) return false;

  if (slot.q > 0) {
    state.inv[currentItem.id] = (state.inv[currentItem.id] || 0) + slot.q;
  } else if (isAnyAutoEnabled(state, currentItem.id)) {
    state.inv[currentItem.id] = state.inv[currentItem.id] || 0;
  }
  slot.id = next.id;
  slot.q = state.inv[next.id];
  delete state.inv[next.id];
  appendLog(state, `ドローン入替: ${currentItem.name} → ${next.name}`, 'sys');
  return true;
}
