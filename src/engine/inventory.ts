/**
 * 共通の商品付与・在庫消費・在庫0自動消滅（自動補充ONは枠維持）・一時保管ドック格納処理（v2）。
 */
import { getItem } from '../data/registry.ts';
import type { GameState } from '../types.ts';
import {
  getFirstEmptyShelfSlot,
  getShelfSlotByItemId,
  getStorageCapacity,
  getStorageUsed,
  hasStorageSlot,
  isAnyAutoEnabled,
} from './selectors.ts';
import { appendLog } from './state.ts';

export type GrantDestination = 'shelf_existing' | 'storage_existing' | 'storage_new' | 'shelf_new';
export type GrantOrDockDestination = GrantDestination | 'dock';

export interface GrantItemResult {
  readonly ok: boolean;
  readonly destination?: GrantDestination;
}

export interface GrantOrDockResult {
  readonly ok: boolean;
  readonly destination?: GrantOrDockDestination;
}

function cleanupZeroInventoryKey(state: GameState, key: string): void {
  const val = state.inv[key];
  if (!Number.isFinite(val) || val <= 0) {
    if (isAnyAutoEnabled(state, key)) {
      state.inv[key] = 0;
    } else {
      delete state.inv[key];
    }
  }
}

/**
 * 倉庫内の在庫が0以下のキーを自動削除する。
 * ただし自動補充（朝補充・随時補充）がONの商品は0として枠を維持する。
 * itemId を指定した場合はそのキーのみ検査し、省略時は倉庫全体を対象にする。
 */
export function cleanupZeroInventory(state: GameState, itemId?: string): void {
  if (itemId !== undefined) {
    if (Object.prototype.hasOwnProperty.call(state.inv, itemId)) {
      cleanupZeroInventoryKey(state, itemId);
    }
    return;
  }

  for (const key of Object.keys(state.inv)) {
    cleanupZeroInventoryKey(state, key);
  }
}

/**
 * 棚または倉庫から指定数量の在庫を消費する。
 * 棚の場合は棚枠を維持したまま数量のみ減算し（売り切れ・自動補充用）、
 * 倉庫の場合は残数が0になったら自動削除する（自動補充ONの商品は枠を維持）。
 */
export function consumeItemStock(state: GameState, itemId: string, qty: number): boolean {
  if (!Number.isFinite(qty) || qty <= 0) return false;
  const amount = Math.floor(qty);
  if (amount <= 0) return false;

  const shelfSlot = getShelfSlotByItemId(state, itemId);
  if (shelfSlot) {
    if (shelfSlot.q < amount) return false;
    shelfSlot.q -= amount;
    return true;
  }

  const invQty = state.inv[itemId] || 0;
  if (invQty < amount) return false;
  state.inv[itemId] = invQty - amount;
  cleanupZeroInventory(state, itemId);
  return true;
}

function registerDiscovered(state: GameState, itemId: string, itemName: string): void {
  if (!state.disc[itemId]) {
    state.disc[itemId] = 1;
    appendLog(state, `図鑑登録: ${itemName}`, 'sys');
  }
}

export function grantItemWithDestination(
  state: GameState,
  itemId: string,
  qty: number
): GrantItemResult {
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false };
  const amount = Math.floor(qty);
  if (amount <= 0) return { ok: false };

  const item = getItem(itemId);
  if (!item) return { ok: false };

  let destination: GrantDestination;
  const existingShelfSlot = getShelfSlotByItemId(state, itemId);
  if (existingShelfSlot) {
    existingShelfSlot.q += amount;
    destination = 'shelf_existing';
  } else if (hasStorageSlot(state, itemId)) {
    state.inv[itemId] = (state.inv[itemId] || 0) + amount;
    destination = 'storage_existing';
  } else if (getStorageUsed(state) < getStorageCapacity(state)) {
    state.inv[itemId] = (state.inv[itemId] || 0) + amount;
    destination = 'storage_new';
  } else {
    const emptyShelfSlot = getFirstEmptyShelfSlot(state);
    if (!emptyShelfSlot) return { ok: false };
    emptyShelfSlot.id = itemId;
    emptyShelfSlot.q = amount;
    destination = 'shelf_new';
  }

  registerDiscovered(state, itemId, item.name);
  return { ok: true, destination };
}

export function grantItemToInventory(state: GameState, itemId: string, qty: number): boolean {
  return grantItemWithDestination(state, itemId, qty).ok;
}

/**
 * 通常の棚・倉庫への付与を試み、満杯の場合は一時保管ドックへ無制限に格納する。
 * リビルド失敗副産物・毎朝の自動生産品・サルベージ持ち帰り品向け（ロストなし）。
 */
export function grantItemOrDock(
  state: GameState,
  itemId: string,
  qty: number
): GrantOrDockResult {
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false };
  const amount = Math.floor(qty);
  if (amount <= 0) return { ok: false };

  const item = getItem(itemId);
  if (!item) return { ok: false };

  const direct = grantItemWithDestination(state, itemId, amount);
  if (direct.ok && direct.destination) {
    return { ok: true, destination: direct.destination };
  }

  state.overflowDock[itemId] = (state.overflowDock[itemId] || 0) + amount;
  registerDiscovered(state, itemId, item.name);
  return { ok: true, destination: 'dock' };
}
