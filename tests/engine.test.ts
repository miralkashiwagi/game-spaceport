import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ANALYZE_TP_CONFIG,
  AUTO_PRODUCERS,
  AUTO_PRODUCER_DEBT_MAX_COUNT,
  AUTO_PRODUCER_MAX_COUNT,
  BUSTLE_CONFIG,
  DEBT_CONFIG,
  FACILITY_COSTS,
  GATE_CONFIG,
  GATE_STAGES,
  INITIAL_STATE_CONFIG,
  MARKET_STOCK_CONFIG,
  NEWS_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  SCAVENGE_CONFIG,
  SCRAP_PRODUCER_MAX_COUNT,
  SCHEMA_VERSION,
  SHOP_CONFIG,
  STORAGE_KEY,
  SUPPLY_CONFIG,
  TP_UPGRADES,
  TRADER_CONFIG,
  WAREHOUSE_CONFIG,
} from '../src/config/balance.ts';
import {
  FACILITIES,
  GENRES,
  ITEMS,
  NEWS_EVENTS,
  getAutoProducer,
  getItem,
  getTpUpgrade,
  validateMasterData,
} from '../src/data/registry.ts';
import { buildOwnerGateHintLine, getDebtDroneEarlyClearLine, getStoryBeat } from '../src/data/stories.ts';
import {
  autoArrangeShelves,
  buyAutoProducer,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  changeSalvagePolicy,
  changeSalvageTarget,
  claimAllOverflowDock,
  claimOverflowDockItem,
  completeDebtRepayment,
  deliverGateRepairPart,
  discardAllOverflowDock,
  discardInventoryItem,
  discardOverflowDockItem,
  discardShelfSlot,
  dispatchSalvage,
  installTraderBeacon,
  payGateRepairCredits,
  rebuildItem,
  removeShelfSlot,
  repairGateStage,
  repayDebt,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  setShelfSlot,
  sortWarehouseInventory,
  toggleAutoProducer,
  toggleAutoShelfLock,
  toggleFacilitySwitch,
  toggleMorningAuto,
  toggleRealtimeAuto,
  toggleSalvageAutoDispatch,
  tryMorningAutoOrderSlot,
  tryMorningAutoOrderStorageItem,
  tryRealtimeAutoOrderSlot,
  tryDroneRestockSlot,
  unlockShop,
  upgradeFacility,
  upgradeTpStat,
  useItem,
} from '../src/engine/actions.ts';
import {
  cleanupZeroInventory,
  consumeItemStock,
  grantItemOrDock,
  grantItemToInventory,
  grantItemWithDestination,
} from '../src/engine/inventory.ts';
import { generateFailureByproduct, tryMorningAutoScavenge } from '../src/engine/recycling.ts';
import {
  resolveArrivingSalvage,
  rollSalvageRewardWithQty,
  runMorningAutoSalvageDispatch,
} from '../src/engine/salvage.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canRepairGateStage,
  getAutoProducerMaxCount,
  getAutoProducerPrice,
  getBaseCustomerCount,
  getBoomDaysLeft,
  getBustle,
  getCurrentBuyPrice,
  getCurrentPrice,
  getCurrentTraderPrice,
  getDailyEnergyMax,
  getDebtDeadlineStatus,
  getEarlyRepayBonusTp,
  getEffectiveAutoBuyPrice,
  getEffectiveBuyPrice,
  getGatePartialPayStep,
  getGatePartRequirementStatus,
  getGateRepairProgress,
  getItemAnalysisProgress,
  getItemAnalyzeTp,
  getItemUseActions,
  getMarketDailyStock,
  getMarketStock,
  getMaxPurchaseQty,
  getMutationProbability,
  getNewsCustomerMultiplier,
  getNewsDemandMultiplier,
  getNextRebuildCostReductionBySold,
  getOverflowDockCount,
  getReactorEnergyBonus,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessRate,
  getRootBaseItemForGatePart,
  getSalvageBaseItemCount,
  getSalvageLevel,
  getSalvageMaxSlots,
  getSalvageQtyMultiplier,
  getSalvageQtyRange,
  getShopItems,
  getStorageCapacity,
  getStorageUsed,
  getTpUpgradeCost,
  getTraderCycleDays,
  getUndiscoveredGatePartSourceHints,
  getWarehouseItemIds,
  hasExistingItemSlot,
  hasOverflowDockItems,
  hasStorageSlot,
  isAutoProducerUnlocked,
  isBustleBoomActive,
  isFacilityLevelUnlocked,
  isMarketPurchaseBlockedByDock,
  isMorningAutoUnlocked,
  isNewsEffectActive,
  isRealtimeAutoUnlocked,
  isRebuildEfficient,
  isRebuildEnergyReduced,
  isRebuildUnlocked,
  isSalvageZoneUnlocked,
  isShopUnlocked,
  isWholesaleUnlocked,
  isProtectedFromAutoShelf,
  shouldShowTpUpgradeCallout,
} from '../src/engine/selectors.ts';
import { refreshMarketStockForDay, refreshTraderForDay } from '../src/engine/shops.ts';
import {
  advanceNewsState,
  createRuntimeState,
  finishBusinessDay,
  processCustomer,
  stepBusinessTick,
} from '../src/engine/simulation.ts';
import { createDefaultState, loadState, normalizeState } from '../src/engine/state.ts';
import { hasSeenStory } from '../src/engine/stories.ts';
import type {
  ItemRoute,
  ItemUnlockNotice,
  RngFn,
  StorageLike,
} from '../src/types.ts';

function createSequenceRng(values: readonly number[], fallback = 0.5): RngFn {
  let index = 0;
  return () => {
    if (index < values.length) {
      const val = values[index];
      index += 1;
      return val;
    }
    return fallback;
  };
}

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function fillShelfAndStorage(state: ReturnType<typeof createDefaultState>, fillerPrefix = 'med_r1'): void {
  const fillers = ITEMS.filter((item) => item.id !== `${fillerPrefix}_base` && item.id !== 'food_g_base');
  let idx = 0;
  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id === null) {
      state.shelf[i] = { id: fillers[idx].id, q: 1 };
      idx += 1;
    }
  }
  const cap = getStorageCapacity(state);
  while (getStorageUsed(state) < cap && idx < fillers.length) {
    const id = fillers[idx].id;
    idx += 1;
    if (!state.shelf.some((s) => s.id === id) && !(id in state.inv)) {
      state.inv[id] = 1;
    }
  }
}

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
  assert.equal(FACILITIES.length, 7);
  assert.equal(AUTO_PRODUCERS.length, 5);
  assert.equal(AUTO_PRODUCER_MAX_COUNT, 5);
  assert.equal(TP_UPGRADES.length, 4);
  assert.equal(GATE_STAGES.length, 5);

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

  // 自動生産専用16種（p1: 11種, p2: 5種）と市場非対象検証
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
      assert.notEqual(outItem.source, 'shop', `AutoProducer ${producer.id} must not output shop item ${outputId}`);
    }
  }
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
  assert.equal(INITIAL_STATE_CONFIG.baseCustomers, 12);

  // version !== 2 のセーブデータはクリーンスタートへフォールバック
  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify({ version: 1, cr: 999999, day: 50 }),
  });
  const loaded = loadState(storage);
  assert.equal(loaded.version, 2);
  assert.equal(loaded.cr, 3000);
  assert.equal(loaded.day, 1);
});

// ===========================================================================
// 3. 在庫0自動消滅
// ===========================================================================
test('在庫0自動消滅: 消費・撤去・正規化でstate.invに0以下のキーが残らない', () => {
  const state = createDefaultState();
  state.inv = {
    food_r1_base: 2,
    med_r1_base: 1,
    arm_r1_base: 0,
    gad_r1_base: -3,
  };

  // 正規化で0以下消滅
  const normalized = normalizeState(state);
  assert.equal('arm_r1_base' in normalized.inv, false);
  assert.equal('gad_r1_base' in normalized.inv, false);
  assert.equal(normalized.inv.food_r1_base, 2);

  // consumeItemStock で 0 になったら消滅
  assert.equal(consumeItemStock(normalized, 'food_r1_base', 2), true);
  assert.equal('food_r1_base' in normalized.inv, false);

  // discardInventoryItem で撤去したら消滅
  assert.equal(discardInventoryItem(normalized, 'med_r1_base').ok, true);
  assert.equal('med_r1_base' in normalized.inv, false);

  // 在庫0の棚を removeShelfSlot しても state.inv に 0 キーは作られない
  normalized.shelf[0] = { id: 'food_r1_base', q: 0 };
  assert.equal(removeShelfSlot(normalized, 0).ok, true);
  assert.equal('food_r1_base' in normalized.inv, false);

  // setShelfSlot で棚から在庫0を退避しても 0 キーは作られない
  normalized.shelf[0] = { id: 'med_r1_base', q: 0 };
  normalized.inv.arm_r1_base = 3;
  assert.equal(setShelfSlot(normalized, 0, 'arm_r1_base').ok, true);
  assert.equal('med_r1_base' in normalized.inv, false);
  assert.equal('arm_r1_base' in normalized.inv, false);

  // discardShelfSlot でも在庫0が残らない
  normalized.shelf[0] = { id: 'arm_r1_base', q: 1 };
  assert.equal(discardShelfSlot(normalized, 0).ok, true);
  assert.equal(hasStorageSlot(normalized, 'arm_r1_base'), false);

  // cleanupZeroInventory 単体でも除去
  normalized.inv.gad_r1_base = 0;
  cleanupZeroInventory(normalized);
  assert.equal(Object.keys(normalized.inv).length, 0);

  // 資金・在庫完全枯渇時のゴミ回収救済
  normalized.cr = 0;
  normalized.overflowDock = {};
  const scavenge = tryMorningAutoScavenge(normalized, () => 0);
  assert.ok(scavenge);
  assert.equal(scavenge.itemId, 'food_g_base');
  assert.equal(scavenge.qty, SCAVENGE_CONFIG.grantQty);
  assert.equal(normalized.inv.food_g_base, 3);
});

test('自動補充ONの倉庫枠維持: consumeItemStock・cleanupZeroInventory・normalizeStateで0保持と負数消去', () => {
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
  // 負数・未解禁・自動補充OFFは消去
  assert.equal(hasStorageSlot(normalized, 'gad_r1_base'), false);
  assert.equal(hasStorageSlot(normalized, 'arm_r1_base'), false);
  assert.equal(hasStorageSlot(normalized, 'food_r1_mid'), false);

  // consumeItemStock で 0 になっても自動補充ONなら枠維持
  normalized.inv.food_r1_base = 2;
  assert.equal(consumeItemStock(normalized, 'food_r1_base', 2), true);
  assert.equal(hasStorageSlot(normalized, 'food_r1_base'), true);
  assert.equal(normalized.inv.food_r1_base, 0);

  cleanupZeroInventory(normalized);
  assert.equal(hasStorageSlot(normalized, 'food_r1_base'), true);
  assert.equal(normalized.inv.food_r1_base, 0);
  assert.equal(hasStorageSlot(normalized, 'med_r1_base'), true);
  assert.equal(normalized.inv.med_r1_base, 0);
});

test('自動補充ONの倉庫枠維持: 満杯リビルドで枠を奪われず随時/翌朝補充され、OFF自動消滅・手動撤去・自動編成で整合する', () => {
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
  morningState.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold; // 素材2個、朝補充のみ解禁
  morningState.autoMorning.food_r1_base = true;
  morningState.autoMorningQty.food_r1_base = 8;

  const morningRebuild = rebuildItem(morningState, 'food_r1_base', 1, false, () => 0.5);
  assert.equal(morningRebuild.ok, true);
  assert.equal(morningRebuild.normalCount, 1);
  assert.equal(hasStorageSlot(morningState, 'food_r1_base'), true);
  assert.equal(morningState.inv.food_r1_base, 0);
  assert.equal(hasStorageSlot(morningState, 'food_r1_mid'), false);
  assert.equal(morningState.overflowDock.food_r1_mid, 1);

  const summary = finishBusinessDay(morningState, createRuntimeState(), () => 0.5);
  assert.equal(morningState.inv.food_r1_base, 8);
  assert.ok(summary.morningAutoOrders?.some((order) => order.itemName === getItem('food_r1_base')!.name));

  // 3) 在庫0で倉庫に残っている商品の自動補充をすべてOFFにすると枠が自動消滅する
  const toggleState = createDefaultState();
  toggleState.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  toggleState.autoMorning.food_r1_base = true;
  toggleState.autoRealtime.food_r1_base = true;
  toggleState.inv.food_r1_base = 0;

  assert.equal(toggleMorningAuto(toggleState, 'food_r1_base').ok, true);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), true);
  assert.equal(toggleState.inv.food_r1_base, 0);

  assert.equal(toggleRealtimeAuto(toggleState, 'food_r1_base').ok, true);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), false);

  // 4) 自動補充ONのままでも手動 discardInventoryItem なら確実に枠撤去できる
  toggleState.autoMorning.food_r1_base = true;
  toggleState.autoRealtime.food_r1_base = true;
  toggleState.inv.food_r1_base = 0;
  assert.equal(discardInventoryItem(toggleState, 'food_r1_base').ok, true);
  assert.equal(hasStorageSlot(toggleState, 'food_r1_base'), false);

  // 5) autoArrangeShelves: 在庫0かつ自動補充ONの枠を保持し、在庫なし失敗時は破壊しない
  const arrangeState = createDefaultState();
  arrangeState.lv.drone = 2;
  arrangeState.sold.med_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  arrangeState.autoMorning.med_r1_base = true;
  arrangeState.inv = { med_r1_base: 0 };
  assert.equal(autoArrangeShelves(arrangeState).ok, false);
  assert.equal(hasStorageSlot(arrangeState, 'med_r1_base'), true);
  assert.equal(arrangeState.inv.med_r1_base, 0);

  arrangeState.inv = {
    med_r1_base: 0,
    food_r1_base: 3,
    food_r1_mid: 3,
    arm_r1_base: 3,
  };
  assert.equal(autoArrangeShelves(arrangeState).ok, true);
  assert.equal(hasStorageSlot(arrangeState, 'med_r1_base'), true);
  assert.equal(arrangeState.inv.med_r1_base, 0);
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

  // 2) 未回収中は既存枠（棚・倉庫）のない商品の buyItem / buyTraderItem / buyWholesaleItem が拒否され、既存枠あり商品は許可される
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

  // 倉庫・陳列棚に既存枠がある商品はドック未回収品があっても購入可能
  const existingInvId = Object.keys(state.inv)[0];
  const existingShelfId = state.shelf[0].id!;
  assert.equal(hasExistingItemSlot(state, existingInvId), true);
  assert.equal(isMarketPurchaseBlockedByDock(state, existingInvId), false);
  assert.equal(hasExistingItemSlot(state, existingShelfId), true);
  assert.equal(isMarketPurchaseBlockedByDock(state, existingShelfId), false);

  const prevInv = { ...state.inv };
  const prevShelf1 = { ...state.shelf[1] };
  state.inv.food_r1_base = 1;
  state.shelf[1] = { id: 'food_e1_base', q: 1 };
  assert.equal(isMarketPurchaseBlockedByDock(state, 'food_r1_base'), false);
  assert.equal(isMarketPurchaseBlockedByDock(state, 'food_e1_base'), false);
  assert.equal(buyItem(state, 'food_r1_base', 1).ok, true);
  assert.equal(buyTraderItem(state, 'food_e1_base', 1).ok, true);
  assert.equal(buyWholesaleItem(state, 'food_r1_base', 1).ok, true);
  assert.equal(state.inv.food_r1_base, 3);
  assert.equal(state.shelf[1].q, 2);
  state.inv = prevInv;
  state.shelf[1] = prevShelf1;

  // 3) 毎朝の自動生産も満杯時は overflowDock へ入る
  state.autoProducers.hydroponic = 1;
  const runtime = createRuntimeState();
  finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(state.overflowDock.food_p1_base, 6);

  // 4) サルベージ帰還も満杯時は overflowDock へ入る
  state.salvageMissions.push({
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    launchedDay: state.day - 1,
    arrivalDay: state.day,
    rewardResolved: true,
    rewardItemId: 'arm_f1_base',
    rewardQty: 3,
  });
  const arrived = resolveArrivingSalvage(state, () => 0);
  assert.equal(arrived, 1);
  assert.equal(state.overflowDock.arm_f1_base, 3);
  assert.equal(getOverflowDockCount(state), 10);

  // 5) 倉庫に1枠空けて claimAllOverflowDock（1種だけ入り、残りはドックに残る）
  const firstInvId = Object.keys(state.inv)[0];
  delete state.inv[firstInvId];
  const claimPartial = claimAllOverflowDock(state);
  assert.equal(claimPartial.ok, true);
  assert.equal(getStorageUsed(state), getStorageCapacity(state));
  assert.equal(hasOverflowDockItems(state), true);

  // discardAllOverflowDock / discardOverflowDockItem で破棄
  state.overflowDock = { food_g_base: 2, med_g_base: 3 };
  assert.equal(discardOverflowDockItem(state, 'food_g_base', 1).ok, true);
  assert.equal(state.overflowDock.food_g_base, 1);
  assert.equal(discardAllOverflowDock(state).ok, true);
  assert.equal(hasOverflowDockItems(state), false);

  // 倉庫に空きを作れば claimOverflowDockItem / claimAllOverflowDock で全回収できる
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

// ===========================================================================
// 5. 販売マイルストーン（25 / 50 / 100 / 300）
// ===========================================================================
test('販売マイルストーン（25/50/100/300）: 朝補充・リビルド・素材軽減・随時補充＋卸55%', () => {
  const state = createDefaultState();
  const item = getItem('food_r2_base')!;
  state.cr = 100000;

  // 初期（0個）
  assert.equal(isMorningAutoUnlocked(state, item.id), false);
  assert.equal(isRebuildUnlocked(state, item.id), false);
  assert.equal(isRebuildEfficient(state, item.id), false);
  assert.equal(isRealtimeAutoUnlocked(state, item.id), false);
  assert.equal(isWholesaleUnlocked(state, item.id), false);
  assert.equal(getRebuildCost(state, item.id), 3);

  // 25個で朝自動仕入れ解禁（設備不要）
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.autoMorningUnlockSold - 1;
  const notices30: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices30.push(n)), true);
  assert.equal(state.sold[item.id], SUPPLY_CONFIG.autoMorningUnlockSold);
  assert.equal(isMorningAutoUnlocked(state, item.id), true);
  assert.equal(notices30.length, 1);
  assert.equal(toggleMorningAuto(state, item.id).ok, true);
  assert.equal(setMorningAutoTargetQty(state, item.id, 15).ok, true);
  state.shelf[0].q = 5;
  const crBeforeMorning = state.cr;
  const morningOrder = tryMorningAutoOrderSlot(state, state.shelf[0]);
  assert.deepEqual(morningOrder, {
    itemName: item.name,
    qty: 10,
    cost: 10 * item.buyPrice,
  });
  assert.equal(state.shelf[0].q, 15);
  assert.equal(state.cr, crBeforeMorning - 10 * item.buyPrice);

  // 50個でリビルド解禁（素材3個）
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.rebuildUnlockSold - 1;
  const notices60: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices60.push(n)), true);
  assert.equal(isRebuildUnlocked(state, item.id), true);
  assert.equal(getRebuildCost(state, item.id), 3);
  assert.ok(notices60[0]?.lines.some((l) => l.includes('リビルドが解放')));

  // 100個でリビルド素材3→2個
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 1;
  const notices150: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices150.push(n)), true);
  assert.equal(isRebuildEfficient(state, item.id), true);
  assert.equal(getRebuildCost(state, item.id), 2);
  assert.ok(notices150[0]?.lines.some((l) => l.includes('3個 → 2個')));

  // 300個で随時自動仕入れ＋卸割引（売値の55%）
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - 1;
  const notices300: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices300.push(n)), true);
  assert.equal(isRealtimeAutoUnlocked(state, item.id), true);
  assert.equal(isWholesaleUnlocked(state, item.id), true);
  assert.equal(getRebuildCost(state, item.id), 1);
  assert.equal(notices300[0]?.isMastered, true);
  assert.equal(item.wholesalePrice, Math.round(item.sellPrice * 0.55));
  assert.equal(getEffectiveBuyPrice(state, item.id), item.wholesalePrice);
  assert.equal(getCurrentBuyPrice(state, item.id), item.wholesalePrice);
  assert.equal(getEffectiveAutoBuyPrice(state, item.id), item.wholesalePrice);

  assert.equal(toggleRealtimeAuto(state, item.id).ok, true);
  assert.equal(setRealtimeAutoTargetQty(state, item.id, 20).ok, true);
  state.shelf[0] = { id: item.id, q: 9 }; // trigger = 10 未満
  const crBeforeRt = state.cr;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].q, 20);
  assert.equal(state.cr, crBeforeRt - 11 * item.wholesalePrice);

  // 卸発注
  const crBeforeWh = state.cr;
  assert.equal(buyWholesaleItem(state, item.id, 5).ok, true);
  assert.equal(state.cr, crBeforeWh - 5 * item.wholesalePrice);

  // 倉庫からの朝自動発注も動作すること
  const medItem = getItem('med_r1_base')!;
  state.sold[medItem.id] = 30;
  state.inv[medItem.id] = 2;
  assert.equal(toggleMorningAuto(state, medItem.id).ok, true);
  assert.equal(setMorningAutoTargetQty(state, medItem.id, 10).ok, true);
  const storageOrder = tryMorningAutoOrderStorageItem(state, medItem.id);
  assert.deepEqual(storageOrder, {
    itemName: medItem.name,
    qty: 8,
    cost: 8 * medItem.buyPrice,
  });
  assert.equal(state.inv[medItem.id], 10);

  // 解析進捗セレクタ
  assert.equal(getItemAnalysisProgress(state, item.id).completed, true);
});

// ===========================================================================
// 6. リビルド成功率＆失敗副産物＆変異
// ===========================================================================
test('リビルド成功率の境界テスト（clamp 20..100）', () => {
  const state = createDefaultState();

  // 難度1: food_g_base -> 95%
  assert.equal(getRebuildSuccessRate(state, 'food_g_base'), 95);
  // 難度2: food_r1_base -> 85%
  assert.equal(getRebuildSuccessRate(state, 'food_r1_base'), 85);
  // 難度3: food_r1_mid -> 75%
  assert.equal(getRebuildSuccessRate(state, 'food_r1_mid'), 75);
  // 難度4: food_r2_base -> 65%
  assert.equal(getRebuildSuccessRate(state, 'food_r2_base'), 65);
  // 難度5: food_r2_mid -> 55%
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 55);

  // 下限クランプ 20%: 難度5は35%なので基礎値で35%、さらにtechCraft=10では55%、
  // medBuff(+20)を加えて75%
  state.tpLv.techCraft = 10;
  state.dayMedBuff = {
    itemId: 'med_r1_mid',
    itemName: 'test',
    successBonus: 20,
    enCostMultiplier: 1,
    guaranteeSuccess: false,
  };
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 95);

  // 上限クランプ 100%: techCraft=50 (+100)
  state.tpLv.techCraft = 50;
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 100);
  assert.equal(REBUILD_CONFIG.minSuccessRate, 20);
  assert.equal(REBUILD_CONFIG.maxSuccessRate, 100);
});

test('リビルド失敗副産物・まとめリビルド独立抽選・変異なし/単一変異/2種変異', () => {
  const state = createDefaultState();
  state.en = 500;

  // 1) 失敗副産物: 難度1..3 -> `${genre}_g_base`, 難度4..5 -> `${genre}_g_mid`
  // food_r1_mid (難度3, 成功率65%) で失敗ロール (0.9)
  state.sold.food_r1_mid = 60;
  state.inv.food_r1_mid = 3;
  const failLow = rebuildItem(state, 'food_r1_mid', 1, false, createSequenceRng([0.9]));
  assert.equal(failLow.ok, true);
  assert.equal(failLow.failCount, 1);
  assert.equal(failLow.byproductCount, 1);
  assert.equal(state.inv.food_g_base, 1);

  // med_r2_mid (難度5, 成功率35%) で失敗ロール (0.9) -> med_g_mid
  state.sold.med_r2_mid = 60;
  state.inv.med_r2_mid = 5;
  const failHigh = rebuildItem(state, 'med_r2_mid', 1, false, createSequenceRng([0.9]));
  assert.equal(failHigh.ok, true);
  assert.equal(failHigh.failCount, 1);
  assert.equal(state.inv.med_g_mid, 1);

  // 2) まとめリビルドで1回ごとに独立抽選される（1回目失敗, 2回目通常成功, 3回目変異成功）
  // food_r1_mid: 成功率65%, 変異率5%
  // iter1: successRoll=0.9 (fail)
  // iter2: successRoll=0.1 (success), mutRoll=0.5 (normal)
  // iter3: successRoll=0.1 (success), mutRoll=0.01 (mut), mutPick=0.0
  state.inv = { food_r1_mid: 9 };
  const batchRes = rebuildItem(
    state,
    'food_r1_mid',
    3,
    false,
    createSequenceRng([0.9, 0.1, 0.5, 0.1, 0.01, 0.0])
  );
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.failCount, 1);
  assert.equal(batchRes.normalCount, 1);
  assert.equal(batchRes.mutationCount, 1);
  assert.equal(state.inv.food_g_base, 1);
  assert.equal(state.inv.food_r1_final, 1);
  assert.equal(state.inv.food_r1_mut, 1);

  // 3) 変異なし（food_g_mid 等）: mutRoll が 0.0 でも通常成果物になる
  state.sold.food_g_mid = 60;
  state.inv = { food_g_mid: 3 };
  const noMutRes = rebuildItem(state, 'food_g_mid', 1, false, createSequenceRng([0.0, 0.0]));
  assert.equal(noMutRes.ok, true);
  assert.equal(noMutRes.normalCount, 1);
  assert.equal(noMutRes.mutationCount, 0);
  assert.equal(state.inv.food_g_final, 1);

  // 4) 単一変異（food_r1_mid 等）
  assert.deepEqual(getItem('food_r1_mid')?.rebuild?.mutationIds, ['food_r1_mut']);

  // 5) 2種ランダム変異（med_d1_mid 等で mut_a / mut_b 両方出る）
  assert.deepEqual(getItem('med_d1_mid')?.rebuild?.mutationIds, ['med_d1_mut_a', 'med_d1_mut_b']);
  state.sold.med_d1_mid = 60;
  state.inv = { med_d1_mid: 6 };
  // iter1: success=0.0, mut=0.0, pick=0.1 -> mut_a
  // iter2: success=0.0, mut=0.0, pick=0.8 -> mut_b
  const dualMutRes = rebuildItem(
    state,
    'med_d1_mid',
    2,
    false,
    createSequenceRng([0.0, 0.0, 0.1, 0.0, 0.0, 0.8])
  );
  assert.equal(dualMutRes.ok, true);
  assert.equal(dualMutRes.mutationCount, 2);
  assert.equal(state.inv.med_d1_mut_a, 1);
  assert.equal(state.inv.med_d1_mut_b, 1);

  // 6) スキャナON/OFFによる変異率切り替え
  state.lv.scan = 3; // +15%
  state.tpLv.techMutation = 2; // +2%
  assert.ok(Math.abs(getMutationProbability(state, 'med_d1_mid') - 0.22) < 1e-9);
  assert.equal(toggleFacilitySwitch(state, 'scan').ok, true);
  assert.equal(state.mutOff, true);
  assert.ok(Math.abs(getMutationProbability(state, 'med_d1_mid') - 0.05) < 1e-9);
});

// ===========================================================================
// 7. 「使う」4アクション＆TP恒久強化
// ===========================================================================
test('「使う」4アクション＆TP恒久強化: 無制限使用・翌日上限+50・上書き・解析TP・コスト計算', () => {
  const state = createDefaultState();

  // 1) charge_en: 最大EN頭打ち・1日の使用回数制限なし（final・特例5種・[使]変異のみ）
  state.en = 90;
  state.inv.gad_r1_base = 2;
  state.inv.gad_p1_base = 5; // 特例おすすめ: +25 EN -> 100 で頭打ち
  assert.equal(useItem(state, 'gad_r1_base', 'charge_en').ok, false);
  assert.equal(useItem(state, 'gad_p1_base', 'charge_en').ok, true);
  assert.equal(state.en, 100);

  // 機器(gad) final帯別・特例おすすめ5種・[使]変異品
  const expectedGadEn: ReadonlyArray<readonly [string, number]> = [
    ['gad_p1_base', 25],
    ['gad_g_mid', 50],
    ['gad_d2_base', 35],
    ['gad_d2_mid', 90],
    ['gad_f3_mid', 120],
    ['gad_g_final', 90],
    ['gad_r1_final', 90],
    ['gad_f1_final', 90],
    ['gad_p1_final', 75],
    ['gad_d1_final', 150],
    ['gad_e1_final', 150],
    ['gad_d2_final', 150],
    ['gad_f2_final', 150],
    ['gad_r2_final', 200],
    ['gad_e2_final', 200],
    ['gad_f3_final', 200],
  ];
  for (const [id, enAmount] of expectedGadEn) {
    assert.deepEqual(getItem(id)?.useEffect, { kind: 'charge_en', enAmount });
  }
  for (const excludedId of ['gad_g_base', 'gad_r1_base', 'gad_r1_mid', 'gad_d1_base', 'gad_r2_base']) {
    assert.equal(getItem(excludedId)?.useEffect, null, `${excludedId} should not have useEffect`);
  }
  assert.deepEqual(getItem('gad_g_mut')?.useEffect, { kind: 'charge_en', enAmount: 100 });
  assert.deepEqual(getItem('gad_r1_mut')?.useEffect, { kind: 'charge_en', enAmount: 120 });
  assert.deepEqual(getItem('gad_d2_mut_b')?.useEffect, { kind: 'charge_en', enAmount: 250 });
  assert.deepEqual(getItem('gad_f2_mut_b')?.useEffect, { kind: 'charge_en', fullEn: true });
  assert.deepEqual(getItem('gad_r2_mut_b')?.useEffect, {
    kind: 'charge_en',
    fullEn: true,
    nextDayMaxEnBonus: 50,
  });
  // 同一日内に4回目以降も問題なく給電できること
  state.en = 0;
  assert.equal(useItem(state, 'gad_p1_base', 'charge_en').ok, true);
  assert.equal(useItem(state, 'gad_p1_base', 'charge_en').ok, true);
  assert.equal(useItem(state, 'gad_p1_base', 'charge_en').ok, true);
  assert.equal(useItem(state, 'gad_p1_base', 'charge_en').ok, true);
  assert.equal(state.en, 100);

  // ENがMAXのときは給電できず在庫も減らないこと
  state.inv.gad_p1_base = 2;
  const fullEnRes = useItem(state, 'gad_p1_base', 'charge_en');
  assert.equal(fullEnRes.ok, false);
  assert.equal(fullEnRes.toast, 'すでにエネルギーがMAXです');
  assert.equal(state.inv.gad_p1_base, 2);
  assert.equal(state.en, 100);

  // gad_r2_mut_b の翌日最大EN+50効果
  state.en = 10;
  state.inv.gad_r2_mut_b = 1;
  assert.equal(useItem(state, 'gad_r2_mut_b', 'charge_en').ok, true);
  assert.equal(state.en, 100);
  assert.equal(state.nextDayMaxEnBonus, 50);
  assert.equal(getDailyEnergyMax(state), 150);
  const runtime = createRuntimeState();
  finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(state.en, 150); // 翌日に150回復
  assert.equal(state.nextDayMaxEnBonus, 0); // 翌々日分はリセット
  assert.equal(getDailyEnergyMax(state), 100);

  // 2) boost_buzz: 料理（final と [使]変異のみ対象、ブーム中以外は1日何回でも使用可、food_e2_mut は 100 MAX）
  const foodItems = ITEMS.filter((item) => item.genre === 'food');
  for (const item of foodItems) {
    if (item.tier === 'base' || item.tier === 'mid') {
      assert.equal(item.useEffect, null, `${item.id} should not have useEffect`);
    } else if (item.tier === 'final') {
      if (item.id === 'food_f2_vintage_final') {
        assert.equal(item.useEffect, null, 'food_f2_vintage_final should have null useEffect');
      } else {
        const expectedBuzz = item.id === 'food_p1_final' ? 40 : 50;
        assert.deepEqual(
          item.useEffect,
          { kind: 'boost_buzz', buzzAmount: expectedBuzz },
          `${item.id} should boost ${expectedBuzz}`
        );
      }
    }
  }
  assert.deepEqual(getItem('food_e1_mut')?.useEffect, { kind: 'boost_buzz', buzzAmount: 70 });
  assert.deepEqual(getItem('food_e2_mut')?.useEffect, { kind: 'boost_buzz', maxBuzz: true });
  assert.equal(getItem('food_f3_mut')?.useEffect, null);
  assert.equal(getItemUseActions(state, 'food_f3_mut').includes('boost_buzz'), false);

  state.inv.food_r1_base = 2;
  state.inv.food_r1_mid = 2;
  state.inv.food_r1_final = 3;
  state.bustle = 20;
  assert.equal(useItem(state, 'food_r1_base', 'boost_buzz').ok, false);
  assert.equal(useItem(state, 'food_r1_mid', 'boost_buzz').ok, false);
  assert.equal(useItem(state, 'food_r1_final', 'boost_buzz').ok, true);
  assert.equal(state.bustle, 70);
  assert.equal(useItem(state, 'food_r1_final', 'boost_buzz').ok, true);
  assert.equal(state.bustle, 100);

  state.bustle = 0;
  state.boomDaysLeft = 0;
  state.inv.food_e2_mut = 1;
  assert.equal(useItem(state, 'food_e2_mut', 'boost_buzz').ok, true);
  assert.equal(state.bustle, 100);
  assert.equal(BUSTLE_CONFIG.bustleMax, 100);

  // 3) tune_success: final と [使]変異のみ対象、上書き可、med_e1_mut_b (消費EN半減)、med_e2_mut_b (当日成功率100%)
  state.inv.med_r1_base = 1;
  state.inv.med_r1_mid = 1;
  state.inv.med_r1_final = 1;
  state.inv.med_e1_mut_b = 1;
  state.inv.med_e2_mut_b = 1;
  assert.equal(useItem(state, 'med_r1_base', 'tune_success').ok, false);
  assert.equal(useItem(state, 'med_r1_mid', 'tune_success').ok, false);
  assert.equal(useItem(state, 'med_r1_final', 'tune_success').ok, true);
  assert.equal(state.dayMedBuff?.successBonus, 30);

  assert.equal(useItem(state, 'med_e1_mut_b', 'tune_success').ok, true);
  assert.equal(state.dayMedBuff?.enCostMultiplier, 0.5);
  // med_r2_mid difficulty=5 -> base 30 EN -> ceil(30 * 0.5) = 15 EN
  assert.equal(getRebuildEnergyCost(state, 'med_r2_mid'), 15);

  assert.equal(useItem(state, 'med_e2_mut_b', 'tune_success').ok, true);
  assert.equal(state.dayMedBuff?.guaranteeSuccess, true);
  assert.equal(getRebuildSuccessRate(state, 'med_r2_mid'), 100);

  // 4) analyze_tp: arm final と 解析系[使]変異のみ対象、無制限・sellPrice/40（特化倍率）
  const armFinal = getItem('arm_r1_final')!;
  const armP2Final = getItem('arm_p2_final')!; // tpMultiplier: 1.5
  const armF2Mut = getItem('arm_f2_mut')!; // analyzeTpMultiplier: 3.0
  assert.equal(
    getItemAnalyzeTp(armFinal.id),
    Math.max(1, Math.round(armFinal.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor))
  );
  assert.equal(
    getItemAnalyzeTp(armP2Final.id),
    Math.max(
      1,
      Math.round(
        Math.max(1, Math.round(armP2Final.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor)) * 1.5
      )
    )
  );
  assert.equal(
    getItemAnalyzeTp(armF2Mut.id),
    Math.max(
      1,
      Math.round(
        Math.max(1, Math.round(armF2Mut.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor)) * 3.0
      )
    )
  );
  assert.deepEqual(getItemUseActions(state, armFinal.id), ['analyze_tp']);
  assert.deepEqual(getItemUseActions(state, 'arm_r1_base'), []);
  assert.deepEqual(getItemUseActions(state, 'food_r1_mut'), []);

  state.inv[armFinal.id] = 3;
  state.tp = 0;
  for (let i = 0; i < 3; i += 1) {
    assert.equal(useItem(state, armFinal.id, 'analyze_tp').ok, true);
  }
  assert.equal(state.tp, getItemAnalyzeTp(armFinal.id) * 3);

  // 5) upgradeTpStat の4項目コスト計算と上限
  for (const def of TP_UPGRADES) {
    assert.equal(getTpUpgradeCost(def.id, 0), def.baseCost);
    assert.equal(getTpUpgradeCost(def.id, 3), def.baseCost + 3 * def.costStep);
  }

  state.tp = 100000;
  state.en = 50;
  assert.equal(upgradeTpStat(state, 'techEnergy').ok, true);
  assert.equal(state.tpLv.techEnergy, 1);
  assert.equal(getDailyEnergyMax(state), 110);
  assert.equal(state.en, 60);

  // maxLevel 到達で拒否
  const mutDef = getTpUpgrade('techMutation')!;
  state.tpLv.techMutation = mutDef.maxLevel;
  assert.equal(upgradeTpStat(state, 'techMutation').ok, false);
});

test('使えるアイテムの絞り込み: 全66種・1アイテム1役割・特例5種・除外対象を検証', () => {
  const state = createDefaultState();

  const usableItems = ITEMS.filter((item) => item.useEffect !== null);
  assert.equal(usableItems.length, 66, 'useEffect !== null なアイテムがちょうど66種であること');

  const finalCount = usableItems.filter((item) => item.tier === 'final').length;
  const useMutCount = usableItems.filter((item) => item.mutationKind === 'use').length;
  const specialIds = ['gad_p1_base', 'gad_g_mid', 'gad_d2_base', 'gad_d2_mid', 'gad_f3_mid'] as const;
  const specialCount = usableItems.filter((item) =>
    (specialIds as readonly string[]).includes(item.id)
  ).length;
  assert.equal(finalCount, 45);
  assert.equal(useMutCount, 16);
  assert.equal(specialCount, 5);

  // 全174種について、1アイテム最大1役割かつ useEffect と完全一致すること
  for (const item of ITEMS) {
    const actions = getItemUseActions(state, item.id);
    assert.ok(actions.length <= 1, `${item.id} must have at most 1 use action`);
    assert.deepEqual(actions, item.useEffect ? [item.useEffect.kind] : []);
  }

  // 特例おすすめ5種が charge_en を持つこと
  const expectedSpecialEn: Readonly<Record<(typeof specialIds)[number], number>> = {
    gad_p1_base: 25,
    gad_g_mid: 50,
    gad_d2_base: 35,
    gad_d2_mid: 90,
    gad_f3_mid: 120,
  };
  for (const id of specialIds) {
    assert.deepEqual(getItem(id)?.useEffect, {
      kind: 'charge_en',
      enAmount: expectedSpecialEn[id],
    });
    assert.deepEqual(getItemUseActions(state, id), ['charge_en']);
  }

  // 除外対象は useEffect === null かつ getItemUseActions が空配列であること
  const excludedIds = [
    'gad_r1_base',
    'gad_g_base',
    'arm_r1_base',
    'arm_p2_base',
    'arm_p2_mid',
    'med_r1_base',
    'med_r1_mid',
    'med_r1_fast_final',
    'food_r1_base',
    'food_r1_mid',
    'food_r1_mut',
    'food_p1_mid',
    'med_p1_sp_mut',
    'gad_f1_mut',
    'food_d1_mut',
    'gad_e1_mut',
    'food_f2_mut',
    'food_f2_vintage_final',
    'med_d1_mut_a',
    'food_f3_mut',
    'arm_f3_mut',
  ] as const;
  for (const id of excludedIds) {
    assert.equal(getItem(id)?.useEffect, null, `${id} should have null useEffect`);
    assert.deepEqual(getItemUseActions(state, id), [], `${id} should have empty use actions`);
  }
});

// ===========================================================================
// 8. 店舗契約・定期行商
// ===========================================================================
test('店舗契約・定期行商: 常設店舗契約と日次在庫入荷・ビーコン周期短縮・e2/両便解放', () => {
  const state = createDefaultState();
  state.cr = 1000000;

  // 初期は junk のみ解放
  assert.equal(isShopUnlocked(state, 'junk'), true);
  assert.equal(isShopUnlocked(state, 'bio'), false);
  assert.equal(canBuyFromMarket(state, 'food_d1_base'), false);
  assert.equal(getMarketStock(state, 'food_d1_base'), 0);

  // 契約金で常設店舗解放し、当日の日次在庫数（借金返済中は15）が即時入荷する
  const bioCost = SHOP_CONFIG.find((s) => s.id === 'bio')!.unlockCost;
  assert.equal(bioCost, 10000);
  const crBeforeBio = state.cr;
  assert.equal(unlockShop(state, 'bio').ok, true);
  assert.equal(state.cr, crBeforeBio - bioCost);
  assert.equal(isShopUnlocked(state, 'bio'), true);
  assert.equal(canBuyFromMarket(state, 'food_d1_base'), true);
  assert.ok(getShopItems(state, 'bio').length > 0);
  assert.equal(getMarketStock(state, 'food_d1_base'), 15);

  // 在庫上限を超える購入は拒否され、上限以内なら購入して在庫が減る
  const overRes = buyItem(state, 'food_d1_base', 100);
  assert.equal(overRes.ok, false);
  assert.match(overRes.toast ?? '', /残り 15個/);
  assert.equal(buyItem(state, 'food_d1_base', 15).ok, true);
  assert.equal(state.inv.food_d1_base, 15);
  assert.equal(getMarketStock(state, 'food_d1_base'), 0);

  // ビーコン設置 (2,000 CR)
  const crBeforeBeacon = state.cr;
  assert.equal(installTraderBeacon(state).ok, true);
  assert.equal(state.cr, crBeforeBeacon - TRADER_CONFIG.beaconCost);
  assert.equal(state.traderBeacon, true);
  assert.equal(state.trader.nextArrivalDay, 2);

  // gateStage ごとの周期: 0->10, 1->8, 2->6, 4->5
  assert.equal(getTraderCycleDays(state), TRADER_CONFIG.cycleDaysByGateStage[0]);
  state.gateStage = 1;
  assert.equal(getTraderCycleDays(state), TRADER_CONFIG.cycleDaysByGateStage[1]);
  state.gateStage = 2;
  assert.equal(getTraderCycleDays(state), TRADER_CONFIG.cycleDaysByGateStage[2]);
  state.gateStage = 4;
  assert.equal(getTraderCycleDays(state), TRADER_CONFIG.cycleDaysByGateStage[4]);

  // 入港処理の検証
  state.gateStage = 0;
  state.day = 2;
  refreshTraderForDay(state, () => 0.1);
  assert.deepEqual(state.trader.activeRoutes, ['e1']);
  assert.equal(state.trader.nextArrivalDay, 12); // +10日
  const stockedId = Object.keys(state.trader.stock)[0];
  assert.ok(stockedId);
  assert.equal(canBuyFromTrader(state, stockedId), true);
  assert.ok(getCurrentTraderPrice(state, stockedId) > 0);

  // gateStage >= 2 で e2 解禁（交互来航）
  state.gateStage = 2;
  state.day = 12;
  refreshTraderForDay(state, () => 0.1); // arrivalCount=2 -> e2
  assert.deepEqual(state.trader.activeRoutes, ['e2']);
  assert.equal(state.trader.nextArrivalDay, 18); // +6日

  // gateStage >= 4 で e1 + e2 同時陳列
  state.gateStage = 4;
  state.day = 18;
  refreshTraderForDay(state, () => 0.1);
  assert.deepEqual(state.trader.activeRoutes, ['e1', 'e2']);
  assert.equal(state.trader.nextArrivalDay, 23); // +5日
});

test('常設市場の日次在庫: 進行別上限・消費と売り切れ・翌朝補充・完済/修復即時加算・自動/卸別枠・正規化0保持', () => {
  // 1) 進行別テーブル（15 -> 18 -> 24 -> 46 -> 58 -> 56 -> 75）
  const progState = createDefaultState();
  assert.equal(MARKET_STOCK_CONFIG.debtRepayingDailyStock, 15);
  assert.equal(getMarketDailyStock(progState), 15);
  progState.debtCleared = true;
  const expectedByStage: ReadonlyArray<readonly [0 | 1 | 2 | 3 | 4 | 5, number]> = [
    [0, 18],
    [1, 24],
    [2, 48],
    [3, 60],
    [4, 56],
    [5, 75],
  ];
  for (const [stage, expected] of expectedByStage) {
    progState.gateStage = stage;
    assert.equal(getMarketDailyStock(progState), expected);
  }

  // 2) 手動購入による消費・不足エラー・売り切れエラー・0保持・翌朝補充
  const state = createDefaultState();
  state.cr = 10000000;
  assert.equal(buyItem(state, 'food_r1_base', 10).ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), 5);

  const shortRes = buyItem(state, 'food_r1_base', 6);
  assert.equal(shortRes.ok, false);
  assert.match(shortRes.toast ?? '', /市場在庫が不足しています（残り 5個）/);

  assert.equal(buyItem(state, 'food_r1_base', 5).ok, true);
  assert.equal(state.marketStock.food_r1_base, 0);
  assert.equal(Object.prototype.hasOwnProperty.call(state.marketStock, 'food_r1_base'), true);
  assert.equal(getMarketStock(state, 'food_r1_base'), 0);

  const soldOutRes = buyItem(state, 'food_r1_base', 1);
  assert.equal(soldOutRes.ok, false);
  assert.match(soldOutRes.toast ?? '', /本日の市場在庫は売り切れです/);

  // 翌朝処理で満タン補充され、未解放店舗のキーは増えない
  const runtime = createRuntimeState();
  finishBusinessDay(state, runtime, () => 0.5);
  assert.equal(getMarketStock(state, 'food_r1_base'), 15);
  assert.equal('food_d1_base' in state.marketStock, false);

  // 3) 借金完済とゲート修復で差分が即時加算される
  assert.equal(buyItem(state, 'food_r1_base', 15).ok, true); // 売り切れ (0)
  assert.equal(buyItem(state, 'med_r1_base', 5).ok, true); // 残り 10
  const clearRes = repayDebt(state, true);
  assert.equal(clearRes.ok, true);
  assert.ok(clearRes.modal?.lines?.includes('市場の仕入れ枠が拡大しました。'));
  assert.equal(getMarketStock(state, 'food_r1_base'), 3); // 0 + (18 - 15)
  assert.equal(getMarketStock(state, 'med_r1_base'), 13); // 10 + (18 - 15)
  assert.equal(getMarketStock(state, 'arm_r1_base'), 18); // 15 + (18 - 15)

  // Stage 1 (18 -> 24, delta +6)
  for (const id of ['food_r1_mid', 'gad_r1_mid']) {
    state.inv[id] = 5;
  }
  const stage1Res = repairGateStage(state);
  assert.equal(stage1Res.ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), 9); // 3 + 6
  assert.equal(getMarketStock(state, 'med_r1_base'), 19); // 13 + 6
  assert.equal(getMarketStock(state, 'arm_r1_base'), 24); // 18 + 6
  for (const stageDef of GATE_STAGES) {
    assert.match(stageDef.rewardSummary, /市場の仕入れ枠拡大/);
  }

  // 4) 朝イチ自動仕入れ・随時自動仕入れ・卸発注は市場在庫を消費せず制限も受けない
  refreshMarketStockForDay(state);
  state.marketStock.food_r1_base = 0; // 市場は売り切れ状態
  state.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(buyWholesaleItem(state, 'food_r1_base', 10).ok, true);
  assert.equal(state.marketStock.food_r1_base, 0);

  state.shelf[0] = { id: 'food_r1_base', q: 2 };
  state.autoMorning.food_r1_base = true;
  state.autoMorningQty.food_r1_base = 30;
  const morningOrder = tryMorningAutoOrderSlot(state, state.shelf[0]);
  assert.ok(morningOrder);
  assert.equal(morningOrder.qty, 28);
  assert.equal(state.shelf[0].q, 30);
  assert.equal(state.marketStock.food_r1_base, 0);

  state.shelf[0].q = 5;
  state.autoRealtime.food_r1_base = true;
  state.autoRealtimeQty.food_r1_base = 30;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].q, 30);
  assert.equal(state.marketStock.food_r1_base, 0);

  // 5) normalizeState: 0を保持し、不正キー除外・欠落キー補完を行う
  const normalized = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 2, // dailyStock = 48
    unlockedShops: { junk: true, bio: true, defense: false, deepSpace: false },
    marketStock: {
      food_r1_base: 0,
      med_r1_base: 12.9,
      arm_r1_base: -5,
      gad_r1_base: 1234567,
      food_d1_base: 7,
      food_d2_base: 10, // 未解放店舗 -> 除外
      food_f1_base: 5, // 非shop商品 -> 除外
    },
  });
  assert.equal(normalized.marketStock.food_r1_base, 0);
  assert.equal(normalized.marketStock.med_r1_base, 12);
  assert.equal(normalized.marketStock.arm_r1_base, 48); // 負数は無効扱いで補完
  assert.equal(normalized.marketStock.gad_r1_base, 999999);
  assert.equal(normalized.marketStock.food_d1_base, 7);
  assert.equal(normalized.marketStock.med_d1_base, 48); // 欠落キー補完
  assert.equal('food_d2_base' in normalized.marketStock, false);
  assert.equal('food_f1_base' in normalized.marketStock, false);
});

// ===========================================================================
// 9. サルベージ
// ===========================================================================
test('サルベージ: 探索Lv(Lv1→2=5EXP/Lv3でf2・Lv6でf3解放/Lv20＆距離別持ち帰り個数)・ドローン増設(1→2→3枠)・狙い撃ち探索', () => {
  const state = createDefaultState();
  state.cr = 500000;

  // 初期状態: Lv1, 枠1, f1のみ解放
  assert.equal(SALVAGE_CONFIG.maxLevel, 20);
  assert.equal(SALVAGE_CONFIG.levelThresholds.length, 20);
  assert.equal(SALVAGE_CONFIG.levelThresholds[1], 5);
  assert.equal(getSalvageBaseItemCount('f1'), 4);
  assert.equal(getSalvageBaseItemCount('f2'), 4);
  assert.equal(getSalvageBaseItemCount('f3'), 4);
  assert.equal(getSalvageLevel(state), 1);
  assert.equal(getSalvageMaxSlots(state), 1);
  assert.equal(getSalvageQtyMultiplier(state), 1);
  assert.equal(isSalvageZoneUnlocked(state, 'f1'), true);
  assert.equal(isSalvageZoneUnlocked(state, 'f2'), false);
  assert.equal(isSalvageZoneUnlocked(state, 'f3'), false);

  // EXP=4 では Lv1、EXP=5 で Lv2
  state.salvageExp = 4;
  assert.equal(getSalvageLevel(state), 1);
  state.salvageExp = 5;
  assert.equal(getSalvageLevel(state), 2);

  // 1) 探査ドローン増設 Lv0->1->2 で枠が 1->2->3 に拡張（最大2段階）
  assert.deepEqual(FACILITY_COSTS.probe, [8000, 60000]);
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, false);

  // EXP加算: 帰還時に f1(+1) で EXP=12 (Lv3) になり f2 解禁、ログ通知が出る
  state.salvageMissions = [];
  state.salvageExp = 11; // Lv2 (次Lv3まであと1)
  state.salvageMissions.push({
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    launchedDay: state.day,
    arrivalDay: state.day + 1,
    rewardResolved: false,
    rewardItemId: null,
  });
  state.day += 1;
  const arrivedForLv3 = resolveArrivingSalvage(state, createSequenceRng([0.0, 0.0]));
  assert.equal(arrivedForLv3, 1);
  assert.equal(state.salvageExp, 12);
  assert.equal(getSalvageLevel(state), 3);
  assert.equal(isSalvageZoneUnlocked(state, 'f2'), true);
  assert.equal(state.salvageDiscovered.food_f1_base, 1);
  assert.ok(
    state.log.some((entry) => entry.t.includes('探索Lvアップ') && entry.t.includes('中宙域が解放されました'))
  );

  // 枠上限1の状態で f1 派遣中なら f2 同時派遣は枠満杯で拒否
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(dispatchSalvage(state, 'f2', 'deep').ok, false);

  // probe Lv1 で枠2になり f2 同時派遣可能
  assert.equal(upgradeFacility(state, 'probe').ok, true);
  assert.equal(getSalvageMaxSlots(state), 2);
  assert.equal(changeSalvagePolicy(state, 'f2', 'deep').ok, true);
  assert.equal(dispatchSalvage(state, 'f2').ok, true);
  assert.equal(state.salvageMissions.length, 2);

  // Lv6 (EXP=42) で f3 解禁、probe Lv2 で枠3になり3宙域同時派遣可能
  state.salvageExp = 41;
  state.salvageMissions = state.salvageMissions.filter((m) => m.zoneId !== 'f1');
  state.salvageMissions.push({
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    launchedDay: state.day - 1,
    arrivalDay: state.day,
    rewardResolved: false,
    rewardItemId: null,
  });
  resolveArrivingSalvage(state, createSequenceRng([0.0, 0.0]));
  assert.equal(getSalvageLevel(state), 6);
  assert.equal(isSalvageZoneUnlocked(state, 'f3'), true);

  assert.equal(upgradeFacility(state, 'probe').ok, true);
  assert.equal(getSalvageMaxSlots(state), 3);
  assert.equal(upgradeFacility(state, 'probe').ok, false); // Lv2が最大

  // 2) 距離別の持ち帰り個数成長と上限Lv（f1=Lv10, f2=Lv15, f3=Lv20）
  // Lv3（f2解放直後）: f2は基礎 [3,5] / [2,3] から開始、f1は成長済み
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[2]; // Lv3
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'normal'), [3, 5]);
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'deep'), [2, 3]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [4, 7]);

  // Lv6（f3解放直後）: f3は基礎 [5,8] / [3,5] から開始
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[5]; // Lv6
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [5, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [3, 5]);

  // Lv10 (EXP=110): f1が上限 [8,12] / [5,8] 到達
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[9];
  assert.equal(getSalvageLevel(state), 10);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'deep'), [5, 8]);
  const lv10NormalMin = rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.0]));
  const lv10NormalMax = rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.99]));
  const lv10DeepMin = rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.0]));
  const lv10DeepMax = rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.99]));
  assert.equal(lv10NormalMin?.qty, 8);
  assert.equal(lv10NormalMax?.qty, 12);
  assert.equal(lv10DeepMin?.qty, 5);
  assert.equal(lv10DeepMax?.qty, 8);

  // Lv15 (EXP=240): f1・f2は上限 [8,12] / [5,8] 到達、f3は成長途中
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[14];
  assert.equal(getSalvageLevel(state), 15);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'deep'), [5, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [7, 11]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [4, 7]);

  // Lv20 (EXP=420): 全宙域上限到達、f3はgateStage>=4で通常回収+4
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[19];
  assert.equal(getSalvageLevel(state), 20);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [5, 8]);
  state.gateStage = 4;
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [12, 16]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [5, 8]);
  state.gateStage = 0;

  // 3) normal と deep の抽選動作 + 狙い撃ち探索
  state.salvageExp = 0; // Lv1 に戻して基本抽選検証
  state.gateStage = 1;
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [6, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'deep'), [2, 3]);
  state.gateStage = 0;
  const normalRoll = rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.0]));
  assert.equal(normalRoll?.itemId, 'food_f1_base');
  assert.equal(normalRoll?.qty, SALVAGE_CONFIG.zones.f1.normalQtyRange[0]);

  const deepMid = rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.1, 0.0]));
  assert.equal(deepMid?.itemId, 'food_f1_mid');

  const deepUpperF1 = rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.27, 0.0]));
  assert.equal(deepUpperF1?.itemId, 'food_f2_base');

  const deepUpperF3 = rollSalvageRewardWithQty(state, 'f3', 'deep', createSequenceRng([0.0, 0.27, 0.0]));
  assert.equal(deepUpperF3?.itemId, 'food_f3_final');

  const deepBase = rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.0]));
  assert.equal(deepBase?.itemId, 'food_f1_base');

  // 狙い撃ち探索: 未発見アイテムは指定不可、発見済み base 品は指定可能で通常回収100%確定、深層はランダム
  const targetState = createDefaultState();
  targetState.cr = 50000;
  assert.equal(changeSalvageTarget(targetState, 'f1', 'med_f1_base').ok, false);
  assert.equal(changeSalvageTarget(targetState, 'f1', 'food_f1_mid').ok, false);

  targetState.salvageDiscovered.med_f1_base = 1;
  assert.equal(changeSalvageTarget(targetState, 'f1', 'med_f1_base').ok, true);
  assert.equal(targetState.salvageTargets.f1, 'med_f1_base');

  // どの乱数でも通常回収は med_f1_base が確定
  for (const r of [0.0, 0.35, 0.75, 0.99]) {
    const targeted = rollSalvageRewardWithQty(
      targetState,
      'f1',
      'normal',
      createSequenceRng([r]),
      targetState.salvageTargets.f1
    );
    assert.equal(targeted?.itemId, 'med_f1_base');
  }
  // 深層スキャンは targetItemId が渡っても従来通りランダム抽選
  const deepIgnoringTarget = rollSalvageRewardWithQty(
    targetState,
    'f1',
    'deep',
    createSequenceRng([0.0, 0.5, 0.0]),
    'med_f1_base'
  );
  assert.equal(deepIgnoringTarget?.itemId, 'food_f1_base');

  // 派遣〜帰還まで狙い撃ちが機能すること
  assert.equal(dispatchSalvage(targetState, 'f1', 'normal').ok, true);
  assert.equal(targetState.salvageMissions[0].targetItemId, 'med_f1_base');
  targetState.day += 1;
  resolveArrivingSalvage(targetState, createSequenceRng([0.0, 0.0]));
  assert.ok((targetState.inv.med_f1_base || 0) >= 3);
  assert.equal(targetState.salvageExp, SALVAGE_CONFIG.zones.f1.expReward);
});

test('ゲート報酬: 来客+30%、f1/f3通常回収の段階ボーナスとf3所要日数', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  const baseCustomers = getBaseCustomerCount(state);
  state.gateStage = 1;
  assert.equal(getBaseCustomerCount(state), baseCustomers * 1.3);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [6, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'deep'), [2, 3]);

  state.gateStage = 3;
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [5, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [3, 5]);
  state.gateStage = 4;
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [9, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [3, 5]);

  const preGate4 = createDefaultState();
  preGate4.cr = 10000;
  preGate4.salvageExp = SALVAGE_CONFIG.levelThresholds[5];
  preGate4.gateStage = 3;
  preGate4.day = 10;
  assert.equal(dispatchSalvage(preGate4, 'f3', 'deep').ok, true);
  assert.equal(preGate4.salvageMissions[0].arrivalDay, 13);

  const gate4 = createDefaultState();
  gate4.cr = 10000;
  gate4.salvageExp = SALVAGE_CONFIG.levelThresholds[5];
  gate4.gateStage = 4;
  gate4.day = 10;
  assert.equal(dispatchSalvage(gate4, 'f3', 'normal').ok, true);
  assert.equal(gate4.salvageMissions[0].arrivalDay, 12);
});

test('サルベージ収支: Lv1・最低売値/個数で価格調整後の回収率を確認する', () => {
  const state = createDefaultState();
  assert.equal(getSalvageLevel(state), 1);

  for (const zoneId of ['f1', 'f2', 'f3'] as const) {
    const zone = SALVAGE_CONFIG.zones[zoneId];
    const baseItems = ITEMS.filter((item) => item.route === zoneId && item.tier === 'base');
    assert.ok(baseItems.length > 0);
    const minBaseSellPrice = Math.min(...baseItems.map((item) => item.sellPrice));

    // 通常回収: rng=[0.0, 0.0] で先頭ジャンル(food = 最低売値)かつ最低個数
    const normalMinRoll = rollSalvageRewardWithQty(state, zoneId, 'normal', createSequenceRng([0.0, 0.0]));
    assert.ok(normalMinRoll);
    assert.equal(normalMinRoll.qty, zone.normalQtyRange[0]);
    const normalItemPrice = getItem(normalMinRoll.itemId)!.sellPrice;
    assert.equal(normalItemPrice, minBaseSellPrice);
    const normalMinRecoveryRate = zoneId === 'f2' ? 0.8 : 1;
    assert.ok(
      normalItemPrice * normalMinRoll.qty >= zone.dispatchCost * normalMinRecoveryRate,
      `${zoneId} normal min value (${normalItemPrice * normalMinRoll.qty}) should recover at least ${normalMinRecoveryRate * 100}% of ${zone.dispatchCost}`
    );

    // 深層スキャン: rng=[0.0, 0.5, 0.0] で先頭ジャンル・同宙域base(最低売値)かつ最低個数
    const deepMinRoll = rollSalvageRewardWithQty(state, zoneId, 'deep', createSequenceRng([0.0, 0.5, 0.0]));
    assert.ok(deepMinRoll);
    assert.equal(deepMinRoll.qty, zone.deepQtyRange[0]);
    const deepItemPrice = getItem(deepMinRoll.itemId)!.sellPrice;
    assert.equal(deepItemPrice, minBaseSellPrice);
    const deepMinRecoveryRate = zoneId === 'f2' ? 0.5 : 0.6;
    assert.ok(
      deepItemPrice * deepMinRoll.qty >= zone.dispatchCost * deepMinRecoveryRate,
      `${zoneId} deep min value (${deepItemPrice * deepMinRoll.qty}) should recover at least ${deepMinRecoveryRate * 100}% of ${zone.dispatchCost}`
    );
  }
});

// ===========================================================================
// 10. 自動生産ユニット
// ===========================================================================
test('自動生産ユニット: 定額＆最大5台上限・個別抽選レンジ＆好調判定・ON/OFF・debrisのゲート60%解禁', () => {
  const state = createDefaultState();
  state.cr = 1000000;

  const hydro = getAutoProducer('hydroponic')!;
  assert.equal(hydro.maxCount, 5);
  assert.equal(hydro.baseCost, 1000);
  assert.deepEqual(hydro.outputQtyRange, [4, 6]);
  assert.equal(getAutoProducerPrice('hydroponic', 0), hydro.baseCost);
  assert.equal(getAutoProducerPrice('hydroponic', 1), hydro.baseCost);
  assert.equal(getAutoProducerPrice('hydroponic', 4), hydro.baseCost);

  const solar = getAutoProducer('solar')!;
  assert.equal(solar.baseCost, 2000);
  assert.deepEqual(solar.outputQtyRange, [3, 5]);

  const scrap = getAutoProducer('scrap')!;
  assert.equal(scrap.baseCost, 12000);
  assert.equal(scrap.maxCount, SCRAP_PRODUCER_MAX_COUNT);
  assert.equal(scrap.description.includes('最大2台'), true);
  assert.deepEqual(scrap.outputQtyRange, [3, 5]);

  // 借金返済中は hydroponic / solar が最大2台上限・3台目拒否
  assert.equal(getAutoProducerMaxCount(state, 'hydroponic'), AUTO_PRODUCER_DEBT_MAX_COUNT);
  assert.equal(getAutoProducerMaxCount(state, 'solar'), AUTO_PRODUCER_DEBT_MAX_COUNT);
  for (let i = 0; i < AUTO_PRODUCER_DEBT_MAX_COUNT; i += 1) {
    assert.equal(buyAutoProducer(state, 'hydroponic').ok, true);
    assert.equal(buyAutoProducer(state, 'solar').ok, true);
  }
  assert.equal(state.autoProducers.hydroponic, AUTO_PRODUCER_DEBT_MAX_COUNT);
  assert.deepEqual(buyAutoProducer(state, 'hydroponic'), {
    ok: false,
    toast: '借金返済中は最大2台までです（完済後に最大5台）',
  });
  assert.deepEqual(buyAutoProducer(state, 'solar'), {
    ok: false,
    toast: '借金返済中は最大2台までです（完済後に最大5台）',
  });

  // 借金完済後は最大5台まで解放・6台目拒否
  state.debt = 0;
  state.debtCleared = true;
  assert.equal(getAutoProducerMaxCount(state, 'hydroponic'), 5);
  assert.equal(getAutoProducerMaxCount(state, 'solar'), 5);
  for (let i = AUTO_PRODUCER_DEBT_MAX_COUNT; i < 5; i += 1) {
    assert.equal(buyAutoProducer(state, 'hydroponic').ok, true);
  }
  assert.equal(state.autoProducers.hydroponic, 5);
  assert.deepEqual(buyAutoProducer(state, 'hydroponic'), {
    ok: false,
    toast: '設置上限に達しています',
  });

  for (let i = 0; i < SCRAP_PRODUCER_MAX_COUNT; i += 1) {
    assert.equal(buyAutoProducer(state, 'scrap').ok, true);
  }
  assert.equal(state.autoProducers.scrap, SCRAP_PRODUCER_MAX_COUNT);
  assert.equal(buyAutoProducer(state, 'scrap').ok, false);

  // normalizeState の上限クランプ
  const clamped = normalizeState({ autoProducers: { hydroponic: 99, solar: -2, scrap: 99 } });
  assert.equal(clamped.autoProducers.hydroponic, 5);
  assert.equal(clamped.autoProducers.solar, 0);
  assert.equal(clamped.autoProducers.scrap, SCRAP_PRODUCER_MAX_COUNT);

  // debris（星間ダスト凝縮炉）は gateStage >= 3 (60%) で解禁
  assert.equal(isAutoProducerUnlocked(state, 'debris'), false);
  assert.equal(buyAutoProducer(state, 'debris').ok, false);
  state.gateStage = 3;
  assert.equal(isAutoProducerUnlocked(state, 'debris'), true);

  // 導入＆ON/OFF切替＆毎朝納品（個別抽選＆好調判定）
  const singleState = createDefaultState();
  singleState.cr = 100000;
  assert.equal(buyAutoProducer(singleState, 'hydroponic').ok, true);
  assert.equal(buyAutoProducer(singleState, 'solar').ok, true);
  assert.equal(toggleAutoProducer(singleState, 'solar').ok, true); // OFF
  assert.equal(singleState.autoProducerEnabled.solar, false);

  // rng=0.0 -> 最小個数(4), 好調なし
  const minSummary = finishBusinessDay(singleState, createRuntimeState(), () => 0.0);
  assert.equal(singleState.inv.food_p1_base, 4);
  assert.equal('gad_p1_base' in singleState.inv, false); // OFFなので生産されない
  assert.equal(minSummary.morningAutoProducers?.length, 1);
  assert.equal(minSummary.morningAutoProducers?.[0].itemName, getItem('food_p1_base')!.name);
  assert.equal(minSummary.morningAutoProducers?.[0].qty, 4);
  assert.equal(minSummary.morningAutoProducers?.[0].isLucky, undefined);

  // rng=0.99 -> 最大個数(6), 好調あり + ログ表記
  const luckySingleState = createDefaultState();
  luckySingleState.autoProducers.hydroponic = 1;
  const luckySummary = finishBusinessDay(luckySingleState, createRuntimeState(), () => 0.99);
  assert.equal(luckySingleState.inv.food_p1_base, 6);
  assert.equal(luckySummary.morningAutoProducers?.[0].qty, 6);
  assert.equal(luckySummary.morningAutoProducers?.[0].isLucky, true);
  assert.ok(
    luckySingleState.log.some((entry) =>
      entry.t.includes('自動生産（水耕バイオ培養槽）: 軌道スピルリナ株 ×6（好調！）')
    )
  );

  // 複数台(2台)の個別抽選合算＆好調境界: avg=10, threshold=ceil(10 + 2*0.35*sqrt(2))=11
  const multiState = createDefaultState();
  multiState.autoProducers.hydroponic = 2;
  const mixedSummary = finishBusinessDay(
    multiState,
    createRuntimeState(),
    createSequenceRng([0.0, 0.0, 0.99], 0.5) // itemIdx(0.0) -> unit1(0.0->4) -> unit2(0.99->6) = 10
  );
  assert.equal(multiState.inv.food_p1_base, 10);
  assert.equal(mixedSummary.morningAutoProducers?.[0].isLucky, undefined);

  // 倉庫・棚満杯時の一時保管ドック格納＋好調併記
  const dockState = createDefaultState();
  fillShelfAndStorage(dockState);
  dockState.autoProducers.hydroponic = 2;
  const dockLuckySummary = finishBusinessDay(dockState, createRuntimeState(), () => 0.99);
  assert.equal(dockState.overflowDock.food_p1_base, 12);
  assert.equal(dockLuckySummary.morningAutoProducers?.[0].storedToOverflow, true);
  assert.equal(dockLuckySummary.morningAutoProducers?.[0].isLucky, true);
  assert.ok(
    dockState.log.some((entry) =>
      entry.t.includes('自動生産（水耕バイオ培養槽）: 軌道スピルリナ株 ×12（好調！）（一時保管ドックへ）')
    )
  );
});

// ===========================================================================
// 11. 銀河ニュース4ステート遷移
// ===========================================================================
test('銀河ニュース4ステート遷移: calm→rumor/surprise→active→calm と calm/rumor 中の1.0等倍保証', () => {
  const state = createDefaultState();

  // calm 中は等倍
  assert.equal(state.newsPhase, 'calm');
  assert.equal(isNewsEffectActive(state), false);
  assert.equal(getCurrentPrice(state, 'food_r1_base'), getItem('food_r1_base')!.sellPrice);
  assert.equal(getNewsDemandMultiplier(state, 'food'), 1);
  assert.equal(getNewsCustomerMultiplier(state), 1);

  // calm(daysLeft=1) -> rumor (rng < 0.8)
  state.newsDaysLeft = 1;
  const rumorTarget = advanceNewsState(state, createSequenceRng([0.1, 0.0]));
  assert.ok(rumorTarget);
  assert.equal(state.newsPhase, 'rumor');
  assert.equal(state.newsDaysLeft, NEWS_CONFIG.rumorDurationDays);
  assert.equal(isNewsEffectActive(state), false);
  // rumor 中も効果等倍！
  for (const genre of GENRES) {
    assert.equal(getNewsDemandMultiplier(state, genre.id), 1);
  }
  assert.equal(getCurrentPrice(state, 'arm_r1_base'), getItem('arm_r1_base')!.sellPrice);

  // rumor (2日経過) -> active
  assert.equal(advanceNewsState(state, () => 0.0), null); // 2 -> 1
  const activated = advanceNewsState(state, () => 0.0); // 1 -> 0 -> active
  assert.ok(activated);
  assert.equal(state.newsPhase, 'active');
  assert.equal(state.news, activated.id);
  assert.equal(isNewsEffectActive(state), true);

  // active 終了 -> calm
  state.newsDaysLeft = 1;
  const backToCalm = advanceNewsState(state, () => 0.0);
  assert.equal(backToCalm?.id, NEWS_CONFIG.calmNewsId);
  assert.equal(state.newsPhase, 'calm');
  assert.equal(isNewsEffectActive(state), false);

  // calm(daysLeft=1) -> surprise (rng >= 0.8)
  state.newsDaysLeft = 1;
  const surprise = advanceNewsState(state, createSequenceRng([0.9, 0.0]));
  assert.ok(surprise);
  assert.equal(state.newsPhase, 'surprise');
  assert.equal(state.newsDaysLeft, 1);
  assert.equal(isNewsEffectActive(state), true);

  // surprise 終了 -> calm
  const afterSurprise = advanceNewsState(state, () => 0.0);
  assert.equal(afterSurprise?.id, NEWS_CONFIG.calmNewsId);
  assert.equal(state.newsPhase, 'calm');
  assert.ok(NEWS_EVENTS.some((n) => n.id === surprise.id));
});

test('isRebuildEnergyReduced: rumorフェーズでは無効でactiveフェーズ・薬品バフ中のみtrueになる', () => {
  const state = createDefaultState();
  state.news = 'power_grid_surplus';
  state.newsPhase = 'rumor';
  assert.equal(isRebuildEnergyReduced(state), false);
  assert.equal(getRebuildEnergyCost(state, 'med_r2_mid'), 30);

  state.newsPhase = 'active';
  assert.equal(isRebuildEnergyReduced(state), true);
  assert.ok(getRebuildEnergyCost(state, 'med_r2_mid') < 30);

  state.newsPhase = 'rumor';
  state.dayMedBuff = {
    itemId: 'med_e1_mut_b',
    itemName: '試験薬',
    successBonus: 0,
    enCostMultiplier: 0.5,
    guaranteeSuccess: false,
  };
  assert.equal(isRebuildEnergyReduced(state), true);
  assert.equal(getRebuildEnergyCost(state, 'med_r2_mid'), 15);
});

// ===========================================================================
// 12. 借金返済＆星間ゲート5段階修復
// ===========================================================================
test('借金返済＆星間ゲート5段階修復: 完済ストーリー・Stage1..5パーツ判定消費・Stage5クリア記録', () => {
  const state = createDefaultState();
  state.cr = 100000000;

  // 借金分割返済 → 完済
  assert.equal(repayDebt(state, false).ok, true); // 1,000 CR
  assert.equal(state.debt, DEBT_CONFIG.total - 1000);
  assert.equal(state.debtCleared, false);

  const clearRes = repayDebt(state, true);
  assert.equal(clearRes.ok, true);
  assert.equal(state.debt, 0);
  assert.equal(state.debtCleared, true);
  assert.equal(hasSeenStory(state, 'debt_cleared'), true);
  assert.ok(clearRes.modal?.story?.id === 'debt_cleared');

  // Stage 1: specific 2品 x 5
  assert.equal(canRepairGateStage(state), false);
  for (const id of ['food_r1_mid', 'gad_r1_mid']) {
    grantItemToInventory(state, id, 5);
  }
  assert.equal(canRepairGateStage(state), true);
  const s1Res = repairGateStage(state);
  assert.equal(s1Res.ok, true);
  assert.equal(state.gateStage, 1);
  assert.equal('food_r1_mid' in state.inv, false);
  assert.equal('gad_r1_mid' in state.inv, false);
  assert.equal(hasSeenStory(state, 'gate_stage_1'), true);
  assert.ok(getBaseCustomerCount(state) > 12); // ステージ1来客ボーナス

  // Stage 2: specific 2品 x 5（倉庫と棚両方から消費できること）
  assert.equal(upgradeFacility(state, 'drone').ok, true);
  assert.equal(upgradeFacility(state, 'drone').ok, false); // Lv1でMAX
  state.inv.food_f1_mid = 3;
  state.shelf[0] = { id: 'food_f1_mid', q: 2 };
  state.inv.arm_f1_mid = 5;
  assert.equal(canRepairGateStage(state), true);
  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 2);
  assert.equal(state.lv.drone, 1);
  assert.equal('food_f1_mid' in state.inv, false);
  assert.equal('arm_f1_mid' in state.inv, false);
  assert.equal(state.shelf[0].q, 0);
  assert.equal(getMaxPurchaseQty(state), 3); // base 2 + gateStage2 1 = 3
  const savedMktLv = state.lv.mkt;
  state.lv.mkt = 5;
  assert.equal(getMaxPurchaseQty(state), 8); // フル強化時: base 2 + mkt 5 + gateStage2 1 = 8
  state.lv.mkt = savedMktLv;

  // Stage 3: specific 2品 x 10
  for (const id of ['gad_d2_final', 'med_d1_final']) {
    state.inv[id] = 10;
  }
  assert.equal(getGatePartRequirementStatus(state, 3).every((p) => p.fulfilled), true);
  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 3);
  assert.equal(isAutoProducerUnlocked(state, 'debris'), true);

  // Stage 4: specific 2品 x 10
  for (const id of ['med_r2_final', 'arm_r2_final']) {
    state.inv[id] = 10;
  }
  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 4);
  assert.equal(getTraderCycleDays(state), 5);

  // Stage 5: specific f3 mut 4種x1 -> end = true & clearDay
  state.day = 42;
  for (const g of ['food', 'med', 'gad', 'arm'] as const) {
    state.inv[`${g}_f3_mut`] = 1;
  }
  const s5Res = repairGateStage(state);
  assert.equal(s5Res.ok, true);
  assert.equal(state.gateStage, 5);
  assert.equal(state.end, true);
  assert.equal(state.clearDay, 42);
  assert.equal(getGateRepairProgress(state).mode, 'complete');
  assert.ok(s5Res.modal?.title.includes('星間ゲート再起動'));
});

// ===========================================================================
// 13. 借金返済期日・早期完済ボーナス・延滞自動天引き（5%・1の位切り上げ）＆延滞利息（日利1%・上限100 CR）
// ===========================================================================
test('借金返済期日: normalizeStateのdebtDueDay/debtRepaidOnDay/debtEarlyBonusClaimed正規化', () => {
  const validCleared = normalizeState({
    debt: 0,
    debtCleared: true,
    debtDueDay: 30,
    debtRepaidOnDay: 18,
    debtEarlyBonusClaimed: true,
  });
  assert.equal(validCleared.debtDueDay, 30);
  assert.equal(validCleared.debtRepaidOnDay, 18);
  assert.equal(validCleared.debtEarlyBonusClaimed, true);

  const invalidFields = normalizeState({
    debt: 5000,
    debtCleared: false,
    debtDueDay: -3,
    debtRepaidOnDay: 12, // debtCleared が false なら null
    debtEarlyBonusClaimed: 0,
  });
  assert.equal(invalidFields.debtDueDay, DEBT_CONFIG.dueDay);
  assert.equal(invalidFields.debtRepaidOnDay, null);
  assert.equal(invalidFields.debtEarlyBonusClaimed, false);

  const nonIntFields = normalizeState({
    debt: 0,
    debtCleared: true,
    debtDueDay: 25.5,
    debtRepaidOnDay: 0,
  });
  assert.equal(nonIntFields.debtDueDay, DEBT_CONFIG.dueDay);
  assert.equal(nonIntFields.debtRepaidOnDay, null);
});

test('借金返済期日: Day 30 期日内完済で早期完済ボーナス(+20 TP)と二重付与防止・Day 31 期日超過完済でボーナスなし', () => {
  // 期日内（Day 30）手動完済
  const onTimeState = createDefaultState();
  onTimeState.day = 30;
  onTimeState.cr = 30000;
  onTimeState.tp = 10;
  assert.equal(getDebtDeadlineStatus(onTimeState).isOverdue, false);
  assert.equal(getDebtDeadlineStatus(onTimeState).daysRemaining, 0);

  const onTimeRes = repayDebt(onTimeState, true);
  assert.equal(onTimeRes.ok, true);
  assert.equal(onTimeState.debt, 0);
  assert.equal(onTimeState.debtCleared, true);
  assert.equal(onTimeState.debtRepaidOnDay, 30);
  assert.equal(onTimeState.debtEarlyBonusClaimed, true);
  assert.equal(onTimeState.tp, 10 + 20);
  assert.ok(onTimeRes.modal?.lines?.[0]?.includes('早期完済ボーナス達成（Day 30 / 期日 Day 30）：+20 TP'));
  assert.equal(onTimeRes.modal?.dialogue?.speaker, 'debtDrone');
  assert.equal(onTimeRes.modal?.dialogue?.text, getDebtDroneEarlyClearLine(20));
  assert.ok(onTimeState.log.some((entry) => entry.t.includes('早期完済ボーナス！ Day 30 完済により +20 TP')));

  // 二重付与されないこと
  const secondCall = completeDebtRepayment(onTimeState, 30);
  assert.equal(secondCall.earlyBonusGranted, false);
  assert.equal(secondCall.bonusTp, 0);
  assert.equal(onTimeState.tp, 10 + 20);

  // 期日超過後（Day 31）手動完済
  const overdueState = createDefaultState();
  overdueState.day = 31;
  overdueState.cr = 30000;
  overdueState.tp = 10;
  assert.equal(getDebtDeadlineStatus(overdueState).isOverdue, true);

  const overdueRes = repayDebt(overdueState, true);
  assert.equal(overdueRes.ok, true);
  assert.equal(overdueState.debt, 0);
  assert.equal(overdueState.debtCleared, true);
  assert.equal(overdueState.debtRepaidOnDay, 31);
  assert.equal(overdueState.debtEarlyBonusClaimed, false);
  assert.equal(overdueState.tp, 10);
  assert.equal(overdueRes.modal?.dialogue, undefined);
  assert.equal(
    overdueRes.modal?.lines?.some((line) => line.includes('早期完済ボーナス')),
    false
  );
});

test('早期返済ボーナス（案A）: 残日数ティア別のTP計算とDay 20完済での+50 TP付与', () => {
  assert.equal(getEarlyRepayBonusTp(10, 30), 50);
  assert.equal(getEarlyRepayBonusTp(20, 30), 50);
  assert.equal(getEarlyRepayBonusTp(21, 30), 45);
  assert.equal(getEarlyRepayBonusTp(22, 30), 45);
  assert.equal(getEarlyRepayBonusTp(23, 30), 40);
  assert.equal(getEarlyRepayBonusTp(24, 30), 40);
  assert.equal(getEarlyRepayBonusTp(25, 30), 35);
  assert.equal(getEarlyRepayBonusTp(26, 30), 35);
  assert.equal(getEarlyRepayBonusTp(27, 30), 30);
  assert.equal(getEarlyRepayBonusTp(28, 30), 30);
  assert.equal(getEarlyRepayBonusTp(29, 30), 25);
  assert.equal(getEarlyRepayBonusTp(30, 30), 20);
  assert.equal(getEarlyRepayBonusTp(31, 30), 0);

  const day20State = createDefaultState();
  day20State.day = 20;
  day20State.cr = 10000;
  const res = repayDebt(day20State, true);
  assert.equal(res.ok, true);
  assert.equal(day20State.tp, 50);
  assert.equal(res.modal?.dialogue?.text, getDebtDroneEarlyClearLine(50));
  assert.ok(res.modal?.lines?.[0]?.includes('+50 TP'));
});

test('借金返済期日: Day 30営業終了は天引き・利息なし、Day 31以降1の位切り上げ自動天引き・日利1%(上限100CR)・完済時利息なし', () => {
  // Day 30（期日当日）の営業終了では自動天引きも延滞利息も発生しない
  const day30State = createDefaultState();
  day30State.day = 30;
  day30State.cr = 5000;
  day30State.dayRev = 2000;
  const day30Summary = finishBusinessDay(day30State, createRuntimeState(), () => 0.5);
  assert.equal(day30Summary.finishedDay, 30);
  assert.equal(day30Summary.overdueDebtDeducted, undefined);
  assert.equal(day30Summary.overdueDebtInterest, undefined);
  assert.equal(day30State.debt, 10000);
  assert.equal(day30State.cr, 5000);

  // Day 31（期日超過）で売上 250 CR のとき 5% = 12.5 -> 1の位切り上げで 20 CR 天引き、残債 4,980 の 1% = 49.8 -> 50 CR 利息
  const roundUpState = createDefaultState();
  roundUpState.day = 31;
  roundUpState.cr = 3000;
  roundUpState.debt = 5000;
  roundUpState.dayRev = 250;
  const roundUpSummary = finishBusinessDay(roundUpState, createRuntimeState(), () => 0.5);
  assert.equal(roundUpSummary.finishedDay, 31);
  assert.equal(roundUpSummary.overdueDebtDeducted, 20);
  assert.equal(roundUpSummary.overdueDebtInterest, 50);
  assert.equal(roundUpSummary.overdueDebtRemaining, 5030);
  assert.equal(roundUpSummary.overdueDebtCleared, undefined);
  assert.equal(roundUpState.cr, 2980);
  assert.equal(roundUpState.debt, 5030);
  assert.ok(roundUpState.log.some((entry) => entry.t.includes('延滞自動返済：-20 CR（残債 4,980 CR）')));
  assert.ok(roundUpState.log.some((entry) => entry.t.includes('延滞利息：+50 CR（残債 5,030 CR）')));

  // 売上 200 CR のとき 5% = 10 CR（10の倍数はそのまま 10 CR）
  const exactUnitState = createDefaultState();
  exactUnitState.day = 31;
  exactUnitState.cr = 3000;
  exactUnitState.debt = 5000;
  exactUnitState.dayRev = 200;
  const exactUnitSummary = finishBusinessDay(exactUnitState, createRuntimeState(), () => 0.5);
  assert.equal(exactUnitSummary.overdueDebtDeducted, 10);
  assert.equal(exactUnitSummary.overdueDebtInterest, 50); // ceil(4990 * 0.01) = 50
  assert.equal(exactUnitSummary.overdueDebtRemaining, 5040);
  assert.equal(exactUnitState.cr, 2990);
  assert.equal(exactUnitState.debt, 5040);

  // 手元資金 cr が 5% 額より少ない場合でも cr がマイナスにならず、残債に利息加算
  const lowCrState = createDefaultState();
  lowCrState.day = 31;
  lowCrState.cr = 40;
  lowCrState.debt = 5000;
  lowCrState.dayRev = 2000; // 5% = 100 > cr (40)
  const lowCrSummary = finishBusinessDay(lowCrState, createRuntimeState(), () => 0.5);
  assert.equal(lowCrSummary.overdueDebtDeducted, 40);
  assert.equal(lowCrSummary.overdueDebtInterest, 50); // ceil(4960 * 0.01) = 50
  assert.equal(lowCrSummary.overdueDebtRemaining, 5010);
  assert.equal(lowCrState.cr, 0);
  assert.equal(lowCrState.debt, 5010);

  // 売上 0 CR の日でも期日超過なら延滞利息が加算され、日次上限 100 CR でクランプされる
  const zeroRevCappedState = createDefaultState();
  zeroRevCappedState.day = 31;
  zeroRevCappedState.cr = 500;
  zeroRevCappedState.debt = 15000; // 1% = 150 -> 上限 100 CR
  zeroRevCappedState.dayRev = 0;
  const zeroRevSummary = finishBusinessDay(zeroRevCappedState, createRuntimeState(), () => 0.5);
  assert.equal(zeroRevSummary.overdueDebtDeducted, undefined);
  assert.equal(zeroRevSummary.overdueDebtInterest, 100);
  assert.equal(zeroRevSummary.overdueDebtRemaining, 15100);
  assert.equal(zeroRevCappedState.cr, 500);
  assert.equal(zeroRevCappedState.debt, 15100);
  assert.ok(zeroRevCappedState.log.some((entry) => entry.t.includes('延滞利息：+100 CR（残債 15,100 CR）')));

  // 自動天引きで残債 0 になった場合は完済扱い・延滞利息なし・早期ボーナスなし
  const clearByOverdueState = createDefaultState();
  clearByOverdueState.day = 32;
  clearByOverdueState.cr = 5000;
  clearByOverdueState.debt = 80;
  clearByOverdueState.tp = 15;
  clearByOverdueState.dayRev = 2000; // 5% = 100 -> clamped to debt 80
  const clearSummary = finishBusinessDay(clearByOverdueState, createRuntimeState(), () => 0.5);
  assert.equal(clearSummary.overdueDebtDeducted, 80);
  assert.equal(clearSummary.overdueDebtInterest, undefined);
  assert.equal(clearSummary.overdueDebtRemaining, 0);
  assert.equal(clearSummary.overdueDebtCleared, true);
  assert.equal(clearByOverdueState.cr, 4920);
  assert.equal(clearByOverdueState.debt, 0);
  assert.equal(clearByOverdueState.debtCleared, true);
  assert.equal(clearByOverdueState.debtRepaidOnDay, 32);
  assert.equal(clearByOverdueState.debtEarlyBonusClaimed, false);
  assert.equal(clearByOverdueState.tp, 15);
  assert.equal(hasSeenStory(clearByOverdueState, 'debt_cleared'), true);
});

// ===========================================================================
// 14. 店の賑わいバランス・ブームサイクル・振る舞い防止
// ===========================================================================
test('店の賑わい: 通常時の加算(0.8×ジャンル倍率)と営業終了時の90%持ち越し', () => {
  const state = createDefaultState();
  state.shelf[0] = { id: 'food_r1_base', q: 10 };
  state.shelf[1] = { id: 'med_r1_base', q: 10 };

  // 1ジャンル目（food）を1個販売: 0.8 * 1 * 0.85 = 0.68
  assert.equal(processCustomer(state, createSequenceRng([0.0, 0.0, 0.0])), true);
  assert.ok(Math.abs(state.bustle - 0.68) < 1e-9);
  assert.deepEqual(state.daySoldGenres, ['food']);

  // 2ジャンル目（med）を1個販売: + 0.8 * 1 * 1.05 = +0.84 -> 1.52
  // weights: food_r1_base と med_r1_base。roll=0.99 で後ろのスロット(med)を選択
  assert.equal(processCustomer(state, createSequenceRng([0.99, 0.0, 0.0])), true);
  assert.ok(Math.abs(state.bustle - 1.52) < 1e-9);
  assert.deepEqual(state.daySoldGenres, ['food', 'med']);

  // 営業終了時の90%持ち越し（端数四捨五入）
  state.bustle = 55;
  const summary = finishBusinessDay(state, createRuntimeState(), () => 0.5);
  assert.equal(state.bustle, Math.round(55 * 0.9)); // 50
  assert.equal(state.boomDaysLeft, 0);
  assert.deepEqual(state.daySoldGenres, []);
  assert.equal(summary.boomEnded, undefined);
  assert.equal(summary.boomDaysRemaining, undefined);
});

test('店の賑わい: 100%到達でブーム発動(2〜4日持続)・期間中100%維持・終了後10%リセット', () => {
  const state = createDefaultState();
  state.shelf[0] = { id: 'food_r1_base', q: 10 };
  state.bustle = 99.5;

  let boomStartedNotified = false;
  // rng sequence: slot=0.0, buyProb=0.0, qty=0.0, boomDuration=0.5 -> [2,4]の中央値 3日
  const sold = processCustomer(
    state,
    createSequenceRng([0.0, 0.0, 0.0, 0.5]),
    undefined,
    undefined,
    () => {
      boomStartedNotified = true;
    }
  );
  assert.equal(sold, true);
  assert.equal(boomStartedNotified, true);
  assert.equal(isBustleBoomActive(state), true);
  assert.equal(state.boomDaysLeft, 3);
  assert.equal(getBoomDaysLeft(state), 3);
  assert.equal(getBustle(state), 100);
  assert.ok(state.log.some((entry) => entry.t.includes('🔥 ブーム到来！店の賑わいが100%に到達（3日間持続）')));

  // 1日目終了: 残り2日になり、100%維持
  const runtime = createRuntimeState();
  const day1Summary = finishBusinessDay(state, runtime, () => 0.5);
  assert.equal(state.boomDaysLeft, 2);
  assert.equal(getBustle(state), 100);
  assert.equal(day1Summary.boomDaysRemaining, 2);
  assert.equal(day1Summary.boomEnded, undefined);

  // ブーム中の販売ではboomDaysLeftやbustleが変わらない
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  let reTriggered = false;
  assert.equal(
    processCustomer(
      state,
      createSequenceRng([0.0, 0.0, 0.0]),
      undefined,
      undefined,
      () => {
        reTriggered = true;
      }
    ),
    true
  );
  assert.equal(reTriggered, false);
  assert.equal(state.boomDaysLeft, 2);
  assert.equal(getBustle(state), 100);

  // 2日目終了: 残り1日になり、100%維持
  const day2Summary = finishBusinessDay(state, runtime, () => 0.5);
  assert.equal(state.boomDaysLeft, 1);
  assert.equal(getBustle(state), 100);
  assert.equal(day2Summary.boomDaysRemaining, 1);
  assert.equal(day2Summary.boomEnded, undefined);

  // 3日目終了: ブーム終了し、10%へリセット
  const day3Summary = finishBusinessDay(state, runtime, () => 0.5);
  assert.equal(state.boomDaysLeft, 0);
  assert.equal(isBustleBoomActive(state), false);
  assert.equal(state.bustle, BUSTLE_CONFIG.bustlePostBoomValue);
  assert.equal(getBustle(state), 10);
  assert.equal(day3Summary.boomEnded, true);
  assert.equal(day3Summary.boomDaysRemaining, undefined);
  assert.ok(state.log.some((entry) => entry.t.includes('ブームが去りました（店の賑わい 10%）')));

  // 抽選範囲(rng=0.0 -> 2日, rng=0.99 -> 4日)と stepBusinessTick の boomStarted 通知
  const tickState = createDefaultState();
  tickState.shelf[0] = { id: 'food_r1_base', q: 10 };
  tickState.bustle = 99.5;
  const tickRuntime = createRuntimeState();
  tickRuntime.running = true;
  tickRuntime.dayFactor = 10; // ratePerTick = 120/120 = 1 -> 確実に1人来客
  // rng: [arrivals=0.0, slot=0.0, buyProb=0.0, qty=0.0, boomDuration=0.99] -> 4日間
  const stepRes = stepBusinessTick(tickState, tickRuntime, createSequenceRng([0.0, 0.0, 0.0, 0.0, 0.99]));
  assert.equal(stepRes.boomStarted, true);
  assert.equal(tickState.boomDaysLeft, 4);

  // normalizeState で boomDaysLeft > 0 のとき bustle が 100 に揃うこと
  const normalizedBoom = normalizeState({ bustle: 35, boomDaysLeft: 2.9 });
  assert.equal(normalizedBoom.boomDaysLeft, 2);
  assert.equal(normalizedBoom.bustle, 100);
});

test('店の賑わい: ブーム中のboost_buzz拒否と振る舞いによる100%到達時即ブーム発動', () => {
  const state = createDefaultState();
  state.inv.food_r1_final = 3;
  state.bustle = 55;

  // 55% + 50% = 100%到達で即ブーム発動（rng=0.0 -> 2日間）
  const triggerRes = useItem(state, 'food_r1_final', 'boost_buzz', false, () => 0.0);
  assert.equal(triggerRes.ok, true);
  assert.equal(state.inv.food_r1_final, 2);
  assert.equal(state.bustle, 100);
  assert.equal(state.boomDaysLeft, 2);
  assert.match(triggerRes.toast ?? '', /ブーム到来（2日間・賑わい100%持続）/);

  // ブーム中は boost_buzz が拒否され、在庫も消費しない
  const blockedRes = useItem(state, 'food_r1_final', 'boost_buzz', false, () => 0.5);
  assert.deepEqual(blockedRes, { ok: false, toast: 'すでにブーム中です' });
  assert.equal(state.inv.food_r1_final, 2);
});

// ===========================================================================
// 15. 星間ゲート修復: 費用支払い・パーツ分割納品・normalizeState
// ===========================================================================
test('ゲート修復分割納品＆先払い: 部分納品・完了納品（倉庫優先消費）・重複防止・費用先払い・repairGateStageリセット', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0; // Stage 1: cost 20,000, food_r1_mid x5, gad_r1_mid x5
  state.cr = 10000;

  // 営業中ガード
  assert.equal(payGateRepairCredits(state, true, true).ok, false);
  assert.equal(deliverGateRepairPart(state, 0, true).ok, false);

  // 資金不足・在庫なし
  const poorRes = payGateRepairCredits(state);
  assert.equal(poorRes.ok, false);
  assert.match(poorRes.toast ?? '', /修復資金が不足しています/);

  const noPartRes = deliverGateRepairPart(state, 0);
  assert.equal(noPartRes.ok, false);
  assert.match(noPartRes.toast ?? '', /所持在庫がありません/);

  // 部分納品: 倉庫2個 + 棚1個 = 3個納品（倉庫優先消費）
  state.inv.food_r1_mid = 2;
  state.shelf[0] = { id: 'food_r1_mid', q: 1 };
  const partialRes = deliverGateRepairPart(state, 0);
  assert.equal(partialRes.ok, true);
  assert.match(partialRes.toast ?? '', /3個 納品しました（3\/5）/);
  assert.equal(state.gateRepair.partsDelivered[0], 3);
  assert.equal('food_r1_mid' in state.inv, false);
  assert.equal(state.shelf[0].q, 0);

  const partialStatus = getGatePartRequirementStatus(state, 1)[0];
  assert.equal(partialStatus.delivered, 3);
  assert.equal(partialStatus.owned, 0);
  assert.equal(partialStatus.remaining, 2);
  assert.equal(partialStatus.deliverable, 0);
  assert.equal(partialStatus.deliveredComplete, false);
  assert.equal(partialStatus.fulfilled, false);

  // 残数以上の在庫を持って完了納品 -> 余剰2個が倉庫に残ること
  state.inv.food_r1_mid = 4;
  const completePartRes = deliverGateRepairPart(state, 0);
  assert.equal(completePartRes.ok, true);
  assert.match(completePartRes.toast ?? '', /納品が完了しました（5\/5）/);
  assert.equal(state.gateRepair.partsDelivered[0], 5);
  assert.equal(state.inv.food_r1_mid, 2);
  assert.equal(getGatePartRequirementStatus(state, 1)[0].deliveredComplete, true);

  // 納品済みパーツの再納品拒否 & 不正index拒否
  const dupPartRes = deliverGateRepairPart(state, 0);
  assert.equal(dupPartRes.ok, false);
  assert.match(dupPartRes.toast ?? '', /すでに納品完了しています/);
  assert.equal(deliverGateRepairPart(state, -1).ok, false);
  assert.equal(deliverGateRepairPart(state, 99).ok, false);

  // 費用の先払い & 二重払い防止
  state.cr = 35000;
  const payRes = payGateRepairCredits(state);
  assert.equal(payRes.ok, true);
  assert.equal(state.cr, 15000);
  assert.equal(state.gateRepair.creditsPaid, GATE_STAGES[0].cost);
  const progressAfterPay = getGateRepairProgress(state);
  assert.equal(progressAfterPay.creditsPaidAmount, GATE_STAGES[0].cost);
  assert.equal(progressAfterPay.creditsPaid, true);
  assert.equal(progressAfterPay.remainingCredits, 0);
  assert.equal(progressAfterPay.creditsReady, true);

  const dupPayRes = payGateRepairCredits(state);
  assert.equal(dupPayRes.ok, false);
  assert.match(dupPayRes.toast ?? '', /すでに支払い済みです/);

  // 2つ目のパーツも納品して repairGateStage 実行 -> 追加消費なしで次ステージへ進み gateRepair がリセット
  state.inv.gad_r1_mid = 5;
  assert.equal(deliverGateRepairPart(state, 1).ok, true);
  assert.equal(canRepairGateStage(state), true);

  const repairRes = repairGateStage(state);
  assert.equal(repairRes.ok, true);
  assert.equal(state.gateStage, 1);
  assert.equal(state.cr, 15000);
  assert.equal(state.inv.food_r1_mid, 2);
  assert.deepEqual(state.gateRepair, { creditsPaid: 0, partsDelivered: [] });
});

test('ゲート修復分割納品＆差分修復: 一部納品済＋未払いの状態で残り手持ちがあるときに差分のみ消費して修復できる', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.cr = GATE_STAGES[0].cost;

  state.inv.food_r1_mid = 2;
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  assert.equal(state.gateRepair.partsDelivered[0], 2);

  state.inv.food_r1_mid = 4; // 必要残3 -> 余剰1残るはず
  state.inv.gad_r1_mid = 6; // 必要残5 -> 余剰1残るはず
  assert.equal(canRepairGateStage(state), true);

  const res = repairGateStage(state);
  assert.equal(res.ok, true);
  assert.equal(state.gateStage, 1);
  assert.equal(state.cr, 0);
  assert.equal(state.inv.food_r1_mid, 1);
  assert.equal(state.inv.gad_r1_mid, 1);
  assert.deepEqual(state.gateRepair, { creditsPaid: 0, partsDelivered: [] });
});

test('ゲート修復費用の分割払い: 一部入金・残額確認・全額払い・ステージ修復実行とリセット', () => {
  assert.equal(GATE_CONFIG.partialPayRatio, 0.1);
  assert.equal(getGatePartialPayStep(30000), 3000);
  assert.equal(getGatePartialPayStep(150000), 15000);
  assert.equal(getGatePartialPayStep(800000), 80000);
  assert.equal(getGatePartialPayStep(4500000), 450000);
  assert.equal(getGatePartialPayStep(25000000), 2500000);

  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0; // Stage 1: cost 20,000
  state.cr = 1000;

  // 10%分割単位（2,000 CR）未満で支払い拒否
  const poorPartial = payGateRepairCredits(state, false);
  assert.equal(poorPartial.ok, false);
  assert.match(poorPartial.toast ?? '', /修復資金が不足しています/);

  // 営業中ガード（資金十分でも拒否）
  state.cr = 50000;
  assert.equal(payGateRepairCredits(state, false, true).ok, false);

  // 分割払い（2,000 CR）
  const step1 = payGateRepairCredits(state, false);
  assert.equal(step1.ok, true);
  assert.equal(state.cr, 48000);
  assert.equal(state.gateRepair.creditsPaid, 2000);
  const progress1 = getGateRepairProgress(state);
  assert.equal(progress1.creditsPaidAmount, 2000);
  assert.equal(progress1.remainingCredits, 18000);
  assert.equal(progress1.creditsPaid, false);

  // 任意額分割払い（7,000 CR）
  const step2 = payGateRepairCredits(state, 7000);
  assert.equal(step2.ok, true);
  assert.equal(state.cr, 41000);
  assert.equal(state.gateRepair.creditsPaid, 9000);
  const progress2 = getGateRepairProgress(state);
  assert.equal(progress2.creditsPaidAmount, 9000);
  assert.equal(progress2.remainingCredits, 11000);
  assert.equal(progress2.creditsPaid, false);

  // 残額全払（11,000 CR）
  const step3 = payGateRepairCredits(state, true);
  assert.equal(step3.ok, true);
  assert.equal(state.cr, 30000);
  assert.equal(state.gateRepair.creditsPaid, GATE_STAGES[0].cost);
  const progress3 = getGateRepairProgress(state);
  assert.equal(progress3.creditsPaidAmount, GATE_STAGES[0].cost);
  assert.equal(progress3.remainingCredits, 0);
  assert.equal(progress3.creditsPaid, true);

  // パーツを揃えてステージ修復実行 -> 追加費用消費なし＆gateRepairリセット
  state.inv.food_r1_mid = 5;
  state.inv.gad_r1_mid = 5;
  const repairRes = repairGateStage(state);
  assert.equal(repairRes.ok, true);
  assert.equal(state.gateStage, 1);
  assert.equal(state.cr, 30000);
  assert.deepEqual(state.gateRepair, { creditsPaid: 0, partsDelivered: [] });

  // Stage 2: 一部支払い後に直接 repairGateStage で残額のみ消費されること
  state.cr = GATE_STAGES[1].cost;
  assert.equal(payGateRepairCredits(state, false).ok, true); // 3,500支払 -> 所持31,500
  assert.equal(state.gateRepair.creditsPaid, 3500);
  state.inv.food_f1_mid = 5;
  state.inv.arm_f1_mid = 5;
  assert.equal(repairGateStage(state).ok, true); // 残31,500消費 -> 所持0
  assert.equal(state.gateStage, 2);
  assert.equal(state.cr, 0);
  assert.deepEqual(state.gateRepair, { creditsPaid: 0, partsDelivered: [] });
});

test('ゲート修復分割納品: normalizeStateのgateRepair正規化・クランプ検証', () => {
  const debtState = normalizeState({
    debt: 5000,
    debtCleared: false,
    gateRepair: { creditsPaid: 15000, partsDelivered: [3, 2] },
  });
  assert.deepEqual(debtState.gateRepair, { creditsPaid: 0, partsDelivered: [] });

  const clearedGateState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 5,
    end: true,
    gateRepair: { creditsPaid: 100000, partsDelivered: [1, 1, 1, 1] },
  });
  assert.deepEqual(clearedGateState.gateRepair, { creditsPaid: 0, partsDelivered: [] });

  const clampedState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
    gateRepair: { creditsPaid: 999999, partsDelivered: [99, -2] },
  });
  assert.deepEqual(clampedState.gateRepair, { creditsPaid: GATE_STAGES[0].cost, partsDelivered: [5, 0] });

  const partialClampedState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
    gateRepair: { creditsPaid: 4500.8, partsDelivered: [2.8, 'bad', Number.NaN] },
  });
  assert.deepEqual(partialClampedState.gateRepair, { creditsPaid: 4500, partsDelivered: [2, 0] });

  const malformedState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
    gateRepair: { creditsPaid: -500, partsDelivered: [1, 0] },
  });
  assert.deepEqual(malformedState.gateRepair, { creditsPaid: 0, partsDelivered: [1, 0] });

  const missingState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
  });
  assert.deepEqual(missingState.gateRepair, { creditsPaid: 0, partsDelivered: [0, 0] });
});

// ===========================================================================
// 16. サルベージ自動再派遣（継続派遣）・派遣中ロック
// ===========================================================================
test('サルベージ自動再派遣・派遣中ロック: normalizeState・未派遣拒否・派遣中ロック・朝再派遣・資金不足時OFFリセットを検証', () => {
  const fresh = createDefaultState();
  assert.deepEqual(fresh.salvageAutoDispatch, { f1: false, f2: false, f3: false });
  assert.deepEqual(fresh.salvageTargets, { f1: null, f2: null, f3: null });

  // normalizeState: 未派遣宙域の salvageAutoDispatch は false に正規化され、派遣中宙域のみ保持
  const normalized = normalizeState({
    lv: { probe: 1 },
    salvageMissions: [
      {
        zoneId: 'f1',
        policy: 'normal',
        targetItemId: null,
        launchedDay: 1,
        arrivalDay: 2,
        rewardResolved: false,
        rewardItemId: null,
      },
    ],
    salvageAutoDispatch: { f1: true, f2: true, f3: 'yes' },
  });
  assert.deepEqual(normalized.salvageAutoDispatch, { f1: true, f2: false, f3: false });

  // 未派遣時は自動再派遣トグル不可
  const notDispatchedRes = toggleSalvageAutoDispatch(fresh, 'f1');
  assert.equal(notDispatchedRes.ok, false);
  assert.match(notDispatchedRes.toast ?? '', /派遣中のみ/);
  assert.equal(toggleSalvageAutoDispatch(fresh, 'f2').ok, false);

  // 手動派遣時は自動再派遣 OFF で開始し、派遣中のみ ON/OFF 切替可能
  fresh.cr = 10000;
  fresh.salvageDiscovered.med_f1_base = 1;
  fresh.salvageAutoDispatch.f1 = true; // 仮にtrueでも手動派遣でfalseになる
  assert.equal(dispatchSalvage(fresh, 'f1', 'normal').ok, true);
  assert.equal(fresh.salvageAutoDispatch.f1, false);

  // 派遣中は方針変更・ターゲット変更ともに拒否
  const lockedPolicyRes = changeSalvagePolicy(fresh, 'f1', 'deep');
  assert.equal(lockedPolicyRes.ok, false);
  assert.match(lockedPolicyRes.toast ?? '', /派遣中/);

  const lockedTargetRes = changeSalvageTarget(fresh, 'f1', 'med_f1_base');
  assert.equal(lockedTargetRes.ok, false);
  assert.match(lockedTargetRes.toast ?? '', /派遣中/);

  // 営業中はトグル不可、非営業＆派遣中はON/OFF切替可能
  assert.equal(toggleSalvageAutoDispatch(fresh, 'f1', true).ok, false);
  assert.equal(toggleSalvageAutoDispatch(fresh, 'f1').ok, true);
  assert.equal(fresh.salvageAutoDispatch.f1, true);
  assert.equal(toggleSalvageAutoDispatch(fresh, 'f1').ok, true);
  assert.equal(fresh.salvageAutoDispatch.f1, false);

  // 帰還した朝の自動再派遣（finishBusinessDay内で resolveArrivingSalvage -> runMorningAutoSalvageDispatch）
  const state = createDefaultState();
  state.cr = 10000;
  state.salvageExp = 12; // Lv3 (f2解放)
  state.lv.probe = 1; // 同時2枠
  state.salvageDiscovered.gad_f1_base = 1;
  assert.equal(changeSalvageTarget(state, 'f1', 'gad_f1_base').ok, true);
  assert.equal(changeSalvagePolicy(state, 'f2', 'deep').ok, true);

  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true); // Day 1 -> Day 2到着 (150CR消費)
  assert.equal(dispatchSalvage(state, 'f2', 'deep').ok, true); // Day 1 -> Day 3到着 (600CR消費)
  assert.equal(toggleSalvageAutoDispatch(state, 'f1').ok, true);
  assert.equal(toggleSalvageAutoDispatch(state, 'f2').ok, true);
  const crAfterManual = state.cr;

  // Day 1 終了 -> Day 2朝: f1帰還後、同じターゲット/方針で自動再派遣され、自動再派遣ONが維持される
  finishBusinessDay(state, createRuntimeState(), () => 0.0);
  assert.equal(state.day, 2);
  assert.equal(state.salvageAutoDispatch.f1, true);
  assert.equal(state.salvageAutoDispatch.f2, true);
  assert.equal(state.salvageMissions.length, 2);
  const f1Mission = state.salvageMissions.find((m) => m.zoneId === 'f1');
  const f2Mission = state.salvageMissions.find((m) => m.zoneId === 'f2');
  assert.ok(f1Mission && f2Mission);
  assert.equal(f1Mission.arrivalDay, 3);
  assert.equal(f1Mission.targetItemId, 'gad_f1_base');
  assert.equal(f2Mission.arrivalDay, 3);
  assert.equal(
    state.cr,
    crAfterManual - SALVAGE_CONFIG.zones.f1.dispatchCost
  );

  // 資金不足時は自動再派遣を見送り、salvageAutoDispatch を false へ自動リセットする
  const poorState = createDefaultState();
  poorState.cr = 100; // f1派遣費 150 未満
  poorState.salvageAutoDispatch.f1 = true;
  const dispatched = runMorningAutoSalvageDispatch(poorState);
  assert.equal(dispatched, 0);
  assert.equal(poorState.salvageAutoDispatch.f1, false);
  assert.equal(poorState.salvageMissions.length, 0);
  assert.ok(
    poorState.log.some((entry) => entry.t === 'サルベージ自動再派遣見送り: 近宙域（資金不足）')
  );
});

// ===========================================================================
// 17. 外縁ビーコン・周期短縮ゲート修復時の定期行商次回来航日丸め
// ===========================================================================
test('ゲート修復による行商周期短縮時に trader.nextArrivalDay が新周期上限へ丸められること', () => {
  // 1) Stage 0 (10日周期) -> Stage 1 (8日周期): nextArrivalDay が state.day + 8 を超えていれば丸める
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.day = 11;
  state.cr = 50000;
  state.traderBeacon = true;
  state.trader.nextArrivalDay = 20; // Day 10に10日周期で設定された想定
  state.inv.food_r1_mid = 5;
  state.inv.gad_r1_mid = 5;

  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 1);
  assert.equal(state.trader.nextArrivalDay, 19); // Day 11 + 8

  // 2) すでに新周期以内なら丸めない（引き延ばさない）
  state.day = 15;
  state.cr = 200000;
  state.trader.nextArrivalDay = 17; // Stage 2 (6日周期 -> 上限21) より小さい
  state.inv.food_f1_mid = 5;
  state.inv.arm_f1_mid = 5;

  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 2);
  assert.equal(state.trader.nextArrivalDay, 17);

  // 3) Stage 3 -> Stage 4 (6日周期 -> 5日周期): 超過時に state.day + 5 へ丸める
  state.gateStage = 3;
  state.day = 50;
  state.cr = 5000000;
  state.trader.nextArrivalDay = 56;
  state.inv.med_r2_final = 10;
  state.inv.arm_r2_final = 10;

  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 4);
  assert.equal(state.trader.nextArrivalDay, 55);

  // 4) ビーコン未設置時は nextArrivalDay を変更しない
  const noBeacon = createDefaultState();
  noBeacon.debt = 0;
  noBeacon.debtCleared = true;
  noBeacon.gateStage = 0;
  noBeacon.day = 11;
  noBeacon.cr = 50000;
  noBeacon.traderBeacon = false;
  noBeacon.trader.nextArrivalDay = 0;
  noBeacon.inv.food_r1_mid = 5;
  noBeacon.inv.gad_r1_mid = 5;

  assert.equal(repairGateStage(noBeacon).ok, true);
  assert.equal(noBeacon.trader.nextArrivalDay, 0);
});

// ===========================================================================
// 18. ゴミ回収救済（tryMorningAutoScavenge / finishBusinessDay）
// ===========================================================================
test('ゴミ回収救済: 在庫ゼロかつ所持金が最安仕入れ値×3未満で3個付与され、条件外では発動しない', () => {
  const getMinShopPrice = (state: ReturnType<typeof createDefaultState>): number => {
    let minPrice = Infinity;
    for (const item of ITEMS) {
      if (!canBuyFromMarket(state, item)) continue;
      const price = getEffectiveBuyPrice(state, item.id);
      if (price > 0 && price < minPrice) {
        minPrice = price;
      }
    }
    return minPrice;
  };

  // 1) 在庫ゼロ & 所持金が (最安仕入れ値 × 3 - 1) で tryMorningAutoScavenge が発動し 3個付与される
  const lowCrState = createDefaultState();
  const minPrice = getMinShopPrice(lowCrState);
  assert.ok(minPrice > 0);
  const threshold = minPrice * SCAVENGE_CONFIG.minShopPriceMultiplier;
  lowCrState.cr = threshold - 1;
  lowCrState.inv = {};
  lowCrState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  lowCrState.overflowDock = {};

  const directNotice = tryMorningAutoScavenge(lowCrState, () => 0);
  assert.ok(directNotice);
  assert.equal(directNotice.itemId, 'food_g_base');
  assert.equal(directNotice.qty, 3);
  assert.equal(directNotice.destination, 'storage');
  assert.equal(lowCrState.inv.food_g_base, 3);

  // 2) finishBusinessDay 経由でも発動し、DaySummary.morningAutoScavenge が返る
  const simState = createDefaultState();
  simState.newsDaysLeft = 5;
  simState.cr = threshold - 1;
  simState.inv = {};
  simState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  simState.overflowDock = {};

  const summary = finishBusinessDay(simState, createRuntimeState(), () => 0);
  assert.ok(summary.morningAutoScavenge);
  assert.equal(summary.morningAutoScavenge.itemId, 'food_g_base');
  assert.equal(summary.morningAutoScavenge.qty, 3);
  assert.equal(simState.inv.food_g_base, 3);

  // 3) 所持金が 最安仕入れ値 × 3 ちょうど（およびそれ以上）では発動しない
  const exactState = createDefaultState();
  exactState.newsDaysLeft = 5;
  exactState.cr = threshold;
  exactState.inv = {};
  exactState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  exactState.overflowDock = {};

  assert.equal(tryMorningAutoScavenge(exactState, () => 0), null);
  const exactSummary = finishBusinessDay(exactState, createRuntimeState(), () => 0);
  assert.equal(exactSummary.morningAutoScavenge, undefined);
  assert.equal(Object.keys(exactState.inv).length, 0);

  exactState.cr = threshold + 100;
  assert.equal(tryMorningAutoScavenge(exactState, () => 0), null);

  // 4) 在庫が1個でも残っている場合は発動しない（倉庫・棚・ドック）
  const invStockState = createDefaultState();
  invStockState.cr = 0;
  invStockState.inv = { food_r1_base: 1 };
  assert.equal(tryMorningAutoScavenge(invStockState, () => 0), null);

  const shelfStockState = createDefaultState();
  shelfStockState.cr = 0;
  shelfStockState.inv = {};
  shelfStockState.shelf[0] = { id: 'food_r1_base', q: 1 };
  assert.equal(tryMorningAutoScavenge(shelfStockState, () => 0), null);

  const dockStockState = createDefaultState();
  dockStockState.cr = 0;
  dockStockState.inv = {};
  dockStockState.overflowDock = { food_r1_base: 1 };
  assert.equal(tryMorningAutoScavenge(dockStockState, () => 0), null);
});

// ===========================================================================
// 22. マスターデータ拡張・mutからの再リビルド・1段階短縮・深層スキャンフォールバック
// ===========================================================================
test('マスターデータ拡張: food_p1/food_f2/med_r1/gad_f1/gad_e1/food_d1 のリビルド・mut再リビルド・深層フォールバック', () => {
  // 1) validateMasterData() がエラーなし
  assert.deepEqual(validateMasterData(), []);

  // 2) gad_f1_mid / gad_e1_mid が存在しないことと1段階短縮・変異生成
  assert.equal(getItem('gad_f1_mid'), null);
  assert.equal(getItem('gad_e1_mid'), null);
  assert.equal(getItem('food_d1_mid')?.rebuild?.mutationIds?.[0], 'food_d1_mut');
  assert.equal(getItem('food_d1_mut')?.sellPrice, 920);

  // med_p1_base 現行一致確認
  assert.equal(getItem('med_p1_base')?.rebuild?.to, 'med_p1_mid');
  assert.equal(getItem('med_p1_mid')?.rebuild?.to, 'med_p1_final');
  assert.deepEqual(getItem('med_p1_mid')?.rebuild?.mutationIds, ['med_p1_mut']);
  assert.deepEqual(getItem('med_p1_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.equal(getItem('med_p1_mut')?.sellPrice, 2100);
  assert.equal(getItem('med_p1_mut')?.useEffect, null);

  const state = createDefaultState();
  state.en = 500;

  // 3) food_p1_base 通常リビルド (food_p1_mid -> food_p1_final)
  state.sold.food_p1_base = 60;
  state.sold.food_p1_mid = 60;
  state.inv = { food_p1_base: 6 };
  const p1Normal = rebuildItem(state, 'food_p1_base', 1, false, createSequenceRng([0.0, 0.99]));
  assert.equal(p1Normal.ok, true);
  assert.equal(p1Normal.normalCount, 1);
  assert.equal(state.inv.food_p1_mid, 1);

  state.inv.food_p1_mid = 3;
  const p1Final = rebuildItem(state, 'food_p1_mid', 1, false, createSequenceRng([0.0]));
  assert.equal(p1Final.ok, true);
  assert.equal(p1Final.normalCount, 1);
  assert.equal(state.inv.food_p1_final, 1);
  assert.deepEqual(getItem('food_p1_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 40 });

  // 4) food_p1_base 確率変異 (med_p1_sp_mut) -> 再リビルド (med_p1_sp_final, さらなる変異なし)
  state.inv = { food_p1_base: 3 };
  const p1Mut = rebuildItem(state, 'food_p1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(p1Mut.ok, true);
  assert.equal(p1Mut.mutationCount, 1);
  assert.equal(state.inv.med_p1_sp_mut, 1);

  assert.equal(isRebuildUnlocked(state, 'med_p1_sp_mut'), false);
  state.sold.med_p1_sp_mut = 60;
  assert.equal(isRebuildUnlocked(state, 'med_p1_sp_mut'), true);
  assert.equal(getMutationProbability(state, 'med_p1_sp_mut'), 0);

  state.inv = { med_p1_sp_mut: 3 };
  const spFinal = rebuildItem(state, 'med_p1_sp_mut', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(spFinal.ok, true);
  assert.equal(spFinal.normalCount, 1);
  assert.equal(spFinal.mutationCount, 0);
  assert.equal(state.inv.med_p1_sp_final, 1);
  assert.deepEqual(getItem('med_p1_sp_final')?.useEffect, { kind: 'tune_success', successBonus: 25 });

  // 5) food_f2_base 確率変異 (food_f2_mut) -> 再リビルド (food_f2_vintage_final)
  state.sold.food_f2_base = 60;
  state.sold.food_f2_mut = 60;
  state.inv = { food_f2_base: 3 };
  const f2Mut = rebuildItem(state, 'food_f2_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(f2Mut.ok, true);
  assert.equal(f2Mut.mutationCount, 1);
  assert.equal(state.inv.food_f2_mut, 1);
  assert.equal(getMutationProbability(state, 'food_f2_mut'), 0);

  state.inv = { food_f2_mut: 4 };
  const f2Vintage = rebuildItem(state, 'food_f2_mut', 1, false, createSequenceRng([0.0, 0.0]));
  assert.equal(f2Vintage.ok, true);
  assert.equal(f2Vintage.normalCount, 1);
  assert.equal(f2Vintage.mutationCount, 0);
  assert.equal(state.inv.food_f2_vintage_final, 1);
  assert.equal(getItem('food_f2_vintage_final')?.useEffect, null);

  // 6) med_r1_base 確率変異 (med_r1_fast_final)
  state.sold.med_r1_base = 60;
  state.inv = { med_r1_base: 3 };
  const r1Mut = rebuildItem(state, 'med_r1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(r1Mut.ok, true);
  assert.equal(r1Mut.mutationCount, 1);
  assert.equal(state.inv.med_r1_fast_final, 1);
  assert.equal(getItem('med_r1_fast_final')?.sellPrice, 135);
  assert.equal(getItem('med_r1_fast_final')?.useEffect, null);

  // 7) gad_f1_base / gad_e1_base の1段階短縮リビルドおよび変異生成
  state.sold.gad_f1_base = 60;
  state.sold.gad_e1_base = 60;
  state.inv = { gad_f1_base: 6, gad_e1_base: 6 };

  const gadF1Normal = rebuildItem(state, 'gad_f1_base', 1, false, createSequenceRng([0.0, 0.99]));
  assert.equal(gadF1Normal.normalCount, 1);
  assert.equal(state.inv.gad_f1_final, 1);

  const gadF1Mut = rebuildItem(state, 'gad_f1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(gadF1Mut.mutationCount, 1);
  assert.equal(state.inv.gad_f1_mut, 1);

  const gadE1Normal = rebuildItem(state, 'gad_e1_base', 1, false, createSequenceRng([0.0, 0.99]));
  assert.equal(gadE1Normal.normalCount, 1);
  assert.equal(state.inv.gad_e1_final, 1);

  const gadE1Mut = rebuildItem(state, 'gad_e1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(gadE1Mut.mutationCount, 1);
  assert.equal(state.inv.gad_e1_mut, 1);

  // 8) f1 深層スキャンで gad + deepMidChance を引いても null にならず gad_f1_final にフォールバックすること
  const gadDeepRoll = rollSalvageRewardWithQty(
    state,
    'f1',
    'deep',
    createSequenceRng([0.9, 0.0, 0.0])
  );
  assert.ok(gadDeepRoll);
  assert.equal(gadDeepRoll.itemId, 'gad_f1_final');
  assert.equal(gadDeepRoll.qty, SALVAGE_CONFIG.zones.f1.deepQtyRange[0]);
});

// ===========================================================================
// 24. 初期分岐ルートの基礎変異率引き上げ（案A）
// ===========================================================================
test('初期分岐ルートの基礎変異率: 分岐ルートは30%/20%、通常変異は5%、mutOff時は一律5%', () => {
  const state = createDefaultState();

  // 初期状態（scan=0, techMutation=0, mutOff=false）
  assert.ok(Math.abs(getMutationProbability(state, 'food_p1_base') - 0.3) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'food_f2_base') - 0.3) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'med_r1_base') - 0.2) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'med_p1_mid') - 0.05) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'food_d1_mid') - 0.05) < 1e-9);

  // スキャナーLv・techMutation が加算されること
  state.lv.scan = 2; // +10%
  state.tpLv.techMutation = 3; // +3%
  assert.ok(Math.abs(getMutationProbability(state, 'food_p1_base') - 0.43) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'food_f2_base') - 0.43) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'med_r1_base') - 0.33) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'med_p1_mid') - 0.18) < 1e-9);

  // state.mutOff = true のときは一律 baseMutationRate (0.05) に抑えられること
  state.mutOff = true;
  assert.ok(Math.abs(getMutationProbability(state, 'food_p1_base') - REBUILD_CONFIG.baseMutationRate) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'food_f2_base') - REBUILD_CONFIG.baseMutationRate) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'med_r1_base') - REBUILD_CONFIG.baseMutationRate) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(state, 'med_p1_mid') - REBUILD_CONFIG.baseMutationRate) < 1e-9);
});

// ===========================================================================
// 25. 累計リビルド5回ごとに自動で +1 TP 獲得
// ===========================================================================
test('リビルド熟練ボーナス: 累計リビルド5回ごとに自動で+1 TP獲得（失敗・変異含む＆まとめ買い対応）', () => {
  const state = createDefaultState();
  state.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  state.en = 500;
  state.tp = 5;
  state.totalRebuilds = 8;
  state.inv.food_r1_base = 100;

  assert.equal(REBUILD_CONFIG.tpRewardEveryRebuilds, 5);
  assert.equal(REBUILD_CONFIG.tpRewardAmount, 1);

  // 8 -> 9回: まだ5の倍数未達
  const r9 = rebuildItem(state, 'food_r1_base', 1, false, createSequenceRng([0.0]));
  assert.equal(r9.ok, true);
  assert.equal(state.totalRebuilds, 9);
  assert.equal(state.tp, 5);
  assert.doesNotMatch(r9.toast ?? '', /TP \+/);

  // 9 -> 10回（失敗でもカウント＆+1 TP）
  const r10 = rebuildItem(state, 'food_r1_base', 1, false, createSequenceRng([0.99]));
  assert.equal(r10.ok, true);
  assert.equal(r10.failCount, 1);
  assert.equal(state.totalRebuilds, 10);
  assert.equal(state.tp, 6);
  assert.match(r10.toast ?? '', /TP \+1/);
  assert.ok(
    state.log.some((entry) => entry.t.includes('リビルド熟練ボーナス: TP +1（累計リビルド 10回'))
  );

  // まとめて15回（10 -> 25回）で15,20,25を3回跨ぐので+3、25 -> 41で30,35,40を3回跨ぐので+3
  const rBatch1 = rebuildItem(state, 'food_r1_base', 15, false, () => 0.0);
  assert.equal(rBatch1.ok, true);
  assert.equal(state.totalRebuilds, 25);
  assert.equal(state.tp, 9);
  assert.match(rBatch1.toast ?? '', /TP \+3/);

  const rBatch2 = rebuildItem(state, 'food_r1_base', 16, false, () => 0.0);
  assert.equal(rBatch2.ok, true);
  assert.equal(state.totalRebuilds, 41);
  assert.equal(state.tp, 12);
  assert.match(rBatch2.toast ?? '', /TP \+3/);
});

// ===========================================================================
// 26. ゲート修復パーツ納品可能コールアウト & 改名アイテム整合
// ===========================================================================
test('ゲート修復進捗: 納品可能パーツ所持時の「納品可能」コールアウトと修復可能優先を検証', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.cr = 0;

  // 何も持っていないときは callout なし
  const noneProgress = getGateRepairProgress(state);
  assert.equal(noneProgress.callout, null);
  assert.equal(noneProgress.calloutTone, null);

  // 資金・全パーツ未達だが納品可能パーツを1個所持 -> 「納品可能」(subtle)
  state.inv.gad_r1_mid = 1;
  const deliverableProgress = getGateRepairProgress(state);
  assert.equal(deliverableProgress.ready, false);
  assert.equal(deliverableProgress.callout, '納品可能');
  assert.equal(deliverableProgress.calloutTone, 'subtle');

  // 全条件達成時は「修復可能!」が優先される
  state.cr = GATE_STAGES[0].cost;
  state.inv.food_r1_mid = 5;
  state.inv.gad_r1_mid = 5;
  const readyProgress = getGateRepairProgress(state);
  assert.equal(readyProgress.ready, true);
  assert.equal(readyProgress.callout, '修復可能!');
  assert.equal(readyProgress.calloutTone, 'default');

  // 改名されたゲート修復素材名の整合確認
  assert.equal(getItem('gad_r1_mid')?.name, '再生パワーパック');
  assert.equal(getItem('arm_f1_mid')?.name, '改造プラズマカッター');
  assert.equal(getItem('gad_d2_base')?.name, '軍用リアクターセル');
  assert.equal(getItem('med_d1_base')?.name, '試作ナノ培養液');
  assert.equal(getItem('med_d1_mid')?.name, '濃縮ナノリペア血清');
  assert.equal(getItem('med_r2_base')?.name, '未精製チューン原液');
  assert.equal(getItem('med_r2_mid')?.name, '精密チューン触媒液');
  assert.equal(getItem('arm_r2_base')?.name, '違法改造バリア素子');
  assert.equal(getItem('arm_r2_mid')?.name, '位相シフトバリア膜');
  assert.equal(getItem('med_f3_base')?.name, '位相安定の星屑結晶');
  assert.equal(getItem('arm_f3_base')?.name, '遺跡のイージス合金片');
});

test('自動陳列保護: 未納品ゲート素材・f3鍵素材を保護し、納品後と変異確保後に解除する', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.inv.food_r1_mid = 5;

  assert.equal(isProtectedFromAutoShelf(state, 'food_r1_mid'), true);
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  assert.equal(isProtectedFromAutoShelf(state, 'food_r1_mid'), false);

  assert.equal(isProtectedFromAutoShelf(state, 'food_f3_mut'), true);
  state.sold.food_f3_mid = SUPPLY_CONFIG.rebuildUnlockSold;
  assert.equal(isProtectedFromAutoShelf(state, 'food_f3_mid'), true);
  state.inv.food_f3_mut = 1;
  assert.equal(isProtectedFromAutoShelf(state, 'food_f3_mid'), false);

  assert.equal(setShelfSlot(state, 0, 'food_f3_mut').ok, true);
  assert.equal(state.shelf[0].id, 'food_f3_mut');
  assert.equal(isProtectedFromAutoShelf(state, 'food_f3_mut'), true);

  const deliveredMutationState = createDefaultState();
  deliveredMutationState.debt = 0;
  deliveredMutationState.debtCleared = true;
  deliveredMutationState.gateStage = 4;
  deliveredMutationState.sold.food_f3_base = SUPPLY_CONFIG.rebuildUnlockSold;
  deliveredMutationState.inv.food_f3_mut = 1;
  assert.equal(isProtectedFromAutoShelf(deliveredMutationState, 'food_f3_base'), false);
  assert.equal(deliverGateRepairPart(deliveredMutationState, 0).ok, true);
  assert.equal(isProtectedFromAutoShelf(deliveredMutationState, 'food_f3_base'), false);
});

test('自動陳列保護: ドローン補充と利益優先編成は保護品を選ばず、倉庫不足時は変更しない', () => {
  const restockState = createDefaultState();
  restockState.debt = 0;
  restockState.debtCleared = true;
  restockState.lv.drone = 1;
  restockState.shelf[0] = { id: 'food_g_base', q: 0 };
  restockState.inv.food_r1_mid = 5;
  assert.equal(tryDroneRestockSlot(restockState, restockState.shelf[0]), false);
  assert.equal(restockState.shelf[0].id, 'food_g_base');
  restockState.inv.gad_g_base = 1;
  assert.equal(tryDroneRestockSlot(restockState, restockState.shelf[0]), true);
  assert.equal(restockState.shelf[0].id, 'gad_g_base');

  const arrangeState = createDefaultState();
  arrangeState.debt = 0;
  arrangeState.debtCleared = true;
  arrangeState.lv.drone = 2;
  for (const slot of arrangeState.shelf) {
    slot.id = null;
    slot.q = 0;
  }
  arrangeState.inv.food_r1_mid = 5;
  arrangeState.inv.food_g_base = 2;
  assert.equal(autoArrangeShelves(arrangeState).ok, true);
  assert.equal(arrangeState.shelf.some((slot) => slot.id === 'food_r1_mid'), false);
  assert.equal(arrangeState.inv.food_r1_mid, 5);
  assert.ok(arrangeState.shelf.some((slot) => slot.id === 'food_g_base'));

  const protectedOnlyState = createDefaultState();
  protectedOnlyState.debt = 0;
  protectedOnlyState.debtCleared = true;
  protectedOnlyState.lv.drone = 2;
  for (const slot of protectedOnlyState.shelf) {
    slot.id = null;
    slot.q = 0;
  }
  protectedOnlyState.inv.food_r1_mid = 5;
  assert.equal(autoArrangeShelves(protectedOnlyState).ok, true);
  assert.ok(protectedOnlyState.shelf.every((slot) => slot.id === null));
  assert.equal(protectedOnlyState.inv.food_r1_mid, 5);

  const fullStorageState = createDefaultState();
  fullStorageState.debt = 0;
  fullStorageState.debtCleared = true;
  fullStorageState.lv.drone = 2;
  for (const slot of fullStorageState.shelf) {
    slot.id = null;
    slot.q = 0;
  }
  for (const genre of ['food', 'med', 'gad', 'arm'] as const) {
    for (const tier of ['base', 'mid'] as const) {
      const itemId = `${genre}_f3_${tier}`;
      fullStorageState.sold[itemId] = SUPPLY_CONFIG.rebuildUnlockSold;
      fullStorageState.inv[itemId] = 1;
    }
  }
  fullStorageState.shelf[0] = { id: 'food_r1_mid', q: 5 };
  const shelfBeforeArrange = structuredClone(fullStorageState.shelf);
  const inventoryBeforeArrange = structuredClone(fullStorageState.inv);
  const arrangeResult = autoArrangeShelves(fullStorageState);
  assert.equal(arrangeResult.ok, false);
  assert.deepEqual(fullStorageState.shelf, shelfBeforeArrange);
  assert.deepEqual(fullStorageState.inv, inventoryBeforeArrange);
});

// ===========================================================================
// 27. リビルド必要素材数の難度・販売数・加工技術軽減 & ゲート修復資金
// ===========================================================================
test('リビルド必要素材数: 難度別基礎個数・販売数(100/300)・加工技術(Lv15/30)・最小1個クランプ', () => {
  const state = createDefaultState();

  // 難度1..5の基礎個数: 2 / 2 / 3 / 3 / 4
  assert.equal(getRebuildCost(state, 'food_g_base'), 2); // 難度1
  assert.equal(getRebuildCost(state, 'food_r1_base'), 2); // 難度2
  assert.equal(getRebuildCost(state, 'food_r1_mid'), 3); // 難度3
  assert.equal(getRebuildCost(state, 'food_r2_base'), 3); // 難度4
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 4); // 難度5

  // 難度5 (基礎4個): 販売100/300 + techCraft Lv15/30 で段階的に 4 -> 3 -> 2 -> 1
  state.sold.med_r2_mid = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 3);
  state.sold.med_r2_mid = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 2);
  state.tpLv.techCraft = 14;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 2);
  state.tpLv.techCraft = 15;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 1);
  state.tpLv.techCraft = 29;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 1);
  state.tpLv.techCraft = 30;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 1);

  // 最小1個クランプ（難度1で全軽減を重ねても1未満にならない）
  state.sold.food_g_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getRebuildCost(state, 'food_g_base'), 1);
  state.tpLv.techCraft = 0;
  state.sold.food_g_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getRebuildCost(state, 'food_g_base'), 1);

  // techCraft のみでも軽減されること
  state.sold.food_r2_base = 0;
  state.tpLv.techCraft = 15;
  assert.equal(getRebuildCost(state, 'food_r2_base'), 2);
  state.tpLv.techCraft = 30;
  assert.equal(getRebuildCost(state, 'food_r2_base'), 1);
});

test('getNextRebuildCostReductionBySold & マイルストーン通知: 動的文言・下限1個時の重複抑制', () => {
  const state = createDefaultState();

  // リビルド不可商品は null
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_r1_final'), null);

  // 難度1 (food_g_base): 15 -> 100 で1個化、100到達済みまたはtechCraft15到達済みは null
  state.sold.food_g_base = 15;
  assert.deepEqual(getNextRebuildCostReductionBySold(state, 'food_g_base'), {
    remainingSold: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 15,
    nextCost: 1,
  });
  state.sold.food_g_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_g_base'), null);

  state.sold.food_g_base = 15;
  state.tpLv.techCraft = 15;
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_g_base'), null);

  // 難度4 (food_r2_base): techCraft=0 では 15->100(2個化), 100->300(1個化), 300->null
  state.tpLv.techCraft = 0;
  state.sold.food_r2_base = 15;
  assert.deepEqual(getNextRebuildCostReductionBySold(state, 'food_r2_base'), {
    remainingSold: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 15,
    nextCost: 2,
  });
  assert.equal(getItemAnalysisProgress(state, 'food_r2_base').nextGoal, '朝イチ自動仕入れ解放');

  state.sold.food_r2_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.deepEqual(getNextRebuildCostReductionBySold(state, 'food_r2_base'), {
    remainingSold: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
    nextCost: 1,
  });
  state.sold.food_r2_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_r2_base'), null);

  // 難度5 (med_r2_mid): 100->300 で次段階、300到達後は販売軽減なしなので null
  state.sold.med_r2_mid = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.deepEqual(getNextRebuildCostReductionBySold(state, 'med_r2_mid'), {
    remainingSold: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
    nextCost: 2,
  });
  state.sold.med_r2_mid = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getNextRebuildCostReductionBySold(state, 'med_r2_mid'), null);

  // すでに下限1個（難度1 + techCraft=15）のとき、100個到達で素材減少ログ・通知を出さない
  const clampedState = createDefaultState();
  clampedState.tpLv.techCraft = 15;
  clampedState.shelf[0] = { id: 'food_g_base', q: 2 };
  clampedState.sold.food_g_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 1;
  const noticesAt150: ItemUnlockNotice[] = [];
  assert.equal(
    processCustomer(clampedState, () => 0, (n) => noticesAt150.push(n)),
    true
  );
  assert.equal(noticesAt150.length, 0);
  assert.equal(clampedState.log.some((l) => l.t.includes('加工最適化')), false);

  // 300個到達時も下限1個なら必要素材減少の併記なし
  clampedState.shelf[0] = { id: 'food_g_base', q: 1 };
  clampedState.sold.food_g_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - 1;
  const noticesAt300: ItemUnlockNotice[] = [];
  assert.equal(
    processCustomer(clampedState, () => 0, (n) => noticesAt300.push(n)),
    true
  );
  assert.equal(noticesAt300.length, 1);
  assert.equal(noticesAt300[0]?.lines.some((l) => l.includes('必要素材')), false);
  assert.equal(
    clampedState.log.some((l) => l.t.includes('完全解析完了') && !l.t.includes('必要素材')),
    true
  );
});

test('ゲート修復Stage1..5の費用 & TP加工技術説明文の検証', () => {
  assert.deepEqual(GATE_STAGES.map((stage) => stage.cost), [20000, 35000, 120000, 200000, 1000000]);

  const craftUpgrade = getTpUpgrade('techCraft');
  assert.equal(
    craftUpgrade?.description,
    '全リビルド成功率 +2% / Lv（Lv15・Lv30で必要素材 -1個）'
  );
});

test('buildOwnerGateHintLine: 5パターン（資金＋パーツ / パーツのみ / 資金のみ / 準備完了 / Stage 5 完了）を検証', () => {
  // 1) 資金＋パーツ
  const bothLine = buildOwnerGateHintLine(
    {
      gateStage: 0,
      remainingCr: 27000,
      remainingParts: [
        { name: '港の焼きクラッカー', remaining: 3 },
        { name: '再生パワーパック', remaining: 5 },
      ],
    },
    0
  );
  assert.equal(
    bothLine,
    '次は外縁ビーコンの修復だ。残りは27,000 CRと、港の焼きクラッカー×3・再生パワーパック×5だな。'
  );

  // 2) パーツのみ
  const partsOnlyLine = buildOwnerGateHintLine(
    {
      gateStage: 1,
      remainingCr: 0,
      remainingParts: [{ name: '復刻コンビーフ缶', remaining: 4 }],
    },
    1
  );
  assert.equal(
    partsOnlyLine,
    '残るパーツは復刻コンビーフ缶×4だ。これを揃えて大型旅客ドックの再生を進めよう。'
  );

  // 3) 資金のみ
  const crOnlyLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 500000,
      remainingParts: [{ name: '艦載用サブリアクター', remaining: 0 }],
    },
    0
  );
  assert.equal(
    crOnlyLine,
    '必要なパーツはもう揃ってるな。主動力コンデンサの置換には、あと500,000 CRだ。'
  );

  // 4) 準備完了
  const readyLine = buildOwnerGateHintLine(
    {
      gateStage: 3,
      remainingCr: 0,
      remainingParts: [],
    },
    0
  );
  assert.equal(readyLine, '資金もパーツも揃ったな。位相制御リングの再構築、いつでもいけるぞ。');

  // 5) Stage 5 完了
  const stage5Line0 = buildOwnerGateHintLine({ gateStage: 5 }, 0);
  const stage5Line1 = buildOwnerGateHintLine({ gateStage: 5 }, 1);
  const stage5Line2 = buildOwnerGateHintLine({ gateStage: 5 }, 2);
  assert.equal(
    stage5Line0,
    '星間ゲートの修復はもう済んでるな。あとは好きなように店を回して、思う存分やっていこう。'
  );
  assert.equal(
    stage5Line1,
    'ゲートは再起動したし、やるべき納品はもう残ってねえ。今日も自分のペースで店を開けよう。'
  );
  assert.equal(
    stage5Line2,
    'ゲートの仕事はやり切ったな。これからは好きなように営業を続けていこう。'
  );
});

// ===========================================================================
// 28. 倉庫並び順・整頓 / TP強化可能判定 / 朝OFF遅延掃除 / 行商掘り出し物 /
//     店主つぶやき未登録素材ヒント / リアクター段階EN / ドローン統合＆ロック
// ===========================================================================
test('倉庫の並び順維持・getWarehouseItemIds・sortWarehouseInventory', () => {
  const state = createDefaultState();
  state.cr = 100000;

  // 空倉庫時は sortWarehouseInventory が { ok: false }
  assert.deepEqual(getWarehouseItemIds(state), []);
  assert.equal(sortWarehouseInventory(state).ok, false);

  // 新規アイテムは末尾追加、既存加算は位置維持
  assert.equal(grantItemWithDestination(state, 'gad_r1_base', 2).ok, true);
  assert.equal(grantItemWithDestination(state, 'food_r1_mid', 1).ok, true);
  assert.equal(grantItemWithDestination(state, 'arm_r1_base', 3).ok, true);
  assert.equal(grantItemWithDestination(state, 'food_r1_base', 4).ok, true);
  assert.equal(grantItemWithDestination(state, 'gad_r1_base', 5).ok, true); // 既存加算で位置維持
  assert.deepEqual(getWarehouseItemIds(state), [
    'gad_r1_base',
    'food_r1_mid',
    'arm_r1_base',
    'food_r1_base',
  ]);
  assert.equal(state.inv.gad_r1_base, 7);

  // 在庫0・朝ONのアイテムも含めてジャンル順(food→med→arm→gad)・図鑑順に整頓される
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

test('ソーラーパック75EN & shouldShowTpUpgradeCallout & deferZeroCleanup', () => {
  // 1) gad_p1_final の給電量は 75 EN
  const enState = createDefaultState();
  enState.lv.reactor = 1; // max 160
  enState.en = 10;
  enState.inv.gad_p1_final = 1;
  assert.equal(useItem(enState, 'gad_p1_final', 'charge_en').ok, true);
  assert.equal(enState.en, 85);

  // 2) shouldShowTpUpgradeCallout: 未MAX最大コスト * 5 で true、全MAXで false
  const tpState = createDefaultState();
  // 初期Lv0で未MAX最大コストは techMutation (30) -> 30 * 5 = 150
  tpState.tp = 149;
  assert.equal(shouldShowTpUpgradeCallout(tpState), false);
  tpState.tp = 150;
  assert.equal(shouldShowTpUpgradeCallout(tpState), true);

  // techMutation を MAX にすると次の最大は techReputation (20) -> 20 * 5 = 100
  tpState.tpLv.techMutation = TP_UPGRADES.find((u) => u.id === 'techMutation')!.maxLevel;
  tpState.tp = 99;
  assert.equal(shouldShowTpUpgradeCallout(tpState), false);
  tpState.tp = 100;
  assert.equal(shouldShowTpUpgradeCallout(tpState), true);

  // 全項目MAX時はどれだけTPがあっても false
  for (const upg of TP_UPGRADES) {
    tpState.tpLv[upg.id] = upg.maxLevel;
  }
  tpState.tp = 99999;
  assert.equal(shouldShowTpUpgradeCallout(tpState), false);

  // 3) deferZeroCleanup: true 時は在庫0枠を維持し、モーダル閉じ時 cleanupZeroInventory で撤去
  const autoState = createDefaultState();
  autoState.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  autoState.autoMorning.food_r1_base = true;
  autoState.autoRealtime.food_r1_base = true;
  autoState.inv.food_r1_base = 0;

  assert.equal(toggleMorningAuto(autoState, 'food_r1_base', { deferZeroCleanup: true }).ok, true);
  assert.equal(hasStorageSlot(autoState, 'food_r1_base'), true);
  assert.equal(toggleRealtimeAuto(autoState, 'food_r1_base', { deferZeroCleanup: true }).ok, true);
  assert.equal(autoState.autoMorning.food_r1_base, false);
  assert.equal(autoState.autoRealtime.food_r1_base, false);
  assert.equal(hasStorageSlot(autoState, 'food_r1_base'), true);
  assert.equal(autoState.inv.food_r1_base, 0);

  cleanupZeroInventory(autoState);
  assert.equal(hasStorageSlot(autoState, 'food_r1_base'), false);
});

test('定期行商の周期・掘り出し物在庫(3..7)＆価格上限保証', () => {
  assert.deepEqual(TRADER_CONFIG.bargainStockRange, { min: 3, max: 7 });
  assert.equal(GATE_STAGES[0].rewardSummary.includes('10日→8日'), true);
  assert.equal(GATE_STAGES[1].rewardSummary.includes('8日→6日'), true);
  assert.equal(GATE_STAGES[1].rewardSummary.includes('自動陳列Lv2'), false);
  assert.equal(GATE_STAGES[3].rewardSummary.includes('6日→5日'), true);
  assert.equal(getStoryBeat('gate_stage_2').hint.includes('自動陳列Lv2'), false);
  assert.equal(getStoryBeat('gate_stage_4').hint.includes('5日周期'), true);

  for (const roll of [0, 0.5, 0.9999]) {
    const state = createDefaultState();
    state.debt = 0;
    state.debtCleared = true;
    state.gateStage = 3;
    state.traderBeacon = true;
    state.day = 10;
    state.trader.nextArrivalDay = 10;
    refreshTraderForDay(state, () => roll);

    assert.ok(state.trader.bargainIds.length >= 1);
    for (const bargainId of state.trader.bargainIds) {
      const stock = state.trader.stock[bargainId] ?? 0;
      const price = state.trader.prices[bargainId] ?? 0;
      const item = getItem(bargainId)!;
      const baseBuyPrice =
        item.buyPrice > 0
          ? item.buyPrice
          : Math.max(1, Math.round(item.sellPrice * SUPPLY_CONFIG.normalBuyPriceRate));

      assert.ok(stock >= 3 && stock <= 7, `bargain stock ${stock} out of [3, 7]`);
      assert.ok(price >= 1 && price <= baseBuyPrice, `bargain price ${price} > baseBuyPrice ${baseBuyPrice}`);
    }
  }
});

test('店主のつぶやき: getRootBaseItemForGatePart・未登録基礎素材の入手ルートヒント表示', () => {
  // 大元の基礎素材を辿る
  assert.equal(getRootBaseItemForGatePart('food_r1_mid')?.id, 'food_r1_base');
  assert.equal(getRootBaseItemForGatePart('gad_d2_final')?.id, 'gad_d2_base');
  assert.equal(getRootBaseItemForGatePart('food_f3_mut')?.id, 'food_f3_base');
  assert.equal(getRootBaseItemForGatePart('food_r1_base')?.id, 'food_r1_base');
  assert.equal(getRootBaseItemForGatePart('unknown_item_id'), null);

  // 借金中は空配列
  const state = createDefaultState();
  assert.deepEqual(getUndiscoveredGatePartSourceHints(state), []);

  // Stage 0 -> 1: food_r1_base / gad_r1_base 未登録なら「辺境ジャンク屋」（重複排除）
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  assert.deepEqual(getUndiscoveredGatePartSourceHints(state), ['辺境ジャンク屋']);
  state.disc.food_r1_base = 1;
  assert.deepEqual(getUndiscoveredGatePartSourceHints(state), ['辺境ジャンク屋']);
  state.disc.gad_r1_base = 1;
  assert.deepEqual(getUndiscoveredGatePartSourceHints(state), []);

  // Stage 2 -> 3: 軌道軍需払い下げデポ・バイオ・メディカル商会（納品済みパーツは除外・未登録アイテム名非露出）
  state.gateStage = 2;
  assert.deepEqual(getUndiscoveredGatePartSourceHints(state), [
    '軌道軍需払い下げデポ',
    'バイオ・メディカル商会',
  ]);
  const multiHintLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 120000,
      remainingParts: [
        { name: '艦載用サブリアクター', remaining: 7 },
        { name: '医療用ナノマシン液', remaining: 7 },
      ],
      undiscoveredSourceHints: getUndiscoveredGatePartSourceHints(state),
    },
    0
  );
  assert.match(multiHintLine, /素材は「軌道軍需払い下げデポ」・「バイオ・メディカル商会」で手に入りそうだ。$/);
  assert.doesNotMatch(multiHintLine, /試作ナノ培養液|簡易/);

  // 1つ目のパーツを納品完了すると2つ目のヒントのみになる
  state.gateRepair.partsDelivered = [7, 0];
  assert.deepEqual(getUndiscoveredGatePartSourceHints(state), ['バイオ・メディカル商会']);
  const singleHintLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 120000,
      remainingParts: [{ name: '医療用ナノマシン液', remaining: 7 }],
      undiscoveredSourceHints: getUndiscoveredGatePartSourceHints(state),
    },
    0
  );
  assert.match(singleHintLine, /素材はバイオ・メディカル商会で手に入りそうだ。$/);

  // Stage 4 -> 5: f3 変異パーツの大元はサルベージ（深宙域）
  state.gateStage = 4;
  state.gateRepair = { creditsPaid: 0, partsDelivered: [] };
  assert.deepEqual(getUndiscoveredGatePartSourceHints(state), ['サルベージ（深宙域）']);
});

test('工房リアクターの段階的EN獲得（+60/+70/+80/+90/+100, 最大500）', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((lv) => getReactorEnergyBonus(lv)),
    [0, 60, 130, 210, 300, 400]
  );

  const state = createDefaultState();
  state.cr = 5000000;
  const expectedMaxByLv = [160, 230, 310, 400, 500];
  const expectedGains = [60, 70, 80, 90, 100];

  for (let i = 0; i < expectedGains.length; i += 1) {
    const prevEn = state.en;
    assert.equal(upgradeFacility(state, 'reactor').ok, true);
    assert.equal(state.lv.reactor, i + 1);
    assert.equal(getDailyEnergyMax(state), expectedMaxByLv[i]);
    assert.equal(state.en, prevEn + expectedGains[i]);
  }
  assert.equal(upgradeFacility(state, 'reactor').ok, false);

  const reactorDesc = FACILITIES.find((f) => f.id === 'reactor')?.description ?? '';
  assert.equal(reactorDesc, '最大EN+60〜100/Lv（初期100→最大500）');
});

test('自動陳列ドローン（Lv1統合・20000CR・借金完済後解放・倉庫自動陳列ロック）', () => {
  assert.deepEqual(FACILITY_COSTS.drone, [20000]);

  const state = createDefaultState();
  state.cr = 50000;
  // 借金返済中はロック
  assert.equal(isFacilityLevelUnlocked(state, 'drone', 1), false);
  const lockedUpgrade = upgradeFacility(state, 'drone');
  assert.equal(lockedUpgrade.ok, false);
  assert.equal(lockedUpgrade.toast, '借金完済で解放されます');

  // 借金完済で解放・20,000 CRでLv1購入・Lv2は存在しない
  state.debt = 0;
  state.debtCleared = true;
  assert.equal(isFacilityLevelUnlocked(state, 'drone', 1), true);
  assert.equal(upgradeFacility(state, 'drone').ok, true);
  assert.equal(state.cr, 30000);
  assert.equal(state.lv.drone, 1);
  assert.equal(upgradeFacility(state, 'drone').ok, false);

  // normalizeState: 旧 lv.drone=2 は 1 へクランプ、autoShelfLock も正規化
  const normalized = normalizeState({
    debt: 0,
    debtCleared: true,
    lv: { drone: 2 },
    autoShelfLock: { food_r1_base: true, med_r1_base: false, invalid_id: true },
  });
  assert.equal(normalized.lv.drone, 1);
  assert.deepEqual(normalized.autoShelfLock, { food_r1_base: true });

  // toggleAutoShelfLock と保護挙動（自動補充・自動編成の両方）
  const lockState = createDefaultState();
  lockState.debt = 0;
  lockState.debtCleared = true;
  lockState.lv.drone = 1;
  lockState.inv = {
    food_r2_final: 5, // 高スコアだがロック対象
    food_g_base: 5,
  };
  assert.equal(toggleAutoShelfLock(lockState, 'unknown_id').ok, false);
  assert.equal(toggleAutoShelfLock(lockState, 'food_r2_final').ok, true);
  assert.equal(lockState.autoShelfLock.food_r2_final, true);
  assert.equal(isProtectedFromAutoShelf(lockState, 'food_r2_final'), true);

  // 1) tryDroneRestockSlot はロック品を倉庫から選ばない（Lv1から利益優先）
  lockState.shelf[0] = { id: 'med_g_base', q: 0 };
  assert.equal(tryDroneRestockSlot(lockState, lockState.shelf[0]), true);
  assert.equal(lockState.shelf[0].id, 'food_g_base');

  // 2) autoArrangeShelves は Lv1 で解放され、ロック品を倉庫に残す
  assert.equal(autoArrangeShelves(lockState).ok, true);
  assert.equal(lockState.shelf.some((s) => s.id === 'food_r2_final'), false);
  assert.equal(lockState.inv.food_r2_final, 5);

  // 3) ロック解除で保護が外れ、autoArrangeShelves で棚に上がる
  assert.equal(toggleAutoShelfLock(lockState, 'food_r2_final').ok, true);
  assert.equal('food_r2_final' in lockState.autoShelfLock, false);
  assert.equal(isProtectedFromAutoShelf(lockState, 'food_r2_final'), false);
  assert.equal(autoArrangeShelves(lockState).ok, true);
  assert.equal(lockState.shelf.some((s) => s.id === 'food_r2_final'), true);

  // Lv0 では autoArrangeShelves 不可
  lockState.lv.drone = 0;
  const blockedArrange = autoArrangeShelves(lockState);
  assert.equal(blockedArrange.ok, false);
  assert.equal(blockedArrange.toast, '利益優先の自動編成は自動陳列ドローンで解放されます');
});

