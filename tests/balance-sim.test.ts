import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ANALYZE_TP_CONFIG,
  AUTO_PRODUCERS,
  GATE_STAGES,
  REBUILD_CONFIG,
  SALVAGE_CONFIG,
  SHOP_CONFIG,
  SUPPLY_CONFIG,
  TP_UPGRADES,
} from '../src/config/balance.ts';
import { FACILITIES, GENRES, ITEMS, getItem } from '../src/data/registry.ts';
import {
  buyAutoProducer,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  claimAllOverflowDock,
  dispatchSalvage,
  installTraderBeacon,
  rebuildItem,
  removeShelfSlot,
  deliverGateRepairPart,
  repairGateStage,
  repayDebt,
  setShelfSlot,
  unlockShop,
  upgradeFacility,
  upgradeTpStat,
  useItem,
} from '../src/engine/actions.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canRepairGateStage,
  getAutoProducerPrice,
  getEffectiveBuyPrice,
  getGateRepairProgress,
  getItemUseActions,
  getMarketStock,
  getMaxPurchaseQty,
  getOverflowDockCount,
  getOwnedStockForRebuild,
  getRebuildCost,
  getRebuildEnergyCost,
  getSoldCount,
  getStorageCapacity,
  getStorageUsed,
  getTpUpgradeCost,
  getTraderStock,
  hasOverflowDockItems,
  isAutoProducerUnlocked,
  isFacilityLevelUnlocked,
  isOnShelf,
  isRebuildUnlocked,
  isSalvageZoneUnlocked,
  isShopUnlocked,
  isWholesaleUnlocked,
} from '../src/engine/selectors.ts';
import {
  createRuntimeState,
  skipBusinessDay,
  startBusinessDay,
} from '../src/engine/simulation.ts';
import { createDefaultState } from '../src/engine/state.ts';
import type {
  FacilityId,
  GameState,
  GateStage,
  ItemRoute,
  RngFn,
  SalvageZoneId,
} from '../src/types.ts';

function createMulberry32(seed: number): RngFn {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function simulateFixedLoadoutAvgRevenue(
  setup: (state: GameState) => void,
  days: number,
  seed: number
): number {
  const state = createDefaultState();
  setup(state);
  const rng = createMulberry32(seed);
  const initialShelf = state.shelf.map((s) => ({ ...s }));
  let totalRevenue = 0;

  for (let d = 0; d < days; d += 1) {
    state.shelf = initialShelf.map((s) => ({ ...s }));
    state.newsPhase = 'calm';
    state.news = 'calm_port';
    state.newsDaysLeft = 2;
    const runtime = createRuntimeState();
    startBusinessDay(state, runtime, rng);
    const summary = skipBusinessDay(state, runtime, rng);
    totalRevenue += summary?.revenue ?? 0;
  }

  return totalRevenue / days;
}

// ===========================================================================
// 1. 全10ルート×4ジャンルのリビルド黒字保証＆通常26ライン/1段階2ライン/当たり枠12ライン倍率レンジ検証
// ===========================================================================
test('全26通常ラインが1.35〜1.48倍、1段階短縮2ライン・全12当たり枠(★)が適正倍率に収まり、final成長と価格帯も適正である', () => {
  const routes: readonly ItemRoute[] = ['g', 'r1', 'f1', 'd1', 'e1', 'd2', 'f2', 'r2', 'e2', 'f3'];
  const shortenedLines = new Set(['gad_f1', 'gad_e1']);
  const expectedHighlightLines = new Set([
    'gad_g',
    'food_r1',
    'food_f1',
    'med_d1',
    'med_e1',
    'gad_d2',
    'gad_f2',
    'food_r2',
    'gad_r2',
    'med_e2',
    'food_f3',
    'gad_f3',
  ]);
  const loweredHighlightLines = new Set([
    'gad_d2',
    'gad_f2',
    'food_r2',
    'gad_r2',
    'med_e2',
    'food_f3',
    'gad_f3',
  ]);
  const expectedGItems = [
    ['food_g_base', '残渣バイオペースト', 15],
    ['food_g_mid', '焼成バイオバー', 150],
    ['food_g_final', '熟成バイオ・テリーヌ', 1100],
    ['med_g_base', '濾過済み蒸留液', 20],
    ['med_g_mid', '精製蒸留アンプル', 180],
    ['med_g_final', '特濃リペアアンプル', 1350],
    ['gad_g_base', '破損コンデンサ屑', 22],
    ['gad_g_mid', '再構成蓄電セル', 240],
    ['gad_g_final', '高密度蓄電コア', 2000],
    ['gad_g_mut', '過充電蓄電コア', 2400],
    ['arm_g_base', '歪んだ鉄板スクラップ', 28],
    ['arm_g_mid', 'リサイクル鋼鉄', 220],
    ['arm_g_final', '鍛造鋼鉄イージス', 1850],
    ['arm_g_mut', '圧縮鋼鉄超合金', 2200],
  ] as const;
  const expectedRebalancedPrices: Readonly<Record<string, number>> = {
    food_e1_base: 85,
    food_e1_mid: 250,
    food_e1_final: 650,
    food_e1_mut: 950,
    med_e1_base: 100,
    med_e1_mid: 380,
    med_e1_final: 980,
    med_e1_mut_a: 1950,
    med_e1_mut_b: 1050,
    gad_e1_base: 120,
    gad_e1_final: 420,
    gad_e1_mut: 850,
    arm_e1_base: 145,
    arm_e1_mid: 430,
    arm_e1_final: 1050,
    food_d2_base: 110,
    food_d2_mid: 320,
    food_d2_final: 800,
    med_d2_base: 130,
    med_d2_mid: 380,
    med_d2_final: 960,
    med_d2_mut: 1350,
    gad_d2_base: 150,
    gad_d2_mid: 560,
    gad_d2_final: 1450,
    gad_d2_mut_a: 2800,
    gad_d2_mut_b: 1550,
    arm_d2_base: 180,
    arm_d2_mid: 520,
    arm_d2_final: 1350,
    arm_d2_mut: 2600,
    arm_p2_base: 280,
    arm_p2_mid: 880,
    arm_p2_final: 2300,
    arm_p2_mut_a: 4600,
    arm_p2_mut_b: 2500,
    food_f2_base: 160,
    food_f2_mid: 480,
    food_f2_final: 1200,
    food_f2_mut: 620,
    food_f2_vintage_final: 1650,
    med_f2_base: 190,
    med_f2_mid: 560,
    med_f2_final: 1450,
    med_f2_mut: 2800,
    gad_f2_base: 220,
    gad_f2_mid: 820,
    gad_f2_final: 2100,
    gad_f2_mut_a: 4100,
    gad_f2_mut_b: 2200,
    arm_f2_base: 260,
    arm_f2_mid: 780,
    arm_f2_final: 1950,
    arm_f2_mut: 2700,
    food_r2_base: 220,
    food_r2_mid: 820,
    food_r2_final: 2050,
    food_r2_mut: 4000,
    med_r2_base: 260,
    med_r2_mid: 780,
    med_r2_final: 1900,
    med_r2_mut: 2600,
    gad_r2_base: 300,
    gad_r2_mid: 1100,
    gad_r2_final: 2750,
    gad_r2_mut_a: 5200,
    gad_r2_mut_b: 2900,
    arm_r2_base: 350,
    arm_r2_mid: 1050,
    arm_r2_final: 2550,
    arm_r2_mut: 4800,
    food_e2_base: 280,
    food_e2_mid: 840,
    food_e2_final: 2100,
    food_e2_mut: 3200,
    med_e2_base: 340,
    med_e2_mid: 1250,
    med_e2_final: 3100,
    med_e2_mut_a: 5800,
    med_e2_mut_b: 3300,
    gad_e2_base: 400,
    gad_e2_mid: 1180,
    gad_e2_final: 2900,
    gad_e2_mut: 5400,
    arm_e2_base: 480,
    arm_e2_mid: 1400,
    arm_e2_final: 3400,
    arm_e2_mut: 6200,
    food_f3_base: 420,
    food_f3_mid: 1550,
    food_f3_final: 3800,
    food_f3_mut: 6800,
    med_f3_base: 480,
    med_f3_mid: 1450,
    med_f3_final: 3500,
    med_f3_mut: 7400,
    gad_f3_base: 560,
    gad_f3_mid: 2050,
    gad_f3_final: 4800,
    gad_f3_mut: 8200,
    arm_f3_base: 660,
    arm_f3_mid: 1950,
    arm_f3_final: 4500,
    arm_f3_mut: 9000,
  };

  for (const [id, name, sellPrice] of expectedGItems) {
    const item = getItem(id)!;
    assert.equal(item.name, name, `${id} name mismatch`);
    assert.equal(item.sellPrice, sellPrice, `${id} sellPrice mismatch`);
  }
  for (const genre of ['food', 'med', 'gad', 'arm'] as const) {
    assert.equal(getItem(`${genre}_g_base`)?.rebuild?.difficulty, 1, `${genre}_g base→mid difficulty`);
    assert.equal(getItem(`${genre}_g_mid`)?.rebuild?.difficulty, 3, `${genre}_g mid→final difficulty`);
  }
  for (const [id, sellPrice] of Object.entries(expectedRebalancedPrices)) {
    assert.equal(getItem(id)?.sellPrice, sellPrice, `${id} sellPrice mismatch`);
  }

  assert.equal(REBUILD_CONFIG.successRatePenaltyPerDifficulty, 10);
  assert.equal(REBUILD_CONFIG.minSuccessRate, 20);
  assert.deepEqual(Object.values(SUPPLY_CONFIG.rebuildMaterialCountByDifficulty), [2, 2, 3, 3, 4]);
  assert.equal(SUPPLY_CONFIG.rebuildMaterialCountMin, 1);
  assert.equal(ANALYZE_TP_CONFIG.sellPriceDivisor, 65);
  assert.deepEqual(SALVAGE_CONFIG.zones.f3.normalQtyRange, [5, 8]);
  assert.deepEqual(SALVAGE_CONFIG.zones.f3.deepQtyRange, [3, 5]);
  assert.deepEqual(GATE_STAGES.map((stage) => stage.cost), [20000, 50000, 100000, 200000, 1000000]);

  let normalCount = 0;
  let shortenedCount = 0;
  let highlightCount = 0;

  for (const route of routes) {
    for (const genre of GENRES) {
      const lineKey = `${genre.id}_${route}`;
      const base = getItem(`${lineKey}_base`)!;
      const mid = getItem(`${lineKey}_mid`);
      const fin = getItem(`${lineKey}_final`)!;
      assert.ok(base && fin, `Missing base/final for ${lineKey}`);

      const isStar = expectedHighlightLines.has(lineKey);
      assert.equal(base.isHighlight, isStar, `${lineKey}_base isHighlight mismatch`);
      assert.equal(fin.isHighlight, isStar, `${lineKey}_final isHighlight mismatch`);

      if (shortenedLines.has(lineKey)) {
        shortenedCount += 1;
        assert.equal(mid, null, `${lineKey}_mid should be abolished`);
        assert.equal(base.rebuild?.to, fin.id);
        assert.ok(
          fin.sellPrice > 3 * base.buyPrice,
          `${fin.id} sellPrice (${fin.sellPrice}) must exceed 3 * ${base.id} buyPrice (${3 * base.buyPrice})`
        );
        continue;
      }

      assert.ok(mid, `Missing mid for ${lineKey}`);
      assert.equal(mid.isHighlight, isStar, `${lineKey}_mid isHighlight mismatch`);

      const ratioBaseToMid = mid.sellPrice / (3 * base.buyPrice);
      if (isStar) {
        highlightCount += 1;
        if (route !== 'g') {
          const minHighlightRatio = loweredHighlightLines.has(lineKey) ? 1.7 : 1.8;
          assert.ok(
            ratioBaseToMid >= minHighlightRatio && ratioBaseToMid <= 2.05,
            `★ ${mid.id} ratio ${ratioBaseToMid.toFixed(4)} must be within ${minHighlightRatio.toFixed(2)}..2.05`
          );
        }
      } else {
        normalCount += 1;
        if (route !== 'g') {
          assert.ok(
            ratioBaseToMid >= 1.35 && ratioBaseToMid <= 1.48,
            `通常 ${mid.id} ratio ${ratioBaseToMid.toFixed(4)} must be within 1.35..1.48`
          );
        }
      }

      assert.ok(
        fin.sellPrice > 3 * mid.buyPrice,
        `${fin.id} sellPrice (${fin.sellPrice}) must exceed 3 * ${mid.id} buyPrice (${3 * mid.buyPrice})`
      );
    }
  }

  assert.equal(normalCount, 26);
  assert.equal(shortenedCount, 2);
  assert.equal(highlightCount, 12);

  const minPrice = Math.min(...ITEMS.map((item) => item.sellPrice));
  const maxPrice = Math.max(...ITEMS.map((item) => item.sellPrice));
  assert.equal(minPrice, 15);
  assert.equal(maxPrice, 9000, `maxPrice ${maxPrice} must match the v2.1 ceiling`);
});

// ===========================================================================
// 2. 序盤・中盤・終盤の決定論的日商レンジ検証
// ===========================================================================
test('固定構成で序盤・中盤・終盤の日商レンジが破綻なく成長する', () => {
  // 序盤: r1 base/mid、棚2枠、初期来客12人 -> 200〜1,500 CR
  const earlyAvg = simulateFixedLoadoutAvgRevenue(
    (state) => {
      state.shelf = [
        { id: 'food_r1_base', q: 50 },
        { id: 'med_r1_mid', q: 50 },
      ];
    },
    10,
    101
  );
  assert.ok(
    earlyAvg >= 200 && earlyAvg <= 1500,
    `序盤平均日商 ${earlyAvg.toFixed(1)} CR が想定レンジ (200..1500) 外`
  );

  // 中盤: d1/d2/e1 final、棚4枠、マーケLv2、ゲート40% -> 1万〜15万 CR
  const midAvg = simulateFixedLoadoutAvgRevenue(
    (state) => {
      state.debt = 0;
      state.debtCleared = true;
      state.gateStage = 2;
      state.lv.shelf = 2;
      state.lv.mkt = 2;
      state.shelf = [
        { id: 'food_d1_final', q: 200 },
        { id: 'med_d1_final', q: 200 },
        { id: 'gad_d2_final', q: 200 },
        { id: 'food_e1_final', q: 200 },
      ];
    },
    10,
    202
  );
  assert.ok(
    midAvg >= 10000 && midAvg <= 150000,
    `中盤平均日商 ${midAvg.toFixed(1)} CR が想定レンジ (10,000..150,000) 外`
  );

  // 終盤: r2/e2/f3 final/mut、棚6枠、フル強化、ゲート80% (まとめ買い最大8個)
  // 固定構成での上限寄り検証であり、自然進行の最高日商目標とは別。
  const lateAvg = simulateFixedLoadoutAvgRevenue(
    (state) => {
      state.debt = 0;
      state.debtCleared = true;
      state.gateStage = 4;
      state.lv.shelf = 4;
      state.lv.mkt = 5;
      state.tpLv.techReputation = 15;
      assert.equal(getMaxPurchaseQty(state), 8);
      state.shelf = [
        { id: 'food_r2_mut', q: 500 },
        { id: 'gad_r2_mut_a', q: 500 },
        { id: 'med_e2_mut_a', q: 500 },
        { id: 'gad_e2_mut', q: 500 },
        { id: 'food_f3_final', q: 500 },
        { id: 'gad_f3_final', q: 500 },
      ];
    },
    10,
    303
  );
  assert.ok(
    lateAvg >= 1200000 && lateAvg <= 1400000,
    `終盤固定loadout平均日商 ${lateAvg.toFixed(1)} CR が想定レンジ (1,200,000..1,400,000) 外`
  );
  assert.ok(earlyAvg < midAvg && midAvg < lateAvg);
});

// ===========================================================================
// 3. Day 1 -> 借金完済 -> 店舗開拓・サルベージ・自動生産 -> Stage 1..5 修復スモークシミュレーション
// ===========================================================================
function isSoftlocked(state: GameState): boolean {
  if (state.cr >= 25) return false;
  if (state.shelf.some((s) => s.id !== null && s.q > 0)) return false;
  if (Object.values(state.inv).some((q) => q > 0)) return false;
  if (hasOverflowDockItems(state)) return false;
  if (state.salvageMissions.length > 0) return false;
  const activeProducers = AUTO_PRODUCERS.some(
    (p) => (state.autoProducers[p.id] || 0) > 0 && state.autoProducerEnabled[p.id]
  );
  return !activeProducers;
}

function getTargetItemsForNextGateStage(state: GameState): Set<string> {
  const progress = getGateRepairProgress(state);
  const targets = new Set<string>();
  if (progress.mode === 'gate') {
    for (const part of progress.parts) {
      if (!part.fulfilled) {
        for (const id of part.matchingItemIds) {
          targets.add(id);
        }
      }
    }
  }
  return targets;
}

function getNeededInputMaterialsForTargets(targets: ReadonlySet<string>): Set<string> {
  const needed = new Set<string>(targets);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of ITEMS) {
      if (!item.rebuild) continue;
      const producesTarget =
        needed.has(item.rebuild.to) ||
        (item.rebuild.mutationIds ?? []).some((m) => needed.has(m));
      if (producesTarget && !needed.has(item.id)) {
        needed.add(item.id);
        changed = true;
      }
    }
  }
  return needed;
}

function deliverAvailableGateParts(state: GameState): void {
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate') return;
  for (const part of progress.parts) {
    if (!part.deliveredComplete && part.deliverable > 0) {
      deliverGateRepairPart(state, part.index);
    }
  }
}

function runPrepStep(state: GameState, rng: RngFn): void {
  // 0. 一時保管ドックの回収（満杯なら倉庫拡張または不要品処分）
  if (hasOverflowDockItems(state)) {
    claimAllOverflowDock(state);
    if (hasOverflowDockItems(state)) {
      const storeFac = FACILITIES.find((f) => f.id === 'store')!;
      if (
        state.lv.store < storeFac.costs.length &&
        state.cr >= storeFac.costs[state.lv.store]
      ) {
        upgradeFacility(state, 'store');
        claimAllOverflowDock(state);
      }
    }
  }

  // 1. ゲートパーツ納品＆修復（可能なら即納品・即修復）
  deliverAvailableGateParts(state);
  if (canRepairGateStage(state)) {
    repairGateStage(state);
    if (state.end) return;
  }

  // 3. 必要ゲートパーツ・リビルド素材集合
  const gateTargets = getTargetItemsForNextGateStage(state);
  const gateChainItems = getNeededInputMaterialsForTargets(gateTargets);
  const gateProgress = getGateRepairProgress(state);
  const savingForGate =
    gateProgress.mode === 'gate' &&
    gateProgress.parts.every((p) => p.fulfilled) &&
    (state.gateStage === 0 || state.cr >= gateProgress.remainingCredits * 0.7);

  // 4. 店舗契約・行商ビーコン設置
  if (!savingForGate && !state.traderBeacon && state.debtCleared && state.cr >= 2200) {
    installTraderBeacon(state);
  }
  for (const shop of SHOP_CONFIG) {
    if (!savingForGate && state.debtCleared && !isShopUnlocked(state, shop.id) && state.cr >= shop.unlockCost * 1.4) {
      unlockShop(state, shop.id);
    }
  }

  // 5. 自動生産ユニット・設備投資・TP強化（借金完済までは最低限に抑えて返済優先）
  const reserve = state.debtCleared ? 600 : 1200;
  for (const prod of AUTO_PRODUCERS) {
    if (savingForGate || !state.debtCleared) continue;
    if (!isAutoProducerUnlocked(state, prod.id)) continue;
    const count = state.autoProducers[prod.id] || 0;
    if (count >= (state.gateStage >= 2 ? 5 : 2)) continue;
    const cost = getAutoProducerPrice(prod.id, count);
    if (state.cr >= cost + 300) {
      buyAutoProducer(state, prod.id);
    }
  }

  const facPlan: readonly { id: FacilityId; maxLv: number }[] = state.debtCleared
    ? [
        { id: 'shelf', maxLv: 4 },
        { id: 'store', maxLv: 6 },
        { id: 'reactor', maxLv: 5 },
        { id: 'scan', maxLv: 5 },
        { id: 'mkt', maxLv: 5 },
        { id: 'probe', maxLv: 2 },
        { id: 'drone', maxLv: 2 },
      ]
    : [];
  for (const step of savingForGate ? [] : facPlan) {
    const fac = FACILITIES.find((f) => f.id === step.id)!;
    const lv = state.lv[step.id] || 0;
    if (lv >= step.maxLv || lv >= fac.costs.length) continue;
    if (!isFacilityLevelUnlocked(state, step.id, lv + 1)) continue;
    const cost = fac.costs[lv];
    if (state.cr >= cost * 1.5 + reserve) {
      upgradeFacility(state, step.id);
    }
  }

  // 武具などを解析してTP獲得＆TP強化
  for (const item of ITEMS) {
    if (gateTargets.has(item.id)) continue;
    if (item.genre === 'arm' && (state.inv[item.id] || 0) > 5) {
      if (getItemUseActions(state, item.id).includes('analyze_tp')) {
        useItem(state, item.id, 'analyze_tp');
      }
    }
  }
  for (const upg of TP_UPGRADES) {
    const lv = state.tpLv[upg.id] || 0;
    if (lv < upg.maxLevel && state.tp >= getTpUpgradeCost(upg.id, lv)) {
      upgradeTpStat(state, upg.id);
    }
  }

  // 6. サルベージ派遣（完済後・資金帯に応じて f1 -> f2 -> f3）
  const zonesOrder: readonly SalvageZoneId[] = ['f3', 'f2', 'f1'];
  for (const z of zonesOrder) {
    if (savingForGate || !state.debtCleared) continue;
    if (!isSalvageZoneUnlocked(state, z)) continue;
    if (z === 'f1' && (state.autoProducers.hydroponic || 0) === 0) continue;
    if (z === 'f2' && state.cr < 15000) continue;
    if (z === 'f3' && state.cr < 5000) continue;
    if (z !== 'f3' && state.salvageMissions.some((m) => m.zoneId === z)) continue;
    if (state.cr >= SALVAGE_CONFIG.zones[z].dispatchCost + reserve) {
      dispatchSalvage(state, z, z === 'f3' ? 'deep' : 'normal');
    }
  }

  // 7. 定期行商仕入れ（ドック空き時）
  if (!hasOverflowDockItems(state) && state.trader.activeRoutes.length > 0) {
    for (const item of ITEMS) {
      if (!canBuyFromTrader(state, item)) continue;
      const stock = getTraderStock(state, item);
      const want = Math.min(stock, state.cr >= 20000 ? stock : 6);
      if (want > 0 && state.cr >= 2000) {
        buyTraderItem(state, item.id, want);
      }
    }
  }

  // 8. 市場仕入れ＆卸仕入れ（ドック空き時・借金一括完済できるなら完済を優先）
  if (!state.debtCleared && state.debt > 0 && state.cr >= state.debt + 200) {
    repayDebt(state, true);
  }
  if (!hasOverflowDockItems(state)) {
    const shopItems = ITEMS.filter((item) => canBuyFromMarket(state, item)).sort(
      (a, b) => b.sellPrice * b.demand - a.sellPrice * a.demand
    );
    for (const item of shopItems) {
      const isGateNeeded = gateChainItems.has(item.id);
      const owned =
        (state.inv[item.id] || 0) +
        state.shelf.reduce((sum, s) => (s.id === item.id ? sum + s.q : sum), 0);
      const baseCap = state.gateStage >= 3 ? 50 : state.gateStage >= 2 ? 25 : 10;
      const gateCap = state.gateStage >= 2 ? 40 : 20;
      if (owned >= (isGateNeeded ? gateCap : baseCap)) continue;
      const price = getEffectiveBuyPrice(state, item.id);
      const maxBudget = Math.max(0, state.cr - (state.debtCleared ? 300 : 200));
      const isWholesale = isWholesaleUnlocked(state, item.id);
      const marketLimit = isWholesale ? Infinity : getMarketStock(state, item);
      const targetStock = isGateNeeded ? gateCap : baseCap;
      const want = Math.min(
        targetStock - owned,
        marketLimit,
        Math.floor((maxBudget * 0.4) / Math.max(1, price))
      );
      if (want > 0) {
        if (isWholesale) {
          buyWholesaleItem(state, item.id, want);
        } else {
          buyItem(state, item.id, want);
        }
      }
    }
  }

  // 9. リビルド実行（棚・倉庫両方を対象に、期待値がプラスになるものを優先）
  const rebuildable = ITEMS.filter((item) => {
    if (!item.rebuild || !isRebuildUnlocked(state, item.id) || gateTargets.has(item.id)) {
      return false;
    }
    if (getOwnedStockForRebuild(state, item.id) < getRebuildCost(state, item.id)) {
      return false;
    }
    if (item.tier === 'mid' && !state.debtCleared && !gateTargets.has(item.rebuild.to)) {
      return false;
    }
    return true;
  }).sort((a, b) => {
    const aGate = gateChainItems.has(a.id) || gateChainItems.has(a.rebuild!.to) ? 1 : 0;
    const bGate = gateChainItems.has(b.id) || gateChainItems.has(b.rebuild!.to) ? 1 : 0;
    if (aGate !== bGate) return bGate - aGate;
    return b.sellPrice - a.sellPrice;
  });

  for (const item of rebuildable) {
    const enCost = getRebuildEnergyCost(state, item.id);
    if (state.en < enCost) {
      const cell = ITEMS.find(
        (c) => c.useEffect?.kind === 'charge_en' && (state.inv[c.id] || 0) > 0 && !gateTargets.has(c.id)
      );
      if (cell) useItem(state, cell.id, 'charge_en');
    }
    if (state.en >= enCost && getOwnedStockForRebuild(state, item.id) >= getRebuildCost(state, item.id)) {
      rebuildItem(state, item.id, 'all', false, rng);
    }
  }

  deliverAvailableGateParts(state);
  if (canRepairGateStage(state)) {
    repairGateStage(state);
    if (state.end) return;
  }

  // 店頭振る舞いで賑わいブースト（final の余剰食品を活用）
  if (state.bustle < 80) {
    const foodBuzz = ['food_g_final', 'food_r1_final'].find(
      (id) => (state.inv[id] || 0) > 6 && !gateTargets.has(id)
    );
    if (foodBuzz) useItem(state, foodBuzz, 'boost_buzz');
  }

  // 10. 棚配置（在庫0整理＋高売価/未解放品優先、空枠またはより高スコア品へ入替）
  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id && state.shelf[i].q <= 0) {
      removeShelfSlot(state, i, true);
    }
  }
  const isGateUnopened = (id: string): boolean => {
    const item = getItem(id);
    return Boolean(item?.rebuild && gateChainItems.has(id) && !isRebuildUnlocked(state, id));
  };
  const scoreShelf = (id: string): number => {
    const item = getItem(id)!;
    const baseScore = item.sellPrice * item.demand;
    if (isGateUnopened(id)) return 1e9 + baseScore;
    return item.rebuild && !isRebuildUnlocked(state, id) ? baseScore * 2.5 : baseScore;
  };
  const candidates = Object.entries(state.inv)
    .filter(([id, q]) => q > 0 && !isOnShelf(state, id) && !gateTargets.has(id))
    .sort((a, b) => scoreShelf(b[0]) - scoreShelf(a[0]))
    .map(([id]) => id);

  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id === null && candidates.length > 0) {
      setShelfSlot(state, i, candidates.shift()!, true);
    } else if (state.shelf[i].id && candidates.length > 0) {
      const currId = state.shelf[i].id!;
      const bestId = candidates[0];
      if (scoreShelf(bestId) > scoreShelf(currId) * 1.4 || (isGateUnopened(bestId) && !isGateUnopened(currId))) {
        if (setShelfSlot(state, i, bestId, true).ok) {
          candidates.shift();
        }
      }
    }
  }

  // 11. 借金返済（棚補充後の余剰資金で返済）
  const stockedQty = state.shelf.reduce((sum, s) => sum + s.q, 0);
  if (!state.debtCleared && state.debt > 0) {
    if (state.cr >= state.debt + 200) {
      repayDebt(state, true);
    } else if (state.cr >= 1500 && stockedQty >= 1) {
      repayDebt(state, false);
    }
  }
}

test('スモークシミュレーション: Day 1 から借金完済・店舗開拓・サルベージ・自動生産・Stage 3到達とStage 1..5修復までソフトロックなし', () => {
  const state = createDefaultState();
  const rng = createMulberry32(777);
  let softlockCount = 0;
  let reachedDebtCleared = false;
  let reachedBeacon = false;
  let reachedSalvageF2 = false;
  let reachedAutoProducer = false;
  let maxGateStage: GateStage = 0;

  // Phase A: Day 1 〜 自力成長フェーズ (最大 300日)
  for (let day = 1; day <= 300; day += 1) {
    runPrepStep(state, rng);
    if (isSoftlocked(state)) softlockCount += 1;
    if (state.debtCleared) reachedDebtCleared = true;
    if (state.traderBeacon) reachedBeacon = true;
    if (isSalvageZoneUnlocked(state, 'f2')) reachedSalvageF2 = true;
    if (Object.values(state.autoProducers).some((c) => c > 0)) reachedAutoProducer = true;
    if (state.gateStage > maxGateStage) maxGateStage = state.gateStage;

    const runtime = createRuntimeState();
    startBusinessDay(state, runtime, rng);
    skipBusinessDay(state, runtime, rng);

    assert.equal(getOverflowDockCount(state) >= 0, true);
    assert.equal(getStorageUsed(state) <= getStorageCapacity(state), true);
  }

  assert.equal(softlockCount, 0, 'ソフトロックが発生しないこと');
  assert.equal(reachedDebtCleared, true, `借金完済に到達すること (cr=${state.cr}, debt=${state.debt}, total=${state.total})`);
  assert.equal(
    reachedBeacon,
    true,
    `定期行商ビーコンを設置すること (day=${state.day}, cr=${state.cr}, total=${state.total}, inv=${JSON.stringify(state.inv)}, shelf=${JSON.stringify(state.shelf)}, lv=${JSON.stringify(state.lv)}, auto=${JSON.stringify(state.autoProducers)})`
  );
  assert.equal(reachedAutoProducer, true, '自動生産ユニットを導入すること');
  assert.equal(reachedSalvageF2, true, '探索Lv3到達で中宙域f2を解放すること');
  assert.ok(state.total > 50000, '売上が順調に成長していること');
  assert.ok(getSoldCount(state, 'food_r1_base') >= 0);
  assert.equal(state.gateStage, 3, 'Phase A (300日以内) で自力Stage 3到達すること');

  // Phase B: Stage 1..5 ゲート段階修復スモーク検証（残段階を順次達成）
  state.cr = 100000000;
  if (state.gateStage < 1) {
    for (const id of ['food_r1_mid', 'gad_r1_mid']) {
      state.inv[id] = 5;
    }
    assert.equal(repairGateStage(state).ok, true);
    assert.equal(state.gateStage, 1);
  }
  if (state.gateStage < 2) {
    for (const id of ['food_f1_mid', 'arm_f1_mid']) {
      state.inv[id] = 5;
    }
    assert.equal(repairGateStage(state).ok, true);
    assert.equal(state.gateStage, 2);
  }
  if (state.gateStage < 3) {
    for (const id of ['gad_d2_final', 'med_d1_final']) {
      state.inv[id] = 10;
    }
    assert.equal(repairGateStage(state).ok, true);
    assert.equal(state.gateStage, 3);
  }
  if (state.gateStage < 4) {
    for (const id of ['med_r2_final', 'arm_r2_final']) {
      state.inv[id] = 10;
    }
    assert.equal(repairGateStage(state).ok, true);
    assert.equal(state.gateStage, 4);
  }
  if (state.gateStage < 5) {
    for (const g of ['food', 'med', 'gad', 'arm'] as const) {
      state.inv[`${g}_f3_mut`] = 1;
    }
    assert.equal(repairGateStage(state).ok, true);
    assert.equal(state.gateStage, 5);
  }

  assert.equal(state.end, true);
  assert.ok(state.clearDay !== null && state.clearDay >= 1);
});
