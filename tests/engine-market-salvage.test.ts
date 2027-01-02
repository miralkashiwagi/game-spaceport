import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_PRODUCER_DEBT_MAX_COUNT,
  BUSTLE_CONFIG,
  FACILITY_COSTS,
  GATE_STAGES,
  MARKET_STOCK_CONFIG,
  NEWS_CONFIG,
  SALVAGE_CONFIG,
  SCRAP_PRODUCER_MAX_COUNT,
  SHELF_STREAK_CONFIG,
  SHOP_CONFIG,
  SUPPLY_CONFIG,
  TRADER_CONFIG,
} from '../src/config/balance.ts';
import { GENRES, ITEMS, NEWS_EVENTS, getAutoProducer, getItem, getNews } from '../src/data/registry.ts';
import {
  buyAutoProducer,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  cancelSalvage,
  changeSalvagePolicy,
  changeSalvageTarget,
  deliverGateRepairPart,
  dispatchSalvage,
  installTraderBeacon,
  removeShelfSlot,
  repairGateStage,
  repayDebt,
  setShelfSlot,
  toggleAutoProducer,
  toggleSalvageAutoDispatch,
  tryMorningAutoOrderSlot,
  tryMorningAutoOrderStorageItem,
  tryRealtimeAutoOrderSlot,
  unlockShop,
  upgradeFacility,
  useItem,
} from '../src/engine/actions.ts';
import {
  resolveArrivingSalvage,
  rollSalvageRewardWithQty,
  runMorningAutoSalvageDispatch,
} from '../src/engine/salvage.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canCancelSalvageMission,
  getAutoProducerMaxCount,
  getAutoProducerPrice,
  getBaseCustomerCount,
  getBoomDaysLeft,
  getBustle,
  getBustleBuyProbBonus,
  getBustleCustomerMultiplier,
  getCurrentPrice,
  getCurrentSalvageDispatchCost,
  getCurrentTraderPrice,
  getDayFoodBuyProbBonus,
  getDayFoodCustomerBonus,
  getEffectiveAutoBuyPrice,
  getEffectiveDemand,
  getEligibleNewsEvents,
  getEmptyShelfSlotCount,
  getMarketDailyStock,
  getMarketStock,
  getMaxPurchaseQtyForItem,
  getNewsCustomerMultiplier,
  getNewsDemandMultiplier,
  getNonBoomBaseCustomerCount,
  getRebuildEnergyCost,
  getSalvageBaseItemCount,
  getSalvageCancelRefund,
  getSalvageLevel,
  getSalvageMaxSlots,
  getSalvageQtyRange,
  getShopItems,
  getStorageCapacity,
  getStorageUsed,
  getTraderCycleDays,
  isAutoProducerUnlocked,
  isBustleBoomActive,
  isDayFoodBuffMaxed,
  isNewsEffectActive,
  isNewsEligibleForState,
  isRebuildEnergyReduced,
  isSalvageZoneUnlocked,
  isShopUnlocked,
  isTraderInPort,
} from '../src/engine/selectors.ts';
import { refreshMarketStockForDay, refreshTraderForDay } from '../src/engine/shops.ts';
import {
  advanceNewsState,
  createRuntimeState,
  finishBusinessDay,
  processCustomer,
  skipBusinessDay,
  startBusinessDay,
  stepBusinessTick,
} from '../src/engine/simulation.ts';
import { createDefaultState, normalizeState } from '../src/engine/state.ts';
import type { GateStage } from '../src/types.ts';
import { createSequenceRng, fillShelfAndStorage } from './helpers.ts';

// ===========================================================================
// 1. 店舗契約・市場在庫・定期行商
// ===========================================================================
test('店舗契約・定期行商: 契約と入荷、ビーコン周期短縮、周期丸め、掘り出し物在庫/価格上限', () => {
  const state = createDefaultState();
  state.cr = 1000000;

  assert.equal(isShopUnlocked(state, 'junk'), true);
  assert.equal(isShopUnlocked(state, 'bio'), false);
  assert.equal(canBuyFromMarket(state, 'food_d1_base'), false);
  assert.equal(getMarketStock(state, 'food_d1_base'), 0);

  const bioCost = SHOP_CONFIG.find((s) => s.id === 'bio')!.unlockCost;
  const crBeforeBio = state.cr;
  assert.equal(unlockShop(state, 'bio').ok, true);
  assert.equal(state.cr, crBeforeBio - bioCost);
  assert.equal(isShopUnlocked(state, 'bio'), true);
  assert.equal(canBuyFromMarket(state, 'food_d1_base'), true);
  assert.ok(getShopItems(state, 'bio').length > 0);
  const initialDailyStock = getMarketDailyStock(state);
  assert.equal(getMarketStock(state, 'food_d1_base'), initialDailyStock);

  // 在庫上限超え購入は拒否、上限以内なら購入して在庫減少
  const overRes = buyItem(state, 'food_d1_base', initialDailyStock + 50);
  assert.equal(overRes.ok, false);
  assert.match(overRes.toast ?? '', new RegExp(`残り ${initialDailyStock}個`));
  assert.equal(buyItem(state, 'food_d1_base', initialDailyStock).ok, true);
  assert.equal(state.inv.food_d1_base, initialDailyStock);
  assert.equal(getMarketStock(state, 'food_d1_base'), 0);

  // ビーコン設置 & 周期確認
  const crBeforeBeacon = state.cr;
  assert.equal(installTraderBeacon(state).ok, true);
  assert.equal(state.cr, crBeforeBeacon - TRADER_CONFIG.beaconCost);
  assert.equal(state.traderBeacon, true);
  assert.equal(state.trader.nextArrivalDay, 2);

  for (const stage of [0, 1, 2, 4] as const) {
    state.gateStage = stage;
    assert.equal(getTraderCycleDays(state), TRADER_CONFIG.cycleDaysByGateStage[stage]);
  }

  // 入港処理・e2解禁・e1+e2同時陳列
  state.gateStage = 0;
  state.day = 2;
  refreshTraderForDay(state, () => 0.1);
  assert.deepEqual(state.trader.activeRoutes, ['e1']);
  assert.equal(state.trader.nextArrivalDay, 2 + TRADER_CONFIG.cycleDaysByGateStage[0]);
  const stockedId = Object.keys(state.trader.stock)[0];
  assert.ok(stockedId);
  assert.equal(canBuyFromTrader(state, stockedId), true);
  assert.ok(getCurrentTraderPrice(state, stockedId) > 0);
  assert.equal(buyTraderItem(state, stockedId, 1).ok, true);

  state.gateStage = 2;
  state.day = 12;
  refreshTraderForDay(state, () => 0.1);
  assert.deepEqual(state.trader.activeRoutes, ['e2']);
  assert.equal(state.trader.nextArrivalDay, 12 + TRADER_CONFIG.cycleDaysByGateStage[2]);

  state.gateStage = 4;
  state.day = 18;
  refreshTraderForDay(state, () => 0.1);
  assert.deepEqual(state.trader.activeRoutes, ['e1', 'e2']);
  assert.equal(state.trader.route, 'e2');
  assert.equal(isTraderInPort(state), true);
  assert.equal(state.trader.nextArrivalDay, 18 + TRADER_CONFIG.cycleDaysByGateStage[4]);

  // C-4: normalizeTrader が trader.route を activeRoutes 末尾と一致させ、isTraderInPort が activeRoutes 基準で判定すること
  const normTailFromNull = normalizeState({
    traderBeacon: true,
    trader: { route: null, activeRoutes: ['e1', 'e2'], stock: { food_e1_base: 3 } },
  });
  assert.deepEqual(normTailFromNull.trader.activeRoutes, ['e1', 'e2']);
  assert.equal(normTailFromNull.trader.route, 'e2');
  assert.equal(isTraderInPort(normTailFromNull), true);

  const normTailFromHead = normalizeState({
    traderBeacon: true,
    trader: { route: 'e1', activeRoutes: ['e1', 'e2'], stock: { food_e1_base: 3 } },
  });
  assert.deepEqual(normTailFromHead.trader.activeRoutes, ['e1', 'e2']);
  assert.equal(normTailFromHead.trader.route, 'e2');

  const normLegacyRoute = normalizeState({
    traderBeacon: true,
    trader: { route: 'e1', activeRoutes: [], stock: { food_e1_base: 3 } },
  });
  assert.deepEqual(normLegacyRoute.trader.activeRoutes, ['e1']);
  assert.equal(normLegacyRoute.trader.route, 'e1');
  assert.equal(isTraderInPort(createDefaultState()), false);

  // ゲート修復による周期短縮時に trader.nextArrivalDay が新周期上限へ丸められる（短縮のみ・ビーコン未設置時は不変）
  const roundState = createDefaultState();
  roundState.debt = 0;
  roundState.debtCleared = true;
  roundState.gateStage = 0;
  roundState.day = 11;
  roundState.cr = 50000;
  roundState.traderBeacon = true;
  roundState.trader.nextArrivalDay = 20;
  roundState.inv.food_r1_mid = 5;
  roundState.inv.gad_r1_mid = 5;
  assert.equal(repairGateStage(roundState).ok, true);
  assert.equal(roundState.trader.nextArrivalDay, 11 + TRADER_CONFIG.cycleDaysByGateStage[1]);

  roundState.day = 15;
  roundState.cr = 200000;
  roundState.trader.nextArrivalDay = 17;
  roundState.inv.food_f1_mid = 5;
  roundState.inv.arm_f1_mid = 5;
  assert.equal(repairGateStage(roundState).ok, true);
  assert.equal(roundState.trader.nextArrivalDay, 17);

  roundState.gateStage = 3;
  roundState.day = 50;
  roundState.cr = 5000000;
  roundState.trader.nextArrivalDay = 56;
  roundState.inv.med_r2_final = 10;
  roundState.inv.arm_r2_final = 10;
  assert.equal(deliverGateRepairPart(roundState, 0).ok, true);
  assert.equal(repairGateStage(roundState).ok, true);
  assert.equal(roundState.trader.nextArrivalDay, 50 + TRADER_CONFIG.cycleDaysByGateStage[4]);

  const noBeacon = createDefaultState();
  noBeacon.debt = 0;
  noBeacon.debtCleared = true;
  noBeacon.cr = 50000;
  noBeacon.traderBeacon = false;
  noBeacon.trader.nextArrivalDay = 0;
  noBeacon.inv.food_r1_mid = 5;
  noBeacon.inv.gad_r1_mid = 5;
  assert.equal(repairGateStage(noBeacon).ok, true);
  assert.equal(noBeacon.trader.nextArrivalDay, 0);

  // 掘り出し物在庫(3..7)＆割引価格レンジ(70..85%)保証
  assert.deepEqual(TRADER_CONFIG.bargainStockRange, { min: 3, max: 7 });
  assert.deepEqual(TRADER_CONFIG.bargainBuyPriceRateRange, { min: 0.7, max: 0.85 });
  for (const roll of [0, 0.5, 0.9999]) {
    const bargainState = createDefaultState();
    bargainState.debt = 0;
    bargainState.debtCleared = true;
    bargainState.gateStage = 3;
    bargainState.traderBeacon = true;
    bargainState.day = 10;
    bargainState.trader.nextArrivalDay = 10;
    refreshTraderForDay(bargainState, () => roll);

    assert.ok(bargainState.trader.bargainIds.length >= 1);
    for (const bargainId of bargainState.trader.bargainIds) {
      const stock = bargainState.trader.stock[bargainId] ?? 0;
      const price = bargainState.trader.prices[bargainId] ?? 0;
      const item = getItem(bargainId)!;
      const baseBuyPrice =
        item.buyPrice > 0
          ? item.buyPrice
          : Math.max(1, Math.round(item.sellPrice * SUPPLY_CONFIG.normalBuyPriceRate));
      const minExpectedPrice = Math.min(baseBuyPrice, Math.max(1, Math.round(baseBuyPrice * 0.7)));
      const maxExpectedPrice = Math.min(baseBuyPrice, Math.max(1, Math.round(baseBuyPrice * 0.85)));
      assert.ok(stock >= 3 && stock <= 7, `bargain stock ${stock} out of [3, 7]`);
      assert.ok(
        price >= minExpectedPrice && price <= maxExpectedPrice,
        `bargain price ${price} out of [${minExpectedPrice}, ${maxExpectedPrice}]`
      );
    }
  }

  // 単便入港時（Stage 0: e1、Stage 2: e2）は通常枠4品確定かつ在庫 10..15
  assert.deepEqual(TRADER_CONFIG.stockByRoute.e1, { min: 10, max: 15 });
  assert.deepEqual(TRADER_CONFIG.stockByRoute.e2, { min: 10, max: 15 });
  for (const [stage, expectedRoute, arrivalCount] of [
    [0, 'e1', 0],
    [2, 'e2', 1],
  ] as const) {
    for (const roll of [0, 0.5, 0.9999]) {
      const singleState = createDefaultState();
      singleState.debt = 0;
      singleState.debtCleared = true;
      singleState.gateStage = stage;
      singleState.traderBeacon = true;
      singleState.day = 10;
      singleState.trader.nextArrivalDay = 10;
      singleState.trader.arrivalCount = arrivalCount;
      refreshTraderForDay(singleState, () => roll);

      assert.deepEqual(singleState.trader.activeRoutes, [expectedRoute]);
      const bargainSet = new Set(singleState.trader.bargainIds);
      const normalIds = Object.keys(singleState.trader.stock).filter((id) => !bargainSet.has(id));
      assert.equal(normalIds.length, TRADER_CONFIG.normalSlotCount);
      const stockRange = TRADER_CONFIG.stockByRoute[expectedRoute];
      for (const itemId of normalIds) {
        const item = getItem(itemId)!;
        assert.equal(item.route, expectedRoute);
        assert.equal(item.tier, 'base');
        const stock = singleState.trader.stock[itemId] ?? 0;
        assert.ok(
          stock >= stockRange.min && stock <= stockRange.max,
          `${expectedRoute} normal stock ${stock} out of [${stockRange.min}, ${stockRange.max}]`
        );
      }
    }
  }
});

test('常設市場の日次在庫: 定数・単調増加・正値、消費/売り切れ/翌朝補充、完済/修復加算、自動/卸別枠、正規化', () => {
  // 1) 定数整合・正値・段階成長チェック
  const progState = createDefaultState();
  assert.ok(MARKET_STOCK_CONFIG.debtRepayingDailyStock > 0);
  const debtStock = getMarketDailyStock(progState);
  assert.equal(debtStock, MARKET_STOCK_CONFIG.debtRepayingDailyStock);

  progState.debtCleared = true;
  const stages: readonly GateStage[] = [0, 1, 2, 3, 4, 5, 6];
  const stageStocks = stages.map((stage) => {
    progState.gateStage = stage;
    const stock = getMarketDailyStock(progState);
    assert.equal(stock, MARKET_STOCK_CONFIG.dailyStockByGateStage[stage]);
    assert.ok(stock > debtStock, `stage ${stage} stock (${stock}) must exceed debt stock (${debtStock})`);
    return stock;
  });
  for (let i = 0; i < stageStocks.length - 1; i += 1) {
    assert.ok(
      stageStocks[i] < stageStocks[i + 1],
      `stage ${i} stock (${stageStocks[i]}) must be less than stage ${i + 1} stock (${stageStocks[i + 1]})`
    );
  }

  // 2) 手動購入による消費・不足エラー・売り切れエラー・0保持・翌朝補充
  const state = createDefaultState();
  state.cr = 10000000;
  assert.equal(buyItem(state, 'food_r1_base', 10).ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), debtStock - 10);

  const shortRes = buyItem(state, 'food_r1_base', 6);
  assert.equal(shortRes.ok, false);
  assert.match(shortRes.toast ?? '', /市場在庫が不足しています/);

  assert.equal(buyItem(state, 'food_r1_base', debtStock - 10).ok, true);
  assert.equal(state.marketStock.food_r1_base, 0);
  assert.equal(Object.prototype.hasOwnProperty.call(state.marketStock, 'food_r1_base'), true);

  const soldOutRes = buyItem(state, 'food_r1_base', 1);
  assert.equal(soldOutRes.ok, false);
  assert.match(soldOutRes.toast ?? '', /本日の市場在庫は売り切れです/);

  finishBusinessDay(state, createRuntimeState(), () => 0.5);
  assert.equal(getMarketStock(state, 'food_r1_base'), debtStock);
  assert.equal('food_d1_base' in state.marketStock, false);

  // 3) 借金完済とゲート修復で差分が即時加算される
  assert.equal(buyItem(state, 'food_r1_base', debtStock).ok, true);
  assert.equal(buyItem(state, 'med_r1_base', 5).ok, true);
  const clearDelta = stageStocks[0] - debtStock;
  const clearRes = repayDebt(state, true);
  assert.equal(clearRes.ok, true);
  assert.ok(clearRes.modal?.lines?.includes('市場の仕入れ枠が拡大しました。'));
  assert.equal(getMarketStock(state, 'food_r1_base'), clearDelta);
  assert.equal(getMarketStock(state, 'med_r1_base'), debtStock - 5 + clearDelta);
  assert.equal(getMarketStock(state, 'arm_r1_base'), stageStocks[0]);

  const stage1Delta = stageStocks[1] - stageStocks[0];
  state.inv.food_r1_mid = 5;
  state.inv.gad_r1_mid = 5;
  assert.equal(repairGateStage(state).ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), clearDelta + stage1Delta);
  assert.equal(getMarketStock(state, 'med_r1_base'), debtStock - 5 + clearDelta + stage1Delta);
  assert.equal(getMarketStock(state, 'arm_r1_base'), stageStocks[1]);
  for (const stageDef of GATE_STAGES) {
    assert.match(stageDef.rewardSummary, /市場の仕入れ枠拡大/);
  }

  // 4) 自動仕入れ・卸発注は市場在庫を消費せず制限も受けない
  refreshMarketStockForDay(state);
  state.marketStock.food_r1_base = 0;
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

  // 倉庫に枠が無くても朝補充ONかつ空き枠があれば補充される
  const noSlotState = createDefaultState();
  noSlotState.cr = 50000;
  noSlotState.sold.med_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  noSlotState.autoMorning.med_r1_base = true;
  noSlotState.autoMorningQty.med_r1_base = 10;
  const noSlotOrder = tryMorningAutoOrderStorageItem(noSlotState, 'med_r1_base');
  assert.ok(noSlotOrder);
  assert.equal(noSlotOrder.qty, 10);
  assert.equal(noSlotState.inv.med_r1_base, 10);

  // 倉庫も棚も満杯のときは枠の無い商品の朝補充がスキップされ、CRが減らずスキップログが残る
  const fullState = createDefaultState();
  fillShelfAndStorage(fullState, 'med_r1');
  fullState.cr = 50000;
  fullState.sold.med_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  fullState.autoMorning.med_r1_base = true;
  fullState.autoMorningQty.med_r1_base = 10;
  assert.equal(tryMorningAutoOrderStorageItem(fullState, 'med_r1_base'), null);
  assert.equal(fullState.cr, 50000);
  assert.equal(Object.prototype.hasOwnProperty.call(fullState.inv, 'med_r1_base'), false);
  assert.equal(fullState.log.some((entry) => entry.t.includes('倉庫満杯のため')), true);

  // 一時保管ドックに未回収品があるとき、枠の無い商品はスキップされるが既存倉庫枠あり商品は補充される
  const dockBlockedState = createDefaultState();
  dockBlockedState.cr = 50000;
  dockBlockedState.overflowDock.food_g_base = 2;
  dockBlockedState.sold.med_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  dockBlockedState.autoMorning.med_r1_base = true;
  dockBlockedState.autoMorningQty.med_r1_base = 10;
  assert.equal(tryMorningAutoOrderStorageItem(dockBlockedState, 'med_r1_base'), null);
  assert.equal(dockBlockedState.cr, 50000);
  assert.equal(Object.prototype.hasOwnProperty.call(dockBlockedState.inv, 'med_r1_base'), false);
  assert.equal(
    dockBlockedState.log.some((entry) => entry.t.includes('一時保管ドック未回収のため')),
    true
  );

  dockBlockedState.inv.med_r1_base = 0;
  const dockAllowedOrder = tryMorningAutoOrderStorageItem(dockBlockedState, 'med_r1_base');
  assert.ok(dockAllowedOrder);
  assert.equal(dockAllowedOrder.qty, 10);
  assert.equal(dockBlockedState.inv.med_r1_base, 10);

  // 5) normalizeState: 0保持、不正キー除外、欠落キー補完
  const normalized = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 2,
    unlockedShops: { junk: true, bio: true, defense: false, deepSpace: false },
    marketStock: {
      food_r1_base: 0,
      med_r1_base: 12.9,
      arm_r1_base: -5,
      gad_r1_base: 1234567,
      food_d1_base: 7,
      food_d2_base: 10,
      food_f1_base: 5,
    },
  });
  assert.equal(normalized.marketStock.food_r1_base, 0);
  assert.equal(normalized.marketStock.med_r1_base, 12);
  assert.equal(normalized.marketStock.arm_r1_base, stageStocks[2]);
  assert.equal(normalized.marketStock.gad_r1_base, 999999);
  assert.equal(normalized.marketStock.food_d1_base, 7);
  assert.equal(normalized.marketStock.med_d1_base, stageStocks[2]);
  assert.equal('food_d2_base' in normalized.marketStock, false);
  assert.equal('food_f1_base' in normalized.marketStock, false);
});

// ===========================================================================
// 2. サルベージ（Lv/狙い撃ち/深層フォールバック/収支/同宙域複数/自動再派遣）
// ===========================================================================
test('サルベージ: 探索Lv・ドローン増設・深宙域の中宙域1回帰還条件・同宙域複数派遣・狙い撃ち・深層フォールバック', () => {
  const state = createDefaultState();
  state.cr = 500000;

  assert.equal(SALVAGE_CONFIG.maxLevel, 20);
  assert.equal(SALVAGE_CONFIG.levelThresholds.length, 20);
  assert.equal(SALVAGE_CONFIG.levelThresholds[1], 9);
  assert.equal(SALVAGE_CONFIG.levelThresholds[2], 20);
  assert.equal(SALVAGE_CONFIG.levelThresholds[5], 75);
  assert.equal(SALVAGE_CONFIG.levelThresholds[19], 650);
  assert.equal(SALVAGE_CONFIG.zones.f1.expReward, 1);
  assert.equal(SALVAGE_CONFIG.zones.f2.expReward, 3);
  assert.equal(SALVAGE_CONFIG.zones.f3.expReward, 6);
  assert.equal(getSalvageBaseItemCount('f1'), 4);
  assert.equal(getSalvageBaseItemCount('f2'), 4);
  assert.equal(getSalvageBaseItemCount('f3'), 4);
  assert.equal(getSalvageLevel(state), 1);
  assert.equal(getSalvageMaxSlots(state), 1);
  assert.equal(isSalvageZoneUnlocked(state, 'f1'), true);
  assert.equal(isSalvageZoneUnlocked(state, 'f2'), false);
  assert.equal(isSalvageZoneUnlocked(state, 'f3'), false);

  state.salvageExp = 8;
  assert.equal(getSalvageLevel(state), 1);
  state.salvageExp = 9;
  assert.equal(getSalvageLevel(state), 2);

  assert.deepEqual(FACILITY_COSTS.probe, [8000, 60000]);
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  // probe Lv0 (1枠) のため2機目は枠上限で不可
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, false);

  // EXP加算でLv5到達＆f2解放
  state.salvageMissions = [];
  state.salvageExp = 52;
  state.salvageMissions.push({
    id: 'm1',
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    autoDispatch: false,
    launchedDay: state.day,
    arrivalDay: state.day + 1,
  });
  state.day += 1;
  assert.equal(resolveArrivingSalvage(state, createSequenceRng([0.0, 0.0])), 1);
  assert.equal(state.salvageExp, 53);
  assert.equal(state.salvageReturnedCounts.f1, 1);
  assert.equal(getSalvageLevel(state), 5);
  assert.equal(isSalvageZoneUnlocked(state, 'f2'), true);
  assert.equal(state.salvageDiscovered.food_f1_base, 1);
  assert.ok(
    state.log.some((entry) => entry.t.includes('探索Lvアップ') && entry.t.includes('中宙域が解放されました'))
  );

  // probe Lv0=1枠 -> Lv1=2枠 -> Lv2=3枠、同宙域複数派遣・方針/狙い撃ち変更
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(dispatchSalvage(state, 'f2', 'deep').ok, false);

  assert.equal(upgradeFacility(state, 'probe').ok, true);
  assert.equal(getSalvageMaxSlots(state), 2);
  // f1にすでに1機派遣中でも、f1にもう1機（深層スキャン）を派遣できる
  state.salvageDiscovered.med_f1_base = 1;
  assert.equal(changeSalvagePolicy(state, 'f1', 'deep').ok, true);
  assert.equal(changeSalvageTarget(state, 'f1', 'med_f1_base').ok, true);
  assert.equal(dispatchSalvage(state, 'f1').ok, true);
  assert.equal(state.salvageMissions.length, 2);
  assert.equal(state.salvageMissions[0].policy, 'normal');
  assert.equal(state.salvageMissions[0].targetItemId, null);
  assert.equal(state.salvageMissions[1].policy, 'deep');
  assert.equal(state.salvageMissions[1].targetItemId, null);
  assert.notEqual(state.salvageMissions[0].id, state.salvageMissions[1].id);
  // 2機派遣中でも次回派遣用の方針/狙いを変更でき、既存ミッションには影響しない
  assert.equal(changeSalvagePolicy(state, 'f1', 'normal').ok, true);
  assert.equal(state.salvageMissions[1].policy, 'deep');

  // f1だけでLv10(EXP 193)に達しても中宙域未帰還なら深宙域未解放
  state.salvageMissions = [];
  state.salvageExp = 192;
  state.salvageReturnedCounts.f2 = 0;
  state.salvageMissions.push({
    id: 'm1',
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    autoDispatch: false,
    launchedDay: state.day,
    arrivalDay: state.day + 1,
  });
  state.day += 1;
  resolveArrivingSalvage(state, createSequenceRng([0.0, 0.0]));
  assert.equal(getSalvageLevel(state), 10);
  assert.equal(state.salvageReturnedCounts.f2, 0);
  assert.equal(isSalvageZoneUnlocked(state, 'f3'), false);
  assert.equal(dispatchSalvage(state, 'f3', 'normal').ok, false);

  // 中宙域から1回帰還した瞬間に深宙域解放＆専用ログ出力
  state.salvageMissions.push({
    id: 'm1',
    zoneId: 'f2',
    policy: 'normal',
    targetItemId: null,
    autoDispatch: false,
    launchedDay: state.day,
    arrivalDay: state.day + 2,
  });
  state.day += 2;
  resolveArrivingSalvage(state, createSequenceRng([0.0, 0.0]));
  assert.equal(state.salvageReturnedCounts.f2, 1);
  assert.equal(state.salvageExp, 196);
  assert.equal(isSalvageZoneUnlocked(state, 'f3'), true);
  assert.ok(state.log.some((entry) => entry.t === '新宙域が解放されました！（深宙域）'));

  // 3枠拡張して同じ宙域に3機同時派遣できること
  assert.equal(upgradeFacility(state, 'probe').ok, true);
  assert.equal(getSalvageMaxSlots(state), 3);
  assert.equal(upgradeFacility(state, 'probe').ok, false);
  state.gateStage = 5;
  assert.equal(getSalvageMaxSlots(state), 4);
  state.gateStage = 0;
  assert.equal(dispatchSalvage(state, 'f3', 'normal').ok, true);
  assert.equal(dispatchSalvage(state, 'f3', 'deep').ok, true);
  assert.equal(dispatchSalvage(state, 'f3', 'normal').ok, true);
  assert.equal(state.salvageMissions.filter((m) => m.zoneId === 'f3').length, 3);
  assert.equal(dispatchSalvage(state, 'f3', 'normal').ok, false);

  // 距離別持ち帰り個数成長
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[2]; // Lv3
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [4, 7]);

  state.salvageExp = SALVAGE_CONFIG.levelThresholds[4]; // Lv5 (f2解放)
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'normal'), [4, 6]);
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'deep'), [3, 4]);

  state.salvageExp = SALVAGE_CONFIG.levelThresholds[9]; // Lv10 (f3解放)
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [5, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [3, 5]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'deep'), [5, 8]);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.0]))?.qty, 8);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.99]))?.qty, 12);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.0]))?.qty, 5);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.99]))?.qty, 8);

  state.salvageExp = SALVAGE_CONFIG.levelThresholds[14]; // Lv15
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [7, 10]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [4, 7]);

  state.salvageExp = SALVAGE_CONFIG.levelThresholds[19]; // Lv20
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [8, 12]);
  state.gateStage = 4;
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [12, 16]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [5, 8]);
  state.gateStage = 0;

  // normal / deep 抽選 + 深層フォールバック（gad_f1_mid 廃止に伴う gad_f1_final へのフォールバック）
  state.salvageExp = 0;
  assert.equal(
    rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.0]))?.itemId,
    'food_f1_base'
  );
  assert.equal(
    rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.1, 0.0]))?.itemId,
    'food_f1_mid'
  );
  assert.equal(
    rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.27, 0.0]))?.itemId,
    'food_f2_base'
  );
  assert.equal(
    rollSalvageRewardWithQty(state, 'f3', 'deep', createSequenceRng([0.0, 0.27, 0.0]))?.itemId,
    'food_f3_final'
  );
  assert.equal(
    rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.0]))?.itemId,
    'food_f1_base'
  );
  const gadDeepRoll = rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.9, 0.0, 0.0]));
  assert.equal(gadDeepRoll?.itemId, 'gad_f1_final');
  assert.equal(gadDeepRoll?.qty, SALVAGE_CONFIG.zones.f1.deepQtyRange[0]);

  // 狙い撃ち探索
  const targetState = createDefaultState();
  targetState.cr = 50000;
  assert.equal(changeSalvageTarget(targetState, 'f1', 'med_f1_base').ok, false);
  assert.equal(changeSalvageTarget(targetState, 'f1', 'food_f1_mid').ok, false);

  targetState.salvageDiscovered.med_f1_base = 1;
  assert.equal(changeSalvageTarget(targetState, 'f1', 'med_f1_base').ok, true);
  assert.equal(targetState.salvageTargets.f1, 'med_f1_base');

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
  const deepIgnoringTarget = rollSalvageRewardWithQty(
    targetState,
    'f1',
    'deep',
    createSequenceRng([0.0, 0.5, 0.0]),
    'med_f1_base'
  );
  assert.equal(deepIgnoringTarget?.itemId, 'food_f1_base');

  assert.equal(dispatchSalvage(targetState, 'f1', 'normal').ok, true);
  assert.equal(targetState.salvageMissions[0].targetItemId, 'med_f1_base');
  targetState.day += 1;
  resolveArrivingSalvage(targetState, createSequenceRng([0.0, 0.0]));
  assert.ok((targetState.inv.med_f1_base || 0) >= 3);
  assert.equal(targetState.salvageExp, SALVAGE_CONFIG.zones.f1.expReward);
});

test('ゲート報酬(来客+20%・f1/f3段階ボーナス・f3所要日数)＆サルベージ収支', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  const baseCustomers = getBaseCustomerCount(state);
  state.gateStage = 1;
  assert.equal(getBaseCustomerCount(state), baseCustomers * 1.2);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [6, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'deep'), [2, 3]);

  state.gateStage = 3;
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [5, 8]);
  state.gateStage = 4;
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [9, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [3, 5]);

  const preGate4 = createDefaultState();
  preGate4.cr = 10000;
  preGate4.salvageExp = SALVAGE_CONFIG.levelThresholds[9];
  preGate4.salvageReturnedCounts.f2 = 1;
  preGate4.gateStage = 3;
  preGate4.day = 10;
  assert.equal(dispatchSalvage(preGate4, 'f3', 'deep').ok, true);
  assert.equal(preGate4.salvageMissions[0].arrivalDay, 13);

  const gate4 = createDefaultState();
  gate4.cr = 10000;
  gate4.salvageExp = SALVAGE_CONFIG.levelThresholds[9];
  gate4.salvageReturnedCounts.f2 = 1;
  gate4.gateStage = 4;
  gate4.day = 10;
  assert.equal(dispatchSalvage(gate4, 'f3', 'normal').ok, true);
  assert.equal(gate4.salvageMissions[0].arrivalDay, 12);

  // 収支チェック
  const lv1State = createDefaultState();
  for (const zoneId of ['f1', 'f2', 'f3'] as const) {
    const zone = SALVAGE_CONFIG.zones[zoneId];
    const baseItems = ITEMS.filter((item) => item.route === zoneId && item.tier === 'base');
    const minBaseSellPrice = Math.min(...baseItems.map((item) => item.sellPrice));

    const normalMinRoll = rollSalvageRewardWithQty(lv1State, zoneId, 'normal', createSequenceRng([0.0, 0.0]));
    assert.ok(normalMinRoll);
    assert.equal(normalMinRoll.qty, zone.normalQtyRange[0]);
    const normalItemPrice = getItem(normalMinRoll.itemId)!.sellPrice;
    assert.equal(normalItemPrice, minBaseSellPrice);
    assert.ok(normalItemPrice * normalMinRoll.qty >= zone.dispatchCost);

    const deepMinRoll = rollSalvageRewardWithQty(lv1State, zoneId, 'deep', createSequenceRng([0.0, 0.5, 0.0]));
    assert.ok(deepMinRoll);
    assert.equal(deepMinRoll.qty, zone.deepQtyRange[0]);
    const deepItemPrice = getItem(deepMinRoll.itemId)!.sellPrice;
    assert.equal(deepItemPrice, minBaseSellPrice);
    assert.ok(deepItemPrice * deepMinRoll.qty >= zone.dispatchCost * 0.6);
  }
});

test('サルベージ機体別自動再派遣・正規化: 同宙域複数正規化・ID補完・個別ON/OFF・翌朝設定維持再派遣・見送りログ', () => {
  const fresh = createDefaultState();
  assert.deepEqual(fresh.salvageReturnedCounts, { f1: 0, f2: 0, f3: 0 });
  assert.equal('salvageAutoDispatch' in fresh, false);
  assert.deepEqual(fresh.salvageTargets, { f1: null, f2: null, f3: null });

  // 正規化: 同宙域複数ミッション保持、欠落・重複ID補完、autoDispatch/salvageReturnedCounts正規化
  const normalized = normalizeState({
    lv: { probe: 2 },
    salvageReturnedCounts: { f1: 3.9, f2: -2, f3: 'bad' },
    salvageMissions: [
      {
        zoneId: 'f1',
        policy: 'normal',
        targetItemId: null,
        autoDispatch: true,
        launchedDay: 1,
        arrivalDay: 2,
      },
      {
        id: 'm1',
        zoneId: 'f1',
        policy: 'deep',
        targetItemId: null,
        autoDispatch: false,
        launchedDay: 1,
        arrivalDay: 2,
      },
      {
        id: 'm1',
        zoneId: 'f1',
        policy: 'normal',
        targetItemId: null,
        autoDispatch: 'yes',
        launchedDay: 1,
        arrivalDay: 2,
      },
    ],
  });
  assert.deepEqual(normalized.salvageReturnedCounts, { f1: 3, f2: 0, f3: 0 });
  assert.equal(normalized.salvageMissions.length, 3);
  assert.equal(new Set(normalized.salvageMissions.map((m) => m.id)).size, 3);
  assert.equal(normalized.salvageMissions[1].id, 'm1');
  assert.equal(normalized.salvageMissions[0].autoDispatch, true);
  assert.equal(normalized.salvageMissions[1].autoDispatch, false);
  assert.equal(normalized.salvageMissions[2].autoDispatch, true);

  assert.equal(toggleSalvageAutoDispatch(fresh, 'missing').ok, false);

  fresh.cr = 10000;
  fresh.salvageDiscovered.med_f1_base = 1;
  assert.equal(dispatchSalvage(fresh, 'f1', 'normal').ok, true);
  assert.equal(fresh.salvageMissions[0].autoDispatch, true);

  // 派遣中でも次回派遣用の方針・狙い撃ちを変更できる
  assert.equal(changeSalvagePolicy(fresh, 'f1', 'deep').ok, true);
  assert.equal(changeSalvageTarget(fresh, 'f1', 'med_f1_base').ok, true);

  const missionId = fresh.salvageMissions[0].id;
  assert.equal(toggleSalvageAutoDispatch(fresh, missionId, true).ok, false);
  assert.equal(toggleSalvageAutoDispatch(fresh, missionId).ok, true);
  assert.equal(fresh.salvageMissions[0].autoDispatch, false);
  assert.equal(toggleSalvageAutoDispatch(fresh, missionId).ok, true);
  assert.equal(fresh.salvageMissions[0].autoDispatch, true);

  // 同宙域2機のうち1機だけ自動再派遣ON -> 翌朝1機だけ同じ設定で再派遣され、次回用設定は上書きされない
  const state = createDefaultState();
  state.cr = 10000;
  state.lv.probe = 1;
  state.salvageDiscovered.gad_f1_base = 1;
  state.salvageDiscovered.food_f1_base = 1;
  assert.equal(changeSalvageTarget(state, 'f1', 'gad_f1_base').ok, true);
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true); // m1: normal + gad_f1_base
  assert.equal(dispatchSalvage(state, 'f1', 'deep').ok, true);   // m2: deep

  const m1 = state.salvageMissions[0];
  const m2 = state.salvageMissions[1];
  assert.equal(m1.autoDispatch, true);
  assert.equal(toggleSalvageAutoDispatch(state, m2.id).ok, true);
  assert.equal(state.salvageMissions[1].autoDispatch, false);

  // プレイヤーが次回派遣用の設定を変更
  assert.equal(changeSalvagePolicy(state, 'f1', 'normal').ok, true);
  assert.equal(changeSalvageTarget(state, 'f1', 'food_f1_base').ok, true);
  const crAfterManual = state.cr;

  finishBusinessDay(state, createRuntimeState(), () => 0.0);
  assert.equal(state.day, 2);
  assert.equal(state.salvageMissions.length, 1);
  const requeued = state.salvageMissions[0];
  assert.equal(requeued.zoneId, 'f1');
  assert.equal(requeued.policy, 'normal');
  assert.equal(requeued.targetItemId, 'gad_f1_base');
  assert.equal(requeued.autoDispatch, true);
  assert.equal(requeued.arrivalDay, 3);
  assert.equal(state.cr, crAfterManual - SALVAGE_CONFIG.zones.f1.dispatchCost);
  // 次回派遣用設定が保持されていること
  assert.equal(state.salvagePolicies.f1, 'normal');
  assert.equal(state.salvageTargets.f1, 'food_f1_base');

  // 資金不足・枠満杯の見送りログ
  const poorState = createDefaultState();
  poorState.cr = 100;
  assert.equal(
    runMorningAutoSalvageDispatch(poorState, [
      {
        id: 'm1',
        zoneId: 'f1',
        policy: 'normal',
        targetItemId: null,
        autoDispatch: true,
        launchedDay: 1,
        arrivalDay: 2,
      },
    ]),
    0
  );
  assert.equal(poorState.salvageMissions.length, 0);
  assert.ok(
    poorState.log.some((entry) => entry.t === 'サルベージ自動再派遣見送り: 近宙域（資金不足）')
  );

  const fullSlotState = createDefaultState();
  fullSlotState.cr = 10000;
  assert.equal(dispatchSalvage(fullSlotState, 'f1', 'normal').ok, true);
  assert.equal(
    runMorningAutoSalvageDispatch(fullSlotState, [
      {
        id: 'm2',
        zoneId: 'f1',
        policy: 'deep',
        targetItemId: null,
        autoDispatch: true,
        launchedDay: 1,
        arrivalDay: 2,
      },
    ]),
    0
  );
  assert.ok(
    fullSlotState.log.some((entry) => entry.t === 'サルベージ自動再派遣見送り: 近宙域（派遣枠満杯）')
  );
});

test('サルベージ派遣キャンセル: 当日全額返金(ニュース倍率込)・朝イチ自動再派遣キャンセル・営業開始後/翌日不可・正規化', () => {
  // 1) ニュース倍率込みの派遣費用保存とキャンセル時の全額返金・dayExp/salvageCounts減算・再派遣
  const state = createDefaultState();
  state.cr = 5000;
  state.lv.probe = 1; // 2枠
  state.news = 'debris_storm';
  state.newsPhase = 'active';
  const discountedCost = getCurrentSalvageDispatchCost(state, 'f1');
  assert.equal(discountedCost, 105);

  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(state.cr, 5000 - 105);
  assert.equal(state.dayExp, 105);
  assert.equal(state.salvageCounts.f1, 1);
  assert.equal(state.salvageMissions.length, 1);
  const m1 = state.salvageMissions[0];
  assert.equal(m1.dispatchCost, 105);
  assert.equal(m1.autoRequeued, undefined);
  assert.equal(canCancelSalvageMission(state, m1), true);
  assert.equal(getSalvageCancelRefund(state, m1), 105);

  // ニュースが変わった後でも派遣時に支払った金額(105 CR)が返金され、2機目には影響しない
  state.news = NEWS_CONFIG.calmNewsId;
  state.newsPhase = 'calm';
  assert.equal(dispatchSalvage(state, 'f1', 'deep').ok, true);
  const m2 = state.salvageMissions[1];
  assert.equal(m2.dispatchCost, SALVAGE_CONFIG.zones.f1.dispatchCost);
  assert.equal(m2.autoRequeued, undefined);
  assert.equal(state.cr, 5000 - 105 - 150);
  assert.equal(state.dayExp, 105 + 150);
  assert.equal(state.salvageCounts.f1, 2);

  // 存在しないID・営業中(isRunning = true)はキャンセル不可
  const missingRes = cancelSalvage(state, 'missing');
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.toast, '対象の探査機が見つかりません');

  const runningRes = cancelSalvage(state, m1.id, true);
  assert.equal(runningRes.ok, false);
  assert.equal(runningRes.toast, '営業開始後は探査機の派遣をキャンセルできません');

  // m1のみキャンセル成功
  const cancelRes = cancelSalvage(state, m1.id);
  assert.equal(cancelRes.ok, true);
  assert.equal(cancelRes.toast, '近宙域への派遣をキャンセルしました（+105 CR 返金）');
  assert.equal(state.cr, 5000 - 150);
  assert.equal(state.dayExp, 150);
  assert.equal(state.salvageCounts.f1, 1);
  assert.equal(state.salvageMissions.length, 1);
  assert.equal(state.salvageMissions[0].id, m2.id);
  assert.ok(
    state.log.some((entry) => entry.t === 'サルベージ派遣キャンセル: 近宙域（+105 CR 返金）')
  );

  // 空いた枠へ再派遣可能
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(state.salvageMissions.length, 2);

  // 2) startBusinessDay 実行後は departed = true となりキャンセル不可
  const runtime = createRuntimeState();
  assert.equal(startBusinessDay(state, runtime, () => 0.5), true);
  assert.equal(state.salvageMissions.every((m) => m.departed === true), true);
  assert.equal(canCancelSalvageMission(state, state.salvageMissions[0], false), false);
  runtime.running = false;
  const departedRes = cancelSalvage(state, state.salvageMissions[0].id, false);
  assert.equal(departedRes.ok, false);
  assert.equal(departedRes.toast, 'すでに航行中の探査機はキャンセルできません');

  // 3) 朝イチ自動再派遣されたミッションは autoRequeued: true が付与され翌朝の営業開始前ならキャンセル可能
  const autoState = createDefaultState();
  autoState.cr = 5000;
  autoState.salvageExp = SALVAGE_CONFIG.levelThresholds[4]; // f2 (2日) 解放
  assert.equal(dispatchSalvage(autoState, 'f1', 'normal').ok, true);
  assert.equal(autoState.salvageMissions[0].autoRequeued, undefined);
  assert.equal(autoState.salvageMissions[0].autoDispatch, true);
  finishBusinessDay(autoState, createRuntimeState(), () => 0.0);
  assert.equal(autoState.day, 2);
  assert.equal(autoState.salvageMissions.length, 1);
  const autoMission = autoState.salvageMissions[0];
  assert.equal(autoMission.autoDispatch, true);
  assert.equal(autoMission.autoRequeued, true);
  assert.equal(autoMission.launchedDay, 2);
  assert.equal(autoMission.departed, undefined);
  assert.equal(canCancelSalvageMission(autoState, autoMission), true);

  const crBeforeAutoCancel = autoState.cr;
  assert.equal(cancelSalvage(autoState, autoMission.id).ok, true);
  assert.equal(autoState.cr, crBeforeAutoCancel + SALVAGE_CONFIG.zones.f1.dispatchCost);
  assert.equal(autoState.salvageMissions.length, 0);

  // 4) launchedDay < state.day (翌日以降) のミッションはキャンセル不可
  const prevDayState = createDefaultState();
  prevDayState.day = 3;
  prevDayState.salvageMissions.push({
    id: 'm1',
    zoneId: 'f2',
    policy: 'normal',
    targetItemId: null,
    autoDispatch: false,
    launchedDay: 2,
    arrivalDay: 4,
    dispatchCost: 500,
  });
  assert.equal(canCancelSalvageMission(prevDayState, prevDayState.salvageMissions[0]), false);
  const prevDayRes = cancelSalvage(prevDayState, 'm1');
  assert.equal(prevDayRes.ok, false);
  assert.equal(prevDayRes.toast, 'すでに航行中の探査機はキャンセルできません');

  // 5) normalizeState: dispatchCost・autoRequeued・departed（launchedDay < state.day 自動付与含む）
  const normalized = normalizeState({
    day: 5,
    lv: { probe: 2 },
    salvageMissions: [
      {
        id: 'm1',
        zoneId: 'f1',
        policy: 'normal',
        targetItemId: null,
        autoDispatch: true,
        autoRequeued: true,
        launchedDay: 5,
        arrivalDay: 6,
        dispatchCost: 105.6,
        departed: false,
      },
      {
        id: 'm2',
        zoneId: 'f1',
        policy: 'deep',
        targetItemId: null,
        autoDispatch: false,
        autoRequeued: false,
        launchedDay: 5,
        arrivalDay: 6,
        dispatchCost: -10,
        departed: true,
      },
      {
        id: 'm3',
        zoneId: 'f2',
        policy: 'normal',
        targetItemId: null,
        autoDispatch: false,
        launchedDay: 4,
        arrivalDay: 6,
      },
    ],
  });
  assert.equal(normalized.salvageMissions.length, 3);
  assert.equal(normalized.salvageMissions[0].dispatchCost, 106);
  assert.equal(normalized.salvageMissions[0].autoRequeued, true);
  assert.equal(normalized.salvageMissions[0].departed, undefined);
  assert.equal(canCancelSalvageMission(normalized, normalized.salvageMissions[0]), true);

  assert.equal('dispatchCost' in normalized.salvageMissions[1], false);
  assert.equal('autoRequeued' in normalized.salvageMissions[1], false);
  assert.equal(normalized.salvageMissions[1].departed, true);
  assert.equal(getSalvageCancelRefund(normalized, normalized.salvageMissions[1]), SALVAGE_CONFIG.zones.f1.dispatchCost);
  assert.equal(canCancelSalvageMission(normalized, normalized.salvageMissions[1]), false);

  assert.equal('dispatchCost' in normalized.salvageMissions[2], false);
  assert.equal('autoRequeued' in normalized.salvageMissions[2], false);
  assert.equal(normalized.salvageMissions[2].departed, true);
  assert.equal(canCancelSalvageMission(normalized, normalized.salvageMissions[2]), false);

  // 6) 未発見アイテムを狙い撃ちしたミッションは正規化・報酬抽選の両方で無効化される
  const undiscoveredTargetNorm = normalizeState({
    day: 1,
    lv: { probe: 1 },
    salvageDiscovered: { med_f1_base: 1 },
    salvageMissions: [
      {
        id: 'm1',
        zoneId: 'f1',
        policy: 'normal',
        targetItemId: 'food_f1_base',
        launchedDay: 1,
        arrivalDay: 2,
      },
      {
        id: 'm2',
        zoneId: 'f1',
        policy: 'normal',
        targetItemId: 'med_f1_base',
        launchedDay: 1,
        arrivalDay: 2,
      },
    ],
  });
  assert.equal(undiscoveredTargetNorm.salvageMissions[0].targetItemId, null);
  assert.equal(undiscoveredTargetNorm.salvageMissions[1].targetItemId, 'med_f1_base');

  const rollState = createDefaultState();
  const undiscoveredRoll = rollSalvageRewardWithQty(rollState, 'f1', 'normal', () => 0.5, 'food_f1_base');
  assert.equal(undiscoveredRoll?.itemId, 'arm_f1_base'); // targetItemId ではなく通常ランダム抽選
  rollState.salvageDiscovered.food_f1_base = 1;
  const discoveredRoll = rollSalvageRewardWithQty(rollState, 'f1', 'normal', () => 0.5, 'food_f1_base');
  assert.equal(discoveredRoll?.itemId, 'food_f1_base');
});

// ===========================================================================
// 3. 自動生産ユニット
// ===========================================================================
test('自動生産ユニット: 定額＆上限・個別抽選＆好調判定・ON/OFF・debris解禁・満杯ドック格納', () => {
  const state = createDefaultState();
  state.cr = 1000000;

  const hydro = getAutoProducer('hydroponic')!;
  assert.equal(hydro.maxCount, 5);
  assert.equal(getAutoProducerPrice('hydroponic'), hydro.baseCost);
  assert.equal(getAutoProducerPrice('hydroponic'), hydro.baseCost);

  const scrap = getAutoProducer('scrap')!;
  assert.equal(scrap.maxCount, SCRAP_PRODUCER_MAX_COUNT);
  assert.equal(scrap.baseCost, 3000);
  assert.equal(getAutoProducerPrice('scrap'), 3000);

  // 借金返済中は hydroponic / solar が最大2台上限
  assert.equal(getAutoProducerMaxCount(state, 'hydroponic'), AUTO_PRODUCER_DEBT_MAX_COUNT);
  assert.equal(getAutoProducerMaxCount(state, 'solar'), AUTO_PRODUCER_DEBT_MAX_COUNT);
  for (let i = 0; i < AUTO_PRODUCER_DEBT_MAX_COUNT; i += 1) {
    assert.equal(buyAutoProducer(state, 'hydroponic').ok, true);
    assert.equal(buyAutoProducer(state, 'solar').ok, true);
  }
  assert.equal(buyAutoProducer(state, 'hydroponic').ok, false);
  assert.equal(buyAutoProducer(state, 'solar').ok, false);

  // 借金完済後は最大5台まで解放
  state.debt = 0;
  state.debtCleared = true;
  assert.equal(getAutoProducerMaxCount(state, 'hydroponic'), 5);
  assert.equal(getAutoProducerMaxCount(state, 'solar'), 5);
  for (let i = AUTO_PRODUCER_DEBT_MAX_COUNT; i < 5; i += 1) {
    assert.equal(buyAutoProducer(state, 'hydroponic').ok, true);
  }
  assert.equal(state.autoProducers.hydroponic, 5);
  assert.equal(buyAutoProducer(state, 'hydroponic').ok, false);

  for (let i = 0; i < SCRAP_PRODUCER_MAX_COUNT; i += 1) {
    assert.equal(buyAutoProducer(state, 'scrap').ok, true);
  }
  assert.equal(buyAutoProducer(state, 'scrap').ok, false);

  const clamped = normalizeState({ autoProducers: { hydroponic: 99, solar: -2, scrap: 99 } });
  assert.equal(clamped.autoProducers.hydroponic, 5);
  assert.equal(clamped.autoProducers.solar, 0);
  assert.equal(clamped.autoProducers.scrap, SCRAP_PRODUCER_MAX_COUNT);

  // debris は gateStage >= 3 で解禁
  assert.equal(isAutoProducerUnlocked(state, 'debris'), false);
  assert.equal(buyAutoProducer(state, 'debris').ok, false);
  state.gateStage = 3;
  assert.equal(isAutoProducerUnlocked(state, 'debris'), true);

  // ON/OFF切替＆毎朝納品
  const singleState = createDefaultState();
  singleState.cr = 100000;
  assert.equal(buyAutoProducer(singleState, 'hydroponic').ok, true);
  assert.equal(buyAutoProducer(singleState, 'solar').ok, true);
  assert.equal(toggleAutoProducer(singleState, 'solar').ok, true);
  assert.equal(singleState.autoProducerEnabled.solar, false);

  const minSummary = finishBusinessDay(singleState, createRuntimeState(), () => 0.0);
  assert.equal(singleState.inv.food_p1_base, hydro.outputQtyRange[0]);
  assert.equal('gad_p1_base' in singleState.inv, false);
  assert.equal(minSummary.morningAutoProducers?.length, 1);
  assert.equal(minSummary.morningAutoProducers?.[0].isLucky, undefined);

  const luckyState = createDefaultState();
  luckyState.autoProducers.hydroponic = 1;
  const luckySummary = finishBusinessDay(luckyState, createRuntimeState(), () => 0.99);
  assert.equal(luckyState.inv.food_p1_base, hydro.outputQtyRange[1]);
  assert.equal(luckySummary.morningAutoProducers?.[0].isLucky, true);
  assert.ok(luckyState.log.some((entry) => entry.t.includes('好調！')));

  // 複数台合算で平均値なら好調にならない
  const multiState = createDefaultState();
  multiState.autoProducers.hydroponic = 2;
  const mixedSummary = finishBusinessDay(
    multiState,
    createRuntimeState(),
    createSequenceRng([0.0, 0.0, 0.99], 0.5)
  );
  assert.equal(multiState.inv.food_p1_base, 10);
  assert.equal(mixedSummary.morningAutoProducers?.[0].isLucky, undefined);

  // 満杯時の一時保管ドック格納
  const dockState = createDefaultState();
  fillShelfAndStorage(dockState);
  dockState.autoProducers.hydroponic = 2;
  const dockSummary = finishBusinessDay(dockState, createRuntimeState(), () => 0.99);
  assert.equal(dockState.overflowDock.food_p1_base, 12);
  assert.equal(dockSummary.morningAutoProducers?.[0].storedToOverflow, true);
  assert.equal(dockSummary.morningAutoProducers?.[0].isLucky, true);
});

// ===========================================================================
// 4. 銀河ニュース4ステート遷移（rumor / active 判定含む）
// ===========================================================================
test('銀河ニュース4ステート遷移: calm→rumor/surprise→active→calm、等倍保証、リビルドEN軽減判定', () => {
  const state = createDefaultState();

  assert.equal(state.newsPhase, 'calm');
  assert.equal(isNewsEffectActive(state), false);
  assert.equal(getCurrentPrice(state, 'food_r1_base'), getItem('food_r1_base')!.sellPrice);
  assert.equal(getNewsDemandMultiplier(state, 'food'), 1);
  assert.equal(getNewsCustomerMultiplier(state), 1);

  state.newsDaysLeft = 1;
  const rumorTarget = advanceNewsState(state, createSequenceRng([0.1, 0.0]));
  assert.ok(rumorTarget);
  assert.equal(state.newsPhase, 'rumor');
  assert.equal(state.newsDaysLeft, NEWS_CONFIG.rumorDurationDays);
  assert.equal(isNewsEffectActive(state), false);
  for (const genre of GENRES) {
    assert.equal(getNewsDemandMultiplier(state, genre.id), 1);
  }
  assert.equal(getCurrentPrice(state, 'arm_r1_base'), getItem('arm_r1_base')!.sellPrice);

  assert.equal(advanceNewsState(state, () => 0.0), null);
  const activated = advanceNewsState(state, () => 0.0);
  assert.ok(activated);
  assert.equal(state.newsPhase, 'active');
  assert.equal(state.news, activated.id);
  assert.equal(isNewsEffectActive(state), true);

  state.newsDaysLeft = 1;
  const backToCalm = advanceNewsState(state, () => 0.0);
  assert.equal(backToCalm?.id, NEWS_CONFIG.calmNewsId);
  assert.equal(state.newsPhase, 'calm');
  assert.equal(isNewsEffectActive(state), false);

  state.newsDaysLeft = 1;
  const surprise = advanceNewsState(state, createSequenceRng([0.9, 0.0]));
  assert.ok(surprise);
  assert.equal(state.newsPhase, 'surprise');
  assert.equal(state.newsDaysLeft, 1);
  assert.equal(isNewsEffectActive(state), true);

  const afterSurprise = advanceNewsState(state, () => 0.0);
  assert.equal(afterSurprise?.id, NEWS_CONFIG.calmNewsId);
  assert.equal(state.newsPhase, 'calm');
  assert.ok(NEWS_EVENTS.some((n) => n.id === surprise.id));

  // power_grid_surplus 時の isRebuildEnergyReduced（activeのみtrue、薬品バフ・工房EN効率のみではfalse）
  const enState = createDefaultState();
  enState.news = 'power_grid_surplus';
  enState.newsPhase = 'rumor';
  assert.equal(isRebuildEnergyReduced(enState), false);
  assert.equal(getRebuildEnergyCost(enState, 'med_r2_mid'), 30);

  enState.newsPhase = 'active';
  assert.equal(isRebuildEnergyReduced(enState), true);
  assert.ok(getRebuildEnergyCost(enState, 'med_r2_mid') < 30);

  enState.newsPhase = 'rumor';
  enState.dayMedBuff = {
    successBonus: 45,
  };
  assert.equal(isRebuildEnergyReduced(enState), false);
  assert.equal(getRebuildEnergyCost(enState, 'med_r2_mid'), 30);

  enState.workshopGrowthCounts.enEfficiency = 2; // -10%
  assert.equal(isRebuildEnergyReduced(enState), false);
  assert.equal(getRebuildEnergyCost(enState, 'med_r2_mid'), 27);
});

test('行商組合の感謝セール(merchant_caravan): 入港日限定突発(25%OFF・gateStage 0)、非上書き、finishBusinessDay連動', () => {
  const caravan = getNews(NEWS_CONFIG.traderSaleNewsId);
  assert.equal(caravan.phase, 'surprise');
  assert.equal(caravan.minGateStage, 0);
  assert.equal(caravan.requiresTraderPresent, true);
  assert.equal(caravan.traderPriceMultiplier, 0.75);
  assert.equal(caravan.customerMultiplier, 1.2);

  // 1) 行商不在時は抽選対象外
  const state = createDefaultState();
  assert.equal(isNewsEligibleForState(caravan, state, 'surprise'), false);
  assert.equal(
    getEligibleNewsEvents(state, 'surprise').some((n) => n.id === NEWS_CONFIG.traderSaleNewsId),
    false
  );
  assert.equal(
    getEligibleNewsEvents(state, 'active').some((n) => n.id === NEWS_CONFIG.traderSaleNewsId),
    false
  );

  // 2) gateStage: 0・行商入港中・calm継続中(newsDaysLeft > 1)に確率当選すると1日限定surprise発動、翌日calm復帰
  state.gateStage = 0;
  state.traderBeacon = true;
  state.day = 2;
  state.trader.nextArrivalDay = 2;
  refreshTraderForDay(state, () => 0.5);
  assert.ok(state.trader.activeRoutes.length > 0);
  assert.equal(isNewsEligibleForState(caravan, state, 'surprise'), true);
  assert.equal(
    getEligibleNewsEvents(state, 'surprise').some((n) => n.id === NEWS_CONFIG.traderSaleNewsId),
    true
  );

  const itemId = Object.keys(state.trader.stock)[0];
  assert.ok(itemId);
  const basePrice = state.trader.prices[itemId];
  assert.ok(basePrice > 0);

  state.newsPhase = 'calm';
  state.news = NEWS_CONFIG.calmNewsId;
  state.newsDaysLeft = 2;
  const triggered = advanceNewsState(state, () => 0.0);
  assert.equal(triggered?.id, NEWS_CONFIG.traderSaleNewsId);
  assert.equal(state.newsPhase, 'surprise');
  assert.equal(state.news, NEWS_CONFIG.traderSaleNewsId);
  assert.equal(state.newsDaysLeft, 1);
  assert.equal(getCurrentTraderPrice(state, itemId), Math.max(1, Math.round(basePrice * 0.75)));
  assert.equal(getNewsCustomerMultiplier(state), 1.2);

  state.day = 3;
  refreshTraderForDay(state, () => 0.5);
  assert.deepEqual(state.trader.activeRoutes, []);
  const backToCalm = advanceNewsState(state, () => 0.0);
  assert.equal(backToCalm?.id, NEWS_CONFIG.calmNewsId);
  assert.equal(state.newsPhase, 'calm');
  assert.equal(getNewsCustomerMultiplier(state), 1);

  // 3) rumor / active 進行中は行商入港日でも上書きされない（active終了時は発動可）
  const guardState = createDefaultState();
  guardState.traderBeacon = true;
  guardState.day = 2;
  guardState.trader.nextArrivalDay = 2;
  refreshTraderForDay(guardState, () => 0.5);

  guardState.newsPhase = 'rumor';
  guardState.news = 'pirate_fleet';
  guardState.nextNewsId = 'pirate_fleet';
  guardState.newsDaysLeft = 2;
  assert.equal(advanceNewsState(guardState, () => 0.0), null);
  assert.equal(guardState.newsPhase, 'rumor');
  assert.equal(guardState.news, 'pirate_fleet');

  // rumor → active 遷移も上書きしない
  const toActive = advanceNewsState(guardState, () => 0.0);
  assert.equal(toActive?.id, 'pirate_fleet');
  assert.equal(guardState.newsPhase, 'active');
  assert.equal(guardState.news, 'pirate_fleet');

  // active 継続中も上書きしない
  guardState.newsDaysLeft = 2;
  assert.equal(advanceNewsState(guardState, () => 0.0), null);
  assert.equal(guardState.newsPhase, 'active');
  assert.equal(guardState.news, 'pirate_fleet');

  // active 終了時に行商入港中なら calm 復帰の代わりに発動可
  const fromActiveEnd = advanceNewsState(guardState, () => 0.0);
  assert.equal(fromActiveEnd?.id, NEWS_CONFIG.traderSaleNewsId);
  assert.equal(guardState.newsPhase, 'surprise');
  assert.equal(guardState.newsDaysLeft, 1);

  // 4) finishBusinessDay を通じて行商入港日に merchant_caravan が発動できる（refreshTraderForDay が先）
  const dayState = createDefaultState();
  dayState.day = 1;
  dayState.traderBeacon = true;
  dayState.trader.nextArrivalDay = 2;
  dayState.newsPhase = 'calm';
  dayState.news = NEWS_CONFIG.calmNewsId;
  dayState.newsDaysLeft = 2;

  const summary = finishBusinessDay(dayState, createRuntimeState(), () => 0.0);
  assert.equal(dayState.day, 2);
  assert.deepEqual(summary.traderArrivedRoutes, ['e1']);
  assert.deepEqual(dayState.trader.activeRoutes, ['e1']);
  assert.equal(dayState.newsPhase, 'surprise');
  assert.equal(dayState.news, NEWS_CONFIG.traderSaleNewsId);
  assert.equal(dayState.newsDaysLeft, 1);
  assert.equal(getNewsCustomerMultiplier(dayState), 1.2);

  // 5) calm 最終日 (newsDaysLeft === 1) の行商入港日でも感謝セールが判定され、外れた場合は通常の calm 終了遷移に進む
  const calmLastDayState = createDefaultState();
  calmLastDayState.traderBeacon = true;
  calmLastDayState.day = 2;
  calmLastDayState.trader.nextArrivalDay = 2;
  refreshTraderForDay(calmLastDayState, () => 0.5);
  calmLastDayState.newsPhase = 'calm';
  calmLastDayState.news = NEWS_CONFIG.calmNewsId;
  calmLastDayState.newsDaysLeft = 1;
  const calmLastTriggered = advanceNewsState(calmLastDayState, () => 0.0);
  assert.equal(calmLastTriggered?.id, NEWS_CONFIG.traderSaleNewsId);
  assert.equal(calmLastDayState.newsPhase, 'surprise');
  assert.equal(calmLastDayState.newsDaysLeft, 1);

  const calmLastMissState = createDefaultState();
  calmLastMissState.traderBeacon = true;
  calmLastMissState.day = 2;
  calmLastMissState.trader.nextArrivalDay = 2;
  refreshTraderForDay(calmLastMissState, () => 0.5);
  calmLastMissState.newsPhase = 'calm';
  calmLastMissState.news = NEWS_CONFIG.calmNewsId;
  calmLastMissState.newsDaysLeft = 1;
  const calmLastMissed = advanceNewsState(calmLastMissState, createSequenceRng([0.7, 0.1, 0.0]));
  assert.ok(calmLastMissed);
  assert.notEqual(calmLastMissed.id, NEWS_CONFIG.traderSaleNewsId);
  assert.equal(calmLastMissState.newsPhase, 'rumor');
});

// ===========================================================================
// 5. 店の賑わい＆ブーム
// ===========================================================================
test('店の賑わい: 進行度スケール加算・90%持ち越し・チャージ＆解放ブーム・ティア別上限・店頭集客バフ', () => {
  assert.equal('bustleGenreMultipliers' in BUSTLE_CONFIG, false);
  const state = createDefaultState();
  assert.equal('daySoldGenres' in state, false);
  state.shelf[0] = { id: 'food_r1_base', q: 10 };
  state.shelf[1] = { id: 'med_r1_base', q: 10 };

  // 序盤 (nonBoomBase = 12): expectedBuyers = max(11, 12 * 0.55 = 6.6) -> gain = 18 / 11
  const earlyBase = getNonBoomBaseCustomerCount(state);
  const earlyExpected = Math.max(
    BUSTLE_CONFIG.bustleMinExpectedBuyers,
    earlyBase * BUSTLE_CONFIG.bustleExpectedBuyRate
  );
  assert.equal(earlyExpected, 11);
  const earlyGain = BUSTLE_CONFIG.bustleGainPerFullDay / earlyExpected;
  assert.equal(processCustomer(state, createSequenceRng([0.0, 0.0, 0.0])), true);
  assert.ok(Math.abs(state.bustle - earlyGain) < 1e-9);

  // 複数ジャンルでも倍率は掛からず一定加算
  assert.equal(processCustomer(state, createSequenceRng([0.99, 0.0, 0.0])), true);
  assert.ok(Math.abs(state.bustle - earlyGain * 2) < 1e-9);

  // 終盤（来客数増加時）は1販売あたりの賑わい増加量がスケールダウンし100%へ急騰しない
  const lateScaleState = createDefaultState();
  lateScaleState.lv.mkt = 3;
  lateScaleState.workshopGrowthCounts.reputation = 10;
  lateScaleState.gateStage = 5;
  lateScaleState.shelf[0] = { id: 'food_r1_base', q: 10 };
  const lateBase = getNonBoomBaseCustomerCount(lateScaleState);
  assert.ok(lateBase > earlyBase * 2);
  const lateExpected = Math.max(
    BUSTLE_CONFIG.bustleMinExpectedBuyers,
    lateBase * BUSTLE_CONFIG.bustleExpectedBuyRate
  );
  const lateGain = BUSTLE_CONFIG.bustleGainPerFullDay / lateExpected;
  assert.ok(lateGain < earlyGain);
  assert.equal(processCustomer(lateScaleState, createSequenceRng([0.0, 0.0, 0.0])), true);
  assert.ok(Math.abs(lateScaleState.bustle - lateGain) < 1e-9);

  // チャージ中 (0〜99%) の来客・購入確率ボーナス
  state.bustle = 50;
  assert.ok(Math.abs(getBustleCustomerMultiplier(state) - 1.1) < 1e-9); // +20% の半分 = +10%
  assert.ok(Math.abs(getBustleBuyProbBonus(state) - 0.05) < 1e-9); // +10% の半分 = +5%

  // ティア別まとめ買い上限（非ブーム時）
  const tierState = createDefaultState();
  tierState.lv.mkt = 3; // baseMax = 2 + 3 = 5
  assert.equal(getMaxPurchaseQtyForItem(tierState, getItem('food_r1_base')!), 5);
  assert.equal(getMaxPurchaseQtyForItem(tierState, getItem('food_r1_mid')!), 4); // round(5 * 0.75) = 4
  assert.equal(getMaxPurchaseQtyForItem(tierState, getItem('food_r1_final')!), 3); // round(5 * 0.5) = 3
  assert.equal(getMaxPurchaseQtyForItem(tierState, getItem('food_e1_mut')!), 3);

  state.bustle = 55;
  const carrySummary = finishBusinessDay(state, createRuntimeState(), () => 0.5);
  assert.equal(state.bustle, Math.round(55 * 0.9));
  assert.equal(state.boomDaysLeft, 0);
  assert.equal(carrySummary.boomEnded, undefined);

  // ブーム発動 (2..3日)・純粋大繁盛倍率・維持・終了
  const boomState = createDefaultState();
  boomState.lv.mkt = 3;
  boomState.shelf[0] = { id: 'food_r1_base', q: 10 };
  boomState.bustle = 99.5;
  let boomStartedNotified = false;
  assert.equal(
    processCustomer(boomState, createSequenceRng([0.0, 0.0, 0.0, 0.5]), undefined, undefined, () => {
      boomStartedNotified = true;
    }),
    true
  );
  assert.equal(boomStartedNotified, true);
  assert.equal(isBustleBoomActive(boomState), true);
  assert.equal(boomState.boomDaysLeft, 3);
  assert.equal(getBoomDaysLeft(boomState), 3);
  assert.equal(getBustle(boomState), 100);
  assert.ok(Math.abs(getBustleCustomerMultiplier(boomState) - 1.9) < 1e-9);
  assert.ok(Math.abs(getBustleBuyProbBonus(boomState) - 0.35) < 1e-9);
  assert.equal(getMaxPurchaseQtyForItem(boomState, getItem('food_r1_base')!), 6);
  assert.equal(getMaxPurchaseQtyForItem(boomState, getItem('food_r1_mid')!), 5);
  assert.equal(getMaxPurchaseQtyForItem(boomState, getItem('food_r1_final')!), 4);

  const runtime = createRuntimeState();
  runtime.boomStartedToday = true;
  const day1Summary = finishBusinessDay(boomState, runtime, () => 0.5);
  assert.equal(boomState.boomDaysLeft, 2);
  assert.equal(getBustle(boomState), 100);
  assert.equal(day1Summary.boomDaysRemaining, 2);
  assert.equal(day1Summary.boomStarted, true);
  assert.equal(runtime.boomStartedToday, false);

  boomState.shelf[0] = { id: 'food_r1_base', q: 5 };
  let reTriggered = false;
  assert.equal(
    processCustomer(boomState, createSequenceRng([0.0, 0.0, 0.0]), undefined, undefined, () => {
      reTriggered = true;
    }),
    true
  );
  assert.equal(reTriggered, false);
  assert.equal(boomState.boomDaysLeft, 2);

  finishBusinessDay(boomState, runtime, () => 0.5);
  assert.equal(boomState.boomDaysLeft, 1);

  const day3Summary = finishBusinessDay(boomState, runtime, () => 0.5);
  assert.equal(boomState.boomDaysLeft, 0);
  assert.equal(isBustleBoomActive(boomState), false);
  assert.equal(boomState.bustle, BUSTLE_CONFIG.bustlePostBoomValue);
  assert.equal(day3Summary.boomEnded, true);
  assert.equal(day3Summary.boomStarted, undefined);

  // stepBusinessTick と skipBusinessDay でのブーム発動通知
  const tickState = createDefaultState();
  tickState.shelf[0] = { id: 'food_r1_base', q: 10 };
  tickState.bustle = 99.5;
  const tickRuntime = createRuntimeState();
  tickRuntime.running = true;
  tickRuntime.dayFactor = 10;
  const stepRes = stepBusinessTick(tickState, tickRuntime, createSequenceRng([0.0, 0.0, 0.0, 0.0, 0.99]));
  assert.equal(stepRes.boomStarted, true);
  assert.equal(tickRuntime.boomStartedToday, true);
  assert.equal(tickState.boomDaysLeft, 3);

  const skipState = createDefaultState();
  skipState.shelf[0] = { id: 'food_r1_base', q: 10 };
  skipState.bustle = 99.5;
  const skipRuntime = createRuntimeState();
  skipRuntime.running = true;
  skipRuntime.dayFactor = 1;
  const skipSummary = skipBusinessDay(skipState, skipRuntime, () => 0.0);
  assert.equal(skipSummary?.boomStarted, true);
  assert.equal(skipRuntime.boomStartedToday, false);

  const normalizedBoom = normalizeState({
    bustle: 35,
    boomDaysLeft: 2.9,
    dayFoodBuff: { customerBonus: 120, buyProbBonus: -5 },
  });
  assert.equal(normalizedBoom.boomDaysLeft, 2);
  assert.equal(normalizedBoom.bustle, 100);
  assert.deepEqual(normalizedBoom.dayFoodBuff, {
    customerBonus: BUSTLE_CONFIG.maxDayFoodCustomerBonus,
    buyProbBonus: 0,
  });

  // boost_buzz: 当日限定の店頭集客バフ（ブーム中も使用可・翌日リセット）
  const foodState = createDefaultState();
  foodState.inv.food_r1_mid = 1;
  foodState.inv.food_r1_final = 2;
  foodState.inv.food_e2_mut = 1;
  foodState.boomDaysLeft = 2;
  foodState.bustle = 100;

  const baseBeforeFood = getBaseCustomerCount(foodState);
  const resMid = useItem(foodState, 'food_r1_mid', 'boost_buzz');
  assert.equal(resMid.ok, true);
  assert.deepEqual(foodState.dayFoodBuff, { customerBonus: 20, buyProbBonus: 8 });
  assert.equal(getDayFoodCustomerBonus(foodState), 0.2);
  assert.equal(getDayFoodBuyProbBonus(foodState), 0.08);
  assert.equal(isDayFoodBuffMaxed(foodState), false);
  assert.ok(
    Math.abs(
      getBaseCustomerCount(foodState) -
        getNonBoomBaseCustomerCount(foodState) * (1.9 + 0.2) * getNewsCustomerMultiplier(foodState)
    ) < 1e-9
  );
  assert.ok(getBaseCustomerCount(foodState) > baseBeforeFood);

  // 購入確率への反映確認 (food_r1_final demand=55 -> (0.55) * (1 + 0.35 + 0.08) = 0.7865)
  foodState.shelf[0] = { id: 'food_r1_final', q: 5 };
  assert.equal(processCustomer(foodState, createSequenceRng([0.0, 0.75, 0.0])), true);

  assert.equal(useItem(foodState, 'food_e2_mut', 'boost_buzz').ok, true);
  assert.equal(isDayFoodBuffMaxed(foodState), true);
  assert.deepEqual(foodState.dayFoodBuff, {
    customerBonus: BUSTLE_CONFIG.maxDayFoodCustomerBonus,
    buyProbBonus: BUSTLE_CONFIG.maxDayFoodBuyProbBonus,
  });

  const blockedRes = useItem(foodState, 'food_r1_final', 'boost_buzz');
  assert.deepEqual(blockedRes, { ok: false, toast: 'すでに本日の集客効果がMAXです' });

  finishBusinessDay(foodState, createRuntimeState(), () => 0.5);
  assert.equal(foodState.dayFoodBuff, null);
});

// ===========================================================================
// 6. 棚の連続陳列日数による需要上昇 (shelfStreak)
// ===========================================================================
test('shelfStreak: 連続陳列で需要上昇(加算上限+30/上限60/元60以上不変)・1日内の外し/売り切れ耐性・欠勤-2日減衰・正規化', () => {
  assert.equal(SHELF_STREAK_CONFIG.demandBonusPerDay, 2);
  assert.equal(SHELF_STREAK_CONFIG.maxDemandBonus, 30);
  assert.equal(SHELF_STREAK_CONFIG.maxEffectiveDemand, 60);
  assert.equal(SHELF_STREAK_CONFIG.maxStreakDays, 15);
  assert.equal(SHELF_STREAK_CONFIG.decayDaysPerMissedDay, 2);

  // 1) getEffectiveDemand: 0日不変、元60以上不変、60未満は+2/日・最大加算+30・上限60
  const demandState = createDefaultState();
  assert.equal(getEffectiveDemand(demandState, 'arm_r1_final', 25), 25);
  assert.equal(getEffectiveDemand(demandState, 'food_g_base', 90), 90);
  assert.equal(getEffectiveDemand(demandState, 'med_g_base', 60), 60);

  demandState.shelfStreak = {
    arm_r1_final: 5,
    arm_f3_mut: 15,
    gad_r1_mid: 15,
    food_g_base: 10,
    med_g_base: 10,
  };
  assert.equal(getEffectiveDemand(demandState, 'arm_r1_final', 25), 35); // 25 + 5*2
  assert.equal(getEffectiveDemand(demandState, 'arm_f3_mut', 8), 38); // min(60, 8 + 30)
  assert.equal(getEffectiveDemand(demandState, 'gad_r1_mid', 45), 60); // min(60, 45 + 30)
  assert.equal(getEffectiveDemand(demandState, 'food_g_base', 90), 90);
  assert.equal(getEffectiveDemand(demandState, 'med_g_base', 60), 60);

  // processCustomer の購入確率計算にも getEffectiveDemand が反映される
  const probState = createDefaultState();
  probState.shelf[0] = { id: 'arm_f3_mut', q: 10 }; // base demand = 8
  // streak=0 -> buyProb=0.08 -> rng=0.25 では購入されない
  assert.equal(processCustomer(probState, createSequenceRng([0.0, 0.25])), false);
  // streak=15 -> effectiveDemand=38 -> buyProb=0.38 -> rng=0.25 で購入される
  probState.shelfStreak.arm_f3_mut = 15;
  assert.equal(processCustomer(probState, createSequenceRng([0.0, 0.25, 0.0])), true);

  // 2) 連続陳列の加算 + 準備フェーズの一時外し・並び替え耐性 + 営業中の売り切れ耐性
  const state = createDefaultState();
  state.cr = 100000;
  state.inv = { arm_r1_final: 20, gad_r1_base: 10 };
  assert.equal(setShelfSlot(state, 0, 'arm_r1_final').ok, true);

  // Day 1: 営業開始時点で陳列 -> 終了時に売り切れて q=0 でも streak=1 になる
  const runtime1 = createRuntimeState();
  assert.equal(startBusinessDay(state, runtime1, () => 0.5), true);
  state.shelf[0].q = 0;
  finishBusinessDay(state, runtime1, () => 0.5);
  assert.equal(state.shelfStreak.arm_r1_final, 1);

  // Day 2: 準備フェーズで一時的に外して並び替え、再度陳列して営業開始 -> streak=2 へ継続
  assert.equal(removeShelfSlot(state, 0, true).ok, true);
  assert.equal(state.shelfStreak.arm_r1_final, 1);
  state.inv.arm_r1_final = 5;
  assert.equal(setShelfSlot(state, 1, 'arm_r1_final', true).ok, true);
  const runtime2 = createRuntimeState();
  assert.equal(startBusinessDay(state, runtime2, () => 0.5), true);
  finishBusinessDay(state, runtime2, () => 0.5);
  assert.equal(state.shelfStreak.arm_r1_final, 2);

  // startBusinessDay を経由しないフォールバックでも棚に在庫があれば加算される
  const runtimeFallback = createRuntimeState();
  finishBusinessDay(state, runtimeFallback, () => 0.5);
  assert.equal(state.shelfStreak.arm_r1_final, 3);

  // 3) 1営業日まるごと陳列しなかった場合は -2日減衰、0以下でキー削除
  state.shelfStreak.arm_f3_mut = 7;
  assert.equal(removeShelfSlot(state, 1, true).ok, true);
  // 棚がすべて空・q=0 で1日経過
  const runtimeMissed1 = createRuntimeState();
  assert.equal(startBusinessDay(state, runtimeMissed1, () => 0.5), true);
  finishBusinessDay(state, runtimeMissed1, () => 0.5);
  assert.equal(state.shelfStreak.arm_r1_final, 1); // 3 - 2 = 1
  assert.equal(state.shelfStreak.arm_f3_mut, 5); // 7 - 2 = 5

  // もう一度欠勤 -> arm_r1_final は 1 - 2 <= 0 で削除, arm_f3_mut は 5 - 2 = 3
  const runtimeMissed2 = createRuntimeState();
  assert.equal(startBusinessDay(state, runtimeMissed2, () => 0.5), true);
  finishBusinessDay(state, runtimeMissed2, () => 0.5);
  assert.equal('arm_r1_final' in state.shelfStreak, false);
  assert.equal(state.shelfStreak.arm_f3_mut, 3);

  // 上限15日クランプ
  state.shelfStreak.gad_r1_base = 15;
  assert.equal(setShelfSlot(state, 0, 'gad_r1_base', true).ok, true);
  const runtimeCap = createRuntimeState();
  assert.equal(startBusinessDay(state, runtimeCap, () => 0.5), true);
  finishBusinessDay(state, runtimeCap, () => 0.5);
  assert.equal(state.shelfStreak.gad_r1_base, 15);

  // 4) normalizeState の正規化
  const normalized = normalizeState({
    shelfStreak: {
      arm_r1_final: 5.9,
      arm_f3_mut: 99,
      food_g_base: 0,
      med_g_base: -2,
      unknown_item: 10,
    },
  });
  assert.deepEqual(normalized.shelfStreak, {
    arm_r1_final: 5,
    arm_f3_mut: 15,
  });
});

// ===========================================================================
// 7. 翌朝処理順序（朝イチ自動仕入れ → 自動生産 → 探査帰還 → 探査自動再派遣）
// ===========================================================================
test('翌朝処理順序: 朝イチ自動仕入れ優先（倉庫/ドック競合・資金優先度）', () => {
  // ケース1（倉庫/ドック競合）: 残り倉庫空き枠1（棚満杯）で、新規倉庫枠が必要な朝補充・自動生産・探査帰還が競合する場合
  const slotState = createDefaultState();
  slotState.cr = 100000;
  fillShelfAndStorage(slotState, 'med_r1');
  const invKeys = Object.keys(slotState.inv);
  assert.ok(invKeys.length > 0);
  delete slotState.inv[invKeys[invKeys.length - 1]];

  assert.equal(getEmptyShelfSlotCount(slotState), 0);
  assert.equal(getStorageUsed(slotState), getStorageCapacity(slotState) - 1);
  assert.equal('med_r1_base' in slotState.inv, false);
  assert.equal('food_p1_base' in slotState.inv, false);
  assert.equal('food_f1_base' in slotState.inv, false);
  assert.equal(slotState.shelf.some((s) => s.id === 'food_p1_base' || s.id === 'food_f1_base'), false);

  slotState.sold.med_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  slotState.autoMorning.med_r1_base = true;
  slotState.autoMorningQty.med_r1_base = 5;

  slotState.autoProducers.hydroponic = 1;
  slotState.autoProducerEnabled.hydroponic = true;

  slotState.salvageMissions.push({
    id: 'm1',
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    autoDispatch: false,
    launchedDay: slotState.day,
    arrivalDay: slotState.day + 1,
  });

  const slotSummary = finishBusinessDay(slotState, createRuntimeState(), () => 0.0);
  assert.equal(slotState.inv.med_r1_base, 5);
  assert.equal(getStorageUsed(slotState), getStorageCapacity(slotState));
  assert.equal(slotSummary.morningAutoOrders?.length, 1);
  assert.equal(slotSummary.morningAutoOrders?.[0].qty, 5);
  assert.equal(slotSummary.morningAutoProducers?.length, 1);
  assert.equal(slotSummary.morningAutoProducers?.[0].storedToOverflow, true);
  assert.equal(slotSummary.salvageArrivedCount, 1);
  assert.equal('food_p1_base' in slotState.inv, false);
  assert.equal('food_f1_base' in slotState.inv, false);
  assert.ok((slotState.overflowDock.food_p1_base || 0) > 0);
  assert.ok((slotState.overflowDock.food_f1_base || 0) > 0);

  // ケース2（資金優先度）: 朝イチ自動仕入れ分は足りるが探査自動再派遣分は残らない資金状態
  const fundState = createDefaultState();
  fundState.shelf[0] = { id: 'food_r1_base', q: 0 };
  fundState.sold.food_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  fundState.autoMorning.food_r1_base = true;
  fundState.autoMorningQty.food_r1_base = 5;

  const unitPrice = getEffectiveAutoBuyPrice(fundState, 'food_r1_base');
  const orderCost = unitPrice * 5;
  const dispatchCost = getCurrentSalvageDispatchCost(fundState, 'f1');
  assert.ok(orderCost > 0);
  assert.ok(dispatchCost > 1);
  fundState.cr = orderCost + dispatchCost - 1;

  fundState.salvageMissions.push({
    id: 'm1',
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    autoDispatch: true,
    launchedDay: fundState.day,
    arrivalDay: fundState.day + 1,
  });

  const fundSummary = finishBusinessDay(fundState, createRuntimeState(), () => 0.0);
  assert.equal(fundSummary.morningAutoOrders?.length, 1);
  assert.equal(fundSummary.morningAutoOrders?.[0].qty, 5);
  assert.equal(fundState.shelf[0].q, 5);
  assert.equal(fundSummary.salvageArrivedCount, 1);
  assert.equal(fundState.salvageMissions.length, 0);
  assert.equal(fundState.cr, dispatchCost - 1);
  assert.ok(
    fundState.log.some((entry) => entry.t === 'サルベージ自動再派遣見送り: 近宙域（資金不足）')
  );
});

