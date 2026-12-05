import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GENRES,
  FACILITIES,
  ITEMS,
  NEWS_EVENTS,
  getItem,
  getItemIconUrl,
  validateMasterData,
} from '../src/data/registry.ts';
import { createDefaultState, loadState, normalizeState } from '../src/engine/state.ts';
import {
  BUSINESS_DAY_CONFIG,
  BUSTLE_CONFIG,
  CLEAR_PHASE_CONFIG,
  NEWS_CONFIG,
  PHASE_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  RECYCLING_CONFIG,
  SALVAGE_CONFIG,
  SCAVENGE_CONFIG,
  SCHEMA_VERSION,
  STORAGE_KEY,
  SUPPLY_CONFIG,
  TRADER_CONFIG,
  WAREHOUSE_CONFIG,
} from '../src/config/balance.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canPromoteToNextRank,
  canReturnShelfSlotToStorage,
  canStoreItem,
  getAutoBuyFeeMultiplier,
  getBustle,
  getBustleBuyProbBonus,
  getBustleCustomerMultiplier,
  getCurrentBuyPrice,
  getCurrentSalvageDispatchCost,
  getCurrentTraderPrice,
  getDailyEnergyMax,
  getDaysUntilNewsUpdate,
  getEffectiveAutoBuyPrice,
  getEffectivePhaseConfig,
  getEligibleNewsEvents,
  getEmptyShelfSlotCount,
  getFirstEmptyShelfSlot,
  getItemAnalysisProgress,
  getMarketDailyCap,
  getMarketStock,
  getMassProdBonusChance,
  getMorningAutoTargetQty,
  getNewsCustomerMultiplier,
  getRankProgress,
  getReactorEnergyBonus,
  getReactorLevelBonus,
  getRealtimeAutoTargetQty,
  getRemovableZeroStockShelfSlotIndices,
  getRemovableZeroStockStorageItemIds,
  getShopItems,
  getSoldItemCount,
  getStartDayShelfWarnings,
  getMasteryLevel,
  getMutationProbability,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildMaxCost,
  getRebuildRemainingToImprove,
  getStorageCapacity,
  getStorageUsed,
  getTotalFreeItemSlots,
  getTraderRouteLabel,
  getTraderStock,
  hasEmptyShelfSlot,
  hasStorageSlot,
  isAnyAutoEnabled,
  isAnyAutoUnlocked,
  isAutoEligibleItem,
  isFacilityLocked,
  isGenreNewsDebuffed,
  isItemAnalysisComplete,
  isMarketItemAvailableOnDay,
  isMarketItemAvailableToday,
  isMarketItemAvailableTomorrow,
  isMarketItemRotating,
  isMorningAutoUnlocked,
  isNewsEligibleForState,
  isRealtimeAutoUnlocked,
  isWholesaleUnlocked,
} from '../src/engine/selectors.ts';
import {
  buyItem,
  buyTraderItem,
  claimSalvageDockItem,
  clearZeroStockShelfSlots,
  discardInventoryItem,
  discardShelfSlot,
  dispatchSalvage,
  discardZeroStockItems,
  buyWholesaleItem,
  promoteRank,
  purchaseInterstellarRoute,
  rebuildItem,
  removeShelfSlot,
  repayDebt,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  setShelfSlot,
  toggleMorningAuto,
  toggleRealtimeAuto,
  tryDroneRestockSlot,
  tryMorningAutoOrderSlot,
  tryMorningAutoOrderStorageItem,
  tryRealtimeAutoOrderSlot,
  tryRealtimeAutoOrderStorageItem,
  upgradeFacility,
} from '../src/engine/actions.ts';
import {
  createRuntimeState,
  finishBusinessDay,
  processCustomer,
  selectNextNewsEvent,
  skipBusinessDay,
  startBusinessDay,
  stepBusinessTick,
} from '../src/engine/simulation.ts';
import type { ItemUnlockNotice, SaleEvent } from '../src/types.ts';
import {
  getByproductChance,
  tryGenerateByproduct,
  tryMorningAutoScavenge,
} from '../src/engine/recycling.ts';
import {
  resolveArrivingSalvage,
  rollSalvageReward,
  rollSalvageRewardWithQty,
} from '../src/engine/salvage.ts';
import { grantItemToInventory, grantItemWithDestination } from '../src/engine/inventory.ts';
import { getStoryBeat } from '../src/data/stories.ts';
import { collectPendingPostDayStories } from '../src/engine/stories.ts';
import { refreshTraderForDay } from '../src/engine/shops.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('販売目標達成時にリビルド解放通知を生成する', () => {
  const state = createDefaultState();
  const item = ITEMS.find((candidate) => candidate.source === 'shop' && candidate.rebuild);
  assert.ok(item?.rebuild);

  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = item.rebuild.unlockSold - 1;
  const notices: { itemName: string; lines: readonly string[] }[] = [];

  assert.equal(processCustomer(state, () => 0, (notice) => notices.push(notice)), true);
  assert.equal(state.sold[item.id], item.rebuild.unlockSold);
  assert.deepEqual(notices, [
    { itemName: item.name, lines: ['リビルドが解放されました。'] },
  ]);
});

test('累計販売100個で手数料30%減、500個で手数料60%減の通知を生成する', () => {
  const state = createDefaultState();
  const item = ITEMS.find(
    (candidate) => candidate.source === 'shop' && candidate.unlockPhase === 1 && candidate.autoBuyPrice > 0
  );
  assert.ok(item);

  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.feeDiscountStep1Sold - 1;
  const step1Notices: { itemName: string; lines: readonly string[] }[] = [];

  assert.equal(processCustomer(state, () => 0, (notice) => step1Notices.push(notice)), true);
  assert.ok(
    step1Notices.some((notice) => notice.lines.includes('自動仕入れ手数料が30%減になりました。'))
  );
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `解析進捗: ${item.name} の自動仕入れ手数料が30%減`
    )
  );

  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.feeDiscountStep2Sold - 1;
  const step2Notices: { itemName: string; lines: readonly string[] }[] = [];

  assert.equal(processCustomer(state, () => 0, (notice) => step2Notices.push(notice)), true);
  assert.ok(
    step2Notices.some((notice) => notice.lines.includes('自動仕入れ手数料が60%減になりました。'))
  );
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `解析進捗: ${item.name} の自動仕入れ手数料が60%減`
    )
  );
});

test('マスターデータの整合性と160アイテム・合流ゼロ・アイコンファイルの存在を検証', () => {
  assert.equal(STORAGE_KEY, 'starport_rebuilder_v1');
  assert.deepEqual(validateMasterData(), []);
  assert.equal(GENRES.length, 4);
  assert.equal(ITEMS.length, 160);
  for (const genre of GENRES) {
    assert.equal(ITEMS.filter((item) => item.genre === genre.id).length, 40, `${genre.id} item count`);
  }
  assert.equal(ITEMS.filter((item) => item.isMutation).length, 28);
  assert.equal(new Set(ITEMS.map((item) => item.id)).size, 160);

  // 合流ゼロ検証（同一 rebuild.to / mutation.itemId への複数元が 0 件）
  const targetSources = new Map<string, string[]>();
  for (const item of ITEMS) {
    if (!item.rebuild) continue;
    const targets = [item.rebuild.to];
    if (item.rebuild.mutation) {
      targets.push(item.rebuild.mutation.itemId);
    }
    for (const targetId of targets) {
      assert.notEqual(targetId, item.id, `${item.id} must not rebuild into itself`);
      const sources = targetSources.get(targetId) ?? [];
      sources.push(item.id);
      targetSources.set(targetId, sources);
    }
  }
  const convergences = [...targetSources.entries()].filter(([, srcs]) => srcs.length > 1);
  assert.deepEqual(convergences, [], 'rebuild/mutation targets must have zero convergence');

  const storeFacility = FACILITIES.find((facility) => facility.id === 'store');
  assert.ok(storeFacility);
  assert.equal(WAREHOUSE_CONFIG.maxSlots, 28);
  assert.equal(storeFacility.costs.length + 3, WAREHOUSE_CONFIG.maxSlots);
  assert.deepEqual(
    FACILITIES.find((facility) => facility.id === 'salvage')?.costs,
    [2000, 7000, 22000]
  );
  assert.equal(SALVAGE_CONFIG.maxMissionSlots, 3);
  assert.equal(SALVAGE_CONFIG.dockCapacity, 10);

  const publicDir = path.resolve(__dirname, '../public');
  for (const item of ITEMS) {
    const rel = getItemIconUrl(item).replace(/^\.\//, '');
    const abs = path.join(publicDir, rel);
    assert.ok(fs.existsSync(abs), `Missing icon file for ${item.id}: ${abs}`);
  }
});

test('全160種の価格序列・変異メリハリ・入手元・回転係数・解禁フェーズを検証', () => {
  let marketCount = 0;
  let noMarketNormalCount = 0;
  let mutationCount = 0;
  const sourceCounts = new Map<string, number>();

  for (const item of ITEMS) {
    assert.ok(item.turnoverRate > 0, `${item.id} turnoverRate must be > 0`);
    sourceCounts.set(item.source, (sourceCounts.get(item.source) ?? 0) + 1);
    assert.equal(item.shopId !== null, item.source === 'shop', `${item.id} shop source and ID`);
    const [, group] = item.id.split('_');
    const expectedPhase =
      (group === 'd1' || group === 'd2') && (item.genre === 'arm' || item.genre === 'gad')
        ? 5
        : ({ r1: 1, r2: 6, sp: 2, d1: 4, d2: 4, e1: 2, e2: 5, f1: 3, f2: 3, f3: 3, g: 1 } as const)[group];
    assert.equal(item.unlockPhase, expectedPhase, `${item.id} unlock phase`);

    if (item.isMutation) {
      mutationCount += 1;
      assert.equal(item.buyPrice, 0, `${item.id} mutation buyPrice`);
      assert.ok(
        item.sellPrice > item.autoBuyPrice && item.autoBuyPrice > item.wholesalePrice,
        `${item.id} mutation must retain sell > auto > wholesale prices`
      );
    } else {
      assert.ok(
        item.sellPrice > item.autoBuyPrice && item.autoBuyPrice > item.wholesalePrice && item.wholesalePrice > 0,
        `${item.id} must satisfy sell > auto > wholesale > 0`
      );
    }

    if (item.buyPrice > 0) {
      marketCount += 1;
      assert.ok(
        item.sellPrice > item.autoBuyPrice &&
          item.autoBuyPrice > item.buyPrice &&
          item.buyPrice > item.wholesalePrice &&
          item.wholesalePrice > 0,
        `${item.id} must satisfy sell > auto > buy > wholesale > 0`
      );
    } else if (!item.isMutation) {
      noMarketNormalCount += 1;
    }
  }

  assert.equal(marketCount, 28);
  assert.equal(noMarketNormalCount, 104);
  assert.equal(mutationCount, 28);
  assert.deepEqual(Object.fromEntries(sourceCounts), {
    shop: 20,
    rebuild: 88,
    mutation: 28,
    trader: 8,
    salvage: 12,
    byproduct: 4,
  });

  // 変異品の価格メリハリ: R1/G変異は通常最終品の3.5倍以上、SP/F2/F3/R2変異は4倍以上
  for (const genre of GENRES) {
    for (const [mutGroup, minRatio] of [
      ['r1', 3.5],
      ['g', 3.5],
      ['sp', 4.0],
      ['f2', 4.0],
      ['f3', 4.0],
      ['r2', 4.0],
    ] as const) {
      const fin = getItem(`${genre.id}_${mutGroup}_final`)!;
      const mut = getItem(`${genre.id}_${mutGroup}_mut`)!;
      assert.ok(fin && mut, `missing ${genre.id}_${mutGroup} final/mut`);
      assert.ok(
        mut.sellPrice >= fin.sellPrice * minRatio,
        `${mut.id} (${mut.sellPrice}) must be >= ${minRatio}x ${fin.id} (${fin.sellPrice})`
      );
    }
  }

  for (const [id, expected] of Object.entries({
    food_r1_base: [30, 23, 34, 40, 1.35],
    food_g_mut: [0, 3200, 4460, 6000, 1.4],
    arm_g_mut: [0, 5300, 7325, 9800, 1.35],
    gad_sp_base: [480, 360, 540, 650, 1.05],
  })) {
    const item = getItem(id);
    assert.ok(item, `${id} must exist`);
    assert.deepEqual(
      [item.buyPrice, item.wholesalePrice, item.autoBuyPrice, item.sellPrice, item.turnoverRate],
      expected,
      `${id} listed prices and turnover`
    );
  }
});

test('自動補充単価がSUPPLY_CONFIGの係数に基づき算出され、全160種で設定される', () => {
  for (const item of ITEMS) {
    const expectedAutoBuyPrice =
      item.buyPrice > 0
        ? Math.round(
            item.buyPrice +
              (item.sellPrice - item.buyPrice) * SUPPLY_CONFIG.autoBuyMarketMarginFeeRate
          )
        : Math.round(
            item.wholesalePrice +
              (item.sellPrice - item.wholesalePrice) * SUPPLY_CONFIG.autoBuyWholesaleMarginFeeRate
          );
    assert.ok(item.autoBuyPrice > 0, `${item.id} must have autoBuyPrice > 0`);
    assert.equal(
      item.autoBuyPrice,
      expectedAutoBuyPrice,
      `${item.id} autoBuyPrice must follow SUPPLY_CONFIG`
    );

    if (item.genre === 'food' && item.source !== 'shop' && item.source !== 'trader') {
      const sellPrice80 = Math.round(item.sellPrice * 0.8);
      assert.ok(
        item.autoBuyPrice < sellPrice80,
        `${item.id} must remain profitable at 0.80x sellPrice (${item.autoBuyPrice} < ${sellPrice80})`
      );
    }
  }
});

test('系統C（4段階ルート）の最終リビルドが step2 -> final / mut で正しく定義されている', () => {
  for (const g of ['food', 'med', 'arm', 'gad'] as const) {
    const base = getItem(`${g}_sp_base`);
    const s1 = getItem(`${g}_sp_step1`);
    const s2 = getItem(`${g}_sp_step2`);
    const fin = getItem(`${g}_sp_final`);
    const mut = getItem(`${g}_sp_mut`);

    assert.ok(base && s1 && s2 && fin && mut);
    assert.equal(base.rebuild?.to, s1.id);
    assert.equal(s1.rebuild?.to, s2.id);
    assert.equal(s2.rebuild?.to, fin.id);
    assert.equal(s2.rebuild?.mutation?.itemId, mut.id);
    assert.equal(fin.rebuild, null);
    assert.equal(mut.isMutation, true);
  }
});

test('初期値・市場日次在庫消費・倉庫枠制限・リビルド効率・変異率を検証', () => {
  const state = createDefaultState();

  // 初期状態: CR 2,000, 借金 8,000, 棚2枠, 倉庫3枠
  assert.equal(state.cr, 2000);
  assert.equal(state.debt, 8000);
  assert.equal(state.shelf.length, 2);
  assert.equal(getMarketDailyCap(state, 'food_r1_base'), 22);
  assert.equal(getMarketStock(state, 'food_r1_base'), 22);

  // 市場日次在庫を消費し、上限超過・売り切れ時は購入不可
  state.cr = 2000;
  assert.equal(buyItem(state, 'food_r1_base', 8).ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), 14);
  assert.equal(buyItem(state, 'food_r1_base', 16).ok, false);
  assert.equal(buyItem(state, 'food_r1_base', 14).ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), 0);
  const soldOut = buyItem(state, 'food_r1_base', 1);
  assert.equal(soldOut.ok, false);
  assert.match(soldOut.toast ?? '', /売り切れ/);

  // 倉庫3枠＋棚2枠テスト（棚も埋まっていると新規購入できない）
  assert.equal(buyItem(state, 'med_r1_base', 2).ok, true);
  assert.equal(buyItem(state, 'arm_r1_base', 2).ok, true);
  assert.equal(getStorageUsed(state), 3);
  state.shelf = [
    { id: 'food_r1_mid', q: 1 },
    { id: 'med_r1_mid', q: 1 },
  ];
  const overflow = buyItem(state, 'gad_r1_base', 1);
  assert.equal(overflow.ok, false);
  assert.match(overflow.toast ?? '', /倉庫と陳列棚の枠/);

  // 棚にセットすると倉庫枠が1つ空く
  state.shelf = [
    { id: null, q: 0 },
    { id: null, q: 0 },
  ];
  assert.equal(setShelfSlot(state, 0, 'food_r1_base').ok, true);
  assert.equal(state.shelf[0].q, 22);
  assert.equal(getStorageUsed(state), 2);
  assert.equal(removeShelfSlot(state, 0).ok, true);
  assert.equal(getStorageUsed(state), 3);

  // リビルド効率: food_r1_base (40) -> food_r1_mid (160) => kmax = 4, difficulty = 2, stepSold = 50 (unlockSold = 15)
  assert.equal(getRebuildMaxCost('food_r1_base'), 4);
  state.sold.food_r1_base = 15;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 4);
  state.sold.food_r1_base = 65;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 3);
  state.sold.food_r1_base = 115;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 2);
  state.sold.food_r1_base = 165;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 1);

  // 変異率とリビルド実行
  state.news = 'interstellar_virus';
  const probWithoutScanner = getMutationProbability(state, 'med_r1_mid');
  assert.ok(Math.abs(probWithoutScanner - (0.15 * 0.05 + 0.1)) < 1e-9);

  state.inv = { med_r1_mid: 4 };
  state.sold.med_r1_mid = 25;
  const rbRes = rebuildItem(state, 'med_r1_mid', 1, false, () => 0.0);
  assert.equal(rbRes.ok, true);
  assert.equal(rbRes.mutationCount, 1);
  assert.equal(state.inv.med_r1_mut, 1);
  assert.equal(state.en, 76);
  assert.equal(state.xp, 30);
  assert.equal(getMasteryLevel(state), 0);
  assert.equal(getRebuildEnergyCost(state, 'med_r1_mid'), 24);
});

test('9段階フェーズ進行（借金完済→ランクG〜A→星間交易ルート買収→Clear）を検証', () => {
  const state = createDefaultState();

  // Phase 1: reactor はロック、shelf Lv1 は解放 (800 CR)
  state.cr = 20000;
  assert.equal(upgradeFacility(state, 'reactor').ok, false);
  assert.equal(upgradeFacility(state, 'shelf').ok, true);
  assert.equal(canBuyFromMarket(state, 'food_sp_base'), false);

  // Phase 1 -> Phase 2 (ランクG)
  assert.equal(repayDebt(state, true).ok, true);
  assert.equal(state.phase, 2);
  assert.equal(getDailyEnergyMax(state), 120);
  assert.equal(canBuyFromMarket(state, 'food_sp_base'), true);
  assert.equal(canBuyFromMarket(state, 'food_r2_base'), false);
  assert.equal(upgradeFacility(state, 'reactor').ok, true);

  // Phase 2 -> 3 -> 4 -> 5 -> 6 (ランクCでR2解禁) -> 7 -> 8 (ランクA)
  for (const item of ITEMS) {
    state.disc[item.id] = 1;
    state.sold[item.id] = 1;
  }
  state.total = PHASE_CONFIG[7].requiredTotalSales;
  state.cr = 5000000;

  for (let expectedPhase = 3; expectedPhase <= 8; expectedPhase += 1) {
    const res = promoteRank(state);
    assert.equal(res.ok, true, `Failed promoting to phase ${expectedPhase}`);
    assert.equal(state.phase, expectedPhase);
    if (expectedPhase < 6) {
      assert.equal(canBuyFromMarket(state, 'food_r2_base'), false);
    } else {
      assert.equal(canBuyFromMarket(state, 'food_r2_base'), true);
    }
  }

  assert.equal(PHASE_CONFIG[2].requiredTotalSales, 44000);
  assert.equal(PHASE_CONFIG[2].requiredDiscovered, 8);
  assert.equal(PHASE_CONFIG[2].examFee, 4500);
  assert.equal(PHASE_CONFIG[3].requiredTotalSales, 135000);
  assert.equal(PHASE_CONFIG[3].examFee, 11000);
  assert.equal(PHASE_CONFIG[4].requiredTotalSales, 880000);
  assert.equal(PHASE_CONFIG[5].requiredTotalSales, 5800000);
  assert.equal(PHASE_CONFIG[6].requiredTotalSales, 29000000);
  assert.equal(PHASE_CONFIG[7].requiredTotalSales, 62000000);
  assert.equal(PHASE_CONFIG[7].requiredDiscovered, 66);
  assert.equal(PHASE_CONFIG[7].examFee, 1400000);
  assert.equal(PHASE_CONFIG[8].routePrice, 78000000);
  assert.equal(PHASE_CONFIG[5].maxPurchaseQty, 9);
  assert.equal(PHASE_CONFIG[8].baseCustomers, 325);
  assert.equal(
    PHASE_CONFIG[1].rewardSummary,
    '報酬: 正規ショップ認可(ランクG)・特殊素材・定期行商解禁'
  );
  assert.equal(
    PHASE_CONFIG[2].rewardSummary,
    '報酬: サルベージ探査機・高精度スキャナ解禁'
  );
  assert.equal(
    PHASE_CONFIG[3].rewardSummary,
    '報酬: 新たな店舗・自動陳列ドローン解禁'
  );
  assert.equal(
    PHASE_CONFIG[4].rewardSummary,
    '報酬: 新たな店舗・定期行商 深域便・亜空間マーケティング解禁'
  );
  assert.equal(
    PHASE_CONFIG[5].rewardSummary,
    '報酬: ランク2素材(R2)・新たな店舗解禁'
  );
  assert.equal(PHASE_CONFIG[6].rewardSummary, '報酬: 量子量産モジュール解禁・市場規模拡大');
  assert.equal(PHASE_CONFIG[7].rewardSummary, '報酬: 星間交易ルート買収の解禁');
  assert.equal(PHASE_CONFIG[8].rewardSummary, '報酬: クリア＆エンドレス営業解放');

  // Phase 8 -> Clear (星間交易オーナー・来客340人)
  state.cr = PHASE_CONFIG[8].routePrice;
  assert.equal(purchaseInterstellarRoute(state).ok, true);
  assert.equal(state.end, true);
  assert.equal(getEffectivePhaseConfig(state).baseCustomers, CLEAR_PHASE_CONFIG.baseCustomers);
  assert.equal(getEffectivePhaseConfig(state).baseCustomers, 340);
});

test('自動仕入れ端末(Lv1/Lv2)・対象範囲・手数料割引カーブ(100/500/999)・市場在庫日次全回復を検証', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.cr = 100000;

  // Phase 1では自動仕入れ端末がロック、Phase 2(ランクG)で解放
  const autoFac = FACILITIES.find((f) => f.id === 'autoSupply')!;
  assert.ok(autoFac);
  assert.equal(isFacilityLocked(state, autoFac), true);
  assert.equal(upgradeFacility(state, 'autoSupply').ok, false);

  state.phase = 2;
  state.debt = 0;
  assert.equal(isFacilityLocked(state, autoFac), false);

  // 図鑑未登録では対象外、図鑑登録済み＆設備Lv0でも未解放
  assert.equal(isAutoEligibleItem(state, 'food_r1_base'), false);
  state.disc.food_r1_base = 1;
  assert.equal(isAutoEligibleItem(state, 'food_r1_base'), true);
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_base'), false);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_base'), false);

  // Lv1(3500 CR)で朝補充のみ解放、Lv2(15000 CR)で随時補充も解放
  assert.equal(upgradeFacility(state, 'autoSupply').ok, true);
  assert.equal(state.lv.autoSupply, 1);
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_base'), true);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_base'), false);
  assert.equal(toggleMorningAuto(state, 'food_r1_base').ok, true);
  assert.equal(state.autoMorning.food_r1_base, true);

  // 営業開始時には朝補充は発動しない
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  const crBeforeStart = state.cr;
  assert.equal(startBusinessDay(state, runtime, () => 0.99), true);
  assert.equal(state.shelf[0].q, 5);
  assert.equal(state.cr, crBeforeStart);

  // 営業終了で市場在庫が全回復し、翌朝分の朝補充（目標50個まで autoBuyPrice 34 CR）が発動する
  state.marketStock.food_r1_base = 0;
  const summary = finishBusinessDay(state, runtime, () => 0.99);
  assert.ok(summary);
  assert.equal(getMarketStock(state, 'food_r1_base'), getMarketDailyCap(state, 'food_r1_base'));
  assert.equal(state.shelf[0].q, 50);
  assert.equal(state.cr, crBeforeStart - 45 * 34);
  assert.equal(state.dayExp, 45 * 34);
  assert.deepEqual(summary.morningAutoOrders, [
    { itemName: getItem('food_r1_base')!.name, qty: 45, cost: 45 * 34 },
  ]);

  // Lv2導入で随時補充が解放（リビルド中間品・副産物・行商・サルベージも図鑑登録で販売0から対象）
  assert.equal(upgradeFacility(state, 'autoSupply').ok, true);
  assert.equal(state.lv.autoSupply, 2);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_base'), true);
  assert.equal(toggleRealtimeAuto(state, 'food_r1_base').ok, true);
  state.shelf[0] = { id: 'food_r1_base', q: 9 };
  const crBeforeShopRt = state.cr;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].q, 50);
  assert.equal(state.cr, crBeforeShopRt - 41 * 34);

  for (const id of ['food_r1_mid', 'food_g_by1', 'food_e1_base', 'food_f1_base']) {
    state.disc[id] = 1;
    assert.equal(isAutoEligibleItem(state, id), true, `${id} should be auto eligible once discovered`);
    assert.equal(isMorningAutoUnlocked(state, id), true);
    assert.equal(isRealtimeAutoUnlocked(state, id), true);
  }

  // 手数料割引カーブの検証: food_r1_mid (wholesale=90, autoBuy=122, 手数料=32)
  assert.equal(getAutoBuyFeeMultiplier(state, 'food_r1_mid'), 1);
  assert.equal(getEffectiveAutoBuyPrice(state, 'food_r1_mid'), 122);
  state.sold.food_r1_mid = 100; // 30%減 -> round(90 + 32*0.7) = 112
  assert.equal(getAutoBuyFeeMultiplier(state, 'food_r1_mid'), 0.7);
  assert.equal(getEffectiveAutoBuyPrice(state, 'food_r1_mid'), 112);
  state.sold.food_r1_mid = 500; // 60%減 -> round(90 + 32*0.4) = 103
  assert.equal(getAutoBuyFeeMultiplier(state, 'food_r1_mid'), 0.4);
  assert.equal(getEffectiveAutoBuyPrice(state, 'food_r1_mid'), 103);
  state.sold.food_r1_mid = 999; // 100%減(無料) -> 90
  assert.equal(getAutoBuyFeeMultiplier(state, 'food_r1_mid'), 0);
  assert.equal(getEffectiveAutoBuyPrice(state, 'food_r1_mid'), 90);

  // 随時補充が割引後単価で実行されること（500個で103 CR、999個で90 CR）
  assert.equal(toggleRealtimeAuto(state, 'food_r1_mid').ok, true);
  state.sold.food_r1_mid = 500;
  state.shelf[1] = { id: 'food_r1_mid', q: 9 };
  const crBeforeDiscountRt = state.cr;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[1]), true);
  assert.equal(state.shelf[1].q, 50);
  assert.equal(state.cr, crBeforeDiscountRt - 41 * 103);

  state.sold.food_r1_mid = 999;
  assert.equal(isWholesaleUnlocked(state, 'food_r1_mid'), true);
  const crBeforeWholesale = state.cr;
  assert.equal(buyWholesaleItem(state, 'food_r1_mid', 10).ok, true);
  assert.equal(state.cr, crBeforeWholesale - 10 * 90);

  // 最終加工品・変異品は図鑑登録済みでも998個までは対象外、999個で解放
  state.disc.food_r1_final = 1;
  state.sold.food_r1_final = 998;
  assert.equal(isAutoEligibleItem(state, 'food_r1_final'), false);
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_final'), false);
  state.sold.food_r1_final = 999;
  assert.equal(isAutoEligibleItem(state, 'food_r1_final'), true);
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_final'), true);
  assert.equal(getEffectiveAutoBuyPrice(state, 'food_r1_final'), getItem('food_r1_final')!.wholesalePrice);

  state.disc.food_r1_mut = 1;
  state.sold.food_r1_mut = 998;
  assert.equal(isWholesaleUnlocked(state, 'food_r1_mut'), false);
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_mut'), false);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_mut'), false);

  state.sold.food_r1_mut = 999;
  assert.equal(isWholesaleUnlocked(state, 'food_r1_mut'), true);
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_mut'), true);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_mut'), true);
  assert.equal(toggleMorningAuto(state, 'food_r1_mut').ok, true);
  assert.equal(toggleRealtimeAuto(state, 'food_r1_mut').ok, true);

  const mutItem = getItem('food_r1_mut')!;
  state.cr = 100000;
  const crBeforeMutWholesale = state.cr;
  assert.equal(buyWholesaleItem(state, 'food_r1_mut', 5).ok, true);
  assert.equal(state.cr, crBeforeMutWholesale - 5 * mutItem.wholesalePrice);

  // 999個到達後は手数料無料（wholesalePrice）で朝補充が実行される
  state.shelf[1] = { id: 'food_r1_mut', q: 5 };
  const crBeforeMutAuto = state.cr;
  assert.deepEqual(tryMorningAutoOrderSlot(state, state.shelf[1]), {
    itemName: mutItem.name,
    qty: 45,
    cost: 45 * mutItem.wholesalePrice,
  });
  assert.equal(state.shelf[1].q, 50);
  assert.equal(state.cr, crBeforeMutAuto - 45 * mutItem.wholesalePrice);
});

test('段階的解析進捗セレクタと100/500/999個到達時の通知(isMastered)を検証', () => {
  const state = createDefaultState();

  // 1. リビルドあり: 0..14 -> 15(リビルド) -> 100(30%減) -> 500(60%減) -> 999(卸・無料) -> 完了
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_base'), {
    current: 0,
    target: 15,
    nextGoal: 'リビルド解放',
    completed: false,
  });
  state.sold.food_r1_base = 15;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_base'), {
    current: 15,
    target: 100,
    nextGoal: '自動仕入れ手数料30%減',
    completed: false,
  });
  state.sold.food_r1_base = 100;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_base'), {
    current: 100,
    target: 500,
    nextGoal: '自動仕入れ手数料60%減',
    completed: false,
  });
  state.sold.food_r1_base = 500;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_base'), {
    current: 500,
    target: 999,
    nextGoal: 'メーカー卸契約・手数料無料',
    completed: false,
  });
  assert.equal(isItemAnalysisComplete(state, 'food_r1_base'), false);

  // 2. 市場外リビルド中間品も共通ルート (25 -> 100 -> 500 -> 999)
  state.sold.food_r1_mid = 25;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_mid'), {
    current: 25,
    target: 100,
    nextGoal: '自動仕入れ手数料30%減',
    completed: false,
  });
  state.sold.food_r1_mid = 500;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_mid'), {
    current: 500,
    target: 999,
    nextGoal: 'メーカー卸契約・手数料無料',
    completed: false,
  });

  // 3. 最終加工品・変異品も共通ルート (0 -> 100 -> 500 -> 999)
  state.sold.food_r1_final = 320;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_final'), {
    current: 320,
    target: 500,
    nextGoal: '自動仕入れ手数料60%減',
    completed: false,
  });
  state.sold.food_r1_final = 500;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_final'), {
    current: 500,
    target: 999,
    nextGoal: 'メーカー卸契約・自動仕入れ解放',
    completed: false,
  });

  state.sold.food_r1_mut = 600;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_mut'), {
    current: 600,
    target: 999,
    nextGoal: '特注量産卸・自動仕入れ解放',
    completed: false,
  });

  // 3b. 500到達時の手数料60%減通知とログ
  const baseItem = getItem('food_r1_base')!;
  state.shelf[0] = { id: 'food_r1_base', q: 1 };
  state.sold.food_r1_base = 499;
  const step2Notices: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (notice) => step2Notices.push(notice)), true);
  assert.deepEqual(step2Notices, [
    {
      itemName: baseItem.name,
      lines: ['自動仕入れ手数料が60%減になりました。'],
    },
  ]);
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `解析進捗: ${baseItem.name} の自動仕入れ手数料が60%減`
    )
  );

  // 4. リビルド素材品999到達時の isMastered 通知とログ
  state.shelf[0] = { id: 'food_r1_base', q: 1 };
  state.sold.food_r1_base = 998;
  const normalNotices: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (notice) => normalNotices.push(notice)), true);
  assert.equal(isItemAnalysisComplete(state, 'food_r1_base'), true);
  assert.deepEqual(getItemAnalysisProgress(state, 'food_r1_base'), {
    current: 999,
    target: 999,
    nextGoal: '解析完了',
    completed: true,
  });
  assert.deepEqual(normalNotices, [
    {
      itemName: baseItem.name,
      lines: ['完全解析完了！メーカー卸契約・自動仕入れ手数料無料が解放されました。'],
      isMastered: true,
    },
  ]);
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `完全解析完了: ${baseItem.name}（メーカー卸契約・手数料無料）`
    )
  );

  // 4b. 最終加工品999到達時の isMastered 通知とログ（メーカー卸契約・自動仕入れ解放）
  const finalItem = getItem('food_r1_final')!;
  state.shelf[0] = { id: 'food_r1_final', q: 1 };
  state.sold.food_r1_final = 998;
  const finalNotices: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (notice) => finalNotices.push(notice)), true);
  assert.deepEqual(finalNotices, [
    {
      itemName: finalItem.name,
      lines: ['完全解析完了！メーカー卸契約・自動仕入れが解放されました。'],
      isMastered: true,
    },
  ]);
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `完全解析完了: ${finalItem.name}（メーカー卸契約・自動仕入れ解放）`
    )
  );

  // 5. 変異品999到達時の isMastered 通知とログ
  const mutItem = getItem('food_r1_mut')!;
  state.shelf[0] = { id: 'food_r1_mut', q: 1 };
  state.sold.food_r1_mut = 998;
  const mutNotices: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (notice) => mutNotices.push(notice)), true);
  assert.equal(isItemAnalysisComplete(state, 'food_r1_mut'), true);
  assert.deepEqual(mutNotices, [
    {
      itemName: mutItem.name,
      lines: ['完全解析完了！構造再現により特注量産卸・自動仕入れが解放されました。'],
      isMastered: true,
    },
  ]);
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `完全解析完了: ${mutItem.name}（特注量産卸・自動仕入れ解放）`
    )
  );
});

test('行商・サルベージ品もリビルド素材のため共通進捗となり、999到達時はメーカー卸契約・手数料無料になる', () => {
  const state = createDefaultState();
  const traderItem = getItem('food_e1_base')!;
  const salvageItem = getItem('food_f1_base')!;

  state.sold.food_e1_base = 15;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_e1_base'), {
    current: 15,
    target: 100,
    nextGoal: '自動仕入れ手数料30%減',
    completed: false,
  });
  state.sold.food_f1_base = 500;
  assert.deepEqual(getItemAnalysisProgress(state, 'food_f1_base'), {
    current: 500,
    target: 999,
    nextGoal: 'メーカー卸契約・手数料無料',
    completed: false,
  });

  state.shelf[0] = { id: 'food_e1_base', q: 1 };
  state.sold.food_e1_base = 998;
  const traderNotices: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (notice) => traderNotices.push(notice)), true);
  assert.deepEqual(traderNotices, [
    {
      itemName: traderItem.name,
      lines: ['完全解析完了！メーカー卸契約・自動仕入れ手数料無料が解放されました。'],
      isMastered: true,
    },
  ]);
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `完全解析完了: ${traderItem.name}（メーカー卸契約・手数料無料）`
    )
  );

  state.shelf[0] = { id: 'food_f1_base', q: 1 };
  state.sold.food_f1_base = 998;
  const salvageNotices: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (notice) => salvageNotices.push(notice)), true);
  assert.deepEqual(salvageNotices, [
    {
      itemName: salvageItem.name,
      lines: ['完全解析完了！メーカー卸契約・自動仕入れ手数料無料が解放されました。'],
      isMastered: true,
    },
  ]);
  assert.ok(
    state.log.some(
      (entry) =>
        entry.c === 'unl' &&
        entry.t === `完全解析完了: ${salvageItem.name}（メーカー卸契約・手数料無料）`
    )
  );
});

test('常設専門店とE1/E2行商の購入・周期在庫リセット・自動仕入れ対象外を検証', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.phase = 2;
  state.cr = 10000;

  assert.equal(state.trader.nextArrivalDay, 4);
  assert.equal(canBuyFromMarket(state, 'food_e1_base'), false);
  assert.equal(canBuyFromTrader(state, 'food_e1_base'), false);
  assert.equal(getShopItems(state, 'bio').length, 0);

  for (let day = 0; day < 3; day += 1) {
    assert.equal(startBusinessDay(state, runtime, () => 0), true);
    assert.ok(skipBusinessDay(state, runtime, () => 0));
  }

  assert.equal(state.day, 4);
  assert.equal(state.trader.route, 'e1');
  assert.equal(state.trader.arrivalCount, 1);
  const e1Id = Object.keys(state.trader.stock).find(
    (id) => id.includes('_e1_') && !state.trader.bargainIds.includes(id)
  )!;
  assert.ok(e1Id);
  const e1InitialStock = getTraderStock(state, e1Id);
  assert.ok(
    e1InitialStock >= TRADER_CONFIG.stockByRoute.e1.min &&
      e1InitialStock <= TRADER_CONFIG.stockByRoute.e1.max
  );
  assert.equal(canBuyFromTrader(state, e1Id), true);
  assert.equal(buyItem(state, e1Id, 1).ok, false);
  const e1Price = getCurrentTraderPrice(state, e1Id);
  assert.equal(buyTraderItem(state, e1Id, 2).ok, true);
  assert.equal(getTraderStock(state, e1Id), e1InitialStock - 2);
  assert.equal(state.cr, 10000 - e1Price * 2);
  assert.equal(state.dayExp, e1Price * 2);

  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  assert.ok(skipBusinessDay(state, runtime, () => 0));
  assert.equal(state.day, 5);
  assert.equal(state.trader.route, null);
  assert.deepEqual(state.trader.stock, {});

  const phaseThree = createDefaultState();
  phaseThree.phase = 3;
  assert.deepEqual(getShopItems(phaseThree, 'bio'), []);

  const phaseFour = createDefaultState();
  phaseFour.phase = 4;
  phaseFour.cr = 1000;
  assert.deepEqual(
    getShopItems(phaseFour, 'bio').map((item) => item.id).sort(),
    ['food_d1_base', 'food_d2_base', 'med_d1_base', 'med_d2_base']
  );
  assert.equal(canBuyFromMarket(phaseFour, 'food_d1_base'), true);
  assert.equal(buyItem(phaseFour, 'food_d1_base', 1).ok, true);
  assert.equal(phaseFour.cr, 692);

  state.phase = 5;
  state.cr = 50000;
  for (let day = 0; day < 3; day += 1) {
    assert.equal(startBusinessDay(state, runtime, () => 0), true);
    assert.ok(skipBusinessDay(state, runtime, () => 0));
  }
  assert.equal(state.day, 8);
  assert.equal(state.trader.route, 'e2');
  assert.equal(state.trader.arrivalCount, 2);
  const e2Id = Object.keys(state.trader.stock).find(
    (id) => id.includes('_e2_') && !state.trader.bargainIds.includes(id)
  )!;
  assert.ok(e2Id);
  const e2Stock = getTraderStock(state, e2Id);
  assert.ok(
    e2Stock >= TRADER_CONFIG.stockByRoute.e2.min &&
      e2Stock <= TRADER_CONFIG.stockByRoute.e2.max
  );
  assert.equal(canBuyFromTrader(state, e2Id), true);
  assert.equal(buyTraderItem(state, e2Id, 1).ok, true);

  state.lv.autoSupply = 2;
  state.disc.food_e1_base = 1;
  state.disc.food_f1_base = 1;
  state.sold.food_e1_base = 999;
  state.sold.food_f1_base = 999;
  assert.equal(isWholesaleUnlocked(state, 'food_e1_base'), true);
  assert.equal(isWholesaleUnlocked(state, 'food_f1_base'), true);
  assert.equal(isMorningAutoUnlocked(state, 'food_e1_base'), true);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_e1_base'), true);
  assert.equal(isMorningAutoUnlocked(state, 'food_f1_base'), true);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_f1_base'), true);
});

test('サルベージ費用・所要日数(1/2/3日)・宙域別抽選・販売実績ジャンル連動と設備レベル条件を検証', () => {
  const state = createDefaultState();
  state.cr = 10000;
  state.lv.salvage = 1;
  assert.equal(dispatchSalvage(state, 'nearbyDebris').ok, false);
  state.phase = 2;
  assert.equal(dispatchSalvage(state, 'nearbyDebris').ok, false);

  state.phase = 3;
  assert.equal(dispatchSalvage(state, 'derelictResearch').ok, false);
  assert.equal(dispatchSalvage(state, 'nearbyDebris').ok, true);
  assert.equal(state.cr, 9750);
  assert.equal(state.dayExp, 250);
  assert.deepEqual(state.salvageMissions, [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 1,
      arrivalDay: 2,
      rewardResolved: false,
      rewardItemId: null,
      rewardQty: 1,
    },
  ]);
  assert.equal(dispatchSalvage(state, 'nearbyDebris').ok, false);

  const runtime = createRuntimeState();
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  assert.ok(skipBusinessDay(state, runtime, () => 0));
  assert.equal(state.day, 2);
  assert.equal(state.inv.food_f1_base, 3);
  assert.equal(state.salvageMissions.length, 0);

  // 宙域別抽選: nearbyDebris (f1Base 0.65 / legacyJunk 0.35)
  assert.equal(rollSalvageReward(state, 'nearbyDebris', () => 0), 'food_f1_base');
  const legacyAreaRoll = [0.7, 0];
  assert.equal(
    rollSalvageReward(state, 'nearbyDebris', () => legacyAreaRoll.shift() ?? 0),
    'food_r1_base'
  );

  // 2日(derelictResearch)と3日(deepRuin)の所要日数と抽選テーブル
  state.lv.salvage = 3;
  state.cr = 20000;
  assert.equal(dispatchSalvage(state, 'derelictResearch').ok, true);
  assert.equal(state.salvageMissions[0].arrivalDay, state.day + 2);
  assert.equal(dispatchSalvage(state, 'deepRuin').ok, true);
  assert.equal(state.salvageMissions[1].arrivalDay, state.day + 3);

  // 1営業日経過(Day 3): 未到着のため回収されない
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  assert.ok(skipBusinessDay(state, runtime, () => 0));
  assert.equal(state.day, 3);
  assert.equal(state.salvageMissions.length, 2);

  // 2営業日経過(Day 4): derelictResearch が到着
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  assert.ok(skipBusinessDay(state, runtime, () => 0));
  assert.equal(state.day, 4);
  assert.equal(state.inv.food_f2_base, 3);
  assert.equal(state.salvageMissions.length, 1);

  // 3営業日経過(Day 5): deepRuin が到着
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  assert.ok(skipBusinessDay(state, runtime, () => 0));
  assert.equal(state.day, 5);
  assert.equal(state.inv.food_f3_base, 2);
  assert.equal(state.salvageMissions.length, 0);

  assert.equal(
    rollSalvageReward(state, 'derelictResearch', (() => { const s = [0.7, 0]; return () => s.shift() ?? 0; })()),
    'food_f2_mid'
  );
  assert.equal(
    rollSalvageReward(state, 'derelictResearch', (() => { const s = [0.95, 0]; return () => s.shift() ?? 0; })()),
    'food_f2_mut'
  );
  assert.equal(
    rollSalvageReward(state, 'deepRuin', (() => { const s = [0.6, 0]; return () => s.shift() ?? 0; })()),
    'food_f3_final'
  );
  assert.equal(
    rollSalvageReward(state, 'deepRuin', (() => { const s = [0.9, 0]; return () => s.shift() ?? 0; })()),
    'food_f3_mut'
  );

  // 販売実績ジャンル連動: 1ジャンル(med)のみ販売実績があればそのジャンルのみ回収される
  const genreSyncState = createDefaultState();
  genreSyncState.phase = 4;
  genreSyncState.lv.salvage = 3;
  genreSyncState.sold.med_r1_base = 1;
  for (const r of [0, 0.25, 0.5, 0.99]) {
    const rolled = rollSalvageReward(genreSyncState, 'derelictResearch', () => r);
    assert.ok(rolled?.startsWith('med_'), `expected med_ item for roll=${r}, got ${rolled}`);
  }

  // 全宙域・境界値でハズレ(null)が発生せず、rewardQtyByOutcomeの個数範囲に従う
  for (const zoneId of ['nearbyDebris', 'derelictResearch', 'deepRuin'] as const) {
    for (const r of [0, 0.25, 0.5, 0.75, 0.94, 0.985, 0.9999]) {
      const rolled = rollSalvageRewardWithQty(state, zoneId, () => r);
      assert.ok(rolled !== null, `${zoneId} should never return null at roll=${r}`);
      assert.ok(rolled.qty >= 1 && rolled.qty <= 8);
    }
  }
  assert.equal(
    rollSalvageRewardWithQty(state, 'nearbyDebris', (() => { const seq = [0, 0, 0.99]; return () => seq.shift() ?? 0; })())?.qty,
    5
  );
  assert.equal(
    rollSalvageRewardWithQty(state, 'deepRuin', (() => { const seq = [0, 0, 0.99]; return () => seq.shift() ?? 0; })())?.qty,
    3
  );
  assert.equal(
    rollSalvageRewardWithQty(state, 'deepRuin', (() => { const seq = [0.95, 0, 0.99]; return () => seq.shift() ?? 0; })())?.qty,
    1
  );

  const maxDispatchState = createDefaultState();
  maxDispatchState.phase = 4;
  maxDispatchState.cr = 20000;
  maxDispatchState.lv.salvage = 3;
  assert.equal(dispatchSalvage(maxDispatchState, 'deepRuin').ok, true);
  assert.equal(dispatchSalvage(maxDispatchState, 'nearbyDebris').ok, true);
  assert.equal(dispatchSalvage(maxDispatchState, 'nearbyDebris').ok, true);
  assert.equal(dispatchSalvage(maxDispatchState, 'nearbyDebris').ok, false);
  assert.equal(maxDispatchState.salvageMissions.length, SALVAGE_CONFIG.maxMissionSlots);
});

test('倉庫満杯時は最大10種類の一時保管ドックへ退避し、報酬を失わない', () => {
  const state = createDefaultState();
  state.phase = 4;
  state.cr = 10000;
  state.lv.salvage = 1;
  state.lv.store = 1;
  state.inv = {
    food_r1_base: 1,
    med_r1_base: 1,
    arm_r1_base: 1,
    gad_r1_base: 1,
  };
  state.shelf = [
    { id: 'food_r1_mid', q: 1 },
    { id: 'med_r1_mid', q: 1 },
  ];
  state.salvageDock = Object.fromEntries(
    [
      'food_r1_base',
      'med_r1_base',
      'arm_r1_base',
      'gad_r1_base',
      'food_sp_base',
      'med_sp_base',
      'arm_sp_base',
      'gad_sp_base',
      'food_r2_base',
      'med_r2_base',
    ].map((id) => [id, 1])
  );

  assert.equal(dispatchSalvage(state, 'nearbyDebris').ok, true);
  const runtime = createRuntimeState();
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  assert.ok(skipBusinessDay(state, runtime, () => 0));
  assert.equal(state.salvageMissions.length, 1);
  assert.equal(state.salvageMissions[0].rewardResolved, true);
  assert.equal(state.salvageMissions[0].rewardItemId, 'food_f1_base');
  assert.equal(state.salvageMissions[0].rewardQty, 3);

  assert.equal(claimSalvageDockItem(state, 'food_r1_base', 1).ok, true);
  assert.equal(state.salvageDock.food_f1_base, 3);
  assert.equal(state.salvageMissions.length, 0);
  assert.equal(Object.keys(state.salvageDock).length, SALVAGE_CONFIG.dockCapacity);
});

test('副産物は一律25%で抽選し、倉庫満杯時は見送り通知と未発見名隠しを行いメイン加工とG系再生を継続する', () => {
  const byproductState = createDefaultState();
  assert.equal(getByproductChance(byproductState), RECYCLING_CONFIG.byproductChance);
  assert.equal(getByproductChance(byproductState), 0.25);
  byproductState.lv.scan = 3;
  assert.equal(getByproductChance(byproductState), 0.25);
  assert.equal(tryGenerateByproduct(byproductState, 'food', () => 0), 'gained');
  assert.equal(byproductState.inv.food_g_by1, 1);

  const fullState = createDefaultState();
  fullState.sold.food_r1_base = 15;
  fullState.inv = { food_r1_base: 5, med_r1_base: 1 };
  fullState.shelf = [
    { id: 'arm_r1_base', q: 1 },
    { id: 'gad_r1_base', q: 1 },
  ];
  const fullRolls = [0.99, 0]; // 変異なし、副産物発生
  const mainResult = rebuildItem(fullState, 'food_r1_base', 1, false, () => fullRolls.shift() ?? 0);
  assert.equal(mainResult.ok, true);
  assert.equal(mainResult.normalCount, 1);
  assert.equal(fullState.inv.food_r1_base, 1);
  assert.equal(fullState.inv.food_r1_mid, 1);
  assert.equal(fullState.inv.food_g_by1, undefined);
  assert.match(mainResult.toast ?? '', /（倉庫・陳列棚満杯で副産物を見送り）/);
  assert.ok(
    fullState.log.some(
      (entry) => entry.t === '副産物: ？？？ は倉庫・陳列棚満杯のため回収を見送りました'
    )
  );

  // 発見済みの副産物を見送る場合は実名で記録される
  fullState.disc.food_g_by1 = 1;
  assert.equal(tryGenerateByproduct(fullState, 'food', () => 0), 'skipped');
  assert.ok(
    fullState.log.some(
      (entry) =>
        entry.t === `副産物: ${getItem('food_g_by1')!.name} は倉庫・陳列棚満杯のため回収を見送りました`
    )
  );

  const recycleState = createDefaultState();
  recycleState.cr = 12345;
  recycleState.sold.food_g_mid = 25;
  recycleState.inv.food_g_mid = 3;
  const creditsBefore = recycleState.cr;
  const recycleResult = rebuildItem(recycleState, 'food_g_mid', 1, false, () => 0);
  assert.equal(recycleResult.ok, true);
  assert.equal(recycleState.inv.food_g_mut, 1);
  assert.equal(recycleState.cr, creditsBefore);
});

test('現行スキーマ(v1)の normalizeState 正規化と loadState のバージョン不一致フォールバックを検証する', () => {
  assert.equal(SCHEMA_VERSION, 1);

  const normalized = normalizeState({
    version: SCHEMA_VERSION,
    day: 37,
    cr: 50000,
    debt: 0,
    phase: 5,
    inv: { food_r1_base: 8, unknown_item: 99, 0: 5 },
    disc: { food_r1_base: 1, bad_id: 1 },
    sold: { food_r1_base: 12, 1: 3 },
    shelf: [
      { id: 'food_r1_mid', q: 6 },
      { id: 0, q: 4 },
    ],
    lv: { store: 99, salvage: 99 },
    news: 'new_comm_protocol',
    autoMorning: { food_r1_base: true, unknown_item: true },
    autoRealtime: { food_r1_mid: true },
    trader: { nextArrivalDay: -1, arrivalCount: -2, route: 'unknown', stock: { food_r1_base: 7 } },
    salvageMissions: [
      { zoneId: 'nearbyDebris', launchedDay: 37, arrivalDay: 38 },
      { zoneId: 'invalidZone', launchedDay: 37, arrivalDay: 38 },
    ],
    salvageDock: { food_r1_base: 4, missing_item: 3 },
  });

  assert.equal(normalized.version, SCHEMA_VERSION);
  assert.equal(normalized.phase, 5);
  assert.deepEqual(normalized.inv, { food_r1_base: 8 });
  assert.deepEqual(normalized.disc, { food_r1_base: 1 });
  assert.deepEqual(normalized.sold, { food_r1_base: 12 });
  assert.equal(normalized.shelf[0].id, 'food_r1_mid');
  assert.equal(normalized.shelf[0].q, 6);
  assert.equal(normalized.shelf[1].id, null);
  assert.equal(normalized.shelf[1].q, 0);
  assert.equal(normalized.lv.store, 25);
  assert.equal(normalized.lv.salvage, 3);
  assert.equal(normalized.news, 'new_comm_protocol');
  assert.equal(normalized.newsDaysLeft, NEWS_CONFIG.initialDurationDays);
  assert.deepEqual(normalized.newsHistory, ['new_comm_protocol']);
  assert.deepEqual(normalized.autoMorning, { food_r1_base: true });
  assert.deepEqual(normalized.autoRealtime, { food_r1_mid: true });
  assert.equal(normalized.marketStock.food_r1_base, PHASE_CONFIG[5].marketCaps.r1);
  assert.equal(normalized.trader.nextArrivalDay, 40);
  assert.equal(normalized.trader.arrivalCount, 0);
  assert.equal(normalized.trader.route, null);
  assert.deepEqual(normalized.trader.stock, {});
  assert.deepEqual(normalized.salvageMissions, [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 37,
      arrivalDay: 38,
      rewardResolved: false,
      rewardItemId: null,
      rewardQty: 1,
    },
  ]);
  assert.deepEqual(normalized.salvageDock, { food_r1_base: 4 });

  // end: true の場合は phase 8 に整合補正される
  const cleared = normalizeState({
    version: SCHEMA_VERSION,
    phase: 4,
    end: true,
  });
  assert.equal(cleared.end, true);
  assert.equal(cleared.phase, 8);
  assert.equal(cleared.marketStock.food_r2_base, CLEAR_PHASE_CONFIG.marketCaps.r2);

  // 未受取のサルベージ報酬ミッションは到着日を過ぎていても保持される
  const pendingRecovery = normalizeState({
    version: SCHEMA_VERSION,
    day: 10,
    cr: 5000,
    debt: 0,
    phase: 4,
    lv: { salvage: 1 },
    salvageMissions: [
      {
        zoneId: 'nearbyDebris',
        launchedDay: 8,
        arrivalDay: 9,
        rewardResolved: true,
        rewardItemId: 'food_f1_base',
        rewardQty: 3,
      },
    ],
  });
  assert.deepEqual(pendingRecovery.salvageMissions, [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 8,
      arrivalDay: 9,
      rewardResolved: true,
      rewardItemId: 'food_f1_base',
      rewardQty: 3,
    },
  ]);

  // loadState: version === SCHEMA_VERSION のみ復元し、不一致・不正データは初期状態へフォールバック
  const createMockStorage = (initial: string | null) => {
    const store = new Map<string, string>();
    if (initial !== null) store.set(STORAGE_KEY, initial);
    return {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };
  };

  const validLoaded = loadState(
    createMockStorage(
      JSON.stringify({
        version: SCHEMA_VERSION,
        day: 12,
        cr: 9800,
        debt: 0,
        phase: 3,
      })
    )
  );
  assert.equal(validLoaded.version, SCHEMA_VERSION);
  assert.equal(validLoaded.day, 12);
  assert.equal(validLoaded.cr, 9800);
  assert.equal(validLoaded.phase, 3);

  for (const invalidPayload of [
    JSON.stringify({ version: SCHEMA_VERSION + 1, day: 20, cr: 99999 }),
    JSON.stringify({ version: 0, day: 20, cr: 99999 }),
    JSON.stringify({ day: 20, cr: 99999 }),
    JSON.stringify([1, 2, 3]),
    'not-json',
  ]) {
    const fallback = loadState(createMockStorage(invalidPayload));
    assert.equal(fallback.version, SCHEMA_VERSION);
    assert.equal(fallback.day, 1);
    assert.equal(fallback.cr, 2000);
    assert.equal(fallback.phase, 1);
  }
});

test('在庫0の棚外しは自動仕入れ未解放なら撤去、解放済みなら倉庫空きありで枠維持・満杯時は撤去になる', () => {
  // 1. 自動仕入れ解放済み（空きあり）: 倉庫0個枠と自動仕入れ設定を維持
  const autoState = createDefaultState();
  autoState.lv.autoSupply = 1;
  autoState.disc.food_r1_base = 1;
  autoState.autoMorning.food_r1_base = true;
  autoState.shelf[0] = { id: 'food_r1_base', q: 0 };

  assert.equal(removeShelfSlot(autoState, 0).ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(autoState.inv, 'food_r1_base'), true);
  assert.equal(autoState.inv.food_r1_base, 0);
  assert.equal(getStorageUsed(autoState), 1);
  assert.equal(autoState.autoMorning.food_r1_base, true);

  // 2. 自動仕入れ未解放の在庫0棚: 倉庫に空きがあっても0個枠を作らず撤去する
  const noAutoState = createDefaultState();
  noAutoState.shelf[0] = { id: 'food_r1_base', q: 0 };
  assert.equal(removeShelfSlot(noAutoState, 0).ok, true);
  assert.deepEqual(noAutoState.shelf[0], { id: null, q: 0 });
  assert.equal(Object.prototype.hasOwnProperty.call(noAutoState.inv, 'food_r1_base'), false);
  assert.equal(getStorageUsed(noAutoState), 0);

  // 3. 倉庫満杯でも在庫0の棚なら撤去で枠を空けられる
  const full = createDefaultState();
  full.inv = {
    food_r1_base: 1,
    med_r1_base: 1,
    arm_r1_base: 1,
  };
  full.shelf[0] = { id: 'gad_r1_base', q: 0 };
  const fullZeroRes = removeShelfSlot(full, 0);
  assert.equal(fullZeroRes.ok, true);
  assert.deepEqual(full.shelf[0], { id: null, q: 0 });
  assert.equal(Object.prototype.hasOwnProperty.call(full.inv, 'gad_r1_base'), false);

  // 4. 在庫1以上の棚は倉庫満杯時に外せない
  full.shelf[0] = { id: 'gad_r1_base', q: 5 };
  const fullStockedRes = removeShelfSlot(full, 0);
  assert.equal(fullStockedRes.ok, false);
  assert.equal(fullStockedRes.toast, '倉庫の枠が足りません');
  assert.deepEqual(full.shelf[0], { id: 'gad_r1_base', q: 5 });
  assert.equal(Object.prototype.hasOwnProperty.call(full.inv, 'gad_r1_base'), false);
  assert.equal(getStorageUsed(full), 3);

  // 5. 既存枠が倉庫にあれば満枠でも棚から戻せる
  full.inv = {
    food_r1_base: 1,
    med_r1_base: 1,
    gad_r1_base: 0,
  };
  assert.equal(removeShelfSlot(full, 0).ok, true);
  assert.deepEqual(full.shelf[0], { id: null, q: 0 });
  assert.equal(full.inv.gad_r1_base, 5);
});

test('倍速設定・完売一時停止・自動営業終了・販売イベント通知を検証', () => {
  assert.equal(BUSINESS_DAY_CONFIG.tickMsBySpeed[1], 42);
  assert.equal(BUSINESS_DAY_CONFIG.tickMsBySpeed[2], 21);
  assert.ok(BUSINESS_DAY_CONFIG.tickMsBySpeed[2] < BUSINESS_DAY_CONFIG.tickMsBySpeed[1]);

  // 1. processCustomer の onSale コールバックが slotIndex, qty, revenue を通知する
  const saleState = createDefaultState();
  saleState.shelf[1] = { id: 'food_r1_base', q: 3 };
  const sales: SaleEvent[] = [];
  const sold = processCustomer(saleState, () => 0, undefined, (sale) => sales.push(sale));
  assert.equal(sold, true);
  assert.equal(sales.length, 1);
  assert.deepEqual(sales[0], {
    slotIndex: 1,
    itemId: 'food_r1_base',
    qty: 2,
    revenue: 80,
  });

  // 2. 全棚在庫0かつ倉庫在庫ありの場合、stepBusinessTick が pausedForSoldOut: true で一時停止する
  const pauseState = createDefaultState();
  const pauseRuntime = createRuntimeState();
  pauseState.inv = { med_r1_base: 5 };
  assert.equal(startBusinessDay(pauseState, pauseRuntime, () => 0), true);
  const pauseRes = stepBusinessTick(pauseState, pauseRuntime, () => 0);
  assert.equal(pauseRes.ended, false);
  assert.equal(pauseRes.pausedForSoldOut, true);
  assert.equal(pauseRuntime.running, true);
  assert.equal(pauseRuntime.paused, true);
  assert.equal(pauseRuntime.soldOutPaused, true);

  // 3. 全棚在庫0かつ倉庫在庫なしの場合、stepBusinessTick が自動で営業終了する
  const endState = createDefaultState();
  const endRuntime = createRuntimeState();
  endState.inv = {};
  assert.equal(startBusinessDay(endState, endRuntime, () => 0), true);
  const endRes = stepBusinessTick(endState, endRuntime, () => 0);
  assert.equal(endRes.ended, true);
  assert.ok(endRes.summary);
  assert.equal(endRuntime.running, false);
  assert.equal(endRuntime.paused, false);
  assert.equal(endRuntime.soldOutPaused, false);
});

test('銀河ニュース23種（イベント22種＋平常日1種）の定義・フェーズ別プール・履歴重複回避・重み付き抽選・持続日数を検証', () => {
  assert.equal(NEWS_EVENTS.length, 23);
  assert.equal(new Set(NEWS_EVENTS.map((n) => n.id)).size, 23);

  // 1. フェーズ別出現プール
  const p1 = createDefaultState();
  const p1Ids = new Set(getEligibleNewsEvents(p1).map((n) => n.id));
  assert.deepEqual(
    [...p1Ids].sort(),
    [
      'cargo_convoy',
      'dock_festival',
      'frontier_supply_surplus',
      'gourmet_fest',
      'medical_corps',
      'new_comm_protocol',
      'pirate_fleet',
    ]
  );
  assert.equal(p1Ids.has('interstellar_virus'), false);
  assert.equal(p1Ids.has('frontier_conflict'), false);
  assert.equal(p1Ids.has('power_grid_surplus'), false);
  assert.equal(p1Ids.has('meteor_market_rush'), false);

  const p2 = createDefaultState();
  p2.phase = 2;
  const p2Ids = new Set(getEligibleNewsEvents(p2).map((n) => n.id));
  assert.equal(p2Ids.has('debris_storm'), false);

  const p3 = createDefaultState();
  p3.phase = 3;
  const p3Ids = new Set(getEligibleNewsEvents(p3).map((n) => n.id));
  assert.equal(p3Ids.has('interstellar_virus'), true);
  assert.equal(p3Ids.has('frontier_supply_surplus'), true);
  assert.equal(p3Ids.has('debris_storm'), true);

  const p6 = createDefaultState();
  p6.phase = 6;
  const p6Ids = new Set(getEligibleNewsEvents(p6).map((n) => n.id));
  assert.equal(p6Ids.has('frontier_supply_surplus'), false);
  assert.equal(p6Ids.has('dock_festival'), false);
  assert.equal(p6Ids.has('arms_embargo_shift'), true);
  assert.equal(p6Ids.has('ancient_signal'), true);
  assert.equal(p6Ids.has('galactic_golden_age'), true);

  const cleared = createDefaultState();
  cleared.phase = 8;
  cleared.end = true;
  assert.equal(
    isNewsEligibleForState(NEWS_EVENTS.find((n) => n.id === 'galactic_golden_age')!, cleared),
    true
  );
  assert.equal(
    isNewsEligibleForState(NEWS_EVENTS.find((n) => n.id === 'dock_festival')!, cleared),
    false
  );

  // 2. 直近履歴 newsHistory による重複回避とフォールバック
  const histState = createDefaultState();
  histState.news = 'cargo_convoy';
  histState.newsHistory = [
    'cargo_convoy',
    'gourmet_fest',
    'pirate_fleet',
    'new_comm_protocol',
    'medical_corps',
    'frontier_supply_surplus',
  ];
  const onlyLeft = selectNextNewsEvent(histState, () => 0.6);
  assert.equal(onlyLeft?.id, 'dock_festival');
  assert.equal(histState.news, 'dock_festival');
  assert.equal(histState.newsHistory.length, NEWS_CONFIG.historySize);
  assert.deepEqual(histState.newsHistory, [
    'medical_corps',
    'frontier_supply_surplus',
    'dock_festival',
  ]);

  // 全候補が履歴に含まれている場合は現在ニュース以外へフォールバック
  const fallbackState = createDefaultState();
  fallbackState.news = 'cargo_convoy';
  fallbackState.newsHistory = getEligibleNewsEvents(fallbackState).map((n) => n.id);
  const fallbackPicked = selectNextNewsEvent(fallbackState, () => 0.6);
  assert.ok(fallbackPicked);
  assert.notEqual(fallbackPicked.id, 'cargo_convoy');

  // 3. 重み付き抽選（通常10 vs レア3）と持続日数カウントダウン
  const weightState = createDefaultState();
  weightState.phase = 2; // レア meteor_market_rush (weight: 3) が候補に入る
  const eligibleP2 = getEligibleNewsEvents(weightState);
  weightState.newsHistory = eligibleP2
    .filter((n) => n.id !== 'gourmet_fest' && n.id !== 'meteor_market_rush')
    .map((n) => n.id);
  weightState.news = 'cargo_convoy';
  // 候補は gourmet_fest (weight 10, [3,3]) と meteor_market_rush (weight 3, [1,2]) -> 合計13
  const normalPickState = structuredClone(weightState);
  assert.equal(selectNextNewsEvent(normalPickState, () => 9.9 / 13)?.id, 'gourmet_fest');
  assert.equal(normalPickState.newsDaysLeft, 3);

  const rarePickMinDuration = structuredClone(weightState);
  const rareRollsMin = [0.6, 10.1 / 13, 0];
  assert.equal(
    selectNextNewsEvent(rarePickMinDuration, () => rareRollsMin.shift() ?? 0)?.id,
    'meteor_market_rush'
  );
  assert.equal(rarePickMinDuration.newsDaysLeft, 1);

  const rarePickMaxDuration = structuredClone(weightState);
  const rareRollsMax = [0.6, 10.1 / 13, 0.99];
  assert.equal(
    selectNextNewsEvent(rarePickMaxDuration, () => rareRollsMax.shift() ?? 0)?.id,
    'meteor_market_rush'
  );
  assert.equal(rarePickMaxDuration.newsDaysLeft, 2);

  // 持続日数カウントダウンにより newsDaysLeft === 0 でニュースが切り替わる
  const countdownState = createDefaultState();
  const runtime = createRuntimeState();
  assert.equal(countdownState.news, 'cargo_convoy');
  assert.equal(getDaysUntilNewsUpdate(countdownState), 3);
  finishBusinessDay(countdownState, runtime, () => 0);
  assert.equal(countdownState.news, 'cargo_convoy');
  assert.equal(countdownState.newsDaysLeft, 2);
  finishBusinessDay(countdownState, runtime, () => 0);
  assert.equal(countdownState.news, 'cargo_convoy');
  assert.equal(countdownState.newsDaysLeft, 1);
  finishBusinessDay(countdownState, runtime, () => 0);
  assert.notEqual(countdownState.news, 'cargo_convoy');
  assert.ok(countdownState.newsDaysLeft >= 1);
  assert.ok(countdownState.log.some((entry) => entry.c === 'news' && entry.t.includes('銀河ニュース:')));

  // normalizeState の newsDaysLeft / newsHistory 正規化
  const normalized = normalizeState({
    version: SCHEMA_VERSION,
    news: 'quantum_resonance',
    newsDaysLeft: 0,
    newsHistory: ['cargo_convoy', 'unknown_news', 'gourmet_fest', 'pirate_fleet', 'quantum_resonance'],
  });
  assert.equal(normalized.newsDaysLeft, NEWS_CONFIG.initialDurationDays);
  assert.deepEqual(normalized.newsHistory, ['gourmet_fest', 'pirate_fleet', 'quantum_resonance']);
});

test('ニュース新効果軸（仕入値・卸/自動不変・行商割引・サルベージ割引・EN軽減・来客倍率）を検証', () => {
  // 1. 市場仕入れ割引/高騰（卸・朝補充・随時補充は契約価格のまま不変）
  const shopState = createDefaultState();
  shopState.phase = 4;
  shopState.cr = 100000;
  shopState.news = 'frontier_supply_surplus'; // food buyPrice * 0.8
  assert.equal(getCurrentBuyPrice(shopState, 'food_r1_base'), 24); // 30 * 0.8 = 24
  assert.equal(getCurrentBuyPrice(shopState, 'arm_r1_base'), 80); // 非対象ジャンル不変

  const crBeforeBuy = shopState.cr;
  assert.equal(buyItem(shopState, 'food_r1_base', 5).ok, true);
  assert.equal(shopState.cr, crBeforeBuy - 24 * 5);

  // 卸発注は影響を受けない (wholesalePrice = 23)
  shopState.sold.food_r1_base = 999;
  const crBeforeWholesale = shopState.cr;
  assert.equal(buyWholesaleItem(shopState, 'food_r1_base', 10).ok, true);
  assert.equal(shopState.cr, crBeforeWholesale - 23 * 10);

  // 朝補充・随時補充は影響を受けない (autoSupply Lv2, sold=0 で autoBuyPrice = 34)
  shopState.lv.autoSupply = 2;
  shopState.disc.food_r1_base = 1;
  shopState.sold.food_r1_base = 0;
  shopState.autoMorning.food_r1_base = true;
  shopState.autoRealtime.food_r1_base = true;
  shopState.shelf[0] = { id: 'food_r1_base', q: 5 };
  const crBeforeMorning = shopState.cr;
  assert.deepEqual(tryMorningAutoOrderSlot(shopState, shopState.shelf[0]), {
    itemName: getItem('food_r1_base')!.name,
    qty: 45,
    cost: 45 * 34,
  });
  assert.equal(shopState.cr, crBeforeMorning - 45 * 34);
  shopState.shelf[0].q = 5;
  const crBeforeRealtime = shopState.cr;
  assert.equal(tryRealtimeAutoOrderSlot(shopState, shopState.shelf[0]), true);
  assert.equal(shopState.cr, crBeforeRealtime - 45 * 34);

  // 仕入れ高騰 (military_inspection: arm buyPrice * 1.2)
  shopState.news = 'military_inspection';
  assert.equal(getCurrentBuyPrice(shopState, 'arm_r1_base'), 96); // 80 * 1.2 = 96

  // 2. 行商割引 (merchant_caravan: traderPriceMultiplier = 0.8)
  const traderState = createDefaultState();
  traderState.phase = 3;
  traderState.cr = 10000;
  traderState.news = 'merchant_caravan';
  traderState.trader = {
    nextArrivalDay: 5,
    arrivalCount: 1,
    route: 'e1',
    stock: { food_e1_base: 5 },
    bargainIds: [],
    prices: {},
    lastItemIds: [],
  };
  assert.equal(getCurrentTraderPrice(traderState, 'food_e1_base'), 504); // 630 * 0.8 = 504
  assert.equal(buyTraderItem(traderState, 'food_e1_base', 2).ok, true);
  assert.equal(traderState.cr, 10000 - 504 * 2);

  // 3. サルベージ派遣費割引 (debris_storm: 0.7, ancient_signal: 0.6)
  const salvageState = createDefaultState();
  salvageState.phase = 4;
  salvageState.lv.salvage = 2;
  salvageState.cr = 5000;
  salvageState.news = 'debris_storm';
  assert.equal(getCurrentSalvageDispatchCost(salvageState, 'nearbyDebris'), 175); // 250 * 0.7
  assert.equal(getCurrentSalvageDispatchCost(salvageState, 'derelictResearch'), 840); // 1200 * 0.7
  assert.equal(dispatchSalvage(salvageState, 'derelictResearch').ok, true);
  assert.equal(salvageState.cr, 5000 - 840);
  salvageState.news = 'ancient_signal';
  assert.equal(getCurrentSalvageDispatchCost(salvageState, 'deepRuin'), 2400); // 4000 * 0.6

  // 4. リビルドEN軽減 (power_grid_surplus: 0.75)
  const enState = createDefaultState();
  enState.phase = 2;
  enState.sold.med_r1_mid = 25;
  enState.inv.med_r1_mid = 4;
  enState.en = 100;
  // med_r1_mid difficulty = 3 -> base 24 EN; with 0.75x -> 18 EN
  assert.equal(getRebuildEnergyCost(enState, 'med_r1_mid'), 24);
  enState.news = 'power_grid_surplus';
  assert.equal(getRebuildEnergyCost(enState, 'med_r1_mid'), 18);
  const rbRes = rebuildItem(enState, 'med_r1_mid', 1, false, () => 0.99);
  assert.equal(rbRes.ok, true);
  assert.equal(enState.en, 82);

  // 5. 来客数倍率 (galactic_summit: 1.35)
  const custState = createDefaultState();
  custState.phase = 5;
  assert.equal(getNewsCustomerMultiplier(custState), 1);
  custState.news = 'galactic_summit';
  assert.equal(getNewsCustomerMultiplier(custState), 1.35);

  // stepBusinessTick で来客数倍率が実際に到着判定レートに反映されること
  // Phase 1 baseCustomers = 20, totalTicks = 120 -> 通常 ratePerTick = 20 / 120 = 0.1666...
  // dock_festival (1.2x) -> 24 / 120 = 0.20
  // rng() = 0.18 のとき通常ニュースなら0件、dock_festival なら1件成立する
  const baseTickState = createDefaultState();
  baseTickState.shelf[0] = { id: 'food_r1_base', q: 10 };
  const baseRuntime = createRuntimeState();
  baseRuntime.running = true;
  baseRuntime.dayFactor = 1;
  const baseTickRes = stepBusinessTick(baseTickState, baseRuntime, () => 0.18);
  assert.equal(baseTickRes.sales?.length ?? 0, 0);

  const boostedTickState = createDefaultState();
  boostedTickState.news = 'dock_festival';
  boostedTickState.shelf[0] = { id: 'food_r1_base', q: 10 };
  const boostedRuntime = createRuntimeState();
  boostedRuntime.running = true;
  boostedRuntime.dayFactor = 1;
  const boostedTickRes = stepBusinessTick(boostedTickState, boostedRuntime, () => 0.18);
  assert.equal(boostedTickRes.sales?.length ?? 0, 1);
});

test('getRankProgress はフェーズ別の callout と calloutTone を正しく返す', () => {
  const state = createDefaultState();

  // DAY 1〜3: 2,000 CR でも「返済可能」吹き出しは出ない（ready のみ true）
  state.day = 1;
  state.cr = 500;
  let progress = getRankProgress(state);
  assert.equal(progress.ready, false);
  assert.equal(progress.callout, null);
  assert.equal(progress.calloutTone, null);

  state.day = 3;
  state.cr = 2000;
  progress = getRankProgress(state);
  assert.equal(progress.ready, true);
  assert.equal(progress.callout, null);
  assert.equal(progress.calloutTone, null);

  // DAY 1〜3 でも全額返済可能なら「昇格可能!」が出る
  state.cr = 10000;
  progress = getRankProgress(state);
  assert.equal(progress.ready, true);
  assert.equal(progress.callout, '昇格可能!');
  assert.equal(progress.calloutTone, 'default');

  // DAY 4: 1,000〜2,999 CR では ready=true だが吹き出しなし
  state.day = 4;
  for (const cr of [1000, 2000, 2999]) {
    state.cr = cr;
    progress = getRankProgress(state);
    assert.equal(progress.ready, true);
    assert.equal(progress.callout, null);
    assert.equal(progress.calloutTone, null);
  }

  // DAY 4: 3,000 CR 以上（かつ未返済かつ全額返済未満）で控えめな「返済可能」が出る
  state.cr = 3000;
  progress = getRankProgress(state);
  assert.equal(progress.ready, true);
  assert.equal(progress.callout, '返済可能');
  assert.equal(progress.calloutTone, 'subtle');

  // 一度でも返済済み（debt < debtTotal）なら DAY 4・3,000 CR 以上でも「返済可能」は出ない
  state.debt = 9000;
  state.cr = 3000;
  progress = getRankProgress(state);
  assert.equal(progress.ready, true);
  assert.equal(progress.callout, null);
  assert.equal(progress.calloutTone, null);
  state.debt = 10000;

  // DAY 4: 全額返済可能なら「昇格可能!」(default)
  state.cr = 10000;
  progress = getRankProgress(state);
  assert.equal(progress.ready, true);
  assert.equal(progress.callout, '昇格可能!');
  assert.equal(progress.calloutTone, 'default');

  // 残債が分割単位未満のとき: 残債未満ならnull、残債以上なら昇格可能!
  state.debt = 500;
  state.cr = 499;
  progress = getRankProgress(state);
  assert.equal(progress.ready, false);
  assert.equal(progress.callout, null);
  assert.equal(progress.calloutTone, null);
  state.cr = 500;
  progress = getRankProgress(state);
  assert.equal(progress.ready, true);
  assert.equal(progress.callout, '昇格可能!');
  assert.equal(progress.calloutTone, 'default');

  // Phase 2 (exam)
  state.phase = 2;
  state.debt = 0;
  state.total = PHASE_CONFIG[2].requiredTotalSales - 1;
  state.cr = PHASE_CONFIG[2].examFee;
  for (let i = 0; i < PHASE_CONFIG[2].requiredDiscovered; i += 1) {
    state.disc[ITEMS[i].id] = 1;
    state.sold[ITEMS[i].id] = 1;
  }
  progress = getRankProgress(state);
  assert.equal(progress.callout, null);
  assert.equal(progress.calloutTone, null);

  state.total = PHASE_CONFIG[2].requiredTotalSales;
  progress = getRankProgress(state);
  assert.equal(progress.callout, '昇格可能!');
  assert.equal(progress.calloutTone, 'default');

  // Phase 8 (buyout)
  state.phase = 8;
  state.cr = PHASE_CONFIG[8].routePrice - 1;
  progress = getRankProgress(state);
  assert.equal(progress.callout, null);
  assert.equal(progress.calloutTone, null);

  state.cr = PHASE_CONFIG[8].routePrice;
  progress = getRankProgress(state);
  assert.equal(progress.callout, '買収可能!');
  assert.equal(progress.calloutTone, 'default');

  // Phase 8 clear (endless)
  state.end = true;
  progress = getRankProgress(state);
  assert.equal(progress.callout, null);
  assert.equal(progress.calloutTone, null);
});

test('getStartDayShelfWarnings は空き棚・在庫0棚を朝自動補充見込みなしで純粋判定する', () => {
  const state = createDefaultState();
  const food = getItem('food_r1_base')!;

  // 1. 未セット枠と在庫0枠の検出
  state.shelf = [
    { id: 'food_r1_base', q: 0 },
    { id: null, q: 0 },
  ];
  const basicWarnings = getStartDayShelfWarnings(state);
  assert.deepEqual(basicWarnings.emptySlots, [1]);
  assert.deepEqual(basicWarnings.zeroStockSlots, [
    { slotIndex: 0, itemId: 'food_r1_base', itemName: food.name },
  ]);

  // 2. 朝自動補充ON・CR十分でも、現時点の棚在庫が0なら在庫0警告の対象になる（状態も非破壊）
  state.lv.autoSupply = 1;
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 0;
  state.autoMorning.food_r1_base = true;
  state.cr = food.autoBuyPrice * 20;
  state.shelf = [
    { id: 'food_r1_base', q: 0 },
    { id: 'med_r1_base', q: 5 },
  ];
  const autoOnZero = getStartDayShelfWarnings(state);
  assert.deepEqual(autoOnZero.emptySlots, []);
  assert.deepEqual(autoOnZero.zeroStockSlots, [
    { slotIndex: 0, itemId: 'food_r1_base', itemName: food.name },
  ]);
  assert.equal(state.cr, food.autoBuyPrice * 20);
  assert.equal(state.shelf[0].q, 0);

  // 3. 在庫1以上あれば警告なし
  state.shelf[0].q = 1;
  const allStocked = getStartDayShelfWarnings(state);
  assert.deepEqual(allStocked.emptySlots, []);
  assert.deepEqual(allStocked.zeroStockSlots, []);
});

test('営業終了理由（22:00終了 / 完売自動終了 / スキップ途中完売終了）と終了時刻ログを検証', () => {
  // 1. 22:00到達時: endReason: 'time', endTick: totalTicks, 従来ログ形式
  const timeState = createDefaultState();
  const timeRuntime = createRuntimeState();
  timeState.shelf[0] = { id: 'food_r1_base', q: 50 };
  assert.equal(startBusinessDay(timeState, timeRuntime, () => 0.5), true);
  timeRuntime.tick = BUSINESS_DAY_CONFIG.totalTicks - 1;
  const timeRes = stepBusinessTick(timeState, timeRuntime, () => 0.99);
  assert.equal(timeRes.ended, true);
  assert.ok(timeRes.summary);
  assert.equal(timeRes.summary.endReason, 'time');
  assert.equal(timeRes.summary.endTick, BUSINESS_DAY_CONFIG.totalTicks);
  const timeEndLog = timeState.log.find((entry) => entry.t.startsWith('■ Day 1 終了'));
  assert.equal(timeEndLog?.t, '■ Day 1 終了 売上 0 CR');

  // 2. 全棚完売＆倉庫在庫なしで自動終了: endReason: 'soldOut', endTick < totalTicks, （HH:MM 完売終了）
  const soldState = createDefaultState();
  const soldRuntime = createRuntimeState();
  soldState.shelf[0] = { id: 'food_r1_base', q: 1 };
  soldState.inv = {};
  assert.equal(startBusinessDay(soldState, soldRuntime, () => 0), true);
  soldRuntime.tick = 10; // 次tick=11 -> 10:00 + 11*6 = 11:06
  const soldRes = stepBusinessTick(soldState, soldRuntime, () => 0);
  assert.equal(soldRes.ended, true);
  assert.ok(soldRes.summary);
  assert.equal(soldRes.summary.endReason, 'soldOut');
  assert.equal(soldRes.summary.endTick, 11);
  assert.ok(soldRes.summary.endTick < BUSINESS_DAY_CONFIG.totalTicks);
  assert.equal(soldRes.summary.revenue, 40);
  const soldEndLog = soldState.log.find((entry) => entry.t.startsWith('■ Day 1 終了'));
  assert.equal(soldEndLog?.t, '■ Day 1 終了（11:06 完売終了） 売上 40 CR');

  // 3. skipBusinessDay で途中完売終了した場合も endReason: 'soldOut' とログ出力が共通
  const skipState = createDefaultState();
  const skipRuntime = createRuntimeState();
  skipState.shelf[0] = { id: 'food_r1_base', q: 1 };
  skipState.inv = { med_r1_base: 5 }; // 倉庫在庫があってもスキップ時は自動停止せず完売終了する
  assert.equal(startBusinessDay(skipState, skipRuntime, () => 0), true);
  const skipSummary = skipBusinessDay(skipState, skipRuntime, () => 0);
  assert.ok(skipSummary);
  assert.equal(skipSummary.endReason, 'soldOut');
  assert.ok(skipSummary.endTick > 0 && skipSummary.endTick < BUSINESS_DAY_CONFIG.totalTicks);
  const skipEndLog = skipState.log.find((entry) => entry.t.startsWith('■ Day 1 終了'));
  assert.ok(skipEndLog);
  assert.match(skipEndLog.t, /^■ Day 1 終了（\d{2}:\d{2} 完売終了） 売上 40 CR$/);
});

test('リビルドで在庫0になると自動仕入れ未解放なら倉庫枠が自動解除され、解放済みなら枠を維持する', () => {
  // 1a. 自動仕入れ未解放: リビルドで元アイテムが在庫0になると state.inv から枠が自動解除される
  const autoReleaseState = createDefaultState();
  autoReleaseState.sold.food_r1_base = 15;
  autoReleaseState.inv = { food_r1_base: 4 };
  assert.equal(getStorageUsed(autoReleaseState), 1);

  const releaseRes = rebuildItem(autoReleaseState, 'food_r1_base', 1, false, () => 0.99);
  assert.equal(releaseRes.ok, true);
  assert.equal(hasStorageSlot(autoReleaseState, 'food_r1_base'), false);
  assert.equal(autoReleaseState.inv.food_r1_mid, 1);
  assert.equal(getStorageUsed(autoReleaseState), 1);

  // 1b. 自動仕入れ解放済み (Lv1 & 図鑑登録): リビルドで在庫0になっても倉庫枠を維持する
  const keepSlotState = createDefaultState();
  keepSlotState.lv.autoSupply = 1;
  keepSlotState.disc.food_r1_base = 1;
  keepSlotState.sold.food_r1_base = 15;
  keepSlotState.inv = { food_r1_base: 4 };

  const keepRes = rebuildItem(keepSlotState, 'food_r1_base', 1, false, () => 0.99);
  assert.equal(keepRes.ok, true);
  assert.equal(hasStorageSlot(keepSlotState, 'food_r1_base'), true);
  assert.equal(keepSlotState.inv.food_r1_base, 0);
  assert.equal(keepSlotState.inv.food_r1_mid, 1);
  assert.equal(getStorageUsed(keepSlotState), 2);

  // 2. 倉庫・陳列棚ともに満杯かつ成果物が未格納のとき、ぴったり在庫0になるリビルドでも枠不足で実行できない
  const blockedState = createDefaultState();
  blockedState.sold.food_r1_base = 15;
  blockedState.inv = { food_r1_base: 4, med_r1_base: 1, arm_r1_base: 1 };
  blockedState.shelf = [
    { id: 'gad_r1_base', q: 1 },
    { id: 'food_sp_base', q: 1 },
  ];
  assert.equal(getStorageUsed(blockedState), getStorageCapacity(blockedState));

  const blockedRes = rebuildItem(blockedState, 'food_r1_base', 1, false, () => 0.99);
  assert.equal(blockedRes.ok, false);
  assert.match(blockedRes.toast ?? '', /倉庫と陳列棚の枠/);
  assert.equal(blockedState.inv.food_r1_base, 4);
  assert.equal(hasStorageSlot(blockedState, 'food_r1_mid'), false);

  // 3. 倉庫満杯でも在庫0で枠を持っている商品であれば、各種入手経路で枠不足にならず受け取れる
  // 3a. 市場購入・卸購入
  const marketAndWholesaleState = createDefaultState();
  marketAndWholesaleState.cr = 100000;
  marketAndWholesaleState.sold.food_r1_base = 999;
  marketAndWholesaleState.inv = { food_r1_base: 0, med_r1_base: 1, arm_r1_base: 1 };
  assert.equal(getStorageUsed(marketAndWholesaleState), getStorageCapacity(marketAndWholesaleState));
  assert.equal(buyItem(marketAndWholesaleState, 'food_r1_base', 2).ok, true);
  assert.equal(marketAndWholesaleState.inv.food_r1_base, 2);
  marketAndWholesaleState.inv.food_r1_base = 0;
  assert.equal(buyWholesaleItem(marketAndWholesaleState, 'food_r1_base', 5).ok, true);
  assert.equal(marketAndWholesaleState.inv.food_r1_base, 5);

  // 3b. 行商購入
  const traderState = createDefaultState();
  traderState.phase = 2;
  traderState.cr = 10000;
  traderState.trader = {
    nextArrivalDay: 4,
    arrivalCount: 1,
    route: 'e1',
    stock: { food_e1_base: 4 },
    bargainIds: [],
    prices: {},
    lastItemIds: [],
  };
  traderState.inv = { food_e1_base: 0, med_r1_base: 1, arm_r1_base: 1 };
  assert.equal(getStorageUsed(traderState), getStorageCapacity(traderState));
  assert.equal(buyTraderItem(traderState, 'food_e1_base', 2).ok, true);
  assert.equal(traderState.inv.food_e1_base, 2);

  // 3c. リビルド成果物（および副産物の既存0枠受取）
  const rebuildAndByproductState = createDefaultState();
  rebuildAndByproductState.sold.food_r1_base = 15;
  rebuildAndByproductState.inv = {
    food_r1_base: 4,
    food_r1_mid: 0,
    food_g_by1: 0,
  };
  assert.equal(getStorageUsed(rebuildAndByproductState), getStorageCapacity(rebuildAndByproductState));
  const fullRolls = [0.99, 0];
  const fullRebuildRes = rebuildItem(
    rebuildAndByproductState,
    'food_r1_base',
    1,
    false,
    () => fullRolls.shift() ?? 0
  );
  assert.equal(fullRebuildRes.ok, true);
  assert.equal(hasStorageSlot(rebuildAndByproductState, 'food_r1_base'), false);
  assert.equal(rebuildAndByproductState.inv.food_r1_mid, 1);
  assert.equal(rebuildAndByproductState.inv.food_g_by1, 1);
  assert.equal(tryGenerateByproduct(rebuildAndByproductState, 'food', () => 0), 'gained');
  assert.equal(rebuildAndByproductState.inv.food_g_by1, 2);

  // 3d. サルベージ回収（ドック受取）
  const salvageState = createDefaultState();
  salvageState.phase = 4;
  salvageState.lv.salvage = 1;
  salvageState.inv = { food_f1_base: 0, med_r1_base: 1, arm_r1_base: 1 };
  salvageState.salvageDock = { food_f1_base: 2 };
  assert.equal(getStorageUsed(salvageState), getStorageCapacity(salvageState));
  assert.equal(claimSalvageDockItem(salvageState, 'food_f1_base', 2).ok, true);
  assert.equal(salvageState.inv.food_f1_base, 2);
  assert.equal(salvageState.salvageDock.food_f1_base, undefined);

  // 4. normalizeState は棚に並んでいる商品が倉庫に在庫0で残っている場合も統合・削除する
  const normalizedZeroInv = normalizeState({
    version: SCHEMA_VERSION,
    inv: { food_r1_base: 0, med_r1_base: 0 },
    shelf: [
      { id: 'food_r1_base', q: 5 },
      { id: null, q: 0 },
    ],
  });
  assert.equal(hasStorageSlot(normalizedZeroInv, 'food_r1_base'), false);
  assert.equal(normalizedZeroInv.shelf[0].q, 5);
  assert.equal(hasStorageSlot(normalizedZeroInv, 'med_r1_base'), true);
  assert.equal(normalizedZeroInv.inv.med_r1_base, 0);
});

test('昇格・借金完済・ルート買収のモーダルにストーリーが含まれ seenStories に記録される', () => {
  const state = createDefaultState();
  state.cr = 10000;

  // 一部返済では story モーダルが出ない
  const partialRes = repayDebt(state, false);
  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.modal, undefined);
  assert.equal(state.seenStories.length, 0);

  // 完済で rank_g ストーリーが付与・既読化される
  state.cr = 10000;
  const repayRes = repayDebt(state, true);
  assert.equal(repayRes.ok, true);
  assert.equal(repayRes.modal?.story?.id, 'rank_g');
  assert.deepEqual(repayRes.modal?.story, getStoryBeat('rank_g'));
  assert.ok(state.seenStories.includes('rank_g'));

  // 昇格ごとに rank_f .. rank_a が付与・既読化される
  for (const item of ITEMS) {
    state.disc[item.id] = 1;
    state.sold[item.id] = 1;
  }
  state.total = PHASE_CONFIG[7].requiredTotalSales;
  state.cr = 5000000;

  const expectedPromotions = [
    'rank_f',
    'rank_e',
    'rank_d',
    'rank_c',
    'rank_b',
    'rank_a',
  ] as const;
  for (const expectedId of expectedPromotions) {
    const res = promoteRank(state);
    assert.equal(res.ok, true);
    assert.equal(res.modal?.story?.id, expectedId);
    assert.deepEqual(res.modal?.story, getStoryBeat(expectedId));
    assert.ok(state.seenStories.includes(expectedId));
  }

  // ルート買収で clear が付与・既読化される
  state.cr = PHASE_CONFIG[8].routePrice;
  const clearRes = purchaseInterstellarRoute(state);
  assert.equal(clearRes.ok, true);
  assert.equal(clearRes.modal?.story?.id, 'clear');
  assert.deepEqual(clearRes.modal?.story, getStoryBeat('clear'));
  assert.ok(state.seenStories.includes('clear'));
});

test('collectPendingPostDayStories は初営業後・初リビルド解放・定期行商初入港を1回ずつ検出し再発火しない', () => {
  const state = createDefaultState();
  assert.deepEqual(collectPendingPostDayStories(state), []);

  // 1. 初営業後 (day >= 2)
  state.day = 2;
  const firstRun = collectPendingPostDayStories(state);
  assert.deepEqual(firstRun.map((beat) => beat.id), ['first_day_end']);
  assert.deepEqual(state.seenStories, ['first_day_end']);
  assert.deepEqual(collectPendingPostDayStories(state), []);

  // 2. 初リビルド解放 + 定期行商初入港が同日に重なった場合は順序どおり両方返り、2回目以降は発火しない
  const rebuildItemTarget = ITEMS.find((item) => item.rebuild);
  assert.ok(rebuildItemTarget?.rebuild);
  state.sold[rebuildItemTarget.id] = rebuildItemTarget.rebuild.unlockSold;
  state.trader.route = 'e1';

  const secondRun = collectPendingPostDayStories(state);
  assert.deepEqual(
    secondRun.map((beat) => beat.id),
    ['first_rebuild_unlock', 'first_trader']
  );
  assert.deepEqual(state.seenStories, [
    'first_day_end',
    'first_rebuild_unlock',
    'first_trader',
  ]);
  assert.deepEqual(collectPendingPostDayStories(state), []);
});

test('normalizeState は不正な seenStories 要素と重複を除外する', () => {
  const normalized = normalizeState({
    version: SCHEMA_VERSION,
    seenStories: ['opening', 'invalid_story', 123, 'rank_g', 'opening', null, 'clear'],
  });
  assert.deepEqual(normalized.seenStories, ['opening', 'rank_g', 'clear']);

  const nonArray = normalizeState({
    version: SCHEMA_VERSION,
    seenStories: 'opening',
  });
  assert.deepEqual(nonArray.seenStories, []);
});

test('自動補充目標個数（1〜999）の設定・正規化・動的トリガー・翌日営業終了記録を検証する', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.cr = 100000;
  state.phase = 4;
  state.lv.salvage = 1;

  // デフォルト目標個数は50
  assert.equal(getMorningAutoTargetQty(state, 'food_r1_base'), 50);
  assert.equal(getRealtimeAutoTargetQty(state, 'food_r1_base'), 50);

  // 未解放時は変更不可
  assert.equal(setMorningAutoTargetQty(state, 'food_r1_base', 50).ok, false);
  assert.equal(setRealtimeAutoTargetQty(state, 'food_r1_base', 50).ok, false);

  // 解放後に設定・1..999クランプが機能する
  state.lv.autoSupply = 2;
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 999;
  assert.equal(setMorningAutoTargetQty(state, 'food_r1_base', 50).ok, true);
  assert.equal(getMorningAutoTargetQty(state, 'food_r1_base'), 50);
  assert.equal(setMorningAutoTargetQty(state, 'food_r1_base', 2000).ok, true);
  assert.equal(getMorningAutoTargetQty(state, 'food_r1_base'), 999);
  assert.equal(setMorningAutoTargetQty(state, 'food_r1_base', 0).ok, true);
  assert.equal(getMorningAutoTargetQty(state, 'food_r1_base'), 1);

  assert.equal(setRealtimeAutoTargetQty(state, 'food_r1_base', 50).ok, true);
  assert.equal(getRealtimeAutoTargetQty(state, 'food_r1_base'), 50);

  // 随時補充: target 50 -> trigger 25。在庫25では発動せず、24で50まで補充
  state.autoRealtime.food_r1_base = true;
  state.shelf[0] = { id: 'food_r1_base', q: 25 };
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), false);
  state.shelf[0].q = 24;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].q, 50);

  // target 1 -> trigger max(1, floor(1/2)) = 1。在庫0で1個補充
  assert.equal(setRealtimeAutoTargetQty(state, 'food_r1_base', 1).ok, true);
  state.shelf[0].q = 0;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].q, 1);

  // finishBusinessDay で朝補充・行商入港・サルベージ到着がDaySummaryに記録される（999個なので原価30 CR）
  assert.equal(setMorningAutoTargetQty(state, 'food_r1_base', 30).ok, true);
  state.autoMorning.food_r1_base = true;
  state.shelf[0] = { id: 'food_r1_base', q: 10 };
  state.trader.nextArrivalDay = state.day + 1;
  assert.equal(dispatchSalvage(state, 'nearbyDebris').ok, true);
  const food = getItem('food_r1_base')!;
  const effectiveFoodAutoPrice = getEffectiveAutoBuyPrice(state, 'food_r1_base');
  assert.equal(effectiveFoodAutoPrice, food.buyPrice);
  const crBeforeEnd = state.cr;
  const endSummary = finishBusinessDay(state, runtime, () => 0);
  assert.equal(state.shelf[0].q, 30);
  assert.equal(state.cr, crBeforeEnd - 20 * effectiveFoodAutoPrice);
  assert.deepEqual(endSummary.morningAutoOrders, [
    { itemName: food.name, qty: 20, cost: 20 * effectiveFoodAutoPrice },
  ]);
  assert.equal(endSummary.traderArrivedRoute, 'e1');
  assert.equal(endSummary.salvageArrivedCount, 1);

  // normalizeState で autoMorningQty / autoRealtimeQty が 1..999 に正規化される
  const normalized = normalizeState({
    version: SCHEMA_VERSION,
    autoMorningQty: { food_r1_base: 1500, med_r1_base: 0, unknown_item: 50 },
    autoRealtimeQty: { food_r1_base: 42.9, med_r1_base: '', arm_r1_base: null },
  });
  assert.deepEqual(normalized.autoMorningQty, { food_r1_base: 999, med_r1_base: 1 });
  assert.deepEqual(normalized.autoRealtimeQty, { food_r1_base: 42 });
});

test('リビルドの全リビルドは初期状態から実行できる', () => {
  const state = createDefaultState();
  state.sold.food_r1_base = 15;
  state.inv = { food_r1_base: 8 };

  const allowed = rebuildItem(state, 'food_r1_base', 'all', false, () => 0.99);
  assert.equal(allowed.ok, true);
  assert.equal(allowed.normalCount, 2);
  assert.equal(hasStorageSlot(state, 'food_r1_base'), false);
  assert.equal(state.inv.food_r1_mid, 2);
});

test('collectPendingPostDayStories は自動補充初回解放時に first_auto_supply を1回だけ発火する', () => {
  const state = createDefaultState();
  state.phase = 2;
  state.lv.autoSupply = 1;
  state.disc.food_r1_base = 1;
  const first = collectPendingPostDayStories(state);
  assert.ok(first.some((beat) => beat.id === 'first_auto_supply'));
  const beat = getStoryBeat('first_auto_supply');
  assert.equal(beat.speaker, 'owner');
  assert.match(beat.text, /自動仕入れ端末/);

  const second = collectPendingPostDayStories(state);
  assert.equal(second.some((b) => b.id === 'first_auto_supply'), false);
});

test('行商路線ラベルと昇格文言の日本語化・市場の在庫数アップ表記を検証する', () => {
  assert.equal(getTraderRouteLabel('e1'), '外縁便');
  assert.equal(getTraderRouteLabel('e2'), '深域便');

  const state = createDefaultState();
  for (const item of ITEMS) {
    state.disc[item.id] = 1;
    state.sold[item.id] = 1;
  }
  state.phase = 4;
  state.total = PHASE_CONFIG[7].requiredTotalSales;
  state.cr = 5000000;
  const res = promoteRank(state);
  assert.equal(res.ok, true);
  assert.ok(res.modal?.lines?.some((line) => line.includes('定期行商に深域便が加わり')));
  assert.ok(res.modal?.lines?.some((line) => line.includes('市場の在庫数アップ')));
  assert.equal(res.modal?.lines?.some((line) => line.includes('仕入れ枠拡大')), false);
});

test('量子量産モジュール（Phase 7解禁）とリビルド+1個ボーナス（通常・変異）を検証する', () => {
  const state = createDefaultState();
  state.cr = 1000000;
  for (const item of ITEMS) {
    state.disc[item.id] = 1;
    state.sold[item.id] = 1;
  }
  state.total = PHASE_CONFIG[7].requiredTotalSales;

  // Phase 6では導入不可、Phase 7昇格後に解禁
  state.phase = 6;
  assert.equal(upgradeFacility(state, 'massProd').ok, false);
  const promoRes = promoteRank(state);
  assert.equal(promoRes.ok, true);
  assert.equal(state.phase, 7);
  assert.ok(promoRes.modal?.lines?.some((line) => line.includes('量子量産モジュールが解禁されました')));

  assert.equal(getMassProdBonusChance(state), 0);
  assert.equal(upgradeFacility(state, 'massProd').ok, true);
  assert.equal(getMassProdBonusChance(state), REBUILD_CONFIG.massProdBonusChanceByLevel[1]); // 0.1
  assert.equal(upgradeFacility(state, 'massProd').ok, true);
  assert.equal(getMassProdBonusChance(state), 0.2);
  assert.equal(upgradeFacility(state, 'massProd').ok, true);
  assert.equal(getMassProdBonusChance(state), 0.3);

  // 通常成果物にボーナス発動 -> normalCount: 2, bonusCount: 1, 消費素材は4個(k*1)のまま
  state.sold.food_r1_base = 15;
  state.inv = { food_r1_base: 4 };
  const normalBonusRolls = [0.99, 0]; // 変異なし、量産ボーナス発動
  const normalBonusRes = rebuildItem(
    state,
    'food_r1_base',
    1,
    false,
    () => normalBonusRolls.shift() ?? 0
  );
  assert.equal(normalBonusRes.ok, true);
  assert.equal(normalBonusRes.normalCount, 2);
  assert.equal(normalBonusRes.mutationCount, 0);
  assert.equal(normalBonusRes.bonusCount, 1);
  assert.equal(state.inv.food_r1_mid, 2);
  assert.match(normalBonusRes.toast ?? '', /量産ボーナス \+1/);
  assert.ok(
    state.log.some((entry) => entry.t.includes(`×4 → ${getItem('food_r1_mid')!.name} ×2`))
  );
  assert.ok(state.log.some((entry) => entry.t.includes('量子量産ボーナス発動！ 追加生産 +1個')));

  // 変異成果物にもボーナス発動 -> mutationCount: 2, bonusCount: 1
  state.sold.med_r1_mid = 25;
  state.inv = { med_r1_mid: 4 };
  const mutBonusRes = rebuildItem(state, 'med_r1_mid', 1, false, () => 0);
  assert.equal(mutBonusRes.ok, true);
  assert.equal(mutBonusRes.normalCount, 0);
  assert.equal(mutBonusRes.mutationCount, 2);
  assert.equal(mutBonusRes.bonusCount, 1);
  assert.equal(state.inv.med_r1_mut, 2);
});

test('朝の自動ゴミ回収は所持金100 CR未満のときのみ1回発動し、EN非消費でg_by1を4〜6個回収する', () => {
  // 1. state.cr >= 100 のときは発動しない
  const richState = createDefaultState();
  richState.cr = SCAVENGE_CONFIG.triggerCreditsThreshold;
  richState.newsDaysLeft = 5;
  const richSummary = finishBusinessDay(richState, createRuntimeState(), () => 0);
  assert.equal(richSummary.morningScavenge, undefined);
  assert.equal(
    richState.log.some((e) => e.t.includes('ゴミ回収:')),
    false
  );

  // 2. state.cr < 100 のとき g_by1 のいずれかが 4〜6個回収され、ENを消費せず summary とログに記録される
  const lowMinState = createDefaultState();
  lowMinState.cr = SCAVENGE_CONFIG.triggerCreditsThreshold - 1;
  lowMinState.en = 5;
  lowMinState.newsDaysLeft = 5;
  const seqMin = [0, 0]; // food_g_by1, qty=4
  const minSummary = finishBusinessDay(
    lowMinState,
    createRuntimeState(),
    () => seqMin.shift() ?? 0
  );
  assert.deepEqual(minSummary.morningScavenge, {
    itemId: 'food_g_by1',
    itemName: getItem('food_g_by1')!.name,
    qty: 4,
    placedOnShelf: false,
  });
  assert.equal(lowMinState.inv.food_g_by1, 4);
  assert.equal(lowMinState.disc.food_g_by1, 1);
  assert.equal(lowMinState.en, REBUILD_ENERGY_CONFIG.baseByPhase[1]);
  assert.ok(
    lowMinState.log.some((e) => e.t === `ゴミ回収: ${getItem('food_g_by1')!.name} ×4`)
  );

  const lowMaxState = createDefaultState();
  lowMaxState.cr = 0;
  lowMaxState.newsDaysLeft = 5;
  const seqMax = [0.99, 0.99]; // gad_g_by1, qty=6
  const maxSummary = finishBusinessDay(
    lowMaxState,
    createRuntimeState(),
    () => seqMax.shift() ?? 0
  );
  assert.deepEqual(maxSummary.morningScavenge, {
    itemId: 'gad_g_by1',
    itemName: getItem('gad_g_by1')!.name,
    qty: 6,
    placedOnShelf: false,
  });
  assert.equal(lowMaxState.inv.gad_g_by1, 6);

  // 3. 朝補充によって state.cr < 100 になった場合にも発動する
  const foodBase = getItem('food_r1_base')!;
  const orderQty = Math.max(1, Math.ceil(60 / foodBase.autoBuyPrice));
  const orderCost = foodBase.autoBuyPrice * orderQty;
  const afterAutoState = createDefaultState();
  afterAutoState.cr = SCAVENGE_CONFIG.triggerCreditsThreshold + orderCost - 20;
  afterAutoState.lv.autoSupply = 1;
  afterAutoState.disc.food_r1_base = 1;
  afterAutoState.autoMorning.food_r1_base = true;
  afterAutoState.autoMorningQty.food_r1_base = orderQty;
  afterAutoState.shelf[0] = { id: 'food_r1_base', q: 0 };
  afterAutoState.marketStock.food_r1_base = orderQty + 5;
  afterAutoState.newsDaysLeft = 5;
  const seqAfterAuto = [0, 0.5]; // food_g_by1, qty=5
  const afterAutoSummary = finishBusinessDay(
    afterAutoState,
    createRuntimeState(),
    () => seqAfterAuto.shift() ?? 0
  );
  assert.equal(afterAutoSummary.morningAutoOrders?.length, 1);
  assert.equal(afterAutoState.cr, SCAVENGE_CONFIG.triggerCreditsThreshold - 20);
  assert.deepEqual(afterAutoSummary.morningScavenge, {
    itemId: 'food_g_by1',
    itemName: getItem('food_g_by1')!.name,
    qty: 5,
    placedOnShelf: false,
  });
  assert.equal(afterAutoState.inv.food_g_by1, 5);

  // 4. 倉庫満杯でも空き棚があれば未所持 g_by1 が陳列棚へ配置され placedOnShelf: true になる
  const fullStorageWithShelf = createDefaultState();
  fullStorageWithShelf.cr = 10;
  fullStorageWithShelf.newsDaysLeft = 5;
  fullStorageWithShelf.inv = { food_r1_mid: 1, med_r1_mid: 1, arm_r1_mid: 1 };
  fullStorageWithShelf.shelf = [
    { id: 'gad_r1_mid', q: 1 },
    { id: null, q: 0 },
  ];
  const shelfSummary = finishBusinessDay(
    fullStorageWithShelf,
    createRuntimeState(),
    () => 0
  );
  assert.deepEqual(shelfSummary.morningScavenge, {
    itemId: 'food_g_by1',
    itemName: getItem('food_g_by1')!.name,
    qty: 4,
    placedOnShelf: true,
  });
  assert.equal(fullStorageWithShelf.shelf[1].id, 'food_g_by1');
  assert.equal(fullStorageWithShelf.shelf[1].q, 4);
  assert.ok(
    fullStorageWithShelf.log.some(
      (e) => e.t === `ゴミ回収: ${getItem('food_g_by1')!.name} ×4（陳列棚へ配置）`
    )
  );

  // 5. 倉庫も棚も完全満杯で既存枠もなければ見送られる
  const fullNoSlot = createDefaultState();
  fullNoSlot.cr = 0;
  fullNoSlot.newsDaysLeft = 5;
  fullNoSlot.inv = { food_r1_mid: 1, med_r1_mid: 1, arm_r1_mid: 1 };
  fullNoSlot.shelf = [
    { id: 'gad_r1_mid', q: 1 },
    { id: 'food_sp_mid', q: 1 },
  ];
  const skippedSummary = finishBusinessDay(fullNoSlot, createRuntimeState(), () => 0);
  assert.equal(skippedSummary.morningScavenge, undefined);
  assert.equal(
    fullNoSlot.log.some((e) => e.t.includes('ゴミ回収:')),
    false
  );
});

test('自動陳列ドローンは他棚重複・本日未販売ジャンル・需要・売値の優先順で補充し、該当なしなら同ジャンルへフォールバックする', () => {
  const state = createDefaultState();
  state.lv.drone = 1;
  state.news = 'gourmet_fest'; // 回転倍率なし

  // 1. 他棚になく本日未販売のジャンル（賑わい相乗狙い）を最優先
  state.daySoldGenres = ['food', 'med'];
  state.shelf = [
    { id: 'food_r1_base', q: 0 },
    { id: 'gad_r1_base', q: 3 }, // gad は他棚にあり
  ];
  state.inv = {
    food_r1_final: 2, // food は本日販売済み
    med_r1_final: 2, // med は本日販売済み
    arm_r1_mid: 2, // arm は他棚になく未販売 -> 最優先 (売値 425)
    arm_r1_final: 2, // arm は他棚になく未販売 -> 最高売値 (売値 1720)
    gad_r1_final: 2, // gad は他棚にあり
  };
  assert.equal(tryDroneRestockSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].id, 'arm_r1_final');

  // 2. 本日未販売ジャンルがない場合は、他棚にないジャンルを優先
  state.daySoldGenres = ['food', 'med', 'arm', 'gad'];
  state.shelf = [
    { id: 'food_r1_base', q: 0 },
    { id: 'gad_r1_base', q: 3 },
  ];
  state.inv = {
    gad_r1_final: 2, // 売値高いが他棚に gad あり
    med_r1_final: 2, // 他棚にない med を優先
  };
  assert.equal(tryDroneRestockSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].id, 'med_r1_final');

  // 3. 倉庫の全品が他棚ジャンルと重複している場合は同ジャンル最高額品にフォールバック
  state.shelf = [
    { id: 'food_r1_base', q: 0 },
    { id: 'med_r1_base', q: 3 },
  ];
  state.inv = {
    food_r1_mid: 2, // 同ジャンル
    med_r1_final: 2, // 他棚にあるジャンル
  };
  assert.equal(tryDroneRestockSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].id, 'food_r1_mid');
});

test('営業終了の最高売上記録(bestDayRev / isNewRecord)と売れ筋No.1(topItem)を集計する', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.news = 'gourmet_fest';
  state.shelf = [
    { id: 'food_r1_base', q: 10 }, // 36 CR
    { id: 'med_r1_base', q: 10 }, // 60 CR
  ];

  // Day 1: 初日は売上を基準記録として保存し、isNewRecord は false
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  runtime.dayItemRevenue = { food_r1_base: 72, med_r1_base: 180 };
  runtime.dayItemQty = { food_r1_base: 2, med_r1_base: 3 };
  state.dayRev = 252;
  const day1 = finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(day1.isNewRecord, false);
  assert.equal(state.bestDayRev, 252);
  assert.deepEqual(day1.topItem, {
    itemId: 'med_r1_base',
    itemName: getItem('med_r1_base')!.name,
    qty: 3,
    revenue: 180,
  });

  // Day 2: 前記録を上回れば isNewRecord: true かつ bestDayRev 更新
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  state.shelf = [{ id: 'med_r1_base', q: 50 }, { id: null, q: 0 }];
  // stepBusinessTick で販売集計が行われることも確認
  runtime.dayFactor = 10; // 1 tick で確実に来客発生（完売終了はしない数量）
  const tickRes = stepBusinessTick(state, runtime, () => 0);
  assert.equal(tickRes.ended, false);
  assert.ok((tickRes.sales?.length ?? 0) > 0);
  state.dayRev = Math.max(state.dayRev, 500);
  const day2 = finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(day2.isNewRecord, true);
  assert.equal(state.bestDayRev, day2.revenue);
  assert.equal(day2.topItem?.itemId, 'med_r1_base');

  // Day 3: 記録未達なら isNewRecord: false
  assert.equal(startBusinessDay(state, runtime, () => 0), true);
  state.dayRev = 100;
  const day3 = finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(day3.isNewRecord, false);
  assert.equal(state.bestDayRev, day2.revenue);
  assert.equal(day3.topItem, null);
});

test('陳列棚にあるアイテムの直接リビルドは棚在庫を消費し、0になっても棚から外れない', () => {
  const state = createDefaultState();
  state.sold.food_r1_base = 15; // k=4
  state.en = 50;
  state.shelf = [
    { id: 'food_r1_base', q: 8 },
    { id: null, q: 0 },
  ];

  // 1回実行: 棚在庫 8 -> 4、成果物は倉庫へ
  const res1 = rebuildItem(state, 'food_r1_base', 1, false, () => 0.99);
  assert.equal(res1.ok, true);
  assert.deepEqual(state.shelf[0], { id: 'food_r1_base', q: 4 });
  assert.equal(state.inv.food_r1_mid, 1);

  // 残り4個を消費して0になっても棚から外れない
  const res2 = rebuildItem(state, 'food_r1_base', 1, false, () => 0.99);
  assert.equal(res2.ok, true);
  assert.deepEqual(state.shelf[0], { id: 'food_r1_base', q: 0 });
  assert.equal(state.inv.food_r1_mid, 2);
});

test('discardZeroStockItems は在庫0の枠のみ撤去し、在庫1以上・自動仕入れONの枠は保護する', () => {
  const state = createDefaultState();
  state.lv.autoSupply = 2;
  state.disc.gad_r1_base = 1;
  state.autoMorning.gad_r1_base = true;
  state.inv = {
    food_r1_base: 0,
    med_r1_base: 3,
    arm_r1_base: 0,
    gad_r1_base: 0, // 朝補充ONなので保護される
  };

  // 営業中は実行できない
  assert.equal(discardZeroStockItems(state, true).ok, false);
  assert.deepEqual(state.inv, { food_r1_base: 0, med_r1_base: 3, arm_r1_base: 0, gad_r1_base: 0 });
  assert.deepEqual(getRemovableZeroStockStorageItemIds(state), ['food_r1_base', 'arm_r1_base']);

  const res = discardZeroStockItems(state, false);
  assert.equal(res.ok, true);
  assert.equal(res.toast, '在庫0の枠を2件撤去しました');
  assert.deepEqual(state.inv, { med_r1_base: 3, gad_r1_base: 0 });
  assert.ok(state.log.some((entry) => entry.t === '空枠撤去: 2件の在庫0枠を撤去'));

  // 撤去可能な枠がない場合は失敗を返す
  const emptyRes = discardZeroStockItems(state, false);
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.toast, '撤去できる在庫0枠はありません');
});

test('tryDroneRestockSlot は入れ替え元が自動仕入れ未解放なら0枠を作らず、解放済みなら0枠を維持する', () => {
  const state = createDefaultState();
  state.lv.drone = 1;
  state.shelf[0] = { id: 'food_r1_base', q: 0 };
  state.inv = { food_r1_mid: 3 };

  assert.equal(tryDroneRestockSlot(state, state.shelf[0]), true);
  assert.deepEqual(state.shelf[0], { id: 'food_r1_mid', q: 3 });
  assert.equal(Object.prototype.hasOwnProperty.call(state.inv, 'food_r1_base'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(state.inv, 'food_r1_mid'), false);

  // 自動仕入れ解放済みの商品は入れ替え後も在庫0枠として残る
  state.lv.autoSupply = 1;
  state.disc.food_r1_mid = 1;
  state.shelf[0] = { id: 'food_r1_mid', q: 0 };
  state.inv = { food_r1_final: 2 };
  assert.equal(tryDroneRestockSlot(state, state.shelf[0]), true);
  assert.deepEqual(state.shelf[0], { id: 'food_r1_final', q: 2 });
  assert.equal(Object.prototype.hasOwnProperty.call(state.inv, 'food_r1_mid'), true);
  assert.equal(state.inv.food_r1_mid, 0);
});

test('getRankProgress は審査フェーズで所持CRに左右されず、審査費未達なら最大99%、3条件達成で100%を返す', () => {
  const state = createDefaultState();
  state.phase = 2;
  state.debt = 0;
  const cfg = PHASE_CONFIG[2];

  // 売上・図鑑(販売済み品目)を達成していても審査費未達なら 99% かつ ready: false
  state.total = cfg.requiredTotalSales;
  for (let i = 0; i < cfg.requiredDiscovered; i += 1) {
    state.disc[ITEMS[i].id] = 1;
    state.sold[ITEMS[i].id] = 1;
  }
  state.cr = 0;
  const zeroCr = getRankProgress(state);
  assert.equal(zeroCr.pct, 99);
  assert.equal(zeroCr.ready, false);

  state.cr = cfg.examFee - 1;
  const nearCr = getRankProgress(state);
  assert.equal(nearCr.pct, 99);
  assert.equal(nearCr.ready, false);

  // 売上・図鑑の進捗率も所持CR増減で変わらない
  state.total = cfg.requiredTotalSales / 2;
  state.cr = 0;
  const halfLowCr = getRankProgress(state);
  state.cr = 999999;
  const halfHighCr = getRankProgress(state);
  assert.equal(halfLowCr.pct, 75);
  assert.equal(halfHighCr.pct, 75);
  assert.equal(halfHighCr.ready, false);

  // 3条件達成で 100% かつ ready: true
  state.total = cfg.requiredTotalSales;
  state.cr = cfg.examFee;
  const full = getRankProgress(state);
  assert.equal(full.pct, 100);
  assert.equal(full.ready, true);
});

test('新解禁スケジュール（F:サルベージ・スキャナ / E:バイオ4種・ドローン / D:軍需4種・マーケ・深域便）と改名済みアイテム名を検証', () => {
  // 改名済みアイテム名
  assert.equal(getItem('arm_r2_base')?.name, '旧世代オーバーテク動力コア');
  assert.equal(getItem('med_d2_base')?.name, '神経鎮静ベース溶液');
  assert.equal(getItem('arm_d1_base')?.name, '軍用徹甲カートリッジ');
  assert.equal(getItem('arm_d2_base')?.name, '軍用偏向フィールドコイル');
  assert.equal(getItem('gad_d1_base')?.name, '軍用光学センサーレンズ');

  // 設備解禁フェーズ: F(3)=salvage,scan / E(4)=drone / D(5)=mkt
  const byFac = (id: string) => FACILITIES.find((f) => f.id === id)!;
  const p2 = createDefaultState();
  p2.phase = 2;
  assert.equal(isFacilityLocked(p2, byFac('salvage')), true);
  assert.equal(isFacilityLocked(p2, byFac('scan')), true);
  assert.equal(isFacilityLocked(p2, byFac('drone')), true);
  assert.equal(isFacilityLocked(p2, byFac('mkt')), true);

  const p3 = createDefaultState();
  p3.phase = 3; // ランクF
  assert.equal(SALVAGE_CONFIG.unlockPhase, 3);
  assert.equal(isFacilityLocked(p3, byFac('salvage')), false);
  assert.equal(isFacilityLocked(p3, byFac('scan')), false);
  assert.equal(isFacilityLocked(p3, byFac('drone')), true);
  assert.equal(isFacilityLocked(p3, byFac('mkt')), true);
  assert.deepEqual(getShopItems(p3, 'bio'), []);
  assert.deepEqual(getShopItems(p3, 'defense'), []);

  const p4 = createDefaultState();
  p4.phase = 4; // ランクE
  assert.equal(isFacilityLocked(p4, byFac('drone')), false);
  assert.equal(isFacilityLocked(p4, byFac('mkt')), true);
  assert.deepEqual(
    getShopItems(p4, 'bio').map((item) => item.id).sort(),
    ['food_d1_base', 'food_d2_base', 'med_d1_base', 'med_d2_base']
  );
  assert.deepEqual(getShopItems(p4, 'defense'), []);

  const p5 = createDefaultState();
  p5.phase = 5; // ランクD
  assert.equal(isFacilityLocked(p5, byFac('mkt')), false);
  assert.equal(TRADER_CONFIG.e2UnlockPhase, 5);
  assert.deepEqual(
    getShopItems(p5, 'defense').map((item) => item.id).sort(),
    ['arm_d1_base', 'arm_d2_base', 'gad_d1_base', 'gad_d2_base']
  );
});

test('ランク昇格時の市場在庫差分加算・当日EN即時加算・リアクター即時EN加算を検証する', () => {
  // 1. 借金完済 (Phase 1 -> 2): 既存商品は上限差分の+24が加算され、新規解禁品は満タン、ENも+20される
  const repayState = createDefaultState();
  repayState.cr = 10000;
  repayState.en = 50; // Phase 1 max 100 -> Phase 2 max 120 (+20)
  repayState.marketStock.food_r1_base = 5; // Phase 1 cap 22 -> Phase 2 cap 46 (+24 => 29)
  assert.equal(repayDebt(repayState, true).ok, true);
  assert.equal(repayState.phase, 2);
  assert.equal(repayState.en, 70);
  assert.equal(getMarketStock(repayState, 'food_r1_base'), 29);
  assert.equal(getMarketStock(repayState, 'food_sp_base'), PHASE_CONFIG[2].marketCaps.special);

  // 2. ランク昇格 (Phase 2 -> 3): 既存在庫に上限差分が加算され、ENも差分加算される
  for (const item of ITEMS) {
    repayState.disc[item.id] = 1;
    repayState.sold[item.id] = 1;
  }
  repayState.total = PHASE_CONFIG[2].requiredTotalSales;
  repayState.cr = PHASE_CONFIG[2].examFee + 500000;
  repayState.en = 115; // Phase 2 max 120 -> Phase 3 max 220 (+100 => 215)
  repayState.marketStock.food_r1_base = 10; // cap 46 -> 82 (+36 => 46)
  repayState.marketStock.food_sp_base = 6; // cap 16 -> 26 (+10 => 16)
  assert.equal(promoteRank(repayState).ok, true);
  assert.equal(repayState.phase, 3);
  assert.equal(repayState.en, 215);
  assert.equal(getMarketStock(repayState, 'food_r1_base'), 46);
  assert.equal(getMarketStock(repayState, 'food_sp_base'), 16);

  // 3. リアクター投資時は段階増加量（Lv1:+50, Lv2:+80, ...）が当日残ENにも即時加算される
  const enBeforeReactor = repayState.en;
  assert.equal(upgradeFacility(repayState, 'reactor').ok, true);
  assert.equal(getDailyEnergyMax(repayState), 270);
  assert.equal(
    repayState.en,
    Math.min(getDailyEnergyMax(repayState), enBeforeReactor + getReactorLevelBonus(1))
  );
  repayState.en = 40;
  assert.equal(upgradeFacility(repayState, 'reactor').ok, true);
  assert.equal(getDailyEnergyMax(repayState), 350);
  assert.equal(repayState.en, 120); // 40 + 80
});

test('リビルド刷新: 開始時1回変異抽選・空き枠最大1枠・トースト判定修正を検証する', () => {
  // 1. 全リビルドで開始時1回のみ変異抽選を行い、全反復が同じ出力先になる
  const mutAllState = createDefaultState();
  mutAllState.en = 100;
  mutAllState.sold.med_r1_mid = 25; // k=4
  mutAllState.inv = { med_r1_mid: 12 }; // 3回分
  // 最初の乱数のみ 0.0 (変異)、以降は 0.99 でも全て変異になる
  const seqMut = [0.0, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99];
  const mutAllRes = rebuildItem(mutAllState, 'med_r1_mid', 'all', false, () => seqMut.shift() ?? 0.99);
  assert.equal(mutAllRes.ok, true);
  assert.equal(mutAllRes.mutationCount, 3);
  assert.equal(mutAllRes.normalCount, 0);
  assert.equal(mutAllState.inv.med_r1_mut, 3);
  assert.equal(mutAllState.inv.med_r1_final, undefined);

  // 2. 未所持候補が2つ（通常・変異）あっても空き枠1つで実行でき、0枠では拒否される
  const oneSlotState = createDefaultState();
  oneSlotState.en = 50;
  oneSlotState.sold.med_r1_mid = 25;
  oneSlotState.inv = { med_r1_mid: 4, food_r1_base: 1 }; // 使用2/3 -> 空き1
  const oneSlotRes = rebuildItem(oneSlotState, 'med_r1_mid', 1, false, () => 0.99);
  assert.equal(oneSlotRes.ok, true);
  assert.equal(oneSlotRes.normalCount, 1);

  const zeroSlotState = createDefaultState();
  zeroSlotState.en = 50;
  zeroSlotState.sold.med_r1_mid = 25;
  zeroSlotState.inv = { med_r1_mid: 4, food_r1_base: 1, arm_r1_base: 1 }; // 使用3/3 -> 空き0
  zeroSlotState.shelf = [
    { id: 'gad_r1_base', q: 1 },
    { id: 'food_sp_base', q: 1 },
  ];
  const zeroSlotRes = rebuildItem(zeroSlotState, 'med_r1_mid', 1, false, () => 0.99);
  assert.equal(zeroSlotRes.ok, false);
  assert.match(zeroSlotRes.toast ?? '', /倉庫と陳列棚の枠が足りません/);

  // 3. トースト判定: 素材を使い切ってENも残り少ない場合は「EN不足で途中停止」に誤表示しない
  const finishCleanState = createDefaultState();
  finishCleanState.sold.food_r1_base = 15; // k=4, EN=16
  finishCleanState.en = 20;
  finishCleanState.inv = { food_r1_base: 4 }; // 1回実行後に素材0・残EN4 (<16)
  const cleanRes = rebuildItem(finishCleanState, 'food_r1_base', 'all', false, () => 0.99);
  assert.equal(cleanRes.ok, true);
  assert.equal(cleanRes.toast, 'EN −16 / XP +20');

  // 素材がまだ残っていてEN不足で止まったときだけ「ENが不足したため途中で停止しました」
  const stopEnState = createDefaultState();
  stopEnState.sold.food_r1_base = 15;
  stopEnState.en = 20;
  stopEnState.inv = { food_r1_base: 8 }; // 1回実行後に素材4・残EN4 (<16)
  const stopEnRes = rebuildItem(stopEnState, 'food_r1_base', 'all', false, () => 0.99);
  assert.equal(stopEnRes.ok, true);
  assert.equal(stopEnRes.toast, 'ENが不足したため途中で停止しました');
});

test('サルベージの営業中ガードと保管先待ちミッションの自動解放を検証する', () => {
  const state = createDefaultState();
  state.phase = 4;
  state.cr = 10000;
  state.lv.salvage = 1;
  state.salvageDock = { food_f1_base: 1 };

  // 営業中(isRunning=true)は派遣・ドック受取とも拒否される
  assert.equal(dispatchSalvage(state, 'nearbyDebris', true).ok, false);
  assert.equal(claimSalvageDockItem(state, 'food_f1_base', 1, true).ok, false);
  assert.equal(state.salvageMissions.length, 0);
  assert.equal(state.salvageDock.food_f1_base, 1);

  // 倉庫廃棄・空枠整理・倉庫拡張で保管先待ちミッションが自動解放される
  const createBlockedMissionState = () => {
    const s = createDefaultState();
    s.phase = 4;
    s.cr = 10000;
    s.lv.salvage = 1;
    s.inv = { food_r1_base: 0, med_r1_base: 1, arm_r1_base: 1 };
    s.salvageMissions = [
      {
        zoneId: 'nearbyDebris',
        launchedDay: 1,
        arrivalDay: 2,
        rewardResolved: true,
        rewardItemId: 'food_f1_base',
        rewardQty: 2,
      },
    ];
    s.day = 2;
    return s;
  };

  const sDiscard = createBlockedMissionState();
  const discardRes = discardInventoryItem(sDiscard, 'med_r1_base', false);
  assert.equal(discardRes.ok, true);
  assert.equal(discardRes.toast, 'サルベージ待機報酬 1件を回収しました');
  assert.equal(sDiscard.salvageMissions.length, 0);
  assert.equal(sDiscard.inv.food_f1_base, 2);

  // 待機報酬がない通常の廃棄ではトーストなし
  assert.equal(discardInventoryItem(sDiscard, 'arm_r1_base', false).toast, undefined);

  const sZero = createBlockedMissionState();
  const zeroRes = discardZeroStockItems(sZero, false);
  assert.equal(zeroRes.ok, true);
  assert.equal(zeroRes.toast, '在庫0の枠を1件撤去しました（サルベージ待機報酬 1件を回収）');
  assert.equal(sZero.salvageMissions.length, 0);
  assert.equal(sZero.inv.food_f1_base, 2);

  const sStore = createBlockedMissionState();
  const storeRes = upgradeFacility(sStore, 'store', false);
  assert.equal(storeRes.ok, true);
  assert.equal(storeRes.toast, 'サルベージ待機報酬 1件を回収しました');
  assert.equal(sStore.salvageMissions.length, 0);
  assert.equal(sStore.inv.food_f1_base, 2);

  // 待機報酬がない通常の倉庫拡張ではトーストなし
  assert.equal(upgradeFacility(sStore, 'store', false).toast, undefined);
});

test('倉庫満杯時は陳列棚の空き枠へ配置し、優先順位・在庫0棚保護・全経路の通知と満杯エラーを検証する', () => {
  // 1. セレクタと優先順位: 倉庫に空きがあるときは空き棚があっても倉庫が優先される
  const preferStorage = createDefaultState();
  assert.equal(getEmptyShelfSlotCount(preferStorage), 2);
  assert.equal(hasEmptyShelfSlot(preferStorage), true);
  assert.equal(getTotalFreeItemSlots(preferStorage), 5);
  assert.equal(canStoreItem(preferStorage, 'food_r1_base'), true);

  const storageRes = grantItemWithDestination(preferStorage, 'food_r1_base', 2);
  assert.deepEqual(storageRes, { ok: true, destination: 'storage_new' });
  assert.equal(preferStorage.inv.food_r1_base, 2);
  assert.equal(preferStorage.shelf[0].id, null);

  // 既存棚・既存倉庫枠への加算優先
  preferStorage.shelf[0] = { id: 'med_r1_base', q: 0 };
  assert.deepEqual(grantItemWithDestination(preferStorage, 'med_r1_base', 3), {
    ok: true,
    destination: 'shelf_existing',
  });
  assert.equal(preferStorage.shelf[0].q, 3);
  assert.equal(hasStorageSlot(preferStorage, 'med_r1_base'), false);

  preferStorage.inv.food_r1_base = 0;
  assert.deepEqual(grantItemWithDestination(preferStorage, 'food_r1_base', 1), {
    ok: true,
    destination: 'storage_existing',
  });
  assert.equal(preferStorage.inv.food_r1_base, 1);

  // 2. 在庫0でも商品がセット済みの棚 (id !== null, q === 0) は空き枠扱いしない
  const zeroStockShelf = createDefaultState();
  zeroStockShelf.inv = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 };
  zeroStockShelf.shelf = [
    { id: 'gad_r1_base', q: 0 },
    { id: null, q: 0 },
  ];
  assert.equal(getEmptyShelfSlotCount(zeroStockShelf), 1);
  assert.equal(getFirstEmptyShelfSlot(zeroStockShelf), zeroStockShelf.shelf[1]);
  assert.equal(getTotalFreeItemSlots(zeroStockShelf), 1);
  assert.equal(canStoreItem(zeroStockShelf, 'food_sp_base'), true);

  const skipZeroShelf = grantItemWithDestination(zeroStockShelf, 'food_sp_base', 4);
  assert.deepEqual(skipZeroShelf, { ok: true, destination: 'shelf_new' });
  assert.equal(zeroStockShelf.shelf[0].id, 'gad_r1_base');
  assert.equal(zeroStockShelf.shelf[0].q, 0);
  assert.equal(zeroStockShelf.shelf[1].id, 'food_sp_base');
  assert.equal(zeroStockShelf.shelf[1].q, 4);

  // 棚も在庫0棚のみで埋まっている場合は格納不可
  assert.equal(getEmptyShelfSlotCount(zeroStockShelf), 0);
  assert.equal(hasEmptyShelfSlot(zeroStockShelf), false);
  assert.equal(getFirstEmptyShelfSlot(zeroStockShelf), undefined);
  assert.equal(getTotalFreeItemSlots(zeroStockShelf), 0);
  assert.equal(canStoreItem(zeroStockShelf, 'med_sp_base'), false);
  assert.deepEqual(grantItemWithDestination(zeroStockShelf, 'med_sp_base', 1), { ok: false });
  assert.equal(grantItemToInventory(zeroStockShelf, 'med_sp_base', 1), false);

  // 3. 購入系（市場・行商・卸）: 倉庫満杯かつ空き棚ありで先頭空き棚に入り、トーストとログが出る
  const buyState = createDefaultState();
  buyState.phase = 2;
  buyState.cr = 100000;
  buyState.lv.shelf = 2;
  buyState.shelf = [
    { id: 'food_r1_mid', q: 0 }, // 在庫0セット済み棚はスキップされる
    { id: null, q: 0 },
    { id: null, q: 0 },
    { id: null, q: 0 },
  ];
  buyState.inv = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 };
  buyState.sold.gad_r1_base = 999;
  buyState.trader = {
    nextArrivalDay: 4,
    arrivalCount: 1,
    route: 'e1',
    stock: { food_e1_base: 5 },
    bargainIds: [],
    prices: {},
    lastItemIds: [],
  };

  const marketRes = buyItem(buyState, 'gad_r1_base', 2);
  assert.equal(marketRes.ok, true);
  assert.equal(marketRes.toast, '倉庫が満杯のため陳列棚へ配置しました');
  assert.equal(buyState.shelf[0].id, 'food_r1_mid');
  assert.equal(buyState.shelf[0].q, 0);
  assert.equal(buyState.shelf[1].id, 'gad_r1_base');
  assert.equal(buyState.shelf[1].q, 2);
  assert.ok(
    buyState.log.some(
      (e) => e.c === 'sys' && e.t === `陳列棚へ配置: ${getItem('gad_r1_base')!.name} ×2（倉庫満杯）`
    )
  );

  const traderRes = buyTraderItem(buyState, 'food_e1_base', 3);
  assert.equal(traderRes.ok, true);
  assert.equal(traderRes.toast, '倉庫が満杯のため陳列棚へ配置しました');
  assert.equal(buyState.shelf[2].id, 'food_e1_base');
  assert.equal(buyState.shelf[2].q, 3);
  assert.ok(
    buyState.log.some(
      (e) => e.c === 'sys' && e.t === `陳列棚へ配置: ${getItem('food_e1_base')!.name} ×3（倉庫満杯）`
    )
  );

  buyState.sold.med_sp_base = 999;
  const wholesaleOk = buyWholesaleItem(buyState, 'med_sp_base', 4);
  assert.equal(wholesaleOk.ok, true);
  assert.equal(wholesaleOk.toast, '倉庫が満杯のため陳列棚へ配置しました');
  assert.equal(buyState.shelf[3].id, 'med_sp_base');
  assert.equal(buyState.shelf[3].q, 4);
  assert.ok(
    buyState.log.some(
      (e) => e.c === 'sys' && e.t === `陳列棚へ配置: ${getItem('med_sp_base')!.name} ×4（倉庫満杯）`
    )
  );

  // 購入系で倉庫・棚とも満杯のエラー文言
  const marketFull = buyItem(buyState, 'food_sp_base', 1);
  assert.equal(marketFull.ok, false);
  assert.equal(marketFull.toast, '倉庫と陳列棚の枠がいっぱいです（撤去・廃棄か設備拡張）');
  buyState.trader.stock.med_e1_base = 2;
  const traderFull = buyTraderItem(buyState, 'med_e1_base', 1);
  assert.equal(traderFull.ok, false);
  assert.equal(traderFull.toast, '倉庫と陳列棚の枠がいっぱいです（撤去・廃棄か設備拡張）');
  buyState.sold.arm_sp_base = 999;
  const wholesaleFull = buyWholesaleItem(buyState, 'arm_sp_base', 1);
  assert.equal(wholesaleFull.ok, false);
  assert.equal(wholesaleFull.toast, '倉庫と陳列棚の枠がいっぱいです（撤去・廃棄か設備拡張）');

  // 4. リビルド成果物（通常・変異）と副産物が空き棚へ入る
  const rebuildState = createDefaultState();
  rebuildState.en = 100;
  rebuildState.sold.food_r1_base = 15;
  rebuildState.inv = { food_r1_base: 4, med_r1_base: 1, arm_r1_base: 1 };
  // rng: [0.99(変異なし), 0.0(副産物発生 -> food_g_by1)]
  const rbRolls = [0.99, 0];
  const rebuildRes = rebuildItem(rebuildState, 'food_r1_base', 1, false, () => rbRolls.shift() ?? 0);
  assert.equal(rebuildRes.ok, true);
  assert.equal(rebuildState.shelf[0].id, 'food_r1_mid');
  assert.equal(rebuildState.shelf[0].q, 1);
  assert.equal(rebuildState.shelf[1].id, 'food_g_by1');
  assert.equal(rebuildState.shelf[1].q, 1);
  assert.match(rebuildRes.toast ?? '', /（倉庫満杯のため陳列棚へ配置）/);
  assert.ok(
    rebuildState.log.some(
      (e) =>
        e.t ===
        `リビルド: ${getItem('food_r1_base')!.name} ×4 → ${getItem('food_r1_mid')!.name} ×1（陳列棚へ配置）`
    )
  );
  assert.ok(
    rebuildState.log.some(
      (e) => e.t === `副産物回収: ${getItem('food_g_by1')!.name} ×1（陳列棚へ配置）`
    )
  );

  // 変異成果物も空き棚へ入る
  const mutState = createDefaultState();
  mutState.en = 100;
  mutState.sold.med_r1_mid = 25;
  mutState.inv = { med_r1_mid: 4, food_r1_base: 1, arm_r1_base: 1 };
  mutState.shelf = [
    { id: 'gad_r1_base', q: 0 },
    { id: null, q: 0 },
  ];
  const mutRes = rebuildItem(mutState, 'med_r1_mid', 1, false, () => 0);
  assert.equal(mutRes.ok, true);
  assert.equal(mutRes.mutationCount, 1);
  assert.equal(mutState.shelf[1].id, 'med_r1_mut');
  assert.equal(mutState.shelf[1].q, 1);
  assert.match(mutRes.toast ?? '', /（倉庫満杯のため陳列棚へ配置）/);
  assert.match(mutRes.toast ?? '', /（倉庫・陳列棚満杯で副産物を見送り）/);
  assert.ok(
    mutState.log.some(
      (e) => e.c === 'mut' && e.t === `変異発生！ ${getItem('med_r1_mut')!.name} ×1 を入手（陳列棚へ配置）`
    )
  );

  // 5. 朝の自動ゴミ回収: 倉庫満杯でも空き棚があれば未所持 g_by1 が抽選対象になり、空き棚へ配置される
  const scavengeState = createDefaultState();
  scavengeState.cr = 50;
  scavengeState.en = 60;
  scavengeState.inv = { food_r1_mid: 1, med_r1_mid: 1, arm_r1_mid: 1 };
  scavengeState.shelf = [
    { id: 'gad_r1_mid', q: 0 },
    { id: null, q: 0 },
  ];
  const scavNotice = tryMorningAutoScavenge(scavengeState, () => 0.5); // arm_g_by1 ×5
  assert.ok(scavNotice !== null);
  assert.equal(scavNotice.placedOnShelf, true);
  assert.equal(scavengeState.en, 60);
  assert.equal(scavengeState.shelf[1].id, scavNotice.itemId);
  assert.equal(scavengeState.shelf[1].q, scavNotice.qty);
  assert.ok(
    scavengeState.log.some((e) => e.t.includes('ゴミ回収:') && e.t.includes('（陳列棚へ配置）'))
  );

  // 6. サルベージ自動回収・ドック受取・棚増設連動
  const salvageAutoState = createDefaultState();
  salvageAutoState.phase = 4;
  salvageAutoState.lv.salvage = 1;
  salvageAutoState.inv = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 };
  salvageAutoState.shelf = [
    { id: 'gad_r1_base', q: 0 },
    { id: null, q: 0 },
  ];
  salvageAutoState.salvageMissions = [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 1,
      arrivalDay: 2,
      rewardResolved: true,
      rewardItemId: 'med_f1_base',
      rewardQty: 2,
    },
    {
      zoneId: 'nearbyDebris',
      launchedDay: 1,
      arrivalDay: 2,
      rewardResolved: false,
      rewardItemId: null,
    },
  ];
  salvageAutoState.day = 2;
  resolveArrivingSalvage(salvageAutoState, () => 0);
  // 1件目は空き棚[1]に入り、2件目(food_f1_base)は倉庫・棚ともに満杯で一時保管ドックへ退避される
  assert.equal(salvageAutoState.shelf[1].id, 'med_f1_base');
  assert.equal(salvageAutoState.shelf[1].q, 2);
  assert.ok(
    salvageAutoState.log.some(
      (e) => e.t === `サルベージ回収: ${getItem('med_f1_base')!.name} ×2（陳列棚へ配置）`
    )
  );
  assert.equal(salvageAutoState.salvageDock.food_f1_base, 3);

  // 別アイテムで満杯時ドック受取と満杯拒否・棚増設連動を検証
  const dockState = createDefaultState();
  dockState.phase = 4;
  dockState.cr = 10000;
  dockState.lv.salvage = 1;
  dockState.inv = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 };
  dockState.shelf = [
    { id: 'gad_r1_base', q: 1 },
    { id: 'food_sp_base', q: 1 },
  ];
  dockState.salvageDock = { med_f1_base: 3 };
  const dockFull = claimSalvageDockItem(dockState, 'med_f1_base', 3);
  assert.equal(dockFull.ok, false);
  assert.equal(dockFull.toast, '倉庫と陳列棚に空きがありません');

  // 棚を増設すると待機ミッションが自動回収されて新設棚に入る
  dockState.salvageMissions = [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 1,
      arrivalDay: 2,
      rewardResolved: true,
      rewardItemId: 'arm_f1_base',
      rewardQty: 2,
    },
  ];
  dockState.day = 2;
  const shelfUpgradeRes = upgradeFacility(dockState, 'shelf', false);
  assert.equal(shelfUpgradeRes.ok, true);
  assert.equal(shelfUpgradeRes.toast, 'サルベージ待機報酬 1件を回収しました');
  assert.equal(dockState.salvageMissions.length, 0);
  assert.equal(dockState.shelf[2].id, 'arm_f1_base');
  assert.equal(dockState.shelf[2].q, 2);
  assert.ok(
    dockState.log.some(
      (e) => e.t === `サルベージ回収: ${getItem('arm_f1_base')!.name} ×2（陳列棚へ配置）`
    )
  );

  // さらに棚をもう1枠増設してドックから受け取る
  const shelfUpgradeEmpty = upgradeFacility(dockState, 'shelf', false);
  assert.equal(shelfUpgradeEmpty.ok, true);
  assert.equal(shelfUpgradeEmpty.toast, undefined);
  const dockOk = claimSalvageDockItem(dockState, 'med_f1_base', 3);
  assert.equal(dockOk.ok, true);
  assert.equal(dockOk.toast, '倉庫が満杯のため陳列棚へ配置しました');
  assert.equal(dockState.shelf[3].id, 'med_f1_base');
  assert.equal(dockState.shelf[3].q, 3);
  assert.equal(dockState.salvageDock.med_f1_base, undefined);
  assert.ok(
    dockState.log.some(
      (e) => e.t === `ドック受け取り: ${getItem('med_f1_base')!.name} ×3（陳列棚へ配置）`
    )
  );
});

test('全系統・段階の rebuild.difficulty と難度連動のリビルド必要素材数・熟練度軽減を検証する', () => {
  // 1. 全ジャンル・全系統・全段階の rebuild.difficulty がテーブル通りであること
  const expectedDifficultyByGroupStage: Record<string, Record<string, number>> = {
    r1: { base: 2, mid: 3, alt: 3 },
    g: { by1: 1, by2: 1, mid: 2 },
    sp: { base: 2, step1: 3, step2: 4 },
    e1: { base: 2, mid: 3 },
    f1: { base: 2 },
    f2: { base: 2, mid: 3 },
    f3: { base: 3 },
    d1: { base: 2, mid: 3 },
    d2: { base: 3, mid: 4 },
    e2: { base: 3, mid: 4 },
    r2: { base: 4 },
  };

  for (const item of ITEMS) {
    if (!item.rebuild) continue;
    const [, group, stage] = item.id.split('_');
    const expected = expectedDifficultyByGroupStage[group]?.[stage];
    assert.ok(expected !== undefined, `Unexpected rebuildable item group/stage: ${item.id}`);
    assert.equal(item.rebuild.difficulty, expected, `${item.id} rebuild.difficulty`);
  }

  // 2. getRebuildMaxCost が max(2, floor(先売値 / 元売値)) かつ副産物上限(by1:5, by2:3)になること
  assert.equal(getRebuildMaxCost('food_r1_base'), 4);
  assert.equal(getRebuildMaxCost('food_g_mid'), 3);
  // floor(11000 / 2200) = 5
  assert.equal(getRebuildMaxCost('food_r2_base'), 5);
  // floor(3400 / 1400) = 2
  assert.equal(getRebuildMaxCost('food_sp_step1'), 2);
  // 副産物は raw (140/40=3, 420/140=3) で上限 5 / 3 以下になる
  assert.equal(getRebuildMaxCost('food_g_by1'), 3);
  assert.equal(getRebuildMaxCost('food_g_by2'), 3);

  // 3. 販売実績による軽減ペースが difficulty * 25 個ごとであること
  assert.equal(REBUILD_CONFIG.efficiencyStepPerDifficulty, 25);
  const salesState = createDefaultState();

  // difficulty = 1 (food_g_by1: unlockSold=15, kmax=3, step=25)
  salesState.sold.food_g_by1 = 15 + 24;
  assert.equal(getRebuildCost(salesState, 'food_g_by1'), 3);
  salesState.sold.food_g_by1 = 15 + 25;
  assert.equal(getRebuildCost(salesState, 'food_g_by1'), 2);

  // difficulty = 2 (food_g_mid: unlockSold=25, kmax=3, step=50)
  salesState.sold.food_g_mid = 25 + 49;
  assert.equal(getRebuildCost(salesState, 'food_g_mid'), 3);
  salesState.sold.food_g_mid = 25 + 50;
  assert.equal(getRebuildCost(salesState, 'food_g_mid'), 2);

  // difficulty = 4 (food_r2_base: unlockSold=15, kmax=5, step=100)
  salesState.sold.food_r2_base = 15 + 99;
  assert.equal(getRebuildCost(salesState, 'food_r2_base'), 5);
  salesState.sold.food_r2_base = 15 + 100;
  assert.equal(getRebuildCost(salesState, 'food_r2_base'), 4);

  // 4. 熟練度Lv 5ごとに必要素材数が -1 されること（最小1個）
  assert.equal(REBUILD_CONFIG.masteryLevelsPerCostReduction, 5);
  const masteryState = createDefaultState();
  masteryState.sold.food_r2_base = 15; // kmax = 5
  masteryState.sold.food_r1_base = 15; // kmax = 4

  masteryState.xp = 400; // Lv 4 -> reduction 0
  assert.equal(getMasteryLevel(masteryState), 4);
  assert.equal(getRebuildCost(masteryState, 'food_r2_base'), 5);

  masteryState.xp = 500; // Lv 5 -> reduction 1
  assert.equal(getMasteryLevel(masteryState), 5);
  assert.equal(getRebuildCost(masteryState, 'food_r2_base'), 4);
  assert.equal(getRebuildCost(masteryState, 'food_r1_base'), 3);

  masteryState.xp = 1000; // Lv 10 -> reduction 2
  assert.equal(getMasteryLevel(masteryState), 10);
  assert.equal(getRebuildCost(masteryState, 'food_r2_base'), 3);
  assert.equal(getRebuildCost(masteryState, 'food_r1_base'), 2);

  masteryState.xp = 2000; // Lv 20 -> reduction 4 (最小1個クランプ)
  assert.equal(getMasteryLevel(masteryState), 20);
  assert.equal(getRebuildCost(masteryState, 'food_r2_base'), 1);
  assert.equal(getRebuildCost(masteryState, 'food_r1_base'), 1);

  // 5. getRebuildRemainingToImprove が熟練度軽減適用後でも正しく次の軽減までの残り販売数を返すこと
  const remState = createDefaultState();
  remState.sold.food_r2_base = 15; // unlockSold=15, difficulty=4, step=100, kmax=5
  remState.xp = 500; // Lv 5 -> masteryReduction = 1 => k = 4
  assert.equal(getRebuildCost(remState, 'food_r2_base'), 4);
  assert.equal(getRebuildRemainingToImprove(remState, 'food_r2_base'), 100);

  remState.sold.food_r2_base = 114;
  assert.equal(getRebuildCost(remState, 'food_r2_base'), 4);
  assert.equal(getRebuildRemainingToImprove(remState, 'food_r2_base'), 1);

  remState.sold.food_r2_base = 115; // soldReduction=1, masteryReduction=1 => k = 3
  assert.equal(getRebuildCost(remState, 'food_r2_base'), 3);
  assert.equal(getRebuildRemainingToImprove(remState, 'food_r2_base'), 100);

  remState.sold.food_r2_base = 315; // soldReduction=3, masteryReduction=1 => k = 1
  assert.equal(getRebuildCost(remState, 'food_r2_base'), 1);
  assert.equal(getRebuildRemainingToImprove(remState, 'food_r2_base'), 0);

  // 熟練度軽減だけで最小1個に達している場合も 0 を返す
  remState.sold.food_r2_base = 15;
  remState.xp = 2000; // Lv 20 -> masteryReduction = 4 => k = 1
  assert.equal(getRebuildCost(remState, 'food_r2_base'), 1);
  assert.equal(getRebuildRemainingToImprove(remState, 'food_r2_base'), 0);
});

test('リアクター段階ボーナスと熟練度Lv50のEN消費50%軽減・Phase8上限1880ENでdiff4を117回リビルドできることを検証する', () => {
  assert.equal(getReactorLevelBonus(0), 0);
  assert.equal(getReactorLevelBonus(1), 50);
  assert.equal(getReactorLevelBonus(2), 80);
  assert.equal(getReactorLevelBonus(3), 120);
  assert.equal(getReactorLevelBonus(4), 170);
  assert.equal(getReactorLevelBonus(5), 240);
  assert.equal(getReactorLevelBonus(6), 0);

  assert.equal(getReactorEnergyBonus(0), 0);
  assert.equal(getReactorEnergyBonus(1), 50);
  assert.equal(getReactorEnergyBonus(2), 130);
  assert.equal(getReactorEnergyBonus(3), 250);
  assert.equal(getReactorEnergyBonus(4), 420);
  assert.equal(getReactorEnergyBonus(5), 660);
  assert.equal(getReactorEnergyBonus(99), 660);

  const state = createDefaultState();
  state.phase = 8;
  state.lv.reactor = 5;
  assert.equal(getDailyEnergyMax(state), 1880);

  // 熟練度Lv50（XP 5,000）でEN消費-50%（diff4 = 32 * 0.5 = 16 EN）
  state.xp = 5000;
  assert.equal(getMasteryLevel(state), 50);
  state.xp = 9999;
  assert.equal(getMasteryLevel(state), 50);
  assert.equal(getRebuildEnergyCost(state, 'food_r2_base'), 16);

  state.en = getDailyEnergyMax(state); // 1880 EN
  state.sold.food_r2_base = 15; // kmax=4, masteryLv50 => k=1
  state.inv = { food_r2_base: 117 };
  const res = rebuildItem(state, 'food_r2_base', 'all', false, () => 0.99);
  assert.equal(res.ok, true);
  assert.equal(res.normalCount, 117);
  assert.equal(state.en, 8);
  assert.equal(hasStorageSlot(state, 'food_r2_base'), false);
  assert.equal(state.inv.food_r2_final, 117);
});

test('isGenreNewsDebuffed と tryDroneRestockSlot はニュースデバフ時の品出しを除外し、高需要非デバフ別ジャンルへ切り替える', () => {
  // 1. bio_expo (food 売値0.85, med 売値1.5/仕入0.85): food のみデバフ、非デバフ別ジャンルへ切替
  const bioState = createDefaultState();
  bioState.lv.drone = 1;
  bioState.news = 'bio_expo';
  assert.equal(isGenreNewsDebuffed(bioState, 'food'), true);
  assert.equal(isGenreNewsDebuffed(bioState, 'med'), false);
  assert.equal(isGenreNewsDebuffed(bioState, 'gad'), false);

  bioState.shelf[0] = { id: 'food_r1_base', q: 0 };
  bioState.inv = {
    food_r1_final: 3, // 同ジャンル（デバフ中なので除外）
    med_r1_mid: 2, // 需要1.0, 非デバフ
  };
  assert.equal(tryDroneRestockSlot(bioState, bioState.shelf[0]), true);
  assert.equal(bioState.shelf[0].id, 'med_r1_mid');

  // 非デバフの他ジャンル在庫がなく、デバフ中の同ジャンルしか倉庫にない場合は品出ししない
  const onlyDebuffedState = createDefaultState();
  onlyDebuffedState.lv.drone = 1;
  onlyDebuffedState.news = 'bio_expo';
  onlyDebuffedState.shelf[0] = { id: 'food_r1_base', q: 0 };
  onlyDebuffedState.inv = { food_r1_mid: 2 };
  assert.equal(tryDroneRestockSlot(onlyDebuffedState, onlyDebuffedState.shelf[0]), false);
  assert.equal(onlyDebuffedState.shelf[0].id, 'food_r1_base');

  // 2. luxury_banquet (food 売値1.7, arm 需要0.75): arm が需要デバフで除外される
  const luxuryState = createDefaultState();
  luxuryState.lv.drone = 1;
  luxuryState.news = 'luxury_banquet';
  assert.equal(isGenreNewsDebuffed(luxuryState, 'arm'), true);
  assert.equal(isGenreNewsDebuffed(luxuryState, 'food'), false);

  luxuryState.shelf[0] = { id: 'food_r1_base', q: 0 };
  luxuryState.inv = {
    arm_r1_final: 2, // 高売値だが需要デバフで除外
    med_r1_base: 2, // 非デバフ
  };
  assert.equal(tryDroneRestockSlot(luxuryState, luxuryState.shelf[0]), true);
  assert.equal(luxuryState.shelf[0].id, 'med_r1_base');

  // 3. military_inspection (arm 売値1.7, 需要1.5, 市場仕入れ1.2): 仕入れ値高騰だけではデバフ扱いにならない
  const milState = createDefaultState();
  milState.lv.drone = 1;
  milState.news = 'military_inspection';
  assert.equal(isGenreNewsDebuffed(milState, 'arm'), false);

  milState.shelf[0] = { id: 'food_r1_base', q: 0 };
  milState.inv = {
    arm_r1_mid: 3, // 需要 1.5, 非デバフ
    gad_r1_mid: 3, // 需要 1.0
  };
  assert.equal(tryDroneRestockSlot(milState, milState.shelf[0]), true);
  assert.equal(milState.shelf[0].id, 'arm_r1_mid');
});

test('canReturnShelfSlotToStorage と discardShelfSlot は倉庫満杯時の棚廃棄・ログ記録・待機サルベージ回収を処理する', () => {
  const state = createDefaultState();
  state.inv = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 }; // 容量3満杯
  state.shelf = [
    { id: 'gad_r1_base', q: 4 },
    { id: 'food_r1_base', q: 2 },
  ];

  // 新規枠が必要なスロット[0]は戻せないが、倉庫に既存枠があるスロット[1]は戻せる、空スロットはfalse
  assert.equal(canReturnShelfSlotToStorage(state, 0), false);
  assert.equal(canReturnShelfSlotToStorage(state, 1), true);
  assert.equal(canReturnShelfSlotToStorage(state, 99), false);

  // canEditShelf = false では失敗し棚は変わらない
  const blocked = discardShelfSlot(state, 0, false);
  assert.equal(blocked.ok, false);
  assert.deepEqual(state.shelf[0], { id: 'gad_r1_base', q: 4 });

  // 通常廃棄: 棚が空になりログ記録
  const itemName = getItem('gad_r1_base')!.name;
  const okRes = discardShelfSlot(state, 0, true);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.toast, undefined);
  assert.deepEqual(state.shelf[0], { id: null, q: 0 });
  assert.ok(state.log.some((entry) => entry.c === 'sys' && entry.t === `廃棄: ${itemName}`));

  // 在庫0の棚外しは「撤去:」ログになる
  state.shelf[0] = { id: 'gad_r1_base', q: 0 };
  assert.equal(discardShelfSlot(state, 0, true).ok, true);
  assert.ok(state.log.some((entry) => entry.c === 'sys' && entry.t === `撤去: ${itemName}`));

  // 空枠廃棄は失敗
  assert.equal(discardShelfSlot(state, 0, true).ok, false);

  // 棚を空けたことでサルベージ待機報酬が自動回収される
  const missionState = createDefaultState();
  missionState.phase = 4;
  missionState.lv.salvage = 1;
  missionState.inv = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 };
  missionState.shelf = [
    { id: 'gad_r1_base', q: 3 },
    { id: 'gad_r1_mid', q: 1 },
  ];
  missionState.day = 2;
  missionState.salvageMissions = [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 1,
      arrivalDay: 2,
      rewardResolved: true,
      rewardItemId: 'food_f1_base',
      rewardQty: 2,
    },
  ];
  const flushRes = discardShelfSlot(missionState, 0, true);
  assert.equal(flushRes.ok, true);
  assert.equal(flushRes.toast, 'サルベージ待機報酬 1件を回収しました');
  assert.equal(missionState.salvageMissions.length, 0);
  assert.deepEqual(missionState.shelf[0], { id: 'food_f1_base', q: 2 });
});

test('refreshTraderForDay の入港ログには外縁便・深域便を含めない', () => {
  const state = createDefaultState();
  state.phase = 5;
  state.day = 4;
  state.trader = {
    nextArrivalDay: 4,
    arrivalCount: 0,
    route: null,
    stock: {},
    bargainIds: [],
    prices: {},
    lastItemIds: [],
  };

  refreshTraderForDay(state, () => 0);
  assert.equal(state.trader.route, 'e1');
  const arrivalLog1 = state.log.find((e) => e.t.includes('定期行商が入港しました'));
  assert.ok(arrivalLog1);
  assert.doesNotMatch(arrivalLog1.t, /外縁便|深域便/);

  state.day = 8;
  refreshTraderForDay(state, () => 0);
  assert.equal(state.trader.route, 'e2');
  const arrivalLog2 = state.log.find((e) => e !== arrivalLog1 && e.t.includes('定期行商が入港しました'));
  assert.ok(arrivalLog2);
  assert.doesNotMatch(arrivalLog2.t, /外縁便|深域便/);
});

test('朝イチ自動補充ONの商品が倉庫にある場合（在庫0枠・在庫不足枠）はfinishBusinessDayで目標数まで補充され、棚重複や倉庫枠外は補充されない', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.cr = 50000;

  const food = getItem('food_r1_base')!;
  const med = getItem('med_r1_base')!;
  const arm = getItem('arm_r1_base')!;

  // 4商品すべてで朝イチ自動補充を解放・ON化
  state.lv.autoSupply = 1;
  state.disc.food_r1_base = 1;
  state.disc.med_r1_base = 1;
  state.disc.arm_r1_base = 1;
  state.disc.gad_r1_base = 1;

  assert.equal(toggleMorningAuto(state, 'food_r1_base').ok, true);
  assert.equal(toggleMorningAuto(state, 'med_r1_base').ok, true);
  assert.equal(toggleMorningAuto(state, 'arm_r1_base').ok, true);
  assert.equal(toggleMorningAuto(state, 'gad_r1_base').ok, true);
  assert.equal(setMorningAutoTargetQty(state, 'arm_r1_base', 15).ok, true);

  // food_r1_base は棚[0]にあり（倉庫側にも0枠があっても二重補充しない）、
  // med_r1_base は倉庫の在庫0枠、arm_r1_base は倉庫の在庫不足枠、gad_r1_base は倉庫枠なし
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  state.inv = {
    food_r1_base: 0,
    med_r1_base: 0,
    arm_r1_base: 7,
  };

  assert.equal(tryMorningAutoOrderStorageItem(state, 'food_r1_base'), null);
  assert.equal(tryMorningAutoOrderStorageItem(state, 'gad_r1_base'), null);

  const crBeforeEnd = state.cr;
  const summary = finishBusinessDay(state, runtime, () => 0.99);

  const expectedCost =
    45 * food.autoBuyPrice + 50 * med.autoBuyPrice + 8 * arm.autoBuyPrice;

  assert.equal(state.shelf[0].q, 50);
  assert.equal(state.inv.food_r1_base, 0);
  assert.equal(state.inv.med_r1_base, 50);
  assert.equal(state.inv.arm_r1_base, 15);
  assert.equal(Object.prototype.hasOwnProperty.call(state.inv, 'gad_r1_base'), false);
  assert.equal(state.cr, crBeforeEnd - expectedCost);
  assert.equal(state.dayExp, expectedCost);
  assert.deepEqual(summary.morningAutoOrders, [
    { itemName: food.name, qty: 45, cost: 45 * food.autoBuyPrice },
    { itemName: med.name, qty: 50, cost: 50 * med.autoBuyPrice },
    { itemName: arm.name, qty: 8, cost: 8 * arm.autoBuyPrice },
  ]);
});

test('自動陳列ドローンは同ジャンル在庫が倉庫にない場合でも、非デバフ他ジャンルの高需要・高売値商品へフォールバックする', () => {
  // 1. 他棚と被らない非デバフ他ジャンルから最高需要・最高売値を選ぶ
  const nonSatState = createDefaultState();
  nonSatState.lv.drone = 1;
  nonSatState.news = 'gourmet_fest'; // デバフなし
  nonSatState.shelf[0] = { id: 'food_r1_base', q: 0 };
  nonSatState.inv = {
    med_r1_final: 2, // 売値 1080
    arm_r1_mid: 2, // 売値 425
    gad_r1_final: 2, // 売値 850 -> med_r1_final が最高売値
  };
  assert.equal(tryDroneRestockSlot(nonSatState, nonSatState.shelf[0]), true);
  assert.equal(nonSatState.shelf[0].id, 'med_r1_final');

  // 2. ニュースデバフ中のジャンルを除外し、非デバフ他ジャンルの中から高売値商品を選ぶ
  const allSatState = createDefaultState();
  allSatState.lv.drone = 1;
  allSatState.news = 'luxury_banquet'; // arm 需要0.75でデバフ中、food/med/gad は非デバフ
  allSatState.shelf[0] = { id: 'food_r1_base', q: 0 };
  allSatState.inv = {
    arm_r1_final: 3, // デバフ中のためフォールバック対象外
    gad_r1_final: 3, // 非デバフ売値 850
    med_r1_mid: 3, // 非デバフ売値 265
    med_r1_final: 3, // 非デバフ売値 1080 -> 最優先
  };
  assert.equal(tryDroneRestockSlot(allSatState, allSatState.shelf[0]), true);
  assert.equal(allSatState.shelf[0].id, 'med_r1_final');

  // 3. 倉庫にニュースデバフ中の他ジャンルしか無い場合はフォールバックでも選ばれない
  const onlyDebuffedFallbackState = createDefaultState();
  onlyDebuffedFallbackState.lv.drone = 1;
  onlyDebuffedFallbackState.news = 'luxury_banquet'; // arm デバフ
  onlyDebuffedFallbackState.shelf[0] = { id: 'food_r1_base', q: 0 };
  onlyDebuffedFallbackState.inv = {
    arm_r1_final: 3,
  };
  assert.equal(tryDroneRestockSlot(onlyDebuffedFallbackState, onlyDebuffedFallbackState.shelf[0]), false);
  assert.equal(onlyDebuffedFallbackState.shelf[0].id, 'food_r1_base');
});

test('市場の2日ローテーション（奇数日・偶数日・R1毎日・未入荷品購入不可）を検証する', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.phase = 6;
  state.cr = 100000;
  state.day = 1; // 奇数日
  state.marketStock = {};

  // R1 はローテーション対象外で毎日購入可能
  assert.equal(isMarketItemRotating('food_r1_base'), false);
  assert.equal(isMarketItemRotating('food_sp_base'), true);
  assert.equal(isMarketItemRotating('food_d1_base'), true);
  assert.equal(isMarketItemRotating('food_d2_base'), true);
  assert.equal(isMarketItemRotating('food_r2_base'), true);

  assert.equal(isMarketItemAvailableOnDay(1, 'food_r1_base'), true);
  assert.equal(isMarketItemAvailableOnDay(2, 'food_r1_base'), true);

  // 奇数日: sp/r2 は food/med が入荷、arm/gad は未入荷。d1 は入荷、d2 は未入荷
  assert.equal(isMarketItemAvailableToday(state, 'food_sp_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'med_sp_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'arm_sp_base'), false);
  assert.equal(isMarketItemAvailableToday(state, 'gad_sp_base'), false);
  assert.equal(isMarketItemAvailableToday(state, 'food_r2_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'arm_r2_base'), false);
  assert.equal(isMarketItemAvailableToday(state, 'food_d1_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'arm_d1_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'food_d2_base'), false);
  assert.equal(isMarketItemAvailableToday(state, 'arm_d2_base'), false);

  assert.equal(isMarketItemAvailableTomorrow(state, 'food_sp_base'), false);
  assert.equal(isMarketItemAvailableTomorrow(state, 'arm_sp_base'), true);
  assert.equal(isMarketItemAvailableTomorrow(state, 'food_d1_base'), false);
  assert.equal(isMarketItemAvailableTomorrow(state, 'food_d2_base'), true);

  // 未入荷品は手動購入不可
  const offdayBuy = buyItem(state, 'arm_sp_base', 1);
  assert.equal(offdayBuy.ok, false);
  assert.equal(offdayBuy.toast, '本日は入荷していません（明日入荷予定）');
  assert.equal(buyItem(state, 'food_d2_base', 1).ok, false);
  assert.equal(buyItem(state, 'arm_r2_base', 1).ok, false);
  assert.equal(buyItem(state, 'food_r1_base', 1).ok, true);

  // 営業終了してDay 2（偶数日）へ進むと入れ替わる
  finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(state.day, 2);
  assert.equal(isMarketItemAvailableToday(state, 'food_sp_base'), false);
  assert.equal(isMarketItemAvailableToday(state, 'arm_sp_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'gad_sp_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'food_r2_base'), false);
  assert.equal(isMarketItemAvailableToday(state, 'arm_r2_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'food_d1_base'), false);
  assert.equal(isMarketItemAvailableToday(state, 'food_d2_base'), true);
  assert.equal(isMarketItemAvailableToday(state, 'arm_d2_base'), true);

  assert.equal(buyItem(state, 'food_sp_base', 1).ok, false);
  assert.equal(buyItem(state, 'arm_sp_base', 1).ok, true);
  assert.equal(buyItem(state, 'food_d2_base', 1).ok, true);
  assert.equal(buyItem(state, 'arm_r2_base', 1).ok, true);
  assert.equal(buyItem(state, 'food_r1_base', 1).ok, true);
});

test('d1/d2 の route === shopMid とフェーズ別市場在庫上限を検証する', () => {
  for (const genre of GENRES) {
    for (const group of ['d1', 'd2'] as const) {
      for (const stage of ['base', 'mid', 'final'] as const) {
        const item = getItem(`${genre.id}_${group}_${stage}`);
        assert.ok(item, `${genre.id}_${group}_${stage} must exist`);
        assert.equal(item.route, 'shopMid');
      }
    }
  }

  const state = createDefaultState();
  state.phase = 4;
  state.day = 1; // 奇数日
  assert.equal(getMarketDailyCap(state, 'food_d1_base'), 70);
  assert.equal(getMarketDailyCap(state, 'food_d2_base'), 0);

  state.day = 2; // 偶数日
  assert.equal(getMarketDailyCap(state, 'food_d1_base'), 0);
  assert.equal(getMarketDailyCap(state, 'food_d2_base'), 70);

  state.phase = 8;
  assert.equal(getMarketDailyCap(state, 'food_d2_base'), 310);
  state.end = true;
  assert.equal(getMarketDailyCap(state, 'food_d2_base'), 300);
});

test('朝イチ自動仕入れは市場ローテーション外の日でも毎日補充される', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.phase = 4;
  state.cr = 300000;
  state.day = 1; // 奇数日（arm_sp_base, food_d2_base は市場未入荷日）

  state.lv.autoSupply = 1;
  state.disc.arm_sp_base = 1;
  state.disc.food_d2_base = 1;
  assert.equal(canBuyFromMarket(state, 'arm_sp_base'), true);
  assert.equal(canBuyFromMarket(state, 'food_d2_base'), true);
  assert.equal(isMorningAutoUnlocked(state, 'arm_sp_base'), true);
  assert.equal(isMorningAutoUnlocked(state, 'food_d2_base'), true);

  assert.equal(toggleMorningAuto(state, 'arm_sp_base').ok, true);
  assert.equal(toggleMorningAuto(state, 'food_d2_base').ok, true);
  state.shelf[0] = { id: 'arm_sp_base', q: 5 };
  state.inv.food_d2_base = 4;

  // Day 1 -> Day 2（arm_sp_base は Day 1 未入荷、food_d2_base は Day 2 入荷）
  const summary1 = finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(state.day, 2);
  assert.equal(state.shelf[0].q, 50);
  assert.equal(state.inv.food_d2_base, 50);
  assert.ok(summary1.morningAutoOrders && summary1.morningAutoOrders.length === 2);

  // 再び在庫を減らして Day 2 -> Day 3（food_d2_base は Day 3 未入荷日）でも補充される
  state.shelf[0].q = 10;
  state.inv.food_d2_base = 10;
  const summary2 = finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(state.day, 3);
  assert.equal(state.shelf[0].q, 50);
  assert.equal(state.inv.food_d2_base, 50);
  assert.ok(summary2.morningAutoOrders && summary2.morningAutoOrders.length === 2);
});

test('平常日ニュースはイベント後に確率で選ばれ、履歴を汚さず、平常日の次は必ずイベントになる', () => {
  const calmDef = NEWS_EVENTS.find((n) => n.id === NEWS_CONFIG.calmNewsId);
  assert.ok(calmDef);
  assert.equal(calmDef.isCalm, true);

  const state = createDefaultState();
  assert.equal(isNewsEligibleForState(calmDef, state), false);
  assert.equal(
    getEligibleNewsEvents(state).some((n) => n.id === NEWS_CONFIG.calmNewsId),
    false
  );

  // イベントニュースの後: rng < calmChanceAfterEvent (0.6) で平常日ニュースが選ばれ、newsHistory は維持される
  state.news = 'cargo_convoy';
  state.newsHistory = ['cargo_convoy', 'gourmet_fest'];
  const calmRolls = [0.2, 0.9]; // 0.2 < 0.6 -> 平常日選択、0.9 -> durationDays [1,2] の 2日
  const pickedCalm = selectNextNewsEvent(state, () => calmRolls.shift() ?? 0);
  assert.equal(pickedCalm?.id, NEWS_CONFIG.calmNewsId);
  assert.equal(state.news, NEWS_CONFIG.calmNewsId);
  assert.equal(state.newsDaysLeft, 2);
  assert.deepEqual(state.newsHistory, ['cargo_convoy', 'gourmet_fest']);

  // 平常日ニュースの次: rng が 0.0 でも必ず通常イベントニュースが選ばれる
  const pickedEvent = selectNextNewsEvent(state, () => 0);
  assert.ok(pickedEvent);
  assert.notEqual(pickedEvent.id, NEWS_CONFIG.calmNewsId);
  assert.equal(Boolean(pickedEvent.isCalm), false);
  assert.equal(state.news, pickedEvent.id);
  assert.deepEqual(state.newsHistory, ['cargo_convoy', 'gourmet_fest', pickedEvent.id]);
});

test('全リビルドレシピで解放直後(kmax)が赤字にならず、副産物g_by1/g_by2のkmax上限(5/3)が適用される', () => {
  assert.deepEqual(RECYCLING_CONFIG.byproductMaxRebuildCost, { by1: 5, by2: 3 });

  for (const item of ITEMS) {
    if (!item.rebuild) continue;
    const target = getItem(item.rebuild.to);
    assert.ok(target, `Missing rebuild target for ${item.id}`);
    const kmax = getRebuildMaxCost(item.id);
    assert.ok(kmax >= 2, `${item.id} kmax should be >= 2`);
    assert.ok(
      target.sellPrice >= kmax * item.sellPrice,
      `${item.id} (${item.sellPrice}) x ${kmax} = ${kmax * item.sellPrice} must not exceed ${target.id} (${target.sellPrice})`
    );
  }

  for (const genre of GENRES) {
    const by1Cost = getRebuildMaxCost(`${genre.id}_g_by1`);
    assert.ok(by1Cost >= 2 && by1Cost <= 5, `${genre.id}_g_by1 kmax`);
    assert.equal(getRebuildMaxCost(`${genre.id}_g_by2`), 3, `${genre.id}_g_by2 kmax`);
  }
});

test('高回転品はまとめ買いが増え、複数ジャンル販売で店の賑わいが大きく上昇する', () => {
  // 高回転品 (food_d1_base: turnoverRate = 1.65) vs 低回転品 (arm_d2_final: turnoverRate = 0.68)
  const highState = createDefaultState();
  highState.phase = 5; // maxPurchaseQty = 5
  highState.shelf[0] = { id: 'food_d1_base', q: 20 };

  const lowState = createDefaultState();
  lowState.phase = 5; // maxPurchaseQty = 5
  lowState.shelf[0] = { id: 'arm_d2_final', q: 20 };

  // rng = 0.0 -> 購入判定通り、baseQty = 1、highState は extraExp = 0.65 (0 < 0.65 で +1 -> qty=2), lowState は qty=1
  assert.equal(processCustomer(highState, () => 0), true);
  assert.equal(processCustomer(lowState, () => 0), true);

  const highQty = highState.sold.food_d1_base;
  const lowQty = lowState.sold.arm_d2_final;
  assert.equal(highQty, 2);
  assert.equal(lowQty, 1);
  assert.ok(Math.abs(highState.bustle - BUSTLE_CONFIG.bustleGainPerSold * highQty) < 1e-9);
  assert.ok(Math.abs(lowState.bustle - BUSTLE_CONFIG.bustleGainPerSold * lowQty) < 1e-9);
});

test('d1系リビルド解放数(10/20)とdeepRuinサルベージ確率テーブルを検証する', () => {
  for (const genre of GENRES) {
    assert.equal(getItem(`${genre.id}_d1_base`)?.rebuild?.unlockSold, 10);
    assert.equal(getItem(`${genre.id}_d1_mid`)?.rebuild?.unlockSold, 20);
  }
  assert.deepEqual(SALVAGE_CONFIG.zones.deepRuin.outcomes, {
    f3Base: 0.55,
    f3Final: 0.3,
    f3Mut: 0.15,
  });
});

test('リビルド後の随時補充（倉庫・陳列棚）と倉庫在庫0自動枠解除＆サルベージ回収を検証する', () => {
  // 1. 倉庫リビルド後に随時補充が発動（Lv2 + autoRealtime ON）
  const whAutoState = createDefaultState();
  whAutoState.phase = 2;
  whAutoState.cr = 10000;
  whAutoState.lv.autoSupply = 2;
  whAutoState.disc.food_r1_base = 1;
  whAutoState.sold.food_r1_base = 15; // k=4
  whAutoState.autoRealtime.food_r1_base = true;
  whAutoState.autoRealtimeQty.food_r1_base = 20; // trigger=10
  whAutoState.inv = { food_r1_base: 10 };
  // 閾値10以上では直接呼び出しでも補充しない
  assert.equal(tryRealtimeAutoOrderStorageItem(whAutoState, 'food_r1_base'), false);
  whAutoState.inv.food_r1_base = 7; // 1回リビルド後 3 (<10) -> 20まで17個補充

  const food = getItem('food_r1_base')!;
  const crBeforeWhRt = whAutoState.cr;
  const whRbRes = rebuildItem(whAutoState, 'food_r1_base', 1, false, () => 0.99);
  assert.equal(whRbRes.ok, true);
  assert.equal(whAutoState.inv.food_r1_base, 20);
  assert.equal(whAutoState.inv.food_r1_mid, 1);
  assert.equal(whAutoState.cr, crBeforeWhRt - 17 * food.autoBuyPrice);
  assert.ok(whAutoState.log.some((entry) => entry.t.includes('随時補充:')));

  // 2. 陳列棚リビルド後にも随時補充が発動する
  const shelfAutoState = createDefaultState();
  shelfAutoState.phase = 2;
  shelfAutoState.cr = 10000;
  shelfAutoState.lv.autoSupply = 2;
  shelfAutoState.disc.food_r1_base = 1;
  shelfAutoState.sold.food_r1_base = 15;
  shelfAutoState.autoRealtime.food_r1_base = true;
  shelfAutoState.autoRealtimeQty.food_r1_base = 10; // trigger=5
  shelfAutoState.shelf[0] = { id: 'food_r1_base', q: 7 }; // リビルド後 3 (<5) -> 10まで7個補充
  const crBeforeShelfRt = shelfAutoState.cr;
  const shelfRbRes = rebuildItem(shelfAutoState, 'food_r1_base', 1, false, () => 0.99);
  assert.equal(shelfRbRes.ok, true);
  assert.equal(shelfAutoState.shelf[0].q, 10);
  assert.equal(shelfAutoState.cr, crBeforeShelfRt - 7 * food.autoBuyPrice);

  // 3. 倉庫リビルドで0個になり自動仕入れ未解放のとき自動枠解除され、サルベージ待機報酬があれば回収される
  const salvageFlushState = createDefaultState();
  salvageFlushState.phase = 4;
  salvageFlushState.lv.salvage = 1;
  salvageFlushState.sold.food_sp_base = 15;
  salvageFlushState.inv = { food_sp_base: 2, food_sp_step1: 1, med_r1_base: 1 }; // 容量3満杯、成果物既存枠あり
  salvageFlushState.shelf = [
    { id: 'arm_r1_base', q: 1 },
    { id: 'gad_r1_base', q: 1 },
  ];
  salvageFlushState.day = 2;
  salvageFlushState.salvageMissions = [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 1,
      arrivalDay: 2,
      rewardResolved: true,
      rewardItemId: 'food_f1_base',
      rewardQty: 2,
    },
  ];

  const flushRes = rebuildItem(salvageFlushState, 'food_sp_base', 1, false, () => 0.99);
  assert.equal(flushRes.ok, true);
  assert.equal(hasStorageSlot(salvageFlushState, 'food_sp_base'), false);
  assert.equal(salvageFlushState.inv.food_f1_base, 2);
  assert.equal(salvageFlushState.salvageMissions.length, 0);
  assert.match(flushRes.toast ?? '', /サルベージ待機報酬 1件を回収/);
});

test('clearZeroStockShelfSlots は自動仕入れONの棚を保護しつつ在庫0棚を一括撤去し、サルベージ報酬を回収する', () => {
  const state = createDefaultState();
  state.phase = 4;
  state.lv.shelf = 2; // 4枠
  state.lv.autoSupply = 2;
  state.lv.salvage = 1;
  state.disc.food_r1_base = 1;
  state.disc.med_r1_base = 1;
  state.autoMorning.food_r1_base = true; // 朝補充ON -> 保護
  state.autoRealtime.med_r1_base = false; // 解放済みでもOFFなら撤去対象

  state.inv = { arm_r1_mid: 1, gad_r1_mid: 1, food_sp_base: 1 }; // 倉庫満杯
  state.shelf = [
    { id: 'food_r1_base', q: 0 }, // 自動補充ONなので保護
    { id: 'med_r1_base', q: 0 }, // 撤去対象
    { id: 'arm_r1_base', q: 0 }, // 撤去対象
    { id: 'gad_r1_base', q: 3 }, // 在庫ありなので保護
  ];
  state.day = 2;
  state.salvageMissions = [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 1,
      arrivalDay: 2,
      rewardResolved: true,
      rewardItemId: 'food_f1_base',
      rewardQty: 2,
    },
  ];

  assert.deepEqual(getRemovableZeroStockShelfSlotIndices(state), [1, 2]);
  assert.equal(isAnyAutoUnlocked(state, 'food_r1_base'), true);
  assert.equal(isAnyAutoEnabled(state, 'food_r1_base'), true);
  assert.equal(isAnyAutoEnabled(state, 'med_r1_base'), false);

  // canEditShelf = false では不可
  assert.equal(clearZeroStockShelfSlots(state, false).ok, false);

  const res = clearZeroStockShelfSlots(state, true);
  assert.equal(res.ok, true);
  assert.equal(res.toast, '陳列棚の在庫0枠を2件撤去しました（サルベージ待機報酬 1件を回収）');
  assert.deepEqual(state.shelf[0], { id: 'food_r1_base', q: 0 });
  assert.deepEqual(state.shelf[1], { id: 'food_f1_base', q: 2 });
  assert.deepEqual(state.shelf[2], { id: null, q: 0 });
  assert.deepEqual(state.shelf[3], { id: 'gad_r1_base', q: 3 });
  assert.equal(state.salvageMissions.length, 0);
  assert.ok(state.log.some((entry) => entry.t === '陳列棚撤去: 2件の在庫0枠を撤去'));

  // もう撤去対象がない場合
  const emptyRes = clearZeroStockShelfSlots(state, true);
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.toast, '撤去できる在庫0の棚はありません');
});

test('R1第1段階変異で r1_alt_mid が生成され、さらにリビルドして r1_alt_final が作れる', () => {
  const state = createDefaultState();
  state.en = 200;
  state.sold.food_r1_base = 15;
  state.inv = { food_r1_base: 4 };

  // food_r1_base 変異 -> food_r1_alt_mid
  const mutRes = rebuildItem(state, 'food_r1_base', 1, false, () => 0);
  assert.equal(mutRes.ok, true);
  assert.equal(mutRes.mutationCount, 1);
  assert.equal(state.inv.food_r1_alt_mid, 1);
  assert.equal(getItem('food_r1_alt_mid')?.isMutation, true);
  assert.equal(getItem('food_r1_alt_mid')?.rebuild?.to, 'food_r1_alt_final');

  // food_r1_alt_mid を販売解放(10個)し、リビルドして food_r1_alt_final を生成
  const kAlt = getRebuildCost(state, 'food_r1_alt_mid');
  state.sold.food_r1_alt_mid = 10;
  state.inv.food_r1_alt_mid = kAlt;
  const altRes = rebuildItem(state, 'food_r1_alt_mid', 1, false, () => 0.99);
  assert.equal(altRes.ok, true);
  assert.equal(altRes.normalCount, 1);
  assert.equal(state.inv.food_r1_alt_final, 1);
});

test('店の賑わい(bustle)は販売・複数ジャンル倍率で上昇し、来客数・購入確率にプラス補正を与え、日跨ぎで30%引き継がれる', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.news = 'gourmet_fest'; // 回転倍率なし

  // 1〜4ジャンル販売で倍率が 1.0 / 1.2 / 1.4 / 1.6 と増える（Phase 1: maxPurchaseQty=2, turnoverRate<=1.0, rng=0 -> qty=1）
  state.shelf = [
    { id: 'food_r1_final', q: 5 },
    { id: 'med_r1_mid', q: 5 },
  ];
  // 1ジャンル目 (food)
  assert.equal(processCustomer(state, () => 0), true);
  assert.deepEqual(state.daySoldGenres, ['food']);
  const expected1 = BUSTLE_CONFIG.bustleGainPerSold * 1 * BUSTLE_CONFIG.bustleGenreMultipliers[0];
  assert.ok(Math.abs(state.bustle - expected1) < 1e-9);

  // 2ジャンル目 (med)
  state.shelf[0].q = 0;
  assert.equal(processCustomer(state, () => 0), true);
  assert.deepEqual(state.daySoldGenres, ['food', 'med']);
  const expected2 = expected1 + BUSTLE_CONFIG.bustleGainPerSold * 1 * BUSTLE_CONFIG.bustleGenreMultipliers[1];
  assert.ok(Math.abs(state.bustle - expected2) < 1e-9);

  // 3・4ジャンル目
  state.shelf = [
    { id: 'arm_r1_base', q: 5 },
    { id: 'gad_r1_final', q: 5 },
  ];
  assert.equal(processCustomer(state, () => 0), true);
  const expected3 = expected2 + BUSTLE_CONFIG.bustleGainPerSold * 1 * BUSTLE_CONFIG.bustleGenreMultipliers[2];
  assert.ok(Math.abs(state.bustle - expected3) < 1e-9);
  state.shelf[0].q = 0;
  assert.equal(processCustomer(state, () => 0), true);
  const expected4 = expected3 + BUSTLE_CONFIG.bustleGainPerSold * 1 * BUSTLE_CONFIG.bustleGenreMultipliers[3];
  assert.ok(Math.abs(state.bustle - expected4) < 1e-9);

  // bustle 100 時の来客倍率(+60%)と購入確率ボーナス(+15pt)
  state.bustle = 100;
  assert.equal(getBustle(state), 100);
  assert.ok(Math.abs(getBustleCustomerMultiplier(state) - 1.6) < 1e-9);
  assert.ok(Math.abs(getBustleBuyProbBonus(state) - 0.15) < 1e-9);

  // stepBusinessTick で賑わいによる来客増加が反映される (Phase 1 base=20 -> 100%時 32/120=0.2666...)
  const calmBustleState = createDefaultState();
  calmBustleState.news = 'calm_port';
  calmBustleState.shelf[0] = { id: 'food_r1_base', q: 10 };
  const calmRuntime = createRuntimeState();
  calmRuntime.running = true;
  calmRuntime.dayFactor = 1;
  assert.equal(stepBusinessTick(calmBustleState, calmRuntime, () => 0.22).sales?.length ?? 0, 0);

  const highBustleState = createDefaultState();
  highBustleState.news = 'calm_port';
  highBustleState.bustle = 100;
  highBustleState.shelf[0] = { id: 'food_r1_base', q: 10 };
  const highRuntime = createRuntimeState();
  highRuntime.running = true;
  highRuntime.dayFactor = 1;
  assert.equal(stepBusinessTick(highBustleState, highRuntime, () => 0.22).sales?.length ?? 0, 1);

  // 購入確率ボーナスが processCustomer に反映される (calm_port + arm_d2_final: turnoverRate 0.68 -> 0.8 * 0.68^0.7 = 0.6107; bustle 100 -> 0.95 * 0.68^0.7 = 0.7252)
  const lowProbState = createDefaultState();
  lowProbState.news = 'calm_port';
  lowProbState.shelf[0] = { id: 'arm_d2_final', q: 10 };
  assert.equal(processCustomer(lowProbState, () => 0.68), false);

  const boostedProbState = createDefaultState();
  boostedProbState.news = 'calm_port';
  boostedProbState.bustle = 100;
  boostedProbState.shelf[0] = { id: 'arm_d2_final', q: 10 };
  assert.equal(processCustomer(boostedProbState, () => 0.68), true);

  // 日跨ぎで 30% 引き継ぎ、daySoldGenres はリセットされる
  state.bustle = 80;
  state.daySoldGenres = ['food', 'med'];
  finishBusinessDay(state, runtime, () => 0.99);
  assert.equal(state.bustle, 24);
  assert.deepEqual(state.daySoldGenres, []);
});

test('昇格条件は図鑑登録(disc)だけでは満たせず、1個以上販売(sold)した品目数で判定される', () => {
  const state = createDefaultState();
  state.phase = 2;
  state.debt = 0;
  state.total = PHASE_CONFIG[2].requiredTotalSales;
  state.cr = PHASE_CONFIG[2].examFee;

  // 図鑑登録だけ12種以上あっても、sold が0では昇格できない
  for (let i = 0; i < PHASE_CONFIG[2].requiredDiscovered; i += 1) {
    state.disc[ITEMS[i].id] = 1;
  }
  assert.equal(getSoldItemCount(state), 0);
  assert.equal(canPromoteToNextRank(state), false);
  assert.equal(getRankProgress(state).ready, false);
  assert.equal(promoteRank(state).ok, false);

  // 11種販売ではまだ不足
  for (let i = 0; i < PHASE_CONFIG[2].requiredDiscovered - 1; i += 1) {
    state.sold[ITEMS[i].id] = 1;
  }
  assert.equal(getSoldItemCount(state), PHASE_CONFIG[2].requiredDiscovered - 1);
  assert.equal(canPromoteToNextRank(state), false);

  // 12種目を1個販売すると昇格可能になる
  state.sold[ITEMS[PHASE_CONFIG[2].requiredDiscovered - 1].id] = 1;
  assert.equal(getSoldItemCount(state), PHASE_CONFIG[2].requiredDiscovered);
  assert.equal(canPromoteToNextRank(state), true);
  assert.equal(getRankProgress(state).ready, true);
  assert.equal(promoteRank(state).ok, true);
  assert.equal(state.phase, 3);
});

test('定期行商は通常枠3品＋掘り出し物枠1〜2品を品揃えし、フェーズ別の先取り/希少品を購入できる', () => {
  // Phase 2: 通常3品(e1) + 掘り出し物1〜2品(f1_base)
  const p2 = createDefaultState();
  p2.phase = 2;
  p2.day = 4;
  p2.cr = 100000;
  p2.trader.nextArrivalDay = 4;
  refreshTraderForDay(p2, () => 0.1); // bargainCount=1
  const p2Keys = Object.keys(p2.trader.stock);
  assert.equal(p2.trader.route, 'e1');
  assert.equal(p2.trader.bargainIds.length, 1);
  assert.equal(p2Keys.length, 4);
  const p2BargainId = p2.trader.bargainIds[0];
  assert.ok(p2BargainId.endsWith('_f1_base'));
  assert.ok(p2.trader.prices[p2BargainId] > 0);
  const p2BargainStock = getTraderStock(p2, p2BargainId);
  assert.ok(
    p2BargainStock >= TRADER_CONFIG.earlyBargainStockRange.min &&
      p2BargainStock <= TRADER_CONFIG.earlyBargainStockRange.max
  );
  const crBeforeBuy = p2.cr;
  const bargainPrice = getCurrentTraderPrice(p2, p2BargainId);
  assert.equal(buyTraderItem(p2, p2BargainId, 1).ok, true);
  assert.equal(p2.cr, crBeforeBuy - bargainPrice);
  assert.equal(p2.inv[p2BargainId], 1);

  // Phase 5: 掘り出し物2品(r2_base / f3_base)、重複回避(lastItemIds)
  const p5 = createDefaultState();
  p5.phase = 5;
  p5.day = 8;
  p5.trader.nextArrivalDay = 8;
  p5.trader.arrivalCount = 1;
  refreshTraderForDay(p5, () => 0.9);
  assert.equal(p5.trader.route, 'e2');
  assert.equal(p5.trader.bargainIds.length, 2);
  assert.equal(Object.keys(p5.trader.stock).length, 5);
  for (const id of p5.trader.bargainIds) {
    assert.ok(id.endsWith('_r2_base') || id.endsWith('_f3_base'), `unexpected phase5 bargain: ${id}`);
  }

  // Phase 6: 希少・時短枠（f2_base / f3_base / sp_step2 / r1_alt_mid / 変異品）
  const p6 = createDefaultState();
  p6.phase = 6;
  p6.day = 4;
  p6.trader.nextArrivalDay = 4;
  refreshTraderForDay(p6, () => 0.05); // lateMutRoll < 0.15 -> 変異品含む
  assert.ok(p6.trader.bargainIds.length >= 1 && p6.trader.bargainIds.length <= 2);
  const p6Bargain = getItem(p6.trader.bargainIds[0])!;
  assert.ok(
    p6Bargain.isMutation ||
      p6Bargain.id.endsWith('_f2_base') ||
      p6Bargain.id.endsWith('_f3_base') ||
      p6Bargain.id.endsWith('_sp_step2') ||
      p6Bargain.id.endsWith('_r1_alt_mid')
  );
});

test('旧セーブデータ(f_base1/f_base2/f_mid/f_final/f_mut/sat)を normalizeState で新IDへ移行・数量合算する', () => {
  const migrated = normalizeState({
    version: SCHEMA_VERSION,
    day: 20,
    phase: 5,
    lv: { shelf: 2, salvage: 3 },
    sat: { food: 40, med: 15, arm: 0, gad: 5 },
    inv: {
      food_f_base1: 3,
      food_f1_base: 2, // 移行先と重複 -> 合算 5
      med_f_base2: 4,
      arm_f_mid: 1,
      gad_f_final: 2,
      food_f_mut: 1,
    },
    disc: {
      food_f_base1: 1,
      med_f_base2: 1,
      arm_f_mid: 1,
      gad_f_final: 1,
      food_f_mut: 1,
    },
    sold: {
      food_f_base1: 10,
      food_f1_base: 5, // 合算 15
      med_f_mut: 7,
    },
    shelf: [
      { id: 'arm_f_base2', q: 6 },
      { id: 'gad_f_mut', q: 2 },
      { id: null, q: 0 },
      { id: null, q: 0 },
    ],
    salvageMissions: [
      {
        zoneId: 'deepRuin',
        launchedDay: 18,
        arrivalDay: 21,
        rewardResolved: true,
        rewardItemId: 'med_f_final',
        rewardQty: 2,
      },
    ],
    salvageDock: {
      arm_f_mid: 2,
      arm_f2_mid: 3, // 合算 5
    },
    autoMorning: { food_f_mut: true },
    autoMorningQty: { food_f_mut: 12, food_f2_mut: 30 }, // max 30
  });

  assert.equal(migrated.bustle, 0);
  assert.equal((migrated as unknown as Record<string, unknown>).sat, undefined);
  assert.equal(migrated.inv.food_f1_base, 5);
  assert.equal(migrated.inv.med_f2_base, 4);
  assert.equal(migrated.inv.arm_f2_mid, 1);
  assert.equal(migrated.inv.gad_f2_final, 2);
  assert.equal(migrated.inv.food_f2_mut, 1);
  assert.equal(migrated.inv.food_f_base1, undefined);
  assert.equal(migrated.disc.food_f1_base, 1);
  assert.equal(migrated.disc.med_f2_base, 1);
  assert.equal(migrated.disc.arm_f2_mid, 1);
  assert.equal(migrated.disc.gad_f2_final, 1);
  assert.equal(migrated.disc.food_f2_mut, 1);
  assert.equal(migrated.sold.food_f1_base, 15);
  assert.equal(migrated.sold.med_f2_mut, 7);
  assert.equal(migrated.shelf[0].id, 'arm_f2_base');
  assert.equal(migrated.shelf[0].q, 6);
  assert.equal(migrated.shelf[1].id, 'gad_f2_mut');
  assert.equal(migrated.shelf[1].q, 2);
  assert.equal(migrated.salvageMissions[0].rewardItemId, 'med_f2_final');
  assert.equal(migrated.salvageDock.arm_f2_mid, 5);
  assert.equal(migrated.autoMorning.food_f2_mut, true);
  assert.equal(migrated.autoMorningQty.food_f2_mut, 30);
});



