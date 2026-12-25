/**
 * 在庫・倉庫・陳列棚・一時保管ドック・図鑑カウントに関する派生値計算（DOM非依存）。
 */
import { WAREHOUSE_CONFIG } from '../../config/balance.ts';
import { getItem } from '../../data/registry.ts';
import type { GameState, ShelfSlot } from '../../types.ts';

export interface ZeroStockShelfSlotWarning {
  readonly slotIndex: number;
  readonly itemId: string;
  readonly itemName: string;
}

export interface StartDayShelfWarnings {
  readonly emptySlots: readonly number[];
  readonly zeroStockSlots: readonly ZeroStockShelfSlotWarning[];
}

export function getSoldCount(state: GameState, itemId: string): number {
  return state.sold[itemId] || 0;
}

export function getInventoryCount(state: GameState, itemId: string): number {
  return state.inv[itemId] || 0;
}

export function hasStorageSlot(state: GameState, itemId: string): boolean {
  return Object.prototype.hasOwnProperty.call(state.inv, itemId);
}

export function getStorageUsed(state: GameState): number {
  return Object.keys(state.inv).length;
}

export function getStorageCapacity(state: GameState): number {
  return WAREHOUSE_CONFIG.baseSlots + (state.lv.store || 0) * WAREHOUSE_CONFIG.slotsPerLevel;
}

export function getWarehouseItemIds(state: GameState): string[] {
  return Object.keys(state.inv).filter((id) => hasStorageSlot(state, id));
}

export function isOnShelf(state: GameState, itemId: string): boolean {
  return state.shelf.some((slot) => slot.id === itemId);
}

export function getShelfSlotByItemId(state: GameState, itemId: string): ShelfSlot | undefined {
  return state.shelf.find((slot) => slot.id === itemId);
}

export function getEmptyShelfSlotCount(state: GameState): number {
  return state.shelf.filter((slot) => slot.id === null).length;
}

export function getFirstEmptyShelfSlot(state: GameState): ShelfSlot | undefined {
  return state.shelf.find((slot) => slot.id === null);
}

export function getTotalFreeItemSlots(state: GameState): number {
  const freeStorage = Math.max(0, getStorageCapacity(state) - getStorageUsed(state));
  return freeStorage + getEmptyShelfSlotCount(state);
}

export function canStoreItem(state: GameState, itemId: string): boolean {
  return isOnShelf(state, itemId) || hasStorageSlot(state, itemId) || getTotalFreeItemSlots(state) > 0;
}

export function canReturnShelfSlotToStorage(state: GameState, slotIndex: number): boolean {
  const slot = state.shelf[slotIndex];
  if (!slot?.id) return false;
  if (slot.q <= 0) return true;
  return hasStorageSlot(state, slot.id) || getStorageUsed(state) < getStorageCapacity(state);
}

export function getOwnedStockForRebuild(state: GameState, itemId: string): number {
  const shelfSlot = getShelfSlotByItemId(state, itemId);
  return shelfSlot ? shelfSlot.q : getInventoryCount(state, itemId);
}

export function getTotalOwnedCount(state: GameState, itemId: string): number {
  const shelfQty = getShelfSlotByItemId(state, itemId)?.q ?? 0;
  return shelfQty + getInventoryCount(state, itemId);
}

export function getOverflowDockCount(state: GameState): number {
  let total = 0;
  for (const qty of Object.values(state.overflowDock)) {
    if (qty > 0) total += Math.floor(qty);
  }
  return total;
}

export function hasOverflowDockItems(state: GameState): boolean {
  return Object.values(state.overflowDock).some((qty) => qty > 0);
}

export function hasExistingItemSlot(state: GameState, itemId: string): boolean {
  return isOnShelf(state, itemId) || hasStorageSlot(state, itemId);
}

export function isMarketPurchaseBlockedByDock(state: GameState, itemId: string): boolean {
  return hasOverflowDockItems(state) && !hasExistingItemSlot(state, itemId);
}

export function getDiscoveredCount(state: GameState): number {
  return Object.keys(state.disc).length;
}

export function getSoldItemCount(state: GameState): number {
  let count = 0;
  for (const qty of Object.values(state.sold)) {
    if (qty > 0) count += 1;
  }
  return count;
}

export function getStartDayShelfWarnings(state: GameState): StartDayShelfWarnings {
  const emptySlots: number[] = [];
  const zeroStockSlots: ZeroStockShelfSlotWarning[] = [];

  for (let index = 0; index < state.shelf.length; index += 1) {
    const slot = state.shelf[index];
    if (slot.id === null) {
      emptySlots.push(index);
      continue;
    }

    if (slot.q <= 0) {
      const item = getItem(slot.id);
      zeroStockSlots.push({
        slotIndex: index,
        itemId: slot.id,
        itemName: item?.name ?? slot.id,
      });
    }
  }

  return { emptySlots, zeroStockSlots };
}
