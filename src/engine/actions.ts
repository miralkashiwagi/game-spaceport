/**
 * プレイヤー操作および自動化アクション（DOM非依存）。
 * すべての操作関数は結果オブジェクトを返し、UI側でトースト・モーダル・再描画を行う。
 */
import {
  PHASE_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SUPPLY_CONFIG,
} from '../config/balance.ts';
import { ITEMS, getFacility, getItem } from '../data/registry.ts';
import { getStoryBeat } from '../data/stories.ts';
import type {
  ActionResult,
  FacilityId,
  GameState,
  MorningAutoOrderNotice,
  PhaseNumber,
  RebuildActionResult,
  RngFn,
  ShelfSlot,
  StoryBeatId,
} from '../types.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canBuyInterstellarRoute,
  canPromoteToNextRank,
  canStoreItem,
  getCurrentBuyPrice,
  getCurrentPrice,
  getCurrentTraderPrice,
  getDailyEnergyMax,
  getEffectiveAutoBuyPrice,
  getMarketStock,
  getMassProdBonusChance,
  getMorningAutoTargetQty,
  getMutationProbability,
  getPhaseConfig,
  getReactorLevelBonus,
  getRealtimeAutoTargetQty,
  getRebuildCost,
  getRebuildEnergyCost,
  getRemovableZeroStockShelfSlotIndices,
  getRemovableZeroStockStorageItemIds,
  getShelfSlotByItemId,
  getStorageCapacity,
  getStorageUsed,
  getTotalFreeItemSlots,
  getTraderStock,
  getTurnover,
  hasStorageSlot,
  isAnyAutoUnlocked,
  isFacilityLocked,
  isGenreNewsDebuffed,
  isMarketItemAvailableToday,
  isMorningAutoUnlocked,
  isOnShelf,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
  isWholesaleUnlocked,
} from './selectors.ts';
import { appendLog, createFullMarketStock } from './state.ts';
import { markStorySeen } from './stories.ts';
import { grantItemWithDestination } from './inventory.ts';
import { purchaseTraderStock } from './shops.ts';
import { dispatchSalvageMission, flushResolvedMissions, receiveSalvageDockItem } from './salvage.ts';
import { tryGenerateByproduct } from './recycling.ts';

function formatCr(n: number): string {
  return Math.round(n).toLocaleString();
}

function finalizePurchasedItem(
  state: GameState,
  itemId: string,
  itemName: string,
  qty: number
): ActionResult {
  const grant = grantItemWithDestination(state, itemId, qty);
  if (grant.destination === 'shelf_new') {
    appendLog(state, `陳列棚へ配置: ${itemName} ×${qty}（倉庫満杯）`, 'sys');
    return { ok: true, toast: '倉庫が満杯のため陳列棚へ配置しました' };
  }
  return { ok: true };
}

function syncMarketStockAfterRankUp(state: GameState, prevPhase: PhaseNumber): void {
  const prevFull = createFullMarketStock(prevPhase, false, state.day);
  const nextFull = createFullMarketStock(state.phase, state.end, state.day);
  for (const [id, cap] of Object.entries(nextFull)) {
    if (!(id in state.marketStock)) {
      state.marketStock[id] = cap;
    } else {
      const prevCap = prevFull[id] ?? 0;
      const diff = Math.max(0, cap - prevCap);
      state.marketStock[id] = Math.min(cap, state.marketStock[id] + diff);
    }
  }
}

function applyPhaseRankUp(state: GameState, nextPhase: PhaseNumber): void {
  const prevPhase = state.phase;
  const prevMaxEn = getDailyEnergyMax(state);
  state.phase = nextPhase;
  const nextMaxEn = getDailyEnergyMax(state);
  const enDiff = Math.max(0, nextMaxEn - prevMaxEn);
  state.en = Math.min(nextMaxEn, state.en + enDiff);
  syncMarketStockAfterRankUp(state, prevPhase);
}

export function buyItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item || qty <= 0) return { ok: false };

  if (!canBuyFromMarket(state, item)) {
    return { ok: false, toast: '現在この商品は市場から仕入れできません' };
  }
  if (!isMarketItemAvailableToday(state, item)) {
    return { ok: false, toast: '本日は入荷していません（明日入荷予定）' };
  }

  const stock = getMarketStock(state, item);
  if (stock <= 0) {
    return { ok: false, toast: '本日の市場在庫は売り切れです' };
  }
  if (qty > stock) {
    return { ok: false, toast: `本日の市場在庫が不足しています（残り ${stock}個）` };
  }

  const totalCost = getCurrentBuyPrice(state, itemId) * qty;
  if (state.cr < totalCost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚の枠がいっぱいです（撤去・廃棄か設備拡張）' };
  }

  state.cr -= totalCost;
  state.dayExp += totalCost;
  state.marketStock[item.id] = stock - qty;
  return finalizePurchasedItem(state, itemId, item.name, qty);
}

export function buyTraderItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item || !Number.isInteger(qty) || qty <= 0 || !canBuyFromTrader(state, item)) {
    return { ok: false, toast: '現在この商品は行商から仕入れできません' };
  }

  const stock = getTraderStock(state, item);
  if (qty > stock) {
    return { ok: false, toast: `行商在庫が不足しています（残り ${stock}個）` };
  }

  const totalCost = getCurrentTraderPrice(state, itemId) * qty;
  if (state.cr < totalCost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚の枠がいっぱいです（撤去・廃棄か設備拡張）' };
  }

  if (!purchaseTraderStock(state, itemId, qty)) {
    return { ok: false, toast: '行商在庫が更新されました。もう一度お試しください' };
  }
  return finalizePurchasedItem(state, itemId, item.name, qty);
}

export function buyWholesaleItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item || qty <= 0) return { ok: false };

  if (!isWholesaleUnlocked(state, itemId)) {
    return { ok: false, toast: `卸発注は累計${SUPPLY_CONFIG.wholesaleUnlockSold}個販売で解放されます` };
  }

  const totalCost = item.wholesalePrice * qty;
  if (state.cr < totalCost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚の枠がいっぱいです（撤去・廃棄か設備拡張）' };
  }

  state.cr -= totalCost;
  state.dayExp += totalCost;
  return finalizePurchasedItem(state, itemId, item.name, qty);
}

export function rebuildItem(
  state: GameState,
  itemId: string,
  count: number | 'all',
  isRunning = false,
  rng: RngFn = Math.random
): RebuildActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item?.rebuild || !isRebuildUnlocked(state, itemId)) {
    return { ok: false };
  }

  const recipe = item.rebuild;
  const k = getRebuildCost(state, itemId);
  const maxIterations = count === 'all' ? 9999 : Math.max(1, Number(count) || 1);
  const energyCost = getRebuildEnergyCost(state, itemId);
  const bonusChance = getMassProdBonusChance(state);
  const shelfSlot = getShelfSlotByItemId(state, itemId);
  const getAvailableStock = (): number =>
    shelfSlot ? shelfSlot.q : state.inv[itemId] || 0;

  const candidateOutputs = [recipe.to];
  if (recipe.mutation && recipe.mutation.itemId !== recipe.to) {
    candidateOutputs.push(recipe.mutation.itemId);
  }
  const hasUnstoredCandidate = candidateOutputs.some(
    (outId) => !isOnShelf(state, outId) && !hasStorageSlot(state, outId)
  );
  const neededSlots = hasUnstoredCandidate ? 1 : 0;
  const freeSlots = getTotalFreeItemSlots(state);

  if (getAvailableStock() < k) {
    return { ok: false, toast: `素材が不足しています（必要: ${k}個）` };
  }
  if (state.en < energyCost) {
    return { ok: false, toast: `ENが不足しています（必要: ${energyCost} EN）` };
  }
  if (freeSlots < neededSlots) {
    return { ok: false, toast: '倉庫と陳列棚の枠が足りません（成果物の保管先が必要）' };
  }

  const isMut = Boolean(recipe.mutation && rng() < getMutationProbability(state, itemId));
  const outputId = isMut && recipe.mutation ? recipe.mutation.itemId : recipe.to;

  let normalCount = 0;
  let normalIterations = 0;
  let mutationCount = 0;
  let bonusCount = 0;
  let byproductSkippedCount = 0;
  let placedOnEmptyShelf = false;
  let iterations = 0;
  let energySpent = 0;
  let xpGained = 0;

  while (iterations < maxIterations && getAvailableStock() >= k && state.en >= energyCost) {
    state.en -= energyCost;
    energySpent += energyCost;
    xpGained += recipe.difficulty * REBUILD_ENERGY_CONFIG.xpPerDifficulty;
    if (shelfSlot) {
      shelfSlot.q -= k;
    } else {
      state.inv[itemId] -= k;
    }
    iterations += 1;

    const gotBonus = bonusChance > 0 && rng() < bonusChance;
    const qty = gotBonus ? 2 : 1;
    const grant = grantItemWithDestination(state, outputId, qty);
    if (grant.destination === 'shelf_new') {
      placedOnEmptyShelf = true;
    }

    if (isMut && recipe.mutation) {
      mutationCount += qty;
    } else {
      normalCount += qty;
      normalIterations += 1;
    }
    if (gotBonus) {
      bonusCount += 1;
    }
    if (tryGenerateByproduct(state, item.genre, rng) === 'skipped') {
      byproductSkippedCount += 1;
    }
  }

  state.xp += xpGained;

  let flushed = 0;
  if (shelfSlot) {
    tryRealtimeAutoOrderSlot(state, shelfSlot);
  } else {
    tryRealtimeAutoOrderStorageItem(state, itemId);
    if ((state.inv[itemId] || 0) <= 0 && !isAnyAutoUnlocked(state, itemId)) {
      delete state.inv[itemId];
      flushed = flushResolvedMissions(state);
    }
  }

  const shelfSuffix = placedOnEmptyShelf ? '（陳列棚へ配置）' : '';
  const targetItem = getItem(recipe.to);
  if (mutationCount > 0 && recipe.mutation) {
    const mutItem = getItem(recipe.mutation.itemId);
    if (mutItem) {
      appendLog(state, `変異発生！ ${mutItem.name} ×${mutationCount} を入手${shelfSuffix}`, 'mut');
    }
  }
  if (normalCount > 0 && targetItem) {
    appendLog(
      state,
      `リビルド: ${item.name} ×${k * normalIterations} → ${targetItem.name} ×${normalCount}${shelfSuffix}`,
      'sys'
    );
  }
  if (bonusCount > 0) {
    appendLog(state, `量子量産ボーナス発動！ 追加生産 +${bonusCount}個`, 'unl');
  }

  const stoppedByEnergy =
    iterations < maxIterations && getAvailableStock() >= k && state.en < energyCost;
  const baseToast = stoppedByEnergy
    ? 'ENが不足したため途中で停止しました'
    : `EN −${energySpent} / XP +${xpGained}`;

  let toast = bonusCount > 0 ? `量産ボーナス +${bonusCount}！ ${baseToast}` : baseToast;
  if (placedOnEmptyShelf) {
    toast += '（倉庫満杯のため陳列棚へ配置）';
  }
  if (byproductSkippedCount > 0) {
    toast += '（倉庫・陳列棚満杯で副産物を見送り）';
  }
  if (flushed > 0) {
    toast += `（サルベージ待機報酬 ${flushed}件を回収）`;
  }

  return {
    ok: true,
    normalCount,
    mutationCount,
    bonusCount,
    toast,
  };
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

  const prevInv = { ...state.inv };
  const prevUsed = getStorageUsed(state);
  const prevId = slot.id;
  const prevQty = slot.q;
  const shouldDiscardZeroPrev = Boolean(
    prevId && prevQty <= 0 && !isAnyAutoUnlocked(state, prevId)
  );

  // 既存アイテムを倉庫へ戻す（在庫0かつ自動仕入れ未解放なら0個枠を作らず撤去）
  if (slot.id && !shouldDiscardZeroPrev) {
    state.inv[slot.id] = (state.inv[slot.id] || 0) + slot.q;
  }

  slot.id = nextItemId || null;
  slot.q = 0;

  if (slot.id) {
    slot.q = state.inv[slot.id] || 0;
    delete state.inv[slot.id];
  }

  const nextUsed = getStorageUsed(state);
  if (nextUsed > getStorageCapacity(state) && nextUsed > prevUsed) {
    state.inv = prevInv;
    slot.id = prevId;
    slot.q = prevQty;
    return { ok: false, toast: '倉庫の枠が足りません' };
  }

  if (shouldDiscardZeroPrev) {
    const flushed = flushResolvedMissions(state);
    if (flushed > 0) {
      return { ok: true, toast: `サルベージ待機報酬 ${flushed}件を回収しました` };
    }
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
    if (
      isAnyAutoUnlocked(state, itemId) &&
      (hasStorageSlot(state, itemId) || getStorageUsed(state) < getStorageCapacity(state))
    ) {
      state.inv[itemId] = state.inv[itemId] || 0;
    }
    slot.id = null;
    slot.q = 0;
    const flushed = flushResolvedMissions(state);
    if (flushed > 0) {
      return { ok: true, toast: `サルベージ待機報酬 ${flushed}件を回収しました` };
    }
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
  appendLog(state, `${qty <= 0 ? '撤去' : '廃棄'}: ${item.name}`, 'sys');
  const flushed = flushResolvedMissions(state);
  if (flushed > 0) {
    return { ok: true, toast: `サルベージ待機報酬 ${flushed}件を回収しました` };
  }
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
  const item = getItem(slot.id);
  const itemName = item?.name ?? slot.id;
  const qty = slot.q;
  slot.id = null;
  slot.q = 0;
  appendLog(state, `${qty <= 0 ? '撤去' : '廃棄'}: ${itemName}`, 'sys');
  const flushed = flushResolvedMissions(state);
  if (flushed > 0) {
    return { ok: true, toast: `サルベージ待機報酬 ${flushed}件を回収しました` };
  }
  return { ok: true };
}

export function discardZeroStockItems(state: GameState, isRunning = false): ActionResult {
  if (isRunning) return { ok: false };
  const emptyIds = getRemovableZeroStockStorageItemIds(state);
  if (emptyIds.length === 0) {
    return { ok: false, toast: '撤去できる在庫0枠はありません' };
  }
  for (const itemId of emptyIds) {
    delete state.inv[itemId];
  }
  const count = emptyIds.length;
  appendLog(state, `空枠撤去: ${count}件の在庫0枠を撤去`, 'sys');
  const flushed = flushResolvedMissions(state);
  const toast =
    flushed > 0
      ? `在庫0の枠を${count}件撤去しました（サルベージ待機報酬 ${flushed}件を回収）`
      : `在庫0の枠を${count}件撤去しました`;
  return { ok: true, toast };
}

export function clearZeroStockShelfSlots(
  state: GameState,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slotIndices = getRemovableZeroStockShelfSlotIndices(state);
  if (slotIndices.length === 0) {
    return { ok: false, toast: '撤去できる在庫0の棚はありません' };
  }
  for (const index of slotIndices) {
    state.shelf[index].id = null;
    state.shelf[index].q = 0;
  }
  const count = slotIndices.length;
  appendLog(state, `陳列棚撤去: ${count}件の在庫0枠を撤去`, 'sys');
  const flushed = flushResolvedMissions(state);
  const toast =
    flushed > 0
      ? `陳列棚の在庫0枠を${count}件撤去しました（サルベージ待機報酬 ${flushed}件を回収）`
      : `陳列棚の在庫0枠を${count}件撤去しました`;
  return { ok: true, toast };
}

export function toggleMorningAuto(state: GameState, itemId: string): ActionResult {
  if (!isMorningAutoUnlocked(state, itemId)) return { ok: false };
  state.autoMorning[itemId] = !state.autoMorning[itemId];
  return { ok: true };
}

export function toggleRealtimeAuto(state: GameState, itemId: string): ActionResult {
  if (!isRealtimeAutoUnlocked(state, itemId)) return { ok: false };
  state.autoRealtime[itemId] = !state.autoRealtime[itemId];
  return { ok: true };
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

export function toggleFacilitySwitch(state: GameState, facilityId: FacilityId): ActionResult {
  const facility = getFacility(facilityId);
  if (!facility?.toggle) return { ok: false };
  if (!(state.lv[facilityId] > 0)) return { ok: false };
  const key = facility.toggle.stateKey;
  state[key] = !state[key];
  return { ok: true };
}

export function upgradeFacility(
  state: GameState,
  facilityId: FacilityId,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const facility = getFacility(facilityId);
  if (!facility) return { ok: false };

  const lv = state.lv[facilityId] || 0;
  if (lv >= facility.costs.length) return { ok: false };

  if (isFacilityLocked(state, facility)) {
    return { ok: false, toast: '必要ランクに到達すると解放されます' };
  }

  const cost = facility.costs[lv];
  if (state.cr < cost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= cost;
  state.lv[facilityId] = lv + 1;
  let flushed = 0;
  if (facilityId === 'shelf') {
    state.shelf.push({ id: null, q: 0 });
    flushed = flushResolvedMissions(state);
  } else if (facilityId === 'store') {
    flushed = flushResolvedMissions(state);
  } else if (facilityId === 'reactor') {
    const nextMaxEn = getDailyEnergyMax(state);
    const gain = getReactorLevelBonus(state.lv.reactor);
    state.en = Math.min(nextMaxEn, state.en + gain);
  }
  appendLog(state, `設備投資: ${facility.name} Lv${state.lv[facilityId]}`, 'unl');
  if (flushed > 0) {
    return { ok: true, toast: `サルベージ待機報酬 ${flushed}件を回収しました` };
  }
  return { ok: true };
}

export function repayDebt(
  state: GameState,
  payAll: boolean,
  isRunning = false
): ActionResult {
  if (isRunning || state.phase !== 1) return { ok: false };
  const p1 = PHASE_CONFIG[1];
  const amount = payAll ? state.debt : Math.min(p1.partialRepayStep, state.debt);
  if (amount <= 0) return { ok: false };

  if (state.cr < amount) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= amount;
  state.debt = Math.max(0, state.debt - amount);

  if (state.debt === 0) {
    applyPhaseRankUp(state, 2);
    markStorySeen(state, 'rank_g');
    appendLog(state, '借金完済！正規ショップ認可（ランクG）＆特殊規格素材解禁', 'unl');
    return {
      ok: true,
      modal: {
        title: '借金完済 ― 正規ショップ認可（ランクG）',
        story: getStoryBeat('rank_g'),
        lines: [
          '来客数やお客様のまとめ買いが増え、市場の在庫数も増えました。設備投資はランクに応じて順次解禁されます。',
          '特殊規格ジャンク（4段階ルート）の市場仕入れが開通しました。',
          '次の目標：ランクF 昇格審査。',
        ],
      },
    };
  }

  return { ok: true };
}

export function promoteRank(state: GameState, isRunning = false): ActionResult {
  if (isRunning || !canPromoteToNextRank(state)) return { ok: false };
  const currCfg = getPhaseConfig(state.phase);
  if (currCfg.kind !== 'exam') return { ok: false };

  state.cr -= currCfg.examFee;
  const nextPhase = (state.phase + 1) as PhaseNumber;
  applyPhaseRankUp(state, nextPhase);

  const nextCfg = getPhaseConfig(nextPhase);
  appendLog(state, `${nextCfg.rankLabel} 昇格！${currCfg.rewardSummary.replace('報酬: ', '')}`, 'unl');

  const perks: string[] = [];
  if (nextCfg.baseCustomers > currCfg.baseCustomers) {
    perks.push('来客数アップ');
  }
  if (nextCfg.maxPurchaseQty > currCfg.maxPurchaseQty) {
    perks.push('まとめ買い増');
  }
  if (
    nextCfg.marketCaps.r1 > currCfg.marketCaps.r1 ||
    nextCfg.marketCaps.special > currCfg.marketCaps.special ||
    nextCfg.marketCaps.shopMid > currCfg.marketCaps.shopMid ||
    nextCfg.marketCaps.r2 > currCfg.marketCaps.r2
  ) {
    perks.push('市場の在庫数アップ');
  }

  const lines: string[] = [`${nextCfg.rankLabel} に昇格しました！`];
  if (perks.length > 0) {
    lines.push(`特典: ${perks.join('・')}`);
  }
  if (nextPhase === 3) {
    lines.push('サルベージ探査機と高精度スキャナが解禁されました。');
  } else if (nextPhase === 4) {
    lines.push('星間バイオ・メディカル商会が開店しました。');
    lines.push('自動陳列ドローンが解禁されました。');
  } else if (nextPhase === 5) {
    lines.push('軌道軍需払い下げデポが開店しました。');
    lines.push('定期行商に深域便が加わり、亜空間マーケティングが解禁されました。');
  } else if (nextPhase === 6) {
    lines.push('古代遺物・深宇宙ブローカーとランク2素材の仕入れが解禁されました。');
  } else if (nextPhase === 7) {
    lines.push('量子量産モジュールが解禁されました。');
  } else if (nextPhase === 8) {
    lines.push(`最終目標：星間交易ルート買収（${formatCr(PHASE_CONFIG[8].routePrice)} CR）が解禁されました！`);
  }

  const PROMOTION_STORY_MAP: Readonly<Partial<Record<PhaseNumber, StoryBeatId>>> = {
    3: 'rank_f',
    4: 'rank_e',
    5: 'rank_d',
    6: 'rank_c',
    7: 'rank_b',
    8: 'rank_a',
  };
  const storyId = PROMOTION_STORY_MAP[nextPhase];
  if (storyId) {
    markStorySeen(state, storyId);
  }

  return {
    ok: true,
    modal: {
      title: `${nextCfg.rankLabel} 昇格！`,
      ...(storyId ? { story: getStoryBeat(storyId) } : {}),
      lines,
    },
  };
}

export function purchaseInterstellarRoute(state: GameState, isRunning = false): ActionResult {
  if (isRunning || !canBuyInterstellarRoute(state)) return { ok: false };
  const p8 = PHASE_CONFIG[8];
  state.cr -= p8.routePrice;
  state.end = true;
  markStorySeen(state, 'clear');
  appendLog(state, '星間交易ルートを買収！星間交易オーナーへ（エンドレス営業）', 'unl');
  return {
    ok: true,
    modal: {
      title: 'ゲームクリア！ ― 星間交易オーナー',
      story: getStoryBeat('clear'),
      stats: [
        { label: 'クリア日数', value: `${state.day} 日` },
        { label: '総売上', value: `${formatCr(state.total)} CR` },
        { label: '図鑑達成率', value: `${Object.keys(state.disc).length} / ${ITEMS.length}` },
      ],
      lines: [
        '店舗の評判が最高潮に達して来客数がさらに増加し、エンドレス営業モードが解放されました。',
        `図鑑コンプリート（全${ITEMS.length}種）を目指しましょう！`,
      ],
    },
  };
}

export function dispatchSalvage(
  state: GameState,
  zoneId: Parameters<typeof dispatchSalvageMission>[1],
  isRunning = false
): ActionResult {
  return dispatchSalvageMission(state, zoneId, isRunning);
}

export function claimSalvageDockItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  return receiveSalvageDockItem(state, itemId, qty, isRunning);
}

function applyMorningAutoOrder(
  state: GameState,
  itemId: string,
  currentQty: number,
  onOrder: (qty: number) => void
): MorningAutoOrderNotice | null {
  if (!state.autoMorning[itemId] || !isMorningAutoUnlocked(state, itemId)) return null;
  const target = getMorningAutoTargetQty(state, itemId);
  if (currentQty >= target) return null;

  const item = getItem(itemId);
  const unitPrice = getEffectiveAutoBuyPrice(state, itemId);
  if (!item || unitPrice <= 0) return null;

  const needed = target - currentQty;
  const affordable = Math.floor(state.cr / unitPrice);
  const qty = Math.min(needed, affordable);
  if (qty < 1) return null;

  const spend = qty * unitPrice;
  state.cr -= spend;
  state.dayExp += spend;
  onOrder(qty);
  appendLog(state, `朝補充: ${item.name} ×${qty} −${formatCr(spend)} CR`, 'sys');
  return { itemName: item.name, qty, cost: spend };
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
  if (!hasStorageSlot(state, itemId) || isOnShelf(state, itemId)) return null;
  const currentQty = state.inv[itemId] || 0;
  return applyMorningAutoOrder(state, itemId, currentQty, (qty) => {
    state.inv[itemId] = currentQty + qty;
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
  if (currentQty >= trigger) return false;

  const item = getItem(itemId);
  const unitPrice = getEffectiveAutoBuyPrice(state, itemId);
  if (!item || unitPrice <= 0) return false;

  const needed = target - currentQty;
  const affordable = Math.floor(state.cr / unitPrice);
  const qty = Math.min(needed, affordable);
  if (qty < 1) return false;

  const spend = qty * unitPrice;
  state.cr -= spend;
  state.dayExp += spend;
  onOrder(qty);
  appendLog(state, `随時補充: ${item.name} ×${qty} −${formatCr(spend)} CR`, 'sys');
  return true;
}

export function tryRealtimeAutoOrderSlot(state: GameState, slot: ShelfSlot): boolean {
  if (!slot.id) return false;
  return applyRealtimeAutoOrder(state, slot.id, slot.q, (qty) => {
    slot.q += qty;
  });
}

export function tryRealtimeAutoOrderStorageItem(state: GameState, itemId: string): boolean {
  if (!hasStorageSlot(state, itemId) || isOnShelf(state, itemId)) return false;
  const currentQty = state.inv[itemId] || 0;
  return applyRealtimeAutoOrder(state, itemId, currentQty, (qty) => {
    state.inv[itemId] = currentQty + qty;
  });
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
      !isGenreNewsDebuffed(state, item.genre)
  );

  if (inWarehouse.length === 0) return false;

  const otherShelfGenres = new Set(
    state.shelf
      .filter((s) => s !== slot && s.id !== null && s.q > 0)
      .map((s) => getItem(s.id!)?.genre)
      .filter((g): g is NonNullable<typeof g> => Boolean(g))
  );
  const soldGenresToday = new Set(state.daySoldGenres);

  const compareByDemandThenPrice = (
    a: (typeof ITEMS)[number],
    b: (typeof ITEMS)[number]
  ): number => {
    const turnoverDiff = getTurnover(state, b.genre) - getTurnover(state, a.genre);
    if (Math.abs(turnoverDiff) > 1e-9) return turnoverDiff;
    return getCurrentPrice(state, b.id) - getCurrentPrice(state, a.id);
  };

  let next = inWarehouse
    .filter((item) => !otherShelfGenres.has(item.genre) && !soldGenresToday.has(item.genre))
    .sort(compareByDemandThenPrice)[0];

  if (!next) {
    next = inWarehouse
      .filter((item) => !otherShelfGenres.has(item.genre))
      .sort(compareByDemandThenPrice)[0];
  }

  if (!next && !isGenreNewsDebuffed(state, currentItem.genre)) {
    next = inWarehouse
      .filter((item) => item.genre === currentItem.genre)
      .sort((a, b) => getCurrentPrice(state, b.id) - getCurrentPrice(state, a.id))[0];
  }

  if (!next) {
    next = [...inWarehouse].sort(compareByDemandThenPrice)[0];
  }

  if (!next) return false;

  if (slot.q > 0 || isAnyAutoUnlocked(state, currentItem.id)) {
    state.inv[currentItem.id] = (state.inv[currentItem.id] || 0) + slot.q;
  }
  slot.id = next.id;
  slot.q = state.inv[next.id];
  delete state.inv[next.id];
  appendLog(state, `ドローン入替: ${currentItem.name} → ${next.name}`, 'sys');
  return true;
}
