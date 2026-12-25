/**
 * 自動仕入れ（朝イチ・随時）および目標在庫数設定アクション（DOM非依存）。
 */
import { SUPPLY_CONFIG } from '../../config/balance.ts';
import { ITEMS, getItem } from '../../data/registry.ts';
import { formatNumber } from '../../shared/format.ts';
import type { ActionResult, GameState, MorningAutoOrderNotice, ShelfSlot } from '../../types.ts';
import { cleanupZeroInventory, grantItemWithDestination } from '../inventory.ts';
import {
  canStoreItem,
  getEffectiveAutoBuyPrice,
  getMorningAutoTargetQty,
  getRealtimeAutoTargetQty,
  hasStorageSlot,
  isMarketPurchaseBlockedByDock,
  isMorningAutoUnlocked,
  isOnShelf,
  isRealtimeAutoUnlocked,
} from '../selectors.ts';
import { appendLog } from '../state.ts';

export function toggleMorningAuto(
  state: GameState,
  itemId: string,
  options?: { deferZeroCleanup?: boolean }
): ActionResult {
  if (!isMorningAutoUnlocked(state, itemId)) return { ok: false };
  state.autoMorning[itemId] = !state.autoMorning[itemId];
  if (!options?.deferZeroCleanup) {
    cleanupZeroInventory(state, itemId);
  }
  return { ok: true };
}

export function toggleRealtimeAuto(
  state: GameState,
  itemId: string,
  options?: { deferZeroCleanup?: boolean }
): ActionResult {
  if (!isRealtimeAutoUnlocked(state, itemId)) return { ok: false };
  state.autoRealtime[itemId] = !state.autoRealtime[itemId];
  if (!options?.deferZeroCleanup) {
    cleanupZeroInventory(state, itemId);
  }
  return { ok: true };
}

export function bulkSetAutoSupply(
  state: GameState,
  mode: 'morning' | 'realtime'
): ActionResult {
  let changed = false;
  for (const item of ITEMS) {
    const current =
      mode === 'morning' ? Boolean(state.autoMorning[item.id]) : Boolean(state.autoRealtime[item.id]);
    if (!current) continue;
    const unlocked =
      mode === 'morning'
        ? isMorningAutoUnlocked(state, item.id)
        : isRealtimeAutoUnlocked(state, item.id);

    if (unlocked) {
      const result =
        mode === 'morning'
          ? toggleMorningAuto(state, item.id)
          : toggleRealtimeAuto(state, item.id);
      changed = changed || result.ok;
    } else {
      if (mode === 'morning') {
        state.autoMorning[item.id] = false;
      } else {
        state.autoRealtime[item.id] = false;
      }
      cleanupZeroInventory(state, item.id);
      changed = true;
    }
  }
  if (!changed) {
    return { ok: false, toast: '一括変更できる対象商品がありません' };
  }
  return {
    ok: true,
    toast: '対象商品の自動補充をOFFにしました',
  };
}

function normalizeAutoTargetQty(qty: number): number | null {
  if (typeof qty !== 'number' || !Number.isFinite(qty)) return null;
  return Math.max(
    SUPPLY_CONFIG.minTargetQty,
    Math.min(SUPPLY_CONFIG.maxTargetQty, Math.round(qty))
  );
}

export function setMorningAutoTargetQty(
  state: GameState,
  itemId: string,
  qty: number
): ActionResult {
  if (!isMorningAutoUnlocked(state, itemId)) return { ok: false };
  const normalized = normalizeAutoTargetQty(qty);
  if (normalized === null) return { ok: false };
  state.autoMorningQty[itemId] = normalized;
  return { ok: true };
}

export function setRealtimeAutoTargetQty(
  state: GameState,
  itemId: string,
  qty: number
): ActionResult {
  if (!isRealtimeAutoUnlocked(state, itemId)) return { ok: false };
  const normalized = normalizeAutoTargetQty(qty);
  if (normalized === null) return { ok: false };
  state.autoRealtimeQty[itemId] = normalized;
  return { ok: true };
}

function executeAutoOrder(
  state: GameState,
  itemId: string,
  currentQty: number,
  targetQty: number,
  triggerQty: number,
  logLabel: string,
  onOrder: (qty: number) => void
): MorningAutoOrderNotice | null {
  if (currentQty >= triggerQty) return null;

  const item = getItem(itemId);
  const unitPrice = getEffectiveAutoBuyPrice(state, itemId);
  if (!item || unitPrice <= 0) return null;

  const needed = targetQty - currentQty;
  const affordable = Math.floor(state.cr / unitPrice);
  const qty = Math.min(needed, affordable);
  if (qty < 1) return null;

  const spend = qty * unitPrice;
  state.cr -= spend;
  state.dayExp += spend;
  onOrder(qty);
  appendLog(state, `${logLabel}: ${item.name} ×${qty} −${formatNumber(spend)} CR`, 'sys');
  return { itemName: item.name, qty, cost: spend };
}

function applyMorningAutoOrder(
  state: GameState,
  itemId: string,
  currentQty: number,
  onOrder: (qty: number) => void
): MorningAutoOrderNotice | null {
  if (!state.autoMorning[itemId] || !isMorningAutoUnlocked(state, itemId)) return null;
  const target = getMorningAutoTargetQty(state, itemId);
  return executeAutoOrder(state, itemId, currentQty, target, target, '朝補充', onOrder);
}

export function tryMorningAutoOrderSlot(
  state: GameState,
  slot: ShelfSlot
): MorningAutoOrderNotice | null {
  if (!slot.id) return null;
  return applyMorningAutoOrder(state, slot.id, slot.q, (qty) => {
    slot.q += qty;
  });
}

export function tryMorningAutoOrderStorageItem(
  state: GameState,
  itemId: string
): MorningAutoOrderNotice | null {
  if (isOnShelf(state, itemId)) return null;
  if (!state.autoMorning[itemId] || !isMorningAutoUnlocked(state, itemId)) return null;
  if (!hasStorageSlot(state, itemId)) {
    if (isMarketPurchaseBlockedByDock(state, itemId)) {
      const item = getItem(itemId);
      if (item) {
        appendLog(state, `朝補充スキップ: ${item.name}（一時保管ドック未回収のため）`, 'sys');
      }
      return null;
    }
    if (!canStoreItem(state, itemId)) {
      const item = getItem(itemId);
      if (item) {
        appendLog(state, `朝補充スキップ: ${item.name}（倉庫満杯のため）`, 'sys');
      }
      return null;
    }
  }
  const currentQty = state.inv[itemId] || 0;
  return applyMorningAutoOrder(state, itemId, currentQty, (qty) => {
    grantItemWithDestination(state, itemId, qty);
  });
}

function applyRealtimeAutoOrder(
  state: GameState,
  itemId: string,
  currentQty: number,
  onOrder: (qty: number) => void
): boolean {
  if (!state.autoRealtime[itemId] || !isRealtimeAutoUnlocked(state, itemId)) return false;
  const target = getRealtimeAutoTargetQty(state, itemId);
  const trigger = Math.max(1, Math.floor(target / 2));
  return executeAutoOrder(state, itemId, currentQty, target, trigger, '随時補充', onOrder) !== null;
}

export function tryRealtimeAutoOrderSlot(state: GameState, slot: ShelfSlot): boolean {
  if (!slot.id) return false;
  return applyRealtimeAutoOrder(state, slot.id, slot.q, (qty) => {
    slot.q += qty;
  });
}

export function tryRealtimeAutoOrderStorageItem(state: GameState, itemId: string): boolean {
  if (isOnShelf(state, itemId)) return false;
  if (!state.autoRealtime[itemId]) return false;
  if (!hasStorageSlot(state, itemId) && isMarketPurchaseBlockedByDock(state, itemId)) return false;
  if (!canStoreItem(state, itemId)) return false;
  const currentQty = state.inv[itemId] || 0;
  return applyRealtimeAutoOrder(state, itemId, currentQty, (qty) => {
    grantItemWithDestination(state, itemId, qty);
  });
}
