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
  SHOP_CONFIG,
  SUPPLY_CONFIG,
  TRADER_CONFIG,
} from '../src/config/balance.ts';
import { GENRES, ITEMS, NEWS_EVENTS, getAutoProducer, getItem } from '../src/data/registry.ts';
import {
  buyAutoProducer,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  changeSalvagePolicy,
  changeSalvageTarget,
  dispatchSalvage,
  installTraderBeacon,
  repairGateStage,
  repayDebt,
  toggleAutoProducer,
  toggleSalvageAutoDispatch,
  tryMorningAutoOrderSlot,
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
  getAutoProducerMaxCount,
  getAutoProducerPrice,
  getBaseCustomerCount,
  getBoomDaysLeft,
  getBustle,
  getCurrentPrice,
  getCurrentTraderPrice,
  getMarketDailyStock,
  getMarketStock,
  getNewsCustomerMultiplier,
  getNewsDemandMultiplier,
  getRebuildEnergyCost,
  getSalvageBaseItemCount,
  getSalvageLevel,
  getSalvageMaxSlots,
  getSalvageQtyMultiplier,
  getSalvageQtyRange,
  getShopItems,
  getTraderCycleDays,
  isAutoProducerUnlocked,
  isBustleBoomActive,
  isNewsEffectActive,
  isRebuildEnergyReduced,
  isSalvageZoneUnlocked,
  isShopUnlocked,
} from '../src/engine/selectors.ts';
import { refreshMarketStockForDay, refreshTraderForDay } from '../src/engine/shops.ts';
import {
  advanceNewsState,
  createRuntimeState,
  finishBusinessDay,
  processCustomer,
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
  assert.equal(state.trader.nextArrivalDay, 18 + TRADER_CONFIG.cycleDaysByGateStage[4]);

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

  // 掘り出し物在庫(3..7)＆価格上限保証
  assert.deepEqual(TRADER_CONFIG.bargainStockRange, { min: 3, max: 7 });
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
      assert.ok(stock >= 3 && stock <= 7, `bargain stock ${stock} out of [3, 7]`);
      assert.ok(price >= 1 && price <= baseBuyPrice, `bargain price ${price} > baseBuyPrice ${baseBuyPrice}`);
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
  const stages: readonly GateStage[] = [0, 1, 2, 3, 4, 5];
  const stageStocks = stages.map((stage) => {
    progState.gateStage = stage;
    const stock = getMarketDailyStock(progState);
    assert.equal(stock, MARKET_STOCK_CONFIG.dailyStockByGateStage[stage]);
    assert.ok(stock > debtStock, `stage ${stage} stock (${stock}) must exceed debt stock (${debtStock})`);
    return stock;
  });
  assert.ok(stageStocks[0] < stageStocks[1] && stageStocks[1] < stageStocks[2]);
  assert.ok(stageStocks[0] < stageStocks[5]);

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
// 2. サルベージ（Lv/狙い撃ち/深層フォールバック/収支/自動再派遣）
// ===========================================================================
test('サルベージ: 探索Lv・ドローン増設・距離別個数・狙い撃ち・深層フォールバック', () => {
  const state = createDefaultState();
  state.cr = 500000;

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

  state.salvageExp = 4;
  assert.equal(getSalvageLevel(state), 1);
  state.salvageExp = 5;
  assert.equal(getSalvageLevel(state), 2);

  assert.deepEqual(FACILITY_COSTS.probe, [8000, 60000]);
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, false);

  // EXP加算でLv3到達＆f2解放
  state.salvageMissions = [];
  state.salvageExp = 11;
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
  assert.equal(resolveArrivingSalvage(state, createSequenceRng([0.0, 0.0])), 1);
  assert.equal(state.salvageExp, 12);
  assert.equal(getSalvageLevel(state), 3);
  assert.equal(isSalvageZoneUnlocked(state, 'f2'), true);
  assert.equal(state.salvageDiscovered.food_f1_base, 1);
  assert.ok(
    state.log.some((entry) => entry.t.includes('探索Lvアップ') && entry.t.includes('中宙域が解放されました'))
  );

  // probe Lv0=1枠 -> Lv1=2枠 -> Lv2=3枠
  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(dispatchSalvage(state, 'f2', 'deep').ok, false);

  assert.equal(upgradeFacility(state, 'probe').ok, true);
  assert.equal(getSalvageMaxSlots(state), 2);
  assert.equal(changeSalvagePolicy(state, 'f2', 'deep').ok, true);
  assert.equal(dispatchSalvage(state, 'f2').ok, true);
  assert.equal(state.salvageMissions.length, 2);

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
  assert.equal(upgradeFacility(state, 'probe').ok, false);

  // 距離別持ち帰り個数成長
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[2]; // Lv3
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'normal'), [3, 5]);
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'deep'), [2, 3]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [4, 7]);

  state.salvageExp = SALVAGE_CONFIG.levelThresholds[5]; // Lv6
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [5, 8]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'deep'), [3, 5]);

  state.salvageExp = SALVAGE_CONFIG.levelThresholds[9]; // Lv10
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f1', 'deep'), [5, 8]);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.0]))?.qty, 8);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'normal', createSequenceRng([0.0, 0.99]))?.qty, 12);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.0]))?.qty, 5);
  assert.equal(rollSalvageRewardWithQty(state, 'f1', 'deep', createSequenceRng([0.0, 0.5, 0.99]))?.qty, 8);

  state.salvageExp = SALVAGE_CONFIG.levelThresholds[14]; // Lv15
  assert.deepEqual(getSalvageQtyRange(state, 'f2', 'normal'), [8, 12]);
  assert.deepEqual(getSalvageQtyRange(state, 'f3', 'normal'), [7, 11]);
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

test('ゲート報酬(来客+30%・f1/f3段階ボーナス・f3所要日数)＆サルベージ収支', () => {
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
    const normalMinRecoveryRate = zoneId === 'f2' ? 0.8 : 1;
    assert.ok(normalItemPrice * normalMinRoll.qty >= zone.dispatchCost * normalMinRecoveryRate);

    const deepMinRoll = rollSalvageRewardWithQty(lv1State, zoneId, 'deep', createSequenceRng([0.0, 0.5, 0.0]));
    assert.ok(deepMinRoll);
    assert.equal(deepMinRoll.qty, zone.deepQtyRange[0]);
    const deepItemPrice = getItem(deepMinRoll.itemId)!.sellPrice;
    assert.equal(deepItemPrice, minBaseSellPrice);
    const deepMinRecoveryRate = zoneId === 'f2' ? 0.5 : 0.6;
    assert.ok(deepItemPrice * deepMinRoll.qty >= zone.dispatchCost * deepMinRecoveryRate);
  }
});

test('サルベージ自動再派遣・派遣中ロック: 正規化・未派遣拒否・ロック・朝再派遣・資金不足時OFF', () => {
  const fresh = createDefaultState();
  assert.deepEqual(fresh.salvageAutoDispatch, { f1: false, f2: false, f3: false });
  assert.deepEqual(fresh.salvageTargets, { f1: null, f2: null, f3: null });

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

  assert.equal(toggleSalvageAutoDispatch(fresh, 'f1').ok, false);
  assert.equal(toggleSalvageAutoDispatch(fresh, 'f2').ok, false);

  fresh.cr = 10000;
  fresh.salvageDiscovered.med_f1_base = 1;
  fresh.salvageAutoDispatch.f1 = true;
  assert.equal(dispatchSalvage(fresh, 'f1', 'normal').ok, true);
  assert.equal(fresh.salvageAutoDispatch.f1, false);

  assert.equal(changeSalvagePolicy(fresh, 'f1', 'deep').ok, false);
  assert.equal(changeSalvageTarget(fresh, 'f1', 'med_f1_base').ok, false);

  assert.equal(toggleSalvageAutoDispatch(fresh, 'f1', true).ok, false);
  assert.equal(toggleSalvageAutoDispatch(fresh, 'f1').ok, true);
  assert.equal(fresh.salvageAutoDispatch.f1, true);
  assert.equal(toggleSalvageAutoDispatch(fresh, 'f1').ok, true);
  assert.equal(fresh.salvageAutoDispatch.f1, false);

  const state = createDefaultState();
  state.cr = 10000;
  state.salvageExp = 12;
  state.lv.probe = 1;
  state.salvageDiscovered.gad_f1_base = 1;
  assert.equal(changeSalvageTarget(state, 'f1', 'gad_f1_base').ok, true);
  assert.equal(changeSalvagePolicy(state, 'f2', 'deep').ok, true);

  assert.equal(dispatchSalvage(state, 'f1', 'normal').ok, true);
  assert.equal(dispatchSalvage(state, 'f2', 'deep').ok, true);
  assert.equal(toggleSalvageAutoDispatch(state, 'f1').ok, true);
  assert.equal(toggleSalvageAutoDispatch(state, 'f2').ok, true);
  const crAfterManual = state.cr;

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
  assert.equal(state.cr, crAfterManual - SALVAGE_CONFIG.zones.f1.dispatchCost);

  const poorState = createDefaultState();
  poorState.cr = 100;
  poorState.salvageAutoDispatch.f1 = true;
  assert.equal(runMorningAutoSalvageDispatch(poorState), 0);
  assert.equal(poorState.salvageAutoDispatch.f1, false);
  assert.equal(poorState.salvageMissions.length, 0);
  assert.ok(
    poorState.log.some((entry) => entry.t === 'サルベージ自動再派遣見送り: 近宙域（資金不足）')
  );
});

// ===========================================================================
// 3. 自動生産ユニット
// ===========================================================================
test('自動生産ユニット: 定額＆上限・個別抽選＆好調判定・ON/OFF・debris解禁・満杯ドック格納', () => {
  const state = createDefaultState();
  state.cr = 1000000;

  const hydro = getAutoProducer('hydroponic')!;
  assert.equal(hydro.maxCount, 5);
  assert.equal(getAutoProducerPrice('hydroponic', 0), hydro.baseCost);
  assert.equal(getAutoProducerPrice('hydroponic', 4), hydro.baseCost);

  const scrap = getAutoProducer('scrap')!;
  assert.equal(scrap.maxCount, SCRAP_PRODUCER_MAX_COUNT);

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

  // power_grid_surplus 時の isRebuildEnergyReduced（rumorではfalse、activeまたは薬品バフ中でtrue）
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
    itemId: 'med_e1_mut_b',
    itemName: '試験薬',
    successBonus: 0,
    enCostMultiplier: 0.5,
    guaranteeSuccess: false,
  };
  assert.equal(isRebuildEnergyReduced(enState), true);
  assert.equal(getRebuildEnergyCost(enState, 'med_r2_mid'), 15);
});

// ===========================================================================
// 5. 店の賑わい＆ブーム
// ===========================================================================
test('店の賑わい: 通常加算と90%持ち越し、100%ブーム発動・維持・終了リセット、boost_buzz制限', () => {
  const state = createDefaultState();
  state.shelf[0] = { id: 'food_r1_base', q: 10 };
  state.shelf[1] = { id: 'med_r1_base', q: 10 };

  assert.equal(processCustomer(state, createSequenceRng([0.0, 0.0, 0.0])), true);
  assert.ok(Math.abs(state.bustle - 0.68) < 1e-9);
  assert.deepEqual(state.daySoldGenres, ['food']);

  assert.equal(processCustomer(state, createSequenceRng([0.99, 0.0, 0.0])), true);
  assert.ok(Math.abs(state.bustle - 1.52) < 1e-9);
  assert.deepEqual(state.daySoldGenres, ['food', 'med']);

  state.bustle = 55;
  const carrySummary = finishBusinessDay(state, createRuntimeState(), () => 0.5);
  assert.equal(state.bustle, Math.round(55 * 0.9));
  assert.equal(state.boomDaysLeft, 0);
  assert.deepEqual(state.daySoldGenres, []);
  assert.equal(carrySummary.boomEnded, undefined);

  // ブーム発動(2..4日)・維持・終了
  const boomState = createDefaultState();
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

  const runtime = createRuntimeState();
  const day1Summary = finishBusinessDay(boomState, runtime, () => 0.5);
  assert.equal(boomState.boomDaysLeft, 2);
  assert.equal(getBustle(boomState), 100);
  assert.equal(day1Summary.boomDaysRemaining, 2);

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

  // stepBusinessTick でのブーム発動通知＆正規化
  const tickState = createDefaultState();
  tickState.shelf[0] = { id: 'food_r1_base', q: 10 };
  tickState.bustle = 99.5;
  const tickRuntime = createRuntimeState();
  tickRuntime.running = true;
  tickRuntime.dayFactor = 10;
  const stepRes = stepBusinessTick(tickState, tickRuntime, createSequenceRng([0.0, 0.0, 0.0, 0.0, 0.99]));
  assert.equal(stepRes.boomStarted, true);
  assert.equal(tickState.boomDaysLeft, 4);

  const normalizedBoom = normalizeState({ bustle: 35, boomDaysLeft: 2.9 });
  assert.equal(normalizedBoom.boomDaysLeft, 2);
  assert.equal(normalizedBoom.bustle, 100);

  // boost_buzz 100%即発動とブーム中拒否
  const buzzState = createDefaultState();
  buzzState.inv.food_r1_final = 3;
  buzzState.bustle = 55;
  const triggerRes = useItem(buzzState, 'food_r1_final', 'boost_buzz', false, () => 0.0);
  assert.equal(triggerRes.ok, true);
  assert.equal(buzzState.inv.food_r1_final, 2);
  assert.equal(buzzState.bustle, 100);
  assert.equal(buzzState.boomDaysLeft, 2);

  const blockedRes = useItem(buzzState, 'food_r1_final', 'boost_buzz', false, () => 0.5);
  assert.deepEqual(blockedRes, { ok: false, toast: 'すでにブーム中です' });
  assert.equal(buzzState.inv.food_r1_final, 2);
});
