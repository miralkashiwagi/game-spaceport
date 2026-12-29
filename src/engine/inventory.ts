/**
 * 共通の商品付与・在庫消費・在庫0自動消滅（自動補充ONは枠維持）・一時保管ドック格納処理（v2）。
 */
import { getItem } from '../data/registry.ts';
import type { GameState, ShelfSlot } from '../types.ts';
import { appendLog } from './log.ts';
import {
  getFirstEmptyShelfSlot,
  getShelfSlotByItemId,
  getStorageCapacity,
  getStorageUsed,
  hasStorageSlot,
  isAnyAutoEnabled,
} from './selectors.ts';

export type GrantDestination = 'shelf_existing' | 'storage_existing' | 'storage_new' | 'shelf_new';
export type GrantOrDockDestination = GrantDestination | 'dock';
export type ConsumeStockSource = 'shelf' | 'storage';

export interface GrantItemOptions {
  readonly mergeFromDock?: boolean;
}

export interface GrantItemResult {
  readonly ok: boolean;
  readonly destination?: GrantDestination;
  readonly mergedFromDock?: number;
}

export interface GrantOrDockResult {
  readonly ok: boolean;
  readonly destination?: GrantOrDockDestination;
  readonly mergedFromDock?: number;
}

export interface ConsumeStockResult {
  readonly ok: boolean;
  readonly source?: ConsumeStockSource;
  readonly shelfSlot?: ShelfSlot;
}

function cleanupZeroInventoryKey(state: GameState, key: string): void {
  const val = state.inv[key];
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
    if (isAnyAutoEnabled(state, key)) {
      state.inv[key] = 0;
    } else {
      delete state.inv[key];
    }
  }
}

/**
 * 倉庫内の在庫が0以下・不正値のキーを自動削除する。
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
 * 棚または倉庫から指定数量の在庫を消費し、消費元（shelf / storage）を返す。
 * 棚の場合は棚枠を維持したまま数量のみ減算し（売り切れ・自動補充用）、
 * 倉庫の場合は残数が0になったら自動削除する（自動補充ONの商品は枠を維持）。
 */
export function consumeItemStockWithLocation(
  state: GameState,
  itemId: string,
  qty: number
): ConsumeStockResult {
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false };
  const amount = Math.floor(qty);
  if (amount <= 0) return { ok: false };

  const shelfSlot = getShelfSlotByItemId(state, itemId);
  if (shelfSlot) {
    if (shelfSlot.q < amount) return { ok: false };
    shelfSlot.q -= amount;
    return { ok: true, source: 'shelf', shelfSlot };
  }

  const invQty = state.inv[itemId] || 0;
  if (invQty < amount) return { ok: false };
  state.inv[itemId] = invQty - amount;
  cleanupZeroInventory(state, itemId);
  return { ok: true, source: 'storage' };
}

export function consumeItemStock(state: GameState, itemId: string, qty: number): boolean {
  return consumeItemStockWithLocation(state, itemId, qty).ok;
}

function consumeStorageStockUpTo(state: GameState, itemId: string, maxQty: number): number {
  if (!Number.isFinite(maxQty) || maxQty <= 0) return 0;
  const invQty = state.inv[itemId] || 0;
  if (invQty <= 0) return 0;
  const take = Math.min(invQty, Math.floor(maxQty));
  if (take <= 0) return 0;
  state.inv[itemId] = invQty - take;
  cleanupZeroInventory(state, itemId);
  return take;
}

function consumeShelfStockUpTo(state: GameState, itemId: string, maxQty: number): number {
  if (!Number.isFinite(maxQty) || maxQty <= 0) return 0;
  const shelfSlot = getShelfSlotByItemId(state, itemId);
  if (!shelfSlot || shelfSlot.q <= 0) return 0;
  const take = Math.min(shelfSlot.q, Math.floor(maxQty));
  if (take <= 0) return 0;
  shelfSlot.q -= take;
  return take;
}

/**
 * 倉庫優先・不足分を棚から消費する（ゲートパーツ・大宴会珍味の納品向け）。
 */
export function consumeItemStockStorageFirst(
  state: GameState,
  itemIds: string | readonly string[],
  requiredQty: number
): number {
  if (!Number.isFinite(requiredQty) || requiredQty <= 0) return 0;
  const ids = typeof itemIds === 'string' ? [itemIds] : itemIds;
  let remaining = Math.floor(requiredQty);
  let consumed = 0;

  for (const itemId of ids) {
    if (remaining <= 0) break;
    const taken = consumeStorageStockUpTo(state, itemId, remaining);
    consumed += taken;
    remaining -= taken;
  }

  for (const itemId of ids) {
    if (remaining <= 0) break;
    const taken = consumeShelfStockUpTo(state, itemId, remaining);
    consumed += taken;
    remaining -= taken;
  }

  return consumed;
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
  qty: number,
  options?: GrantItemOptions
): GrantItemResult {
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false };
  const amount = Math.floor(qty);
  if (amount <= 0) return { ok: false };

  const item = getItem(itemId);
  if (!item) return { ok: false };

  let destination: GrantDestination;
  let targetShelfSlot: ShelfSlot | null = null;
  const existingShelfSlot = getShelfSlotByItemId(state, itemId);
  if (existingShelfSlot) {
    existingShelfSlot.q += amount;
    targetShelfSlot = existingShelfSlot;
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
    targetShelfSlot = emptyShelfSlot;
    destination = 'shelf_new';
  }

  let mergedFromDock: number | undefined;
  if (options?.mergeFromDock !== false) {
    const dockQty = Math.floor(state.overflowDock[itemId] || 0);
    if (dockQty > 0) {
      if (targetShelfSlot) {
        targetShelfSlot.q += dockQty;
      } else {
        state.inv[itemId] = (state.inv[itemId] || 0) + dockQty;
      }
      delete state.overflowDock[itemId];
      mergedFromDock = dockQty;
    }
  }

  registerDiscovered(state, itemId, item.name);
  return mergedFromDock !== undefined
    ? { ok: true, destination, mergedFromDock }
    : { ok: true, destination };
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
    return direct.mergedFromDock !== undefined
      ? { ok: true, destination: direct.destination, mergedFromDock: direct.mergedFromDock }
      : { ok: true, destination: direct.destination };
  }

  state.overflowDock[itemId] = (state.overflowDock[itemId] || 0) + amount;
  registerDiscovered(state, itemId, item.name);
  return { ok: true, destination: 'dock' };
}
