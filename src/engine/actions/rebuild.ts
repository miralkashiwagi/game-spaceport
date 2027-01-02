/**
 * リビルド・「使う」4アクション・賑わいブーム・工房レベル成長アクション（DOM非依存）。
 */
import { BUSTLE_CONFIG, REBUILD_CONFIG, WORKSHOP_LEVEL_CONFIG } from '../../config/balance.ts';
import { getItem } from '../../data/registry.ts';
import { pickRandom, rollInt, shuffleInPlace } from '../../shared/random.ts';
import type {
  ActionResult,
  GameState,
  InfoModalPayload,
  ItemUseKind,
  MutationKind,
  RebuildActionResult,
  RngFn,
  WorkshopGrowthKey,
  WorkshopGrowthResult,
} from '../../types.ts';
import { cleanupZeroInventory, consumeItemStockWithLocation, grantItemOrDock } from '../inventory.ts';
import { generateFailureByproduct } from '../recycling.ts';
import {
  getDailyEnergyMax,
  getItemAnalyzeTp,
  getItemUseActions,
  getMutationProbability,
  getNeedWorkshopTp,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessBreakdown,
  getShelfSlotByItemId,
  getTotalOwnedCount,
  isBustleBoomActive,
  isDayFoodBuffMaxed,
  isDayMedBuffMaxed,
  isRebuildUnlocked,
} from '../selectors.ts';
import { appendLog } from '../state.ts';
import { createStoryModalPayload, hasSeenStory, markStorySeen } from '../stories.ts';
import { tryRealtimeAutoOrderSlot, tryRealtimeAutoOrderStorageItem } from './supply.ts';

export function addWorkshopTp(
  state: GameState,
  amount: number,
  rng: RngFn = Math.random
): WorkshopGrowthResult {
  const tpGained = Math.max(0, Math.floor(amount || 0));
  const prevLevel = state.workshopLevel || 0;
  const gainedCounts: Record<WorkshopGrowthKey, number> = {
    enEfficiency: 0,
    successRate: 0,
    mutationRate: 0,
    reputation: 0,
  };
  const unlockedMilestones: number[] = [];

  if (tpGained > 0) {
    state.workshopLevel = prevLevel;
    state.workshopExp = (state.workshopExp || 0) + tpGained;
    state.workshopGrowthCounts ??= {
      enEfficiency: 0,
      successRate: 0,
      mutationRate: 0,
      reputation: 0,
    };
    state.workshopGrowthBag ??= [];

    while (state.workshopExp >= getNeedWorkshopTp(state.workshopLevel)) {
      state.workshopExp -= getNeedWorkshopTp(state.workshopLevel);
      state.workshopLevel += 1;

      if (!state.workshopGrowthBag || state.workshopGrowthBag.length === 0) {
        state.workshopGrowthBag = shuffleInPlace([...WORKSHOP_LEVEL_CONFIG.growthBagKeys], rng);
      }

      const key = state.workshopGrowthBag.pop();
      if (key) {
        state.workshopGrowthCounts[key] = (state.workshopGrowthCounts[key] || 0) + 1;
        gainedCounts[key] += 1;
      }

      if ((WORKSHOP_LEVEL_CONFIG.materialDiscountLevels as readonly number[]).includes(state.workshopLevel)) {
        unlockedMilestones.push(state.workshopLevel);
      }
    }
  }

  return {
    tpGained,
    prevLevel,
    newLevel: state.workshopLevel,
    levelsGained: state.workshopLevel - prevLevel,
    gainedCounts,
    unlockedMilestones,
  };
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
  const maxIterations = count === 'all' ? 9999 : Math.max(1, Math.floor(Number(count) || 1));
  const energyCost = getRebuildEnergyCost(state, itemId);
  const { successRate, greatSuccessRate } = getRebuildSuccessBreakdown(state, itemId);
  const mutationProb = getMutationProbability(state, itemId);

  const shelfSlot = getShelfSlotByItemId(state, itemId);
  const getAvailableStock = (): number => (shelfSlot ? shelfSlot.q : state.inv[itemId] || 0);

  if (getAvailableStock() < k) {
    return { ok: false, toast: `素材が不足しています（必要: ${k}個）` };
  }
  if (state.en < energyCost) {
    return { ok: false, toast: `ENが不足しています（必要: ${energyCost} EN）` };
  }

  let normalAttempts = 0;
  let normalCount = 0;
  let mutationCount = 0;
  let greatSuccessCount = 0;
  let failCount = 0;
  let byproductCount = 0;
  let dockedCount = 0;
  let placedOnEmptyShelf = false;
  let iterations = 0;
  let energySpent = 0;
  const mutationKinds: MutationKind[] = [];
  const mutationCountsById: Record<string, number> = {};

  while (iterations < maxIterations && getAvailableStock() >= k && state.en >= energyCost) {
    state.en -= energyCost;
    energySpent += energyCost;
    if (shelfSlot) {
      shelfSlot.q -= k;
    } else {
      state.inv[itemId] = (state.inv[itemId] || 0) - k;
      cleanupZeroInventory(state, itemId);
    }

    state.totalRebuilds += 1;
    iterations += 1;

    const isSuccess = successRate >= 100 || rng() * 100 < successRate;
    if (!isSuccess) {
      failCount += 1;
      const bp = generateFailureByproduct(state, item.genre, recipe.difficulty);
      if (bp) {
        byproductCount += 1;
        if (bp.destination === 'dock') dockedCount += 1;
        if (bp.mergedFromDock) dockedCount = Math.max(0, dockedCount - bp.mergedFromDock);
        if (bp.destination === 'shelf_new') placedOnEmptyShelf = true;
      }
      continue;
    }

    const mutIds = recipe.mutationIds ?? [];
    const isMut = mutIds.length > 0 && mutationProb > 0 && rng() < mutationProb;

    if (isMut) {
      const mutId = pickRandom(mutIds, rng);
      if (!mutId) continue;
      const grant = grantItemOrDock(state, mutId, 1);
      if (grant.ok) {
        mutationCount += 1;
        mutationCountsById[mutId] = (mutationCountsById[mutId] || 0) + 1;
        const mutItem = getItem(mutId);
        if (mutItem?.mutationKind) {
          mutationKinds.push(mutItem.mutationKind);
        }
        if (grant.destination === 'dock') dockedCount += 1;
        if (grant.mergedFromDock) dockedCount = Math.max(0, dockedCount - grant.mergedFromDock);
        if (grant.destination === 'shelf_new') placedOnEmptyShelf = true;
      }
    } else {
      normalAttempts += 1;
      const grant = grantItemOrDock(state, recipe.to, 1);
      if (grant.ok) {
        normalCount += 1;
        if (grant.destination === 'dock') dockedCount += 1;
        if (grant.mergedFromDock) dockedCount = Math.max(0, dockedCount - grant.mergedFromDock);
        if (grant.destination === 'shelf_new') placedOnEmptyShelf = true;
      }
    }

    if (greatSuccessRate > 0 && rng() * 100 < greatSuccessRate) {
      const extraGrant = grantItemOrDock(state, recipe.to, 1);
      if (extraGrant.ok) {
        greatSuccessCount += 1;
        normalCount += 1;
        if (extraGrant.destination === 'dock') dockedCount += 1;
        if (extraGrant.mergedFromDock) {
          dockedCount = Math.max(0, dockedCount - extraGrant.mergedFromDock);
        }
        if (extraGrant.destination === 'shelf_new') placedOnEmptyShelf = true;
      }
    }
  }

  if (shelfSlot) {
    tryRealtimeAutoOrderSlot(state, shelfSlot);
  } else {
    tryRealtimeAutoOrderStorageItem(state, itemId);
    cleanupZeroInventory(state, itemId);
  }

  const shelfSuffix = placedOnEmptyShelf ? '（陳列棚へ配置）' : '';
  const targetItem = getItem(recipe.to);

  for (const [mutId, qty] of Object.entries(mutationCountsById)) {
    const mutItem = getItem(mutId);
    if (mutItem) {
      appendLog(state, `変異発生！ ${mutItem.name} ×${qty} を入手${shelfSuffix}`, 'mut');
    }
  }
  if (normalCount > 0 && targetItem) {
    if (normalAttempts > 0) {
      appendLog(
        state,
        `リビルド: ${item.name} ×${k * normalAttempts} → ${targetItem.name} ×${normalCount}${greatSuccessCount > 0 ? `（大成功 +${greatSuccessCount}）` : ''}${shelfSuffix}`,
        'sys'
      );
    } else {
      appendLog(
        state,
        `大成功ボーナス: ${targetItem.name} ×${normalCount}${shelfSuffix}`,
        'sys'
      );
    }
  }
  if (failCount > 0) {
    appendLog(state, `リビルド失敗: ${failCount}回（副産物 ${byproductCount}個回収）`, 'sys');
  }

  const successIterations = iterations - failCount;
  const successPtsPerRebuild = REBUILD_CONFIG.tpRewardByDifficulty[recipe.difficulty];
  const failPtsPerRebuild = Math.floor(successPtsPerRebuild * REBUILD_CONFIG.failTpRewardRate);
  const gainedPts = successIterations * successPtsPerRebuild + failCount * failPtsPerRebuild;
  const pointsPerExp = Math.max(1, REBUILD_CONFIG.tpPointsPerWorkshopExp);
  const totalPts = (state.rebuildTpRemainder || 0) + gainedPts;
  const tpGain = Math.floor(totalPts / pointsPerExp);
  state.rebuildTpRemainder = totalPts % pointsPerExp;
  if (tpGain > 0) {
    state.dayWorkshopTp += tpGain;
    appendLog(
      state,
      `リビルド熟練ボーナス: 工房EXP +${tpGain}（本日獲得予定 ${state.dayWorkshopTp} EXP / 営業終了時に集計）`,
      'unl'
    );
  }

  const stoppedByEnergy =
    iterations < maxIterations && getAvailableStock() >= k && state.en < energyCost;

  const parts: string[] = [];
  if (mutationCount > 0) parts.push(`変異 ×${mutationCount}`);
  if (normalCount > 0) {
    parts.push(
      `成功 ×${normalCount}${greatSuccessCount > 0 ? `（大成功 +${greatSuccessCount}）` : ''}`
    );
  }
  if (failCount > 0) parts.push(`失敗 ×${failCount}`);
  const summaryPrefix = parts.length > 0 ? `${parts.join(' / ')} ` : '';
  let toast = stoppedByEnergy
    ? `${summaryPrefix}EN不足で停止（EN −${energySpent}）`
    : `${summaryPrefix}EN −${energySpent}`;
  if (tpGain > 0) {
    toast += ` / 工房EXP +${tpGain}`;
  }
  if (dockedCount > 0) {
    toast += `（${dockedCount}個を一時保管ドックへ収容）`;
  } else if (placedOnEmptyShelf) {
    toast += '（倉庫満杯のため陳列棚へ配置）';
  }

  let modal: InfoModalPayload | undefined;
  if (mutationCount > 0 && !hasSeenStory(state, 'first_mutation')) {
    markStorySeen(state, 'first_mutation');
    modal = createStoryModalPayload('first_mutation');
  }

  return {
    ok: true,
    normalCount,
    mutationCount,
    greatSuccessCount,
    failCount,
    mutationKinds,
    byproductCount,
    dockedCount,
    toast,
    ...(modal ? { modal } : {}),
  };
}

export function tryTriggerBustleBoom(state: GameState, rng: RngFn = Math.random): boolean {
  if (isBustleBoomActive(state)) return false;
  if (state.bustle < BUSTLE_CONFIG.bustleMax) return false;

  state.bustle = BUSTLE_CONFIG.bustleMax;
  const [minDays, maxDays] = BUSTLE_CONFIG.bustleBoomDurationDays;
  const duration =
    minDays >= maxDays ? Math.max(1, minDays) : rollInt(minDays, maxDays, rng);
  state.boomDaysLeft = duration;
  appendLog(state, `🔥 ブーム到来！店の賑わいが100%に到達（${duration}日間持続）`, 'news');
  return true;
}

function consumeItemForUse(state: GameState, itemId: string): boolean {
  const consumed = consumeItemStockWithLocation(state, itemId, 1);
  if (!consumed.ok) return false;
  if (consumed.source === 'shelf' && consumed.shelfSlot) {
    tryRealtimeAutoOrderSlot(state, consumed.shelfSlot);
  } else if (consumed.source === 'storage') {
    tryRealtimeAutoOrderStorageItem(state, itemId);
    cleanupZeroInventory(state, itemId);
  }
  return true;
}

export function useItem(
  state: GameState,
  itemId: string,
  kind: ItemUseKind,
  isRunning = false,
  _rng: RngFn = Math.random
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item) return { ok: false };

  const availableActions = getItemUseActions(itemId);
  if (!availableActions.includes(kind)) {
    return { ok: false, toast: 'このアイテムにはその用途がありません' };
  }

  if (getTotalOwnedCount(state, itemId) < 1) {
    return { ok: false, toast: '在庫がありません' };
  }

  switch (kind) {
    case 'charge_en': {
      const effect = item.useEffect;
      if (!effect || effect.kind !== 'charge_en') return { ok: false };
      const maxEn = getDailyEnergyMax(state);
      if (state.en >= maxEn) {
        return { ok: false, toast: 'すでにエネルギーがMAXです' };
      }
      if (!consumeItemForUse(state, itemId)) {
        return { ok: false, toast: '在庫がありません' };
      }
      const prevEn = state.en;
      if (effect.fullEn) {
        state.en = Math.max(state.en, maxEn);
      } else {
        const gain = effect.enAmount ?? 0;
        state.en = Math.max(state.en, Math.min(maxEn, state.en + gain));
      }
      if (effect.nextDayMaxEnBonus) {
        state.nextDayMaxEnBonus += effect.nextDayMaxEnBonus;
      }

      const gained = Math.max(0, state.en - prevEn);
      const bonusMsg = effect.nextDayMaxEnBonus
        ? `（翌日最大EN +${effect.nextDayMaxEnBonus}）`
        : '';
      appendLog(state, `リアクター給電: ${item.name}（EN +${gained}${bonusMsg}）`, 'sys');
      return {
        ok: true,
        toast: `給電完了: EN ${state.en}/${getDailyEnergyMax(state)}${bonusMsg}`,
      };
    }

    case 'boost_buzz': {
      const effect = item.useEffect;
      if (!effect || effect.kind !== 'boost_buzz') return { ok: false };
      if (isDayFoodBuffMaxed(state)) {
        return { ok: false, toast: 'すでに本日の集客効果がMAXです' };
      }
      if (!consumeItemForUse(state, itemId)) {
        return { ok: false, toast: '在庫がありません' };
      }
      const prevCust = state.dayFoodBuff?.customerBonus ?? 0;
      const prevProb = state.dayFoodBuff?.buyProbBonus ?? 0;
      const maxCust = BUSTLE_CONFIG.maxDayFoodCustomerBonus;
      const maxProb = BUSTLE_CONFIG.maxDayFoodBuyProbBonus;
      const nextCust = Math.min(maxCust, prevCust + effect.customerBonus);
      const nextProb = Math.min(maxProb, prevProb + effect.buyProbBonus);
      const gainedCust = Math.max(0, nextCust - prevCust);
      state.dayFoodBuff = {
        customerBonus: nextCust,
        buyProbBonus: nextProb,
      };
      const isMax = nextCust >= maxCust && nextProb >= maxProb;
      const maxSuffix = isMax ? '・MAX' : '';
      const logDetail =
        prevCust > 0 || prevProb > 0
          ? `集客 +${gainedCust}% → 合計 +${nextCust}%${maxSuffix}`
          : `集客 +${nextCust}%${maxSuffix}`;
      appendLog(state, `店頭振る舞い: ${item.name}（${logDetail}）`, 'sys');
      return {
        ok: true,
        toast: `店頭振る舞い適用: 当日集客 +${nextCust}%${isMax ? '（MAX）' : ''}`,
      };
    }

    case 'tune_success': {
      const effect = item.useEffect;
      if (!effect || effect.kind !== 'tune_success') return { ok: false };
      if (isDayMedBuffMaxed(state)) {
        return { ok: false, toast: 'すでにチューニング効果がMAXです' };
      }
      if (!consumeItemForUse(state, itemId)) {
        return { ok: false, toast: '在庫がありません' };
      }
      const prevBonus = state.dayMedBuff?.successBonus ?? 0;
      const maxBonus = REBUILD_CONFIG.maxDayMedBuffBonus;
      const nextBonus = Math.min(maxBonus, prevBonus + (effect.successBonus ?? 0));
      const gained = Math.max(0, nextBonus - prevBonus);
      state.dayMedBuff = {
        successBonus: nextBonus,
      };
      const maxSuffix = nextBonus >= maxBonus ? '・MAX' : '';
      const logDetail =
        prevBonus > 0
          ? `成功率 +${gained}% → 合計 +${nextBonus}%${maxSuffix}`
          : `成功率 +${nextBonus}%${maxSuffix}`;
      appendLog(state, `工房チューニング: ${item.name}（${logDetail}）`, 'sys');
      return {
        ok: true,
        toast: `工房チューニング適用: 成功率 +${nextBonus}%${nextBonus >= maxBonus ? '（MAX）' : ''}`,
      };
    }

    case 'analyze_tp': {
      if (!consumeItemForUse(state, itemId)) {
        return { ok: false, toast: '在庫がありません' };
      }
      const tpGain = getItemAnalyzeTp(itemId);
      state.dayWorkshopTp += tpGain;
      appendLog(
        state,
        `技術解析: ${item.name} → 工房EXP +${tpGain}（本日累計 ${state.dayWorkshopTp} EXP・営業終了時に集計）`,
        'unl'
      );
      return { ok: true, toast: `技術解析: 工房EXP +${tpGain}（営業終了時に集計）` };
    }
  }
}
