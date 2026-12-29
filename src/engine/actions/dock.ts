/**
 * 一時保管ドック回収・破棄アクション（DOM非依存）。
 */
import { getItem } from '../../data/registry.ts';
import type { ActionResult, GameState } from '../../types.ts';
import { grantItemWithDestination } from '../inventory.ts';
import { canStoreItem } from '../selectors.ts';
import { appendLog } from '../state.ts';

export function claimOverflowDockItem(
  state: GameState,
  itemId: string,
  qty?: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  const available = state.overflowDock[itemId] || 0;
  const amount = qty === undefined ? available : Math.floor(qty);
  if (!item || available <= 0 || !Number.isFinite(amount) || amount <= 0 || amount > available) {
    return { ok: false, toast: '受け取り数量を確認してください' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }

  const grant = grantItemWithDestination(state, itemId, amount, { mergeFromDock: false });
  if (!grant.ok) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }

  const remaining = available - amount;
  if (remaining > 0) {
    state.overflowDock[itemId] = remaining;
  } else {
    delete state.overflowDock[itemId];
  }

  const placedOnShelf = grant.destination === 'shelf_new';
  appendLog(
    state,
    placedOnShelf
      ? `ドック回収: ${item.name} ×${amount}（陳列棚へ配置）`
      : `ドック回収: ${item.name} ×${amount}`,
    'sys'
  );
  return placedOnShelf
    ? { ok: true, toast: '倉庫が満杯のため陳列棚へ配置しました' }
    : { ok: true };
}

export function claimAllOverflowDock(state: GameState, isRunning = false): ActionResult {
  if (isRunning) return { ok: false };
  const entries = Object.entries(state.overflowDock);
  if (entries.length === 0) {
    return { ok: false, toast: '一時保管ドックは空です' };
  }

  let movedItems = 0;
  let movedQty = 0;
  let remainingItems = 0;

  for (const [itemId, qty] of entries) {
    if (qty <= 0) {
      delete state.overflowDock[itemId];
      continue;
    }
    if (!canStoreItem(state, itemId)) {
      remainingItems += 1;
      continue;
    }
    const grant = grantItemWithDestination(state, itemId, qty, { mergeFromDock: false });
    if (!grant.ok) {
      remainingItems += 1;
      continue;
    }
    delete state.overflowDock[itemId];
    movedItems += 1;
    movedQty += qty;
  }

  if (movedItems === 0) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }

  appendLog(state, `ドック一括回収: ${movedItems}種 ${movedQty}個を回収`, 'sys');
  if (remainingItems > 0) {
    return {
      ok: true,
      toast: `${movedQty}個を回収しました（残り${remainingItems}種は枠不足のため残留）`,
    };
  }
  return { ok: true, toast: `一時保管ドックから${movedQty}個をすべて回収しました` };
}

export function discardOverflowDockItem(
  state: GameState,
  itemId: string,
  qty?: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  const available = state.overflowDock[itemId] || 0;
  const amount = qty === undefined ? available : Math.floor(qty);
  if (!item || available <= 0 || !Number.isFinite(amount) || amount <= 0 || amount > available) {
    return { ok: false };
  }

  const remaining = available - amount;
  if (remaining > 0) {
    state.overflowDock[itemId] = remaining;
  } else {
    delete state.overflowDock[itemId];
  }

  appendLog(state, `ドック破棄: ${item.name} ×${amount}`, 'sys');
  return { ok: true };
}

export function discardAllOverflowDock(state: GameState, isRunning = false): ActionResult {
  if (isRunning) return { ok: false };
  const entries = Object.entries(state.overflowDock);
  if (entries.length === 0) {
    return { ok: false, toast: '一時保管ドックは空です' };
  }

  let totalQty = 0;
  for (const [itemId, qty] of entries) {
    if (qty > 0) totalQty += qty;
    delete state.overflowDock[itemId];
  }

  appendLog(state, `ドック一括破棄: ${totalQty}個を破棄`, 'sys');
  return { ok: true, toast: `${totalQty}個を破棄しました` };
}
