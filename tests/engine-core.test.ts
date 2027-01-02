import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_PRODUCERS,
  AUTO_PRODUCER_MAX_COUNT,
  BONUS_BANQUET_CONFIG,
  DEBT_CONFIG,
  FACILITY_COSTS,
  GATE_MAX_STAGE,
  GATE_STAGES,
  INITIAL_STATE_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SCHEMA_VERSION,
  SCRAP_PRODUCER_MAX_COUNT,
  STORAGE_KEY,
  SUPPLY_CONFIG,
  WAREHOUSE_CONFIG,
  WORKSHOP_LEVEL_CONFIG,
} from '../src/config/balance.ts';
import {
  FACILITIES,
  GENRES,
  ITEMS,
  getItem,
  validateMasterData,
} from '../src/data/registry.ts';
import { isStoryBeatId } from '../src/data/stories.ts';
import {
  bulkSetAutoSupply,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  claimAllOverflowDock,
  claimOverflowDockItem,
  deliverBonusBanquetItem,
  deliverGateRepairPart,
  discardAllOverflowDock,
  discardInventoryItem,
  discardOverflowDockItem,
  discardShelfSlot,
  rebuildItem,
  removeShelfSlot,
  setAutoShelfOverride,
  setDroneProtectGateParts,
  setDroneProtectRebuildable,
  setShelfSlot,
  sortWarehouseInventory,
  toggleMorningAuto,
  toggleRealtimeAuto,
  tryDroneRestockSlot,
  tryRealtimeAutoOrderStorageItem,
  upgradeFacility,
} from '../src/engine/actions.ts';
import {
  areDroneRuleSnapshotsEqual,
  captureDroneRuleSnapshot,
  clearDroneRuleHistory,
  createDroneRuleHistory,
  getDroneRuleHistoryCounts,
  recordDroneRuleChange,
  redoDroneRuleChange,
  undoDroneRuleChange,
} from '../src/engine/droneRuleHistory.ts';
import {
  cleanupZeroInventory,
  consumeItemStock,
  consumeItemStockStorageFirst,
  consumeItemStockWithLocation,
  grantItemOrDock,
  grantItemWithDestination,
} from '../src/engine/inventory.ts';
import { generateFailureByproduct } from '../src/engine/recycling.ts';
import { resolveArrivingSalvage } from '../src/engine/salvage.ts';
import {
  canBuyFromMarket,
  canReturnShelfSlotToStorage,
  getAutoShelfOverride,
  getAutoShelfProtectReasons,
  getDailyEnergyMax,
  getMarketDailyStock,
  getMarketStock,
  getOverflowDockCount,
  getStorageCapacity,
  getStorageUsed,
  getWarehouseItemIds,
  hasExistingItemSlot,
  hasOverflowDockItems,
  hasStorageSlot,
  isAutoProtectedFromAutoShelf,
  isFacilityLevelUnlocked,
  isMarketPurchaseBlockedByDock,
  isProtectedFromAutoShelf,
} from '../src/engine/selectors.ts';
import { createRuntimeState, finishBusinessDay } from '../src/engine/simulation.ts';
import { createDefaultState, loadState, normalizeState } from '../src/engine/state.ts';
import type { ItemRoute } from '../src/types.ts';
import { pickRandom, rollInt, shuffleInPlace } from '../src/shared/random.ts';
import { createMemoryStorage, fillShelfAndStorage } from './helpers.ts';

// ===========================================================================
// 1. マスターデータ整合性
// ===========================================================================
test('マスターデータ整合性: 174アイテム・エラー0・全10ルート×4ジャンル＋自動生産専用16種存在確認', () => {
  assert.equal(STORAGE_KEY, 'starport_rebuilder_v2');
  assert.equal(SCHEMA_VERSION, 2);
  assert.equal(ITEMS.length, 174);
  assert.equal(new Set(ITEMS.map((item) => item.id)).size, 174);
  assert.deepEqual(validateMasterData(), []);

  assert.equal(GENRES.length, 4);
  assert.equal(FACILITIES.length, 8);
  assert.equal(AUTO_PRODUCERS.length, 5);
  assert.equal(AUTO_PRODUCER_MAX_COUNT, 5);
  assert.equal(WORKSHOP_LEVEL_CONFIG.growthBagKeys.length, 4);
  assert.equal(GATE_STAGES.length, GATE_MAX_STAGE);

  const routes: readonly ItemRoute[] = ['g', 'r1', 'f1', 'd1', 'e1', 'd2', 'f2', 'r2', 'e2', 'f3'];
  const shortenedLines = new Set(['gad_f1', 'gad_e1']);
  for (const route of routes) {
    for (const genre of GENRES) {
      const lineKey = `${genre.id}_${route}`;
      const base = getItem(`${lineKey}_base`);
      const mid = getItem(`${lineKey}_mid`);
      const fin = getItem(`${lineKey}_final`);
      assert.ok(base, `Missing ${lineKey}_base`);
      assert.ok(fin, `Missing ${lineKey}_final`);
      if (shortenedLines.has(lineKey)) {
        assert.equal(mid, null, `${lineKey}_mid should not exist`);
        assert.equal(base.rebuild?.to, fin.id);
      } else {
        assert.ok(mid, `Missing ${lineKey}_mid`);
        assert.equal(base.rebuild?.to, mid.id);
        assert.equal(mid.rebuild?.to, fin.id);
      }
      assert.equal(fin.rebuild, null);
    }
  }

  // 自動生産専用16種と市場非対象検証
  const producerState = createDefaultState();
  producerState.unlockedShops = { junk: true, bio: true, defense: true, deepSpace: true };
  const producerBaseIds = ['food_p1_base', 'gad_p1_base', 'med_p1_base', 'arm_p2_base'] as const;
  for (const id of producerBaseIds) {
    const item = getItem(id);
    assert.ok(item, `Missing ${id}`);
    assert.equal(item.source, 'producer');
    assert.equal(canBuyFromMarket(producerState, item), false);
  }
  for (const producer of AUTO_PRODUCERS) {
    assert.equal(
      producer.maxCount,
      producer.id === 'scrap' ? SCRAP_PRODUCER_MAX_COUNT : AUTO_PRODUCER_MAX_COUNT
    );
    for (const outputId of producer.outputItemIds) {
      const outItem = getItem(outputId);
      assert.ok(outItem);
      assert.notEqual(
        outItem.source,
        'shop',
        `AutoProducer ${producer.id} must not output shop item ${outputId}`
      );
    }
  }
  for (const req of BONUS_BANQUET_CONFIG.requiredItems) {
    assert.ok(getItem(req.itemId), `Missing banquet item ${req.itemId}`);
  }
  assert.equal(isStoryBeatId(BONUS_BANQUET_CONFIG.unlockStoryId), true);
  assert.equal(isStoryBeatId(BONUS_BANQUET_CONFIG.clearStoryId), true);
  assert.equal(FACILITY_COSTS.shelf.length, 4);
  assert.equal(REBUILD_ENERGY_CONFIG.enCostPerDifficulty, 6);
});

// ===========================================================================
// 2. 初期状態＆クリーンスタート
// ===========================================================================
test('初期状態＆クリーンスタート: v2初期値・旧v1セーブ拒否', () => {
  const state = createDefaultState();
  assert.equal(state.version, 2);
  assert.equal(state.day, 1);
  assert.equal(state.cr, 3000);
  assert.equal(state.debt, 10000);
  assert.equal(state.debtCleared, false);
  assert.equal(state.debtDueDay, DEBT_CONFIG.dueDay);
  assert.equal(state.debtRepaidOnDay, null);
  assert.equal(state.debtEarlyBonusClaimed, false);
  assert.equal(state.gateStage, 0);
  assert.equal(state.end, false);
  assert.equal(state.clearDay, null);
  assert.equal(getStorageCapacity(state), 8);
  assert.equal(WAREHOUSE_CONFIG.baseSlots, 8);
  assert.equal(getStorageUsed(state), 0);
  assert.equal(state.shelf.length, 2);
  assert.equal(state.en, 100);
  assert.equal(getDailyEnergyMax(state), 100);
  assert.equal(state.unlockedShops.junk, true);
  assert.equal(state.unlockedShops.bio, false);
  assert.equal(state.unlockedShops.defense, false);
  assert.equal(state.unlockedShops.deepSpace, false);
  assert.equal(getMarketDailyStock(state), 15);
  assert.equal(getMarketStock(state, 'food_r1_base'), 15);
  assert.equal('food_d1_base' in state.marketStock, false);
  assert.equal(state.traderBeacon, false);
  assert.equal(state.newsPhase, 'calm');
  assert.deepEqual(state.shelfStreak, {});
  assert.equal(state.dayFoodBuff, null);
  assert.equal('daySoldGenres' in state, false);
  assert.equal(INITIAL_STATE_CONFIG.baseCustomers, 12);
  assert.equal(state.workshopLevel, 0);
  assert.equal(state.workshopExp, 0);
  assert.equal(state.dayWorkshopTp, 0);
  assert.equal(state.rebuildTpRemainder, 0);
  assert.deepEqual(state.workshopGrowthCounts, {
    enEfficiency: 0,
    successRate: 0,
    mutationRate: 0,
    reputation: 0,
  });
  assert.deepEqual(state.workshopGrowthBag, []);

  // version !== 2 のセーブデータはクリーンスタートへフォールバック
  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify({ version: 1, cr: 999999, day: 50 }),
  });
  const loaded = loadState(storage);
  assert.equal(loaded.version, 2);
  assert.equal(loaded.cr, 3000);
  assert.equal(loaded.day, 1);

  // normalizeState: 工房レベル成長・dayMedBuff・dayFoodBuff・disc補完・bulkSetAutoSupply(OFF)の正規化
  const wsNormalized = normalizeState({
    workshopLevel: 5,
    workshopExp: 9999,
    dayWorkshopTp: 7,
    rebuildTpRemainder: 99,
    workshopGrowthCounts: { enEfficiency: 2, successRate: 1, mutationRate: 1, reputation: 1 },
    workshopGrowthBag: ['reputation', 'invalid', 'reputation', 'mutationRate', 'enEfficiency'],
    dayMedBuff: { successBonus: 999 },
    dayFoodBuff: { customerBonus: 999, buyProbBonus: 999 },
  });
  assert.equal(wsNormalized.workshopLevel, 5);
  assert.equal(wsNormalized.workshopExp, 30 + 5 * 20 - 1);
  assert.equal(wsNormalized.dayWorkshopTp, 7);
  assert.equal(wsNormalized.rebuildTpRemainder, REBUILD_CONFIG.tpPointsPerWorkshopExp - 1);
  assert.equal(normalizeState({ rebuildTpRemainder: -3 }).rebuildTpRemainder, 0);
  assert.equal(normalizeState({ rebuildTpRemainder: 2 }).rebuildTpRemainder, 2);
  assert.deepEqual(wsNormalized.workshopGrowthCounts, {
    enEfficiency: 2,
    successRate: 1,
    mutationRate: 1,
    reputation: 1,
  });
  assert.deepEqual(wsNormalized.workshopGrowthBag, ['reputation', 'mutationRate']);
  assert.deepEqual(wsNormalized.dayMedBuff, {
    successBonus: REBUILD_CONFIG.maxDayMedBuffBonus,
  });
  assert.deepEqual(wsNormalized.dayFoodBuff, {
    customerBonus: 80,
    buyProbBonus: 25,
  });

  // dayMedBuff / dayFoodBuff の 0以下 は null 扱い
  assert.equal(
    normalizeState({ dayMedBuff: { successBonus: 0 } }).dayMedBuff,
    null
  );
  assert.equal(
    normalizeState({ dayMedBuff: { successBonus: -5 } }).dayMedBuff,
    null
  );
  assert.equal(
    normalizeState({ dayFoodBuff: { customerBonus: 0, buyProbBonus: 0 } }).dayFoodBuff,
    null
  );
  assert.equal(
    normalizeState({ dayFoodBuff: { customerBonus: -10, buyProbBonus: -5 } }).dayFoodBuff,
    null
  );
  assert.deepEqual(
    normalizeState({ dayFoodBuff: { customerBonus: 30, buyProbBonus: 12 } }).dayFoodBuff,
    { customerBonus: 30, buyProbBonus: 12 }
  );

  // workshopLevel === 0 時は counts 全0・bag []、cycle境界(Lv4)も bag []、過剰countsはクランプ整合
  const wsLv0 = normalizeState({
    workshopLevel: 0,
    workshopExp: 99,
    workshopGrowthCounts: { enEfficiency: 3, successRate: 2, mutationRate: 1, reputation: 1 },
    workshopGrowthBag: ['enEfficiency'],
  });
  assert.equal(wsLv0.workshopExp, 29);
  assert.deepEqual(wsLv0.workshopGrowthCounts, {
    enEfficiency: 0,
    successRate: 0,
    mutationRate: 0,
    reputation: 0,
  });
  assert.deepEqual(wsLv0.workshopGrowthBag, []);

  const wsCycleBoundary = normalizeState({
    workshopLevel: 4,
    workshopGrowthCounts: { enEfficiency: 9, successRate: 0, mutationRate: 1, reputation: 1 },
    workshopGrowthBag: ['successRate'],
  });
  assert.deepEqual(wsCycleBoundary.workshopGrowthCounts, {
    enEfficiency: 1,
    successRate: 1,
    mutationRate: 1,
    reputation: 1,
  });
  assert.deepEqual(wsCycleBoundary.workshopGrowthBag, []);

  const wsExcess = normalizeState({
    workshopLevel: 5,
    workshopGrowthCounts: { enEfficiency: 10, successRate: 0, mutationRate: 0, reputation: 0 },
    workshopGrowthBag: [],
  });
  const excessSum = Object.values(wsExcess.workshopGrowthCounts).reduce((a, b) => a + b, 0);
  assert.equal(excessSum, 5);
  assert.deepEqual(wsExcess.workshopGrowthBag, []);

  // normalizeState: shelf / inv / overflowDock / sold / salvageDiscovered / autoMorning / autoRealtime から disc を補完
  const discNormalized = normalizeState({
    shelf: [{ id: 'food_r1_base', q: 1 }],
    inv: { med_r1_base: 2 },
    overflowDock: { gad_r1_base: 1 },
    sold: { arm_r1_base: 30, food_g_base: 300 },
    salvageDiscovered: { food_f1_base: 1 },
    autoMorning: { arm_r1_base: true },
    autoRealtime: { food_g_base: true },
    disc: {},
  });
  for (const id of [
    'food_r1_base',
    'med_r1_base',
    'gad_r1_base',
    'arm_r1_base',
    'food_g_base',
    'food_f1_base',
  ]) {
    assert.equal(discNormalized.disc[id], 1, `Expected disc[${id}] to be restored`);
  }

  // bulkSetAutoSupply(false): disc 未設定でも ON の自動補充を確実に OFF にできる
  const bulkOffState = createDefaultState();
  bulkOffState.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  bulkOffState.autoMorning.food_r1_base = true;
  bulkOffState.autoRealtime.food_r1_base = true;
  bulkOffState.autoMorning.med_r1_base = true; // sold < 25 の不整合フラグも OFF 化
  bulkOffState.inv.food_r1_base = 0;
  bulkOffState.inv.med_r1_base = 0;
  delete bulkOffState.disc.food_r1_base;
  delete bulkOffState.disc.med_r1_base;

  assert.equal(bulkSetAutoSupply(bulkOffState, 'morning').ok, true);
  assert.equal(bulkOffState.autoMorning.food_r1_base, false);
  assert.equal(bulkOffState.autoMorning.med_r1_base, false);
  assert.equal('med_r1_base' in bulkOffState.inv, false);
  assert.equal('food_r1_base' in bulkOffState.inv, true); // realtime がまだ ON

  assert.equal(bulkSetAutoSupply(bulkOffState, 'realtime').ok, true);
  assert.equal(bulkOffState.autoRealtime.food_r1_base, false);
  assert.equal('food_r1_base' in bulkOffState.inv, false);
});

// ===========================================================================
// 3. 在庫0自動消滅＆自動補充枠維持（deferZeroCleanup 含む）
// ===========================================================================
test('在庫0自動消滅: 消費・撤去・棚入替・正規化でstate.invに0以下のキーが残らない', () => {
  const state = createDefaultState();
  state.inv = {
    food_r1_base: 2,
    med_r1_base: 1,
    arm_r1_base: 0,
    gad_r1_base: -3,
  };

  const normalized = normalizeState(state);
  assert.equal('arm_r1_base' in normalized.inv, false);
  assert.equal('gad_r1_base' in normalized.inv, false);
  assert.equal(normalized.inv.food_r1_base, 2);

  assert.equal(consumeItemStock(normalized, 'food_r1_base', 2), true);
  assert.equal('food_r1_base' in normalized.inv, false);

  assert.equal(discardInventoryItem(normalized, 'med_r1_base').ok, true);
  assert.equal('med_r1_base' in normalized.inv, false);

  normalized.shelf[0] = { id: 'food_r1_base', q: 0 };
  assert.equal(removeShelfSlot(normalized, 0).ok, true);
  assert.equal('food_r1_base' in normalized.inv, false);

  normalized.shelf[0] = { id: 'med_r1_base', q: 0 };
  normalized.inv.arm_r1_base = 3;
  assert.equal(setShelfSlot(normalized, 0, 'arm_r1_base').ok, true);
  assert.equal('med_r1_base' in normalized.inv, false);
  assert.equal('arm_r1_base' in normalized.inv, false);

  normalized.shelf[0] = { id: 'arm_r1_base', q: 1 };
  assert.equal(discardShelfSlot(normalized, 0).ok, true);
  assert.equal(hasStorageSlot(normalized, 'arm_r1_base'), false);

  normalized.inv.gad_r1_base = 0;
  cleanupZeroInventory(normalized);
  assert.equal(Object.keys(normalized.inv).length, 0);

  // C-3: cleanupZeroInventory が負数・NaN・非数値も削除し、自動補充ONの商品は0枠を維持すること
  const cleanupState = createDefaultState();
  cleanupState.sold.food_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  cleanupState.autoMorning.food_r1_base = true;
  cleanupState.inv = {
    food_r1_base: -5,
    med_r1_base: -2,
    arm_r1_base: Number.NaN,
    gad_r1_base: 'bad' as unknown as number,
    food_g_base: 0,
  };
  cleanupZeroInventory(cleanupState);
  assert.deepEqual(cleanupState.inv, { food_r1_base: 0 });

  // C-2: consumeItemStockWithLocation & consumeItemStockStorageFirst
  const locState = createDefaultState();
  locState.shelf[0] = { id: 'food_r1_base', q: 2 };
  locState.inv.med_r1_base = 3;
  const fromShelf = consumeItemStockWithLocation(locState, 'food_r1_base', 1);
  assert.equal(fromShelf.ok, true);
  assert.equal(fromShelf.source, 'shelf');
  assert.equal(fromShelf.shelfSlot, locState.shelf[0]);
  assert.equal(locState.shelf[0].q, 1);

  const fromStorage = consumeItemStockWithLocation(locState, 'med_r1_base', 2);
  assert.equal(fromStorage.ok, true);
  assert.equal(fromStorage.source, 'storage');
  assert.equal(locState.inv.med_r1_base, 1);

  locState.inv.food_r1_base = 1;
  locState.shelf[0] = { id: 'food_r1_base', q: 2 };
  assert.equal(consumeItemStockStorageFirst(locState, 'food_r1_base', 2), 2);
  assert.equal('food_r1_base' in locState.inv, false);
  assert.equal(locState.shelf[0].q, 1);

  // C-5: 共通乱数ユーティリティ (rollInt / shuffleInPlace / pickRandom)
  assert.equal(rollInt(5, 5, () => { throw new Error('should not call rng'); }), 5);
  assert.equal(rollInt(1, 4, () => 0.0), 1);
  assert.equal(rollInt(1, 4, () => 0.9999), 4);
  const shuffled = shuffleInPlace([1, 2, 3, 4], () => 0.0);
  assert.deepEqual(shuffled, [2, 3, 4, 1]);
  assert.equal(pickRandom([], () => 0.5), undefined);
  assert.equal(pickRandom(['only'], () => 0.5), 'only');
  assert.equal(pickRandom(['a', 'b', 'c'], () => 0.5), 'b');
});

test('自動補充ONの倉庫枠維持: 0保持・負数消去・deferZeroCleanup・満杯リビルド補充', () => {
  const state = createDefaultState();
  state.sold.food_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  state.sold.med_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  state.sold.gad_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  state.sold.arm_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold - 1; // 未解禁
  state.autoMorning.food_r1_base = true;
  state.autoRealtime.med_r1_base = true;
  state.autoRealtime.gad_r1_base = true;
  state.autoMorning.arm_r1_base = true;
  state.inv = {
    food_r1_base: 0,
    med_r1_base: 0,
    gad_r1_base: -3,
    arm_r1_base: 0,
    food_r1_mid: 0,
  };

  const normalized = normalizeState(state);
  assert.equal(hasStorageSlot(normalized, 'food_r1_base'), true);
  assert.equal(normalized.inv.food_r1_base, 0);
  assert.equal(hasStorageSlot(normalized, 'med_r1_base'), true);
  assert.equal(normalized.inv.med_r1_base, 0);
  assert.equal(hasStorageSlot(normalized, 'gad_r1_base'), false);
  assert.equal(hasStorageSlot(normalized, 'arm_r1_base'), false);
  assert.equal(hasStorageSlot(normalized, 'food_r1_mid'), false);

  normalized.inv.food_r1_base = 2;
  assert.equal(consumeItemStock(normalized, 'food_r1_base', 2), true);
  assert.equal(hasStorageSlot(normalized, 'food_r1_base'), true);
  assert.equal(normalized.inv.food_r1_base, 0);

  cleanupZeroInventory(normalized);
  assert.equal(hasStorageSlot(normalized, 'food_r1_base'), true);
  assert.equal(hasStorageSlot(normalized, 'med_r1_base'), true);

  // 1) 倉庫満杯 + 随時補充ON: リビルドで在庫0になっても成果物に枠を奪われず直後に随時補充される
  const rtState = createDefaultState();
  rtState.cr = 100000;
  rtState.en = 100;
  rtState.shelf[0] = { id: 'arm_r1_base', q: 1 };
  rtState.shelf[1] = { id: 'gad_r1_base', q: 1 };
  rtState.inv = {
    med_r1_base: 2,
    arm_r1_mid: 1,
    gad_r1_mid: 1,
    food_r1_mid: 1,
    arm_r1_final: 1,
    gad_r1_final: 1,
    food_r1_final: 1,
    med_r1_final: 1,
  };
  assert.equal(getStorageUsed(rtState), getStorageCapacity(rtState));
  rtState.sold.med_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  rtState.autoRealtime.med_r1_base = true;
  rtState.autoRealtimeQty.med_r1_base = 10;

  const rtRebuild = rebuildItem(rtState, 'med_r1_base', 1, false, () => 0.5);
  assert.equal(rtRebuild.ok, true);
  assert.equal(rtRebuild.normalCount, 1);
  assert.equal(getStorageUsed(rtState), getStorageCapacity(rtState));
  assert.equal(hasStorageSlot(rtState, 'med_r1_mid'), false);
  assert.equal(rtState.overflowDock.med_r1_mid, 1);
  assert.equal(rtState.inv.med_r1_base, 10);

  // 2) 倉庫満杯 + 朝補充ON: リビルドで在庫0になっても枠維持され、翌朝の朝補充でその枠に補充される
  const morningState = createDefaultState();
  morningState.cr = 100000;
  morningState.en = 100;
  morningState.shelf[0] = { id: 'arm_r1_base', q: 1 };
  morningState.shelf[1] = { id: 'gad_r1_base', q: 1 };
  morningState.inv = {
    food_r1_base: 2,
    arm_r1_mid: 1,
    gad_r1_mid: 1,
    med_r1_mid: 1,
    arm_r1_final: 1,
    gad_r1_final: 1,
    food_r1_final: 1,
    med_r1_final: 1,
  };
  morningState.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  morningState.autoMorning.food_r1_base = true;
  morningState.autoMorningQty.food_r1_base = 8;

  const morningRebuild = rebuildItem(morningState, 'food_r1_base', 1, false, () => 0.5);
  assert.equal(morningRebuild.ok, true);
  assert.equal(hasStorageSlot(morningState, 'food_r1_base'), true);
  assert.equal(morningState.inv.food_r1_base, 0);
  assert.equal(morningState.overflowDock.food_r1_mid, 1);

  const summary = finishBusinessDay(morningState, createRuntimeState(), () => 0.5);
  assert.equal(morningState.inv.food_r1_base, 8);
  assert.ok(
    summary.morningAutoOrders?.some((order) => order.itemName === getItem('food_r1_base')!.name)
  );

  // 3) 自動補充全OFFで消滅・deferZeroCleanup: true 時はモーダル閉じ時まで維持・手動撤去可能
  const toggleState = createDefaultState();
  toggleState.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  toggleState.autoMorning.food_r1_base = true;
  toggleState.autoRealtime.food_r1_base = true;
  toggleState.inv.food_r1_base = 0;

  assert.equal(toggleMorningAuto(toggleState, 'food_r1_base', { deferZeroCleanup: true }).ok, true);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), true);
  assert.equal(toggleRealtimeAuto(toggleState, 'food_r1_base', { deferZeroCleanup: true }).ok, true);
  assert.equal(toggleState.autoMorning.food_r1_base, false);
  assert.equal(toggleState.autoRealtime.food_r1_base, false);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), true);
  cleanupZeroInventory(toggleState);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), false);

  toggleState.autoMorning.food_r1_base = true;
  toggleState.autoRealtime.food_r1_base = true;
  toggleState.inv.food_r1_base = 0;
  assert.equal(toggleMorningAuto(toggleState, 'food_r1_base').ok, true);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), true);
  assert.equal(toggleRealtimeAuto(toggleState, 'food_r1_base').ok, true);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), false);

  toggleState.autoMorning.food_r1_base = true;
  toggleState.inv.food_r1_base = 0;
  assert.equal(discardInventoryItem(toggleState, 'food_r1_base').ok, true);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), false);
});

test('棚入替・ドローン入替の自動補充0枠維持と撤去・廃棄時の自動補充OFF', () => {
  // 1) tryDroneRestockSlot: 在庫0の棚入替時、自動補充ONなら満杯倉庫でも0枠が残り、OFFなら残らない
  const droneState = createDefaultState();
  droneState.debt = 0;
  droneState.debtCleared = true;
  droneState.lv.drone = 1;
  fillShelfAndStorage(droneState, 'med_r1');
  assert.equal(getStorageUsed(droneState), getStorageCapacity(droneState));

  droneState.sold.med_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  droneState.autoMorning.med_r1_base = true;
  droneState.shelf[0] = { id: 'med_r1_base', q: 0 };
  assert.equal(tryDroneRestockSlot(droneState, droneState.shelf[0]), true);
  assert.notEqual(droneState.shelf[0].id, 'med_r1_base');
  assert.equal(hasStorageSlot(droneState, 'med_r1_base'), true);
  assert.equal(droneState.inv.med_r1_base, 0);
  assert.equal(getStorageUsed(droneState), getStorageCapacity(droneState));

  droneState.shelf[1] = { id: 'arm_r1_base', q: 0 };
  droneState.autoMorning.arm_r1_base = false;
  droneState.autoRealtime.arm_r1_base = false;
  assert.equal(tryDroneRestockSlot(droneState, droneState.shelf[1]), true);
  assert.equal(hasStorageSlot(droneState, 'arm_r1_base'), false);

  // 2) setShelfSlot: 在庫0の棚を別商品と入れ替えたとき、元の商品が自動補充ONなら倉庫に0枠が残る
  const swapState = createDefaultState();
  swapState.sold.med_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  swapState.autoRealtime.med_r1_base = true;
  swapState.shelf[0] = { id: 'med_r1_base', q: 0 };
  swapState.inv.food_r1_base = 4;
  assert.equal(setShelfSlot(swapState, 0, 'food_r1_base').ok, true);
  assert.equal(swapState.shelf[0].id, 'food_r1_base');
  assert.equal(swapState.shelf[0].q, 4);
  assert.equal(hasStorageSlot(swapState, 'med_r1_base'), true);
  assert.equal(swapState.inv.med_r1_base, 0);

  // 3) removeShelfSlot(在庫0の撤去)・discardShelfSlot・discardInventoryItem で自動補充ONがOFFになり、
  //    在庫1以上の removeShelfSlot ではONが維持される
  const flagState = createDefaultState();
  flagState.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  flagState.sold.med_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  flagState.sold.arm_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  flagState.sold.gad_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;

  // 在庫1以上の removeShelfSlot は自動補充ONを維持
  flagState.autoMorning.food_r1_base = true;
  flagState.autoRealtime.food_r1_base = true;
  flagState.shelf[0] = { id: 'food_r1_base', q: 2 };
  assert.equal(removeShelfSlot(flagState, 0).ok, true);
  assert.equal(flagState.inv.food_r1_base, 2);
  assert.equal(flagState.autoMorning.food_r1_base, true);
  assert.equal(flagState.autoRealtime.food_r1_base, true);

  // 在庫0の removeShelfSlot（撤去）および setShelfSlot(..., null) はともに撤去統一（倉庫0枠を残さず朝・随時ともにOFF・ログ記録）
  flagState.autoMorning.med_r1_base = true;
  flagState.autoRealtime.med_r1_base = true;
  flagState.shelf[0] = { id: 'med_r1_base', q: 0 };
  assert.equal(canReturnShelfSlotToStorage(flagState, 0), true);
  assert.equal(removeShelfSlot(flagState, 0).ok, true);
  assert.equal(flagState.shelf[0].id, null);
  assert.equal(hasStorageSlot(flagState, 'med_r1_base'), false);
  assert.equal(flagState.autoMorning.med_r1_base, false);
  assert.equal(flagState.autoRealtime.med_r1_base, false);
  assert.ok(flagState.log.some((entry) => entry.t === `撤去: ${getItem('med_r1_base')!.name}`));

  // 倉庫満杯状態でも在庫0の棚は canReturnShelfSlotToStorage が true かつ setShelfSlot(null) で撤去できる
  const fullForZeroRemove = createDefaultState();
  fillShelfAndStorage(fullForZeroRemove, 'food_r1');
  fullForZeroRemove.sold.med_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  fullForZeroRemove.autoMorning.med_r1_base = true;
  fullForZeroRemove.autoRealtime.med_r1_base = true;
  fullForZeroRemove.shelf[0] = { id: 'med_r1_base', q: 0 };
  assert.equal(canReturnShelfSlotToStorage(fullForZeroRemove, 0), true);
  assert.equal(setShelfSlot(fullForZeroRemove, 0, null).ok, true);
  assert.equal(fullForZeroRemove.shelf[0].id, null);
  assert.equal(hasStorageSlot(fullForZeroRemove, 'med_r1_base'), false);
  assert.equal(fullForZeroRemove.autoMorning.med_r1_base, false);
  assert.equal(fullForZeroRemove.autoRealtime.med_r1_base, false);

  // discardShelfSlot は在庫の有無にかかわらず朝・随時ともにOFF
  flagState.autoMorning.arm_r1_base = true;
  flagState.autoRealtime.arm_r1_base = true;
  flagState.shelf[0] = { id: 'arm_r1_base', q: 3 };
  assert.equal(discardShelfSlot(flagState, 0).ok, true);
  assert.equal(flagState.shelf[0].id, null);
  assert.equal(flagState.autoMorning.arm_r1_base, false);
  assert.equal(flagState.autoRealtime.arm_r1_base, false);

  // discardInventoryItem は朝・随時ともにOFF
  flagState.autoMorning.gad_r1_base = true;
  flagState.autoRealtime.gad_r1_base = true;
  flagState.inv.gad_r1_base = 5;
  assert.equal(discardInventoryItem(flagState, 'gad_r1_base').ok, true);
  assert.equal(hasStorageSlot(flagState, 'gad_r1_base'), false);
  assert.equal(flagState.autoMorning.gad_r1_base, false);
  assert.equal(flagState.autoRealtime.gad_r1_base, false);
});

// ===========================================================================
// 4. 一時保管ドック
// ===========================================================================
test('一時保管ドック: 満杯時の副産物・自動生産・サルベージ帰還格納とロック・回収・破棄', () => {
  const state = createDefaultState();
  fillShelfAndStorage(state);
  assert.equal(getStorageUsed(state), getStorageCapacity(state));
  assert.equal(state.shelf.every((s) => s.id !== null), true);

  // 1) 失敗副産物がロストせず overflowDock へ入る
  const bp = generateFailureByproduct(state, 'food', 2);
  assert.ok(bp);
  assert.equal(bp.destination, 'dock');
  assert.equal(state.overflowDock.food_g_base, 1);
  assert.equal(hasOverflowDockItems(state), true);

  // 2) 未回収中は新規枠商品の購入が拒否され、既存枠（棚・倉庫）あり商品は許可される
  state.cr = 100000;
  state.traderBeacon = true;
  state.trader.route = 'e1';
  state.trader.activeRoutes = ['e1'];
  state.trader.stock.food_e1_base = 5;
  state.trader.prices.food_e1_base = 100;
  state.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;

  assert.equal(hasExistingItemSlot(state, 'food_r1_base'), false);
  assert.equal(isMarketPurchaseBlockedByDock(state, 'food_r1_base'), true);
  const rBuy = buyItem(state, 'food_r1_base', 1);
  const rTrader = buyTraderItem(state, 'food_e1_base', 1);
  const rWholesale = buyWholesaleItem(state, 'food_r1_base', 1);
  assert.equal(rBuy.ok, false);
  assert.match(rBuy.toast ?? '', /一時保管ドック/);
  assert.equal(rTrader.ok, false);
  assert.match(rTrader.toast ?? '', /一時保管ドック/);
  assert.equal(rWholesale.ok, false);
  assert.match(rWholesale.toast ?? '', /一時保管ドック/);

  const existingInvId = Object.keys(state.inv)[0];
  const existingShelfId = state.shelf[0].id!;
  assert.equal(isMarketPurchaseBlockedByDock(state, existingInvId), false);
  assert.equal(isMarketPurchaseBlockedByDock(state, existingShelfId), false);

  const prevInv = { ...state.inv };
  const prevShelf1 = { ...state.shelf[1] };
  state.inv.food_r1_base = 1;
  state.shelf[1] = { id: 'food_e1_base', q: 1 };
  assert.equal(buyItem(state, 'food_r1_base', 1).ok, true);
  assert.equal(buyTraderItem(state, 'food_e1_base', 1).ok, true);
  assert.equal(buyWholesaleItem(state, 'food_r1_base', 1).ok, true);
  assert.equal(state.inv.food_r1_base, 3);
  assert.equal(state.shelf[1].q, 2);
  state.inv = prevInv;
  state.shelf[1] = prevShelf1;

  // 3) 毎朝の自動生産も満杯時は overflowDock へ入る
  state.autoProducers.hydroponic = 1;
  finishBusinessDay(state, createRuntimeState(), () => 0.99);
  assert.equal(state.overflowDock.food_p1_base, 6);

  // 4) サルベージ帰還も満杯時は overflowDock へ入る
  state.salvageDiscovered.arm_f1_base = 1;
  state.salvageMissions.push({
    id: 'm1',
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: 'arm_f1_base',
    autoDispatch: false,
    launchedDay: state.day - 1,
    arrivalDay: state.day,
  });
  assert.equal(resolveArrivingSalvage(state, () => 0), 1);
  assert.equal(state.overflowDock.arm_f1_base, 3);
  assert.equal(getOverflowDockCount(state), 10);

  // 5) 倉庫に1枠空けて claimAllOverflowDock（1種だけ入り、残りはドックに残る）
  const firstInvId = Object.keys(state.inv)[0];
  delete state.inv[firstInvId];
  assert.equal(claimAllOverflowDock(state).ok, true);
  assert.equal(getStorageUsed(state), getStorageCapacity(state));
  assert.equal(hasOverflowDockItems(state), true);

  // discardAllOverflowDock / discardOverflowDockItem で破棄
  state.overflowDock = { food_g_base: 2, med_g_base: 3 };
  assert.equal(discardOverflowDockItem(state, 'food_g_base', 1).ok, true);
  assert.equal(state.overflowDock.food_g_base, 1);
  assert.equal(discardAllOverflowDock(state).ok, true);
  assert.equal(hasOverflowDockItems(state), false);

  // 倉庫に空きを作れば全回収できる
  state.inv = {};
  grantItemOrDock(state, 'food_r1_base', 5);
  state.overflowDock = { med_g_base: 4 };
  assert.equal(claimOverflowDockItem(state, 'med_g_base', 2).ok, true);
  assert.equal(state.inv.med_g_base, 2);
  assert.equal(state.overflowDock.med_g_base, 2);
  assert.equal(claimAllOverflowDock(state).ok, true);
  assert.equal(state.inv.med_g_base, 4);
  assert.equal(hasOverflowDockItems(state), false);
});

test('一時保管ドック自動合流: 倉庫/棚への格納時に同一アイテムが自動合流し、部分回収時は指定数のみ回収される', () => {
  // 1) grantItemWithDestination: 倉庫（新規枠・既存枠）への格納時にドックから自動合流
  const storageState = createDefaultState();
  storageState.overflowDock = { food_r1_base: 3, med_r1_base: 2 };

  const newStorageGrant = grantItemWithDestination(storageState, 'food_r1_base', 2);
  assert.equal(newStorageGrant.ok, true);
  assert.equal(newStorageGrant.destination, 'storage_new');
  assert.equal(newStorageGrant.mergedFromDock, 3);
  assert.equal(storageState.inv.food_r1_base, 5);
  assert.equal('food_r1_base' in storageState.overflowDock, false);

  storageState.inv.med_r1_base = 1;
  const existingStorageGrant = grantItemWithDestination(storageState, 'med_r1_base', 4);
  assert.equal(existingStorageGrant.ok, true);
  assert.equal(existingStorageGrant.destination, 'storage_existing');
  assert.equal(existingStorageGrant.mergedFromDock, 2);
  assert.equal(storageState.inv.med_r1_base, 7);
  assert.equal('med_r1_base' in storageState.overflowDock, false);

  // 2) grantItemWithDestination: 陳列棚（既存枠・空き枠）への格納時にドックから自動合流
  const shelfState = createDefaultState();
  shelfState.shelf[0] = { id: 'med_r1_base', q: 1 };
  shelfState.inv = {
    food_r1_base: 1,
    food_r1_mid: 1,
    food_r1_final: 1,
    med_r1_mid: 1,
    med_r1_final: 1,
    arm_r1_mid: 1,
    arm_r1_final: 1,
    gad_r1_base: 1,
  };
  shelfState.overflowDock = { med_r1_base: 4, arm_r1_base: 2 };

  const existingShelfGrant = grantItemWithDestination(shelfState, 'med_r1_base', 2);
  assert.equal(existingShelfGrant.ok, true);
  assert.equal(existingShelfGrant.destination, 'shelf_existing');
  assert.equal(existingShelfGrant.mergedFromDock, 4);
  assert.equal(shelfState.shelf[0].q, 7);
  assert.equal('med_r1_base' in shelfState.overflowDock, false);

  const newShelfGrant = grantItemWithDestination(shelfState, 'arm_r1_base', 1);
  assert.equal(newShelfGrant.ok, true);
  assert.equal(newShelfGrant.destination, 'shelf_new');
  assert.equal(newShelfGrant.mergedFromDock, 2);
  assert.deepEqual(shelfState.shelf[1], { id: 'arm_r1_base', q: 3 });
  assert.equal('arm_r1_base' in shelfState.overflowDock, false);

  // 3) grantItemOrDock: 直接格納成功時に mergedFromDock が引き継がれる
  const orDockState = createDefaultState();
  orDockState.overflowDock = { gad_r1_base: 5 };
  const orDockRes = grantItemOrDock(orDockState, 'gad_r1_base', 1);
  assert.equal(orDockRes.ok, true);
  assert.equal(orDockRes.destination, 'storage_new');
  assert.equal(orDockRes.mergedFromDock, 5);
  assert.equal(orDockState.inv.gad_r1_base, 6);
  assert.equal('gad_r1_base' in orDockState.overflowDock, false);

  // 4) claimOverflowDockItem の部分回収は従来どおり指定数のみ回収される（倉庫・棚とも二重加算なし）
  const partialState = createDefaultState();
  partialState.overflowDock = { food_r1_mid: 5, med_r1_mid: 4 };
  assert.equal(claimOverflowDockItem(partialState, 'food_r1_mid', 2).ok, true);
  assert.equal(partialState.inv.food_r1_mid, 2);
  assert.equal(partialState.overflowDock.food_r1_mid, 3);

  assert.equal(claimOverflowDockItem(partialState, 'food_r1_mid', 1).ok, true);
  assert.equal(partialState.inv.food_r1_mid, 3);
  assert.equal(partialState.overflowDock.food_r1_mid, 2);

  partialState.shelf[0] = { id: 'med_r1_mid', q: 1 };
  assert.equal(claimOverflowDockItem(partialState, 'med_r1_mid', 2).ok, true);
  assert.equal(partialState.shelf[0].q, 3);
  assert.equal(partialState.overflowDock.med_r1_mid, 2);
});

// ===========================================================================
// 5. 倉庫並び順＆整頓
// ===========================================================================
test('倉庫の並び順維持・getWarehouseItemIds・sortWarehouseInventory', () => {
  const state = createDefaultState();
  state.cr = 100000;

  assert.deepEqual(getWarehouseItemIds(state), []);
  assert.equal(sortWarehouseInventory(state).ok, false);

  // 新規アイテムは末尾追加、既存加算は位置維持
  assert.equal(grantItemWithDestination(state, 'gad_r1_base', 2).ok, true);
  assert.equal(grantItemWithDestination(state, 'food_r1_mid', 1).ok, true);
  assert.equal(grantItemWithDestination(state, 'arm_r1_base', 3).ok, true);
  assert.equal(grantItemWithDestination(state, 'food_r1_base', 4).ok, true);
  assert.equal(grantItemWithDestination(state, 'gad_r1_base', 5).ok, true);
  assert.deepEqual(getWarehouseItemIds(state), [
    'gad_r1_base',
    'food_r1_mid',
    'arm_r1_base',
    'food_r1_base',
  ]);
  assert.equal(state.inv.gad_r1_base, 7);

  // 在庫0・朝ONのアイテムも含めてジャンル順・図鑑順に整頓される
  state.sold.med_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  state.autoMorning.med_r1_base = true;
  state.inv.med_r1_base = 0;

  const sortRes = sortWarehouseInventory(state);
  assert.equal(sortRes.ok, true);
  assert.equal(sortRes.toast, '倉庫を整頓しました');
  assert.deepEqual(getWarehouseItemIds(state), [
    'food_r1_base',
    'food_r1_mid',
    'med_r1_base',
    'arm_r1_base',
    'gad_r1_base',
  ]);
  assert.equal(state.inv.food_r1_base, 4);
  assert.equal(state.inv.med_r1_base, 0);
  assert.equal(state.inv.gad_r1_base, 7);
});

// ===========================================================================
// 6. 自動陳列ドローン＆保護
// ===========================================================================
test('自動陳列ドローン（Lv1統合・借金完済後解放・正規化・保護＆ロック）', () => {
  assert.deepEqual(FACILITY_COSTS.drone, [20000]);

  const state = createDefaultState();
  state.cr = 50000;
  // 借金返済中はロック
  assert.equal(isFacilityLevelUnlocked(state, 'drone', 1), false);
  const lockedUpgrade = upgradeFacility(state, 'drone');
  assert.equal(lockedUpgrade.ok, false);
  assert.equal(lockedUpgrade.toast, '借金完済で解放されます');

  // 借金完済で解放・Lv1購入・Lv2は存在しない
  state.debt = 0;
  state.debtCleared = true;
  assert.equal(isFacilityLevelUnlocked(state, 'drone', 1), true);
  assert.equal(upgradeFacility(state, 'drone').ok, true);
  assert.equal(state.cr, 30000);
  assert.equal(state.lv.drone, 1);
  assert.equal(upgradeFacility(state, 'drone').ok, false);

  // normalizeState: 旧 lv.drone=2 は 1 へクランプ、autoShelfOverride・droneProtect も正規化
  const normalized = normalizeState({
    debt: 0,
    debtCleared: true,
    lv: { drone: 2 },
    autoShelfOverride: {
      food_r1_base: 'lock',
      med_r1_base: 'allow',
      gad_r1_base: 'invalid',
      invalid_id: 'lock',
    },
    droneProtect: {
      gateParts: false,
      rebuildable: 'unlocked',
    },
  });
  assert.equal(normalized.lv.drone, 1);
  assert.deepEqual(normalized.autoShelfOverride, {
    food_r1_base: 'lock',
    med_r1_base: 'allow',
  });
  assert.deepEqual(normalized.droneProtect, {
    gateParts: false,
    rebuildable: 'unlocked',
  });
  const defaultNormalized = normalizeState({
    droneProtect: { gateParts: 'bad', rebuildable: 'bad' },
  });
  assert.deepEqual(defaultNormalized.droneProtect, {
    gateParts: true,
    rebuildable: 'efficient',
  });

  // ゲートパーツ・リビルド対象の2ルール保護判定（初期値: gateParts=true, rebuildable='efficient'）と f3/加工元保護の廃止
  const ruleState = createDefaultState();
  assert.deepEqual(ruleState.droneProtect, { gateParts: true, rebuildable: 'efficient' });
  ruleState.debt = 0;
  ruleState.debtCleared = true;
  ruleState.lv.drone = 1;
  ruleState.inv.food_r1_mid = 5;

  // 1) gateParts: 未納品パーツのみ保護、納品後は解除
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'food_r1_mid'), ['gate_part']);
  assert.equal(isProtectedFromAutoShelf(ruleState, 'food_r1_mid'), true);
  assert.equal(deliverGateRepairPart(ruleState, 0).ok, true);
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'food_r1_mid'), []);
  assert.equal(isProtectedFromAutoShelf(ruleState, 'food_r1_mid'), false);

  // f3 専用保護・変異品専用保護は廃止（現在フェーズの納品パーツでなければ保護されない）
  assert.equal(isAutoProtectedFromAutoShelf(ruleState, 'food_f3_mut'), false);
  ruleState.sold.food_f3_mid = SUPPLY_CONFIG.rebuildUnlockSold;
  assert.equal(isAutoProtectedFromAutoShelf(ruleState, 'food_f3_mid'), false);

  // 2) ゲートパーツの加工元（food_r1_base / gad_r1_base）は販売50〜99個では自動保護されず、100個到達時のみ全リビルド品共通の 'rebuildable' で保護
  ruleState.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  ruleState.sold.gad_r1_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 1;
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'food_r1_base'), []);
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'gad_r1_base'), []);
  ruleState.sold.gad_r1_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'gad_r1_base'), ['rebuildable']);

  // rebuildable: off / unlocked / efficient と gate_part + rebuildable 複数理由の重複
  assert.equal(setDroneProtectRebuildable(ruleState, 'unlocked').ok, true);
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'food_r1_base'), ['rebuildable']);
  ruleState.sold.gad_r1_mid = SUPPLY_CONFIG.rebuildUnlockSold;
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'gad_r1_mid'), [
    'gate_part',
    'rebuildable',
  ]);
  assert.equal(setDroneProtectRebuildable(ruleState, 'off').ok, true);
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'food_r1_base'), []);
  assert.deepEqual(getAutoShelfProtectReasons(ruleState, 'gad_r1_mid'), ['gate_part']);

  // アクションバリデーション・オーバーライド優先順位・tryDroneRestockSlot
  const droneLv0State = createDefaultState();
  assert.equal(setDroneProtectGateParts(droneLv0State, false).ok, false);
  assert.equal(setDroneProtectRebuildable(droneLv0State, 'unlocked').ok, false);
  assert.equal(setAutoShelfOverride(droneLv0State, 'food_r1_base', 'lock').ok, false);
  assert.deepEqual(droneLv0State.autoShelfOverride, {});

  const droneState = createDefaultState();
  droneState.debt = 0;
  droneState.debtCleared = true;
  droneState.lv.drone = 1;
  droneState.inv = {
    food_r1_mid: 5, // gate_part で自動保護
    food_r2_final: 5, // lock 対象
    food_g_base: 5, // 非保護
  };

  assert.equal(setAutoShelfOverride(droneState, 'unknown_id', 'lock').ok, false);
  assert.equal(setDroneProtectRebuildable(droneState, 'invalid' as never).ok, false);
  assert.equal(setAutoShelfOverride(droneState, 'food_r2_final', 'lock').ok, true);
  assert.equal(getAutoShelfOverride(droneState, 'food_r2_final'), 'lock');
  assert.equal(isProtectedFromAutoShelf(droneState, 'food_r2_final'), true);
  assert.equal(isAutoProtectedFromAutoShelf(droneState, 'food_r1_mid'), true);
  assert.equal(isAutoProtectedFromAutoShelf(droneState, 'food_r2_final'), false);

  // tryDroneRestockSlot: 保護品（ゲートパーツ・lock品）を選ばず非保護品を選ぶ
  droneState.shelf[0] = { id: 'med_g_base', q: 0 };
  assert.equal(tryDroneRestockSlot(droneState, droneState.shelf[0]), true);
  assert.equal(droneState.shelf[0].id, 'food_g_base');

  // 倉庫に保護品しか残らない場合は棚を変更しない
  droneState.inv = { food_r1_mid: 5, food_r2_final: 5 };
  droneState.shelf[0] = { id: 'med_g_base', q: 0 };
  assert.equal(tryDroneRestockSlot(droneState, droneState.shelf[0]), false);
  assert.equal(droneState.shelf[0].id, 'med_g_base');

  // 'allow' オーバーライドは自動保護を上書きし、tryDroneRestockSlot の補充対象になる
  assert.equal(setAutoShelfOverride(droneState, 'food_r1_mid', 'allow').ok, true);
  assert.equal(getAutoShelfOverride(droneState, 'food_r1_mid'), 'allow');
  assert.equal(isAutoProtectedFromAutoShelf(droneState, 'food_r1_mid'), true);
  assert.equal(isProtectedFromAutoShelf(droneState, 'food_r1_mid'), false);
  assert.equal(tryDroneRestockSlot(droneState, droneState.shelf[0]), true);
  assert.equal(droneState.shelf[0].id, 'food_r1_mid');

  // 'auto' に戻すと再び自動保護が有効になる
  assert.equal(setAutoShelfOverride(droneState, 'food_r1_mid', 'auto').ok, true);
  assert.equal(getAutoShelfOverride(droneState, 'food_r1_mid'), null);
  assert.equal(isProtectedFromAutoShelf(droneState, 'food_r1_mid'), true);

  // gateParts ルールを OFF にすると未納品ゲートパーツも補充対象になる（lock品は依然除外）
  assert.equal(setDroneProtectGateParts(droneState, false).ok, true);
  droneState.inv = { food_r1_mid: 5, food_r2_final: 5 };
  droneState.shelf[0] = { id: 'med_g_base', q: 0 };
  assert.equal(isAutoProtectedFromAutoShelf(droneState, 'food_r1_mid'), false);
  assert.equal(isProtectedFromAutoShelf(droneState, 'food_r1_mid'), false);
  assert.equal(isProtectedFromAutoShelf(droneState, 'food_r2_final'), true);
  assert.equal(tryDroneRestockSlot(droneState, droneState.shelf[0]), true);
  assert.equal(droneState.shelf[0].id, 'food_r1_mid');

  // 大宴会未納品3品のドローン保護（gateParts: true かつ unlocked && !cleared の未納品のみ 'gate_part'）
  const banquetState = createDefaultState();
  banquetState.debt = 0;
  banquetState.debtCleared = true;
  banquetState.gateStage = GATE_MAX_STAGE;
  banquetState.end = true;
  banquetState.lv.drone = 1;
  banquetState.inv.food_e1_mut = 1;
  banquetState.inv.food_e2_mut = 1;
  banquetState.inv.food_g_base = 5;

  // 解禁ストーリー未読時は保護されない
  assert.deepEqual(getAutoShelfProtectReasons(banquetState, 'food_e1_mut'), []);

  // 解禁後は未納品3品が 'gate_part' として保護され、ドローン補充対象から除外される
  banquetState.seenStories.push(BONUS_BANQUET_CONFIG.unlockStoryId);
  assert.deepEqual(getAutoShelfProtectReasons(banquetState, 'food_e1_mut'), ['gate_part']);
  assert.equal(isProtectedFromAutoShelf(banquetState, 'food_e1_mut'), true);
  banquetState.shelf[0] = { id: 'med_g_base', q: 0 };
  assert.equal(tryDroneRestockSlot(banquetState, banquetState.shelf[0]), true);
  assert.equal(banquetState.shelf[0].id, 'food_g_base');

  // 納品済みアイテムは保護解除され、未納品のみ保護維持
  assert.equal(deliverBonusBanquetItem(banquetState, 'food_e1_mut').ok, true);
  assert.deepEqual(getAutoShelfProtectReasons(banquetState, 'food_e1_mut'), []);
  assert.deepEqual(getAutoShelfProtectReasons(banquetState, 'food_e2_mut'), ['gate_part']);

  // gateParts ルール OFF または大宴会達成後は保護されない
  assert.equal(setDroneProtectGateParts(banquetState, false).ok, true);
  assert.deepEqual(getAutoShelfProtectReasons(banquetState, 'food_e2_mut'), []);
  assert.equal(setDroneProtectGateParts(banquetState, true).ok, true);
  banquetState.bonusProgress!.banquet!.cleared = true;
  assert.deepEqual(getAutoShelfProtectReasons(banquetState, 'food_e2_mut'), []);
});

test('ドローン陳列ルール履歴（Undo / Redo）: 連続変更・同値無視・Redoクリア・上限・初期化・Lv0/空履歴拒否', () => {
  const history = createDroneRuleHistory();
  assert.deepEqual(getDroneRuleHistoryCounts(history), {
    undoCount: 0,
    redoCount: 0,
    nextUndoLabel: null,
    nextRedoLabel: null,
  });

  // ドローンLv0時は履歴があっても実行不可
  const lv0State = createDefaultState();
  lv0State.lv.drone = 0;
  const dummySnap = captureDroneRuleSnapshot(lv0State);
  assert.equal(undoDroneRuleChange(lv0State, history).ok, false);
  assert.equal(redoDroneRuleChange(lv0State, history).ok, false);

  // 連続変更: gateParts -> rebuildable -> autoShelfOverride
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.lv.drone = 1;

  const snap0 = captureDroneRuleSnapshot(state);
  assert.equal(setDroneProtectGateParts(state, false).ok, true);
  const snap1 = captureDroneRuleSnapshot(state);
  assert.equal(
    recordDroneRuleChange(history, snap0, snap1, '未納品ゲートパーツ保護をOFF'),
    true
  );

  // 同値スナップショットでは積まれない
  assert.equal(areDroneRuleSnapshotsEqual(snap1, captureDroneRuleSnapshot(state)), true);
  assert.equal(
    recordDroneRuleChange(history, snap1, captureDroneRuleSnapshot(state), '同値'),
    false
  );
  assert.equal(history.past.length, 1);

  assert.equal(setDroneProtectRebuildable(state, 'unlocked').ok, true);
  const snap2 = captureDroneRuleSnapshot(state);
  assert.equal(
    recordDroneRuleChange(history, snap1, snap2, 'リビルド保護を解放済'),
    true
  );

  assert.equal(setAutoShelfOverride(state, 'food_r1_base', 'lock').ok, true);
  const snap3 = captureDroneRuleSnapshot(state);
  assert.equal(
    recordDroneRuleChange(history, snap2, snap3, '「携帯宇宙食」を自動陳列しない'),
    true
  );

  assert.deepEqual(getDroneRuleHistoryCounts(history), {
    undoCount: 3,
    redoCount: 0,
    nextUndoLabel: '「携帯宇宙食」を自動陳列しない',
    nextRedoLabel: null,
  });

  // Lv0 状態では undo/redo できない
  state.lv.drone = 0;
  assert.equal(undoDroneRuleChange(state, history).ok, false);
  state.lv.drone = 1;

  // Undo 3回で元の状態へ戻る
  const u1 = undoDroneRuleChange(state, history);
  assert.equal(u1.ok, true);
  assert.equal(u1.toast, '元に戻しました: 「携帯宇宙食」を自動陳列しない');
  assert.deepEqual(state.autoShelfOverride, {});
  assert.deepEqual(state.droneProtect, { gateParts: false, rebuildable: 'unlocked' });

  const u2 = undoDroneRuleChange(state, history);
  assert.equal(u2.ok, true);
  assert.equal(u2.toast, '元に戻しました: リビルド保護を解放済');
  assert.deepEqual(state.droneProtect, { gateParts: false, rebuildable: 'efficient' });

  const u3 = undoDroneRuleChange(state, history);
  assert.equal(u3.ok, true);
  assert.equal(u3.toast, '元に戻しました: 未納品ゲートパーツ保護をOFF');
  assert.deepEqual(state.droneProtect, { gateParts: true, rebuildable: 'efficient' });

  assert.equal(undoDroneRuleChange(state, history).ok, false);
  assert.deepEqual(getDroneRuleHistoryCounts(history), {
    undoCount: 0,
    redoCount: 3,
    nextUndoLabel: null,
    nextRedoLabel: '未納品ゲートパーツ保護をOFF',
  });

  // Redo で復元
  const r1 = redoDroneRuleChange(state, history);
  assert.equal(r1.ok, true);
  assert.equal(r1.toast, 'やり直しました: 未納品ゲートパーツ保護をOFF');
  assert.deepEqual(state.droneProtect, { gateParts: false, rebuildable: 'efficient' });

  // Undo後に新規変更すると Redo スタック（future）がクリアされる
  const beforeBranch = captureDroneRuleSnapshot(state);
  assert.equal(setAutoShelfOverride(state, 'med_r1_base', 'allow').ok, true);
  assert.equal(
    recordDroneRuleChange(
      history,
      beforeBranch,
      captureDroneRuleSnapshot(state),
      '「簡易救急キット」を陳列OK'
    ),
    true
  );
  assert.equal(history.future.length, 0);
  assert.equal(redoDroneRuleChange(state, history).ok, false);

  // maxEntries 上限超過時に古い履歴が切り捨てられる（下限1）
  const cappedHistory = createDroneRuleHistory();
  const sA = captureDroneRuleSnapshot(state);
  state.droneProtect.gateParts = true;
  const sB = captureDroneRuleSnapshot(state);
  state.droneProtect.rebuildable = 'off';
  const sC = captureDroneRuleSnapshot(state);
  state.autoShelfOverride = { arm_r1_base: 'lock' };
  const sD = captureDroneRuleSnapshot(state);
  assert.equal(recordDroneRuleChange(cappedHistory, sA, sB, 'op1', 2), true);
  assert.equal(recordDroneRuleChange(cappedHistory, sB, sC, 'op2', 2), true);
  assert.equal(recordDroneRuleChange(cappedHistory, sC, sD, 'op3', 2), true);
  assert.equal(cappedHistory.past.length, 2);
  assert.deepEqual(
    cappedHistory.past.map((entry) => entry.label),
    ['op2', 'op3']
  );

  // スナップショットが元stateと参照共有していないこと
  state.autoShelfOverride.arm_r1_base = 'allow';
  assert.equal(sD.autoShelfOverride.arm_r1_base, 'lock');
  assert.equal(areDroneRuleSnapshotsEqual(dummySnap, sD), false);

  // clearDroneRuleHistory で履歴リセット
  clearDroneRuleHistory(history);
  assert.deepEqual(getDroneRuleHistoryCounts(history), {
    undoCount: 0,
    redoCount: 0,
    nextUndoLabel: null,
    nextRedoLabel: null,
  });
});

test('A-12: ドック未回収時は倉庫枠なしの新規随時補充をブロックし、既存倉庫枠（0枠維持含む）は補充する', () => {
  const state = createDefaultState();
  state.cr = 10000;
  state.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  state.autoRealtime.food_r1_base = true;
  state.autoRealtimeQty.food_r1_base = 10;
  state.overflowDock = { med_r1_base: 1 };

  // 1) 倉庫枠なし＋ドック未回収あり -> ブロックされる
  assert.equal(hasStorageSlot(state, 'food_r1_base'), false);
  assert.equal(isMarketPurchaseBlockedByDock(state, 'food_r1_base'), true);
  const crBeforeBlocked = state.cr;
  assert.equal(tryRealtimeAutoOrderStorageItem(state, 'food_r1_base'), false);
  assert.equal(state.cr, crBeforeBlocked);
  assert.equal(hasStorageSlot(state, 'food_r1_base'), false);

  // 2) 既存の0枠維持あり＋ドック未回収あり -> 従来通り補充される
  state.inv.food_r1_base = 0;
  assert.equal(hasStorageSlot(state, 'food_r1_base'), true);
  assert.equal(isMarketPurchaseBlockedByDock(state, 'food_r1_base'), false);
  assert.equal(tryRealtimeAutoOrderStorageItem(state, 'food_r1_base'), true);
  assert.equal(state.inv.food_r1_base, 10);

  // 3) 既存の非0枠（トリガー以下）＋ドック未回収あり -> 従来通り補充される
  state.inv.food_r1_base = 1;
  assert.equal(tryRealtimeAutoOrderStorageItem(state, 'food_r1_base'), true);
  assert.equal(state.inv.food_r1_base, 10);
});

test('倉庫拡張仕様(8 + 2×5 = 18枠)と5段階コスト検証', () => {
  assert.equal(WAREHOUSE_CONFIG.baseSlots, 8);
  assert.equal(WAREHOUSE_CONFIG.slotsPerLevel, 2);
  assert.equal(WAREHOUSE_CONFIG.maxSlots, 18);
  assert.deepEqual(WAREHOUSE_CONFIG.upgradeCosts, [1000, 4000, 12000, 35000, 100000]);
  assert.deepEqual(FACILITY_COSTS.store, [1000, 4000, 12000, 35000, 100000]);

  const storeFac = FACILITIES.find((f) => f.id === 'store')!;
  assert.match(storeFac.description, /倉庫枠\+2/);

  const state = createDefaultState();
  state.cr = 1_000_000;
  const expectedCaps = [10, 12, 14, 16, 18];
  for (let i = 0; i < expectedCaps.length; i += 1) {
    assert.equal(upgradeFacility(state, 'store').ok, true);
    assert.equal(state.lv.store, i + 1);
    assert.equal(getStorageCapacity(state), expectedCaps[i]);
  }
  assert.equal(upgradeFacility(state, 'store').ok, false);
  assert.equal(getStorageCapacity(state), 18);
});
