import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_PRODUCERS,
  GATE_MAX_STAGE,
  SALVAGE_CONFIG,
  SHOP_CONFIG,
} from '../src/config/balance.ts';
import { FACILITIES, GENRES, ITEMS, getItem, validateMasterData } from '../src/data/registry.ts';
import {
  buyAutoProducer,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  claimAllOverflowDock,
  changeSalvageTarget,
  dispatchSalvage,
  discardShelfSlot,
  installTraderBeacon,
  rebuildItem,
  removeShelfSlot,
  deliverGateRepairPart,
  repairGateStage,
  repayDebt,
  setShelfSlot,
  unlockShop,
  upgradeFacility,
  useItem,
} from '../src/engine/actions.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  getAutoProducerPrice,
  getEffectiveBuyPrice,
  getGatePartRequirementStatus,
  getGateRepairProgress,
  getItemUseActions,
  getMarketStock,
  getMaxPurchaseQty,
  getOverflowDockCount,
  getOwnedStockForRebuild,
  getRebuildCost,
  getRebuildEnergyCost,
  getRootBaseItemForGatePart,
  getSoldCount,
  getStorageCapacity,
  getStorageUsed,
  getTraderStock,
  hasOverflowDockItems,
  isProtectedFromAutoShelf,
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
  ItemRoute,
  RngFn,
  SalvageZoneId,
} from '../src/types.ts';
import { createMulberry32 } from './helpers.ts';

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
  assert.deepEqual(validateMasterData(), []);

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

test('自動生産フル設置: 期待生産額と投資回収日数の序列を維持する', () => {
  const estimate = (id: 'scrap' | 'nano' | 'debris') => {
    const producer = AUTO_PRODUCERS.find((entry) => entry.id === id)!;
    const [minQty, maxQty] = producer.outputQtyRange;
    const meanItemPrice =
      producer.outputItemIds.reduce((sum, itemId) => sum + getItem(itemId)!.sellPrice, 0) /
      producer.outputItemIds.length;
    const expectedDailyGross = producer.maxCount * ((minQty + maxQty) / 2) * meanItemPrice;
    const fullInstallCost = producer.maxCount * producer.baseCost;
    return { expectedDailyGross, roiDays: fullInstallCost / expectedDailyGross };
  };

  const scrap = estimate('scrap');
  const nano = estimate('nano');
  const debris = estimate('debris');
  assert.ok(scrap.expectedDailyGross < nano.expectedDailyGross);
  assert.ok(nano.expectedDailyGross < debris.expectedDailyGross);
  assert.ok(nano.roiDays < debris.roiDays);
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

  // 終盤: r2/e2/f3 final/mut、棚6枠、フル強化、ゲートLv4 (final/mut 1回購入最大4個)
  // 固定構成での上限寄り検証であり、自然進行の最高日商目標とは別。
  const lateAvg = simulateFixedLoadoutAvgRevenue(
    (state) => {
      state.debt = 0;
      state.debtCleared = true;
      state.gateStage = 4;
      state.lv.shelf = 4;
      state.lv.mkt = 5;
      state.workshopGrowthCounts.reputation = 8;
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
    lateAvg >= 400000 && lateAvg <= 800000,
    `終盤固定loadout平均日商 ${lateAvg.toFixed(1)} CR が想定レンジ (400,000..800,000) 外`
  );
  assert.ok(earlyAvg < midAvg && midAvg < lateAvg);
});

// ===========================================================================
// 3. Day 1 -> 借金完済 -> 店舗開拓・サルベージ・自動生産 -> Stage 1..6 修復スモークシミュレーション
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
  const parts = [
    ...(progress.mode === 'gate'
      ? progress.parts
      : state.debt > 0
        ? getGatePartRequirementStatus(state, 1)
        : []),
    ...(state.gateStage === 3 ? getGatePartRequirementStatus(state, 5) : []),
  ];
  for (const part of parts) {
    if (part.fulfilled) continue;
    if (part.requirement.kind === 'specific') {
      for (const id of part.matchingItemIds) {
        targets.add(id);
      }
      continue;
    }

    const candidates = part.matchingItemIds
      .filter((id) => {
        const item = getItem(id);
        return Boolean(item && (!item.isMutation || (state.inv[id] || 0) > 0));
      })
      .sort((a, b) => {
        const aOwned = state.inv[a] || 0;
        const bOwned = state.inv[b] || 0;
        const aRoot = getRootBaseItemForGatePart(a);
        const bRoot = getRootBaseItemForGatePart(b);
        const aObtainable = aRoot
          ? canBuyFromMarket(state, aRoot) ||
            (aRoot.source === 'producer' &&
              AUTO_PRODUCERS.some(
                (p) => p.outputItemIds.includes(aRoot.id) && (state.autoProducers[p.id] || 0) > 0
              ))
          : false;
        const bObtainable = bRoot
          ? canBuyFromMarket(state, bRoot) ||
            (bRoot.source === 'producer' &&
              AUTO_PRODUCERS.some(
                (p) => p.outputItemIds.includes(bRoot.id) && (state.autoProducers[p.id] || 0) > 0
              ))
          : false;
        if (aObtainable !== bObtainable) return aObtainable ? -1 : 1;
        if ((aOwned > 0) !== (bOwned > 0)) return aOwned > 0 ? -1 : 1;
        if (aOwned !== bOwned) return bOwned - aOwned;
        return (getItem(a)?.sellPrice ?? 0) - (getItem(b)?.sellPrice ?? 0);
      });
    for (const id of candidates.slice(0, 2)) {
      targets.add(id);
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

function getSalvageTargetForZone(
  state: GameState,
  zoneId: SalvageZoneId,
  gateChainItems: ReadonlySet<string>
): string | null {
  const candidates = [...gateChainItems]
    .flatMap((itemId) => {
      const item = getItem(itemId);
      return item &&
        item.route === zoneId &&
        item.tier === 'base' &&
        state.salvageDiscovered?.[item.id]
        ? [item]
        : [];
    });
  candidates.sort((a, b) => {
    const aNextStep = !isRebuildUnlocked(state, a.id)
      ? 0
      : getOwnedStockForRebuild(state, a.id) < getRebuildCost(state, a.id)
        ? 1
        : 2;
    const bNextStep = !isRebuildUnlocked(state, b.id)
      ? 0
      : getOwnedStockForRebuild(state, b.id) < getRebuildCost(state, b.id)
        ? 1
        : 2;
    if (aNextStep !== bNextStep) return aNextStep - bNextStep;
    return getSoldCount(state, a.id) - getSoldCount(state, b.id);
  });
  return candidates[0]?.id ?? null;
}

function deliverAvailableGateParts(state: GameState, gateTargets?: ReadonlySet<string>): void {
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate') return;
  for (const part of progress.parts) {
    if (part.deliveredComplete || part.deliverable <= 0) continue;
    if (part.requirement.kind === 'specific') {
      deliverGateRepairPart(state, part.index);
      continue;
    }
    for (const id of part.matchingItemIds) {
      const latest = getGateRepairProgress(state).parts[part.index];
      if (!latest || latest.deliveredComplete) break;
      if ((state.inv[id] || 0) > 0 || gateTargets?.has(id)) {
        deliverGateRepairPart(state, part.index, false, { itemId: id });
      }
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
  const initialTargets = getTargetItemsForNextGateStage(state);
  deliverAvailableGateParts(state, initialTargets);
  if ((() => { const p = getGateRepairProgress(state); return p.mode === 'gate' && p.ready; })()) {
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
    if (!savingForGate && state.debtCleared && !isShopUnlocked(state, shop.id) && state.cr >= shop.unlockCost + 5000) {
      unlockShop(state, shop.id);
    }
  }

  // 5. 自動生産ユニット・設備投資（借金完済までは最低限に抑えて返済優先、Stage 0序盤の低コスト投資は許容）
  const reserve = state.debtCleared ? 600 : 1200;
  for (const prod of AUTO_PRODUCERS) {
    const allowEarlyStage0Prod =
      state.gateStage === 0 &&
      (prod.id === 'hydroponic' || prod.id === 'solar') &&
      state.cr < 10000;
    if ((savingForGate && !allowEarlyStage0Prod) || !state.debtCleared) continue;
    if (!isAutoProducerUnlocked(state, prod.id)) continue;
    const count = state.autoProducers[prod.id] || 0;
    const targetCount = Math.min(prod.maxCount, state.gateStage >= 2 ? 5 : 2);
    if (count >= targetCount) continue;
    const cost = getAutoProducerPrice(prod.id);
    if (state.cr >= cost + 300) {
      buyAutoProducer(state, prod.id);
    }
  }

  const facPlan: readonly { id: FacilityId; maxLv: number }[] = state.debtCleared
    ? [
        { id: 'shelf', maxLv: 4 },
        { id: 'store', maxLv: 5 },
        { id: 'reactor', maxLv: 6 },
        { id: 'scan', maxLv: 5 },
        { id: 'mkt', maxLv: 5 },
        { id: 'probe', maxLv: 2 },
        { id: 'drone', maxLv: 1 },
      ]
    : [];
  const activeFacPlan = savingForGate
    ? state.gateStage === 0 && state.cr < 10000
      ? facPlan.filter((s) => s.id === 'shelf' && (state.lv.shelf || 0) < 1)
      : []
    : facPlan;
  for (const step of activeFacPlan) {
    const fac = FACILITIES.find((f) => f.id === step.id)!;
    const lv = state.lv[step.id] || 0;
    if (lv >= step.maxLv || lv >= fac.costs.length) continue;
    if (!isFacilityLevelUnlocked(state, step.id, lv + 1)) continue;
    const cost = fac.costs[lv];
    if (state.cr >= cost * 1.5 + reserve) {
      upgradeFacility(state, step.id);
    }
  }

  // 武具などを解析して工房EXP獲得（営業終了時に自動成長）
  for (const item of ITEMS) {
    if (gateTargets.has(item.id)) continue;
    if (item.genre === 'arm' && (state.inv[item.id] || 0) > 5) {
      if (getItemUseActions(item.id).includes('analyze_tp')) {
        useItem(state, item.id, 'analyze_tp');
      }
    }
  }

  // 6. サルベージ派遣（完済後・資金帯に応じて f1 -> f2 -> f3）
  const zonesOrder: readonly SalvageZoneId[] = ['f3', 'f2', 'f1'];
  for (const z of zonesOrder) {
    if (savingForGate || !state.debtCleared) continue;
    if (!isSalvageZoneUnlocked(state, z)) continue;
    if (z === 'f1' && state.gateStage < 1) continue;
    if (z === 'f2' && state.cr < 15000) continue;
    if (z === 'f3' && state.cr < 5000) continue;
    if (z !== 'f3' && state.salvageMissions.some((m) => m.zoneId === z)) continue;
    if (state.cr >= SALVAGE_CONFIG.zones[z].dispatchCost + reserve) {
      const target = getSalvageTargetForZone(state, z, gateChainItems);
      if (z === 'f1' || z === 'f3') {
        changeSalvageTarget(state, z, target);
      }
      dispatchSalvage(state, z, z === 'f3' && state.gateStage < 4 ? 'deep' : 'normal', false, {
        autoDispatch: false,
      });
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
    const shopItems = ITEMS.filter((item) => canBuyFromMarket(state, item)).sort((a, b) => {
      const aGatePriority = gateChainItems.has(a.id) ? 1 : 0;
      const bGatePriority = gateChainItems.has(b.id) ? 1 : 0;
      if (aGatePriority !== bGatePriority) return bGatePriority - aGatePriority;
      return b.sellPrice * b.demand - a.sellPrice * a.demand;
    });
    for (const item of shopItems) {
      const isGateNeeded = gateChainItems.has(item.id);
      const owned =
        (state.inv[item.id] || 0) +
        state.shelf.reduce((sum, s) => (s.id === item.id ? sum + s.q : sum), 0);
      const baseCap = state.gateStage >= 3 ? 50 : state.gateStage >= 2 ? 25 : 10;
      const gateCap = state.gateStage >= 2 ? 40 : 20;
      if (owned >= (isGateNeeded ? gateCap : baseCap)) continue;
      const isWholesale = isWholesaleUnlocked(state, item.id);
      const price = isWholesale ? item.wholesalePrice : getEffectiveBuyPrice(state, item.id);
      const maxBudget = Math.max(0, state.cr - (state.debtCleared ? 300 : 200));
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

  deliverAvailableGateParts(state, gateTargets);
  if ((() => { const p = getGateRepairProgress(state); return p.mode === 'gate' && p.ready; })()) {
    repairGateStage(state);
    if (state.end) return;
  }

  // 店頭振る舞いで賑わいブースト（final の余剰食品を活用）
  if (state.bustle < 80) {
    const foodBuzz = ['food_g_final', 'food_r1_final'].find(
      (id) => (state.inv[id] || 0) > 6 && !gateTargets.has(id)
    );
    if (foodBuzz) useItem(state, foodBuzz, 'boost_buzz', false, rng);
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
    .filter(
      ([id, q]) =>
        q > 0 && !isOnShelf(state, id) && !gateTargets.has(id) && !isProtectedFromAutoShelf(state, id)
    )
    .sort((a, b) => scoreShelf(b[0]) - scoreShelf(a[0]))
    .map(([id]) => id);

  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id === null && candidates.length > 0) {
      setShelfSlot(state, i, candidates.shift()!, true);
    } else if (state.shelf[i].id && candidates.length > 0) {
      const currId = state.shelf[i].id!;
      const bestId = candidates[0];
      if (scoreShelf(bestId) > scoreShelf(currId) * 1.4 || (isGateUnopened(bestId) && !isGateUnopened(currId))) {
        const replaceResult = setShelfSlot(state, i, bestId, true);
        if (replaceResult.ok) {
          candidates.shift();
        } else if (!gateChainItems.has(currId)) {
          discardShelfSlot(state, i, true);
          if (setShelfSlot(state, i, bestId, true).ok) candidates.shift();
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

interface BalanceCampaignResult {
  readonly state: GameState;
  readonly debtClearDay: number | null;
  readonly stageDays: readonly (number | null)[];
  readonly softlockDays: readonly number[];
  readonly reachedBeacon: boolean;
  readonly reachedF2: boolean;
  readonly reachedProducer: boolean;
}

function runBalanceCampaign(seed: number, maxDays = 600): BalanceCampaignResult {
  const state = createDefaultState();
  const rng = createMulberry32(seed);
  const stageDays: (number | null)[] = Array(GATE_MAX_STAGE + 1).fill(null);
  const softlockDays = new Set<number>();
  let debtClearDay: number | null = null;
  let recordedStage = 0;
  let reachedBeacon = false;
  let reachedF2 = false;
  let reachedProducer = false;

  for (let day = 1; day <= maxDays && !state.end; day += 1) {
    runPrepStep(state, rng);
    if (state.debtCleared && debtClearDay === null) debtClearDay = state.day;
    while (recordedStage < state.gateStage) {
      recordedStage += 1;
      stageDays[recordedStage] = state.day;
    }
    if (isSoftlocked(state)) softlockDays.add(state.day);
    reachedBeacon ||= state.traderBeacon;
    reachedF2 ||= isSalvageZoneUnlocked(state, 'f2');
    reachedProducer ||= Object.values(state.autoProducers).some((count) => count > 0);

    if (state.end) break;
    const runtime = createRuntimeState();
    startBusinessDay(state, runtime, rng);
    skipBusinessDay(state, runtime, rng);

    if (isSoftlocked(state)) softlockDays.add(state.day);
    assert.ok(getOverflowDockCount(state) >= 0);
    assert.ok(getStorageUsed(state) <= getStorageCapacity(state));
  }

  return {
    state,
    debtClearDay,
    stageDays,
    softlockDays: [...softlockDays],
    reachedBeacon,
    reachedF2,
    reachedProducer,
  };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

test('5シード全キャンペーン: Gate 1〜6の現実的区間上限・総クリア450日以内・ソフトロックなし', () => {
  const seeds = [777, 2026, 31415, 8675309, 0xc0ffee] as const;
  const campaigns = seeds.map((seed) => runBalanceCampaign(seed));

  for (let seedIndex = 0; seedIndex < campaigns.length; seedIndex += 1) {
    const campaign = campaigns[seedIndex];
    const gateProgress = getGateRepairProgress(campaign.state);
    const progress = `seed=${seeds[seedIndex]}, day=${campaign.state.day}, gate=${campaign.state.gateStage}, debtClearDay=${campaign.debtClearDay}, cr=${campaign.state.cr}, total=${campaign.state.total}, stageDays=${JSON.stringify(campaign.stageDays)}, gateParts=${JSON.stringify(gateProgress.parts)}, salvageExp=${campaign.state.salvageExp}, missions=${JSON.stringify(campaign.state.salvageMissions)}, inv=${JSON.stringify(campaign.state.inv)}, shelf=${JSON.stringify(campaign.state.shelf)}, auto=${JSON.stringify(campaign.state.autoProducers)}`;
    const seedMilestones = campaigns.map((entry, index) => ({
      seed: seeds[index],
      debtClearDay: entry.debtClearDay,
      stageDays: entry.stageDays,
    }));
    assert.equal(
      campaign.state.end,
      true,
      `campaign must clear Gate 6: ${progress}; fiveSeedMilestones=${JSON.stringify(seedMilestones)}`
    );
    assert.equal(campaign.state.gateStage, GATE_MAX_STAGE, `campaign must reach Gate 6: ${progress}`);
    assert.equal(campaign.softlockDays.length, 0, `campaign must not softlock: ${progress}`);
    assert.ok(campaign.debtClearDay !== null, `campaign must repay debt: ${progress}`);
    assert.equal(campaign.reachedBeacon, true, `campaign must install trader beacon: ${progress}`);
    assert.equal(campaign.reachedF2, true, `campaign must unlock f2 salvage: ${progress}`);
    assert.equal(campaign.reachedProducer, true, `campaign must buy an auto producer: ${progress}`);
  }

  const intervalsByGate = Array.from({ length: GATE_MAX_STAGE }, (_, gateIndex) =>
    campaigns.map((campaign) => {
      const endDay = campaign.stageDays[gateIndex + 1]!;
      const startDay = gateIndex === 0 ? campaign.debtClearDay! : campaign.stageDays[gateIndex]!;
      return endDay - startDay;
    })
  );

  const maxIntervalsByGate = [110, 140, 90, 105, 120, 120] as const;
  const maxMediansByGate = [85, 120, 75, 80, 110, 110] as const;
  const maxTotalClearDays = 450;

  const intervalFailures: string[] = [];
  for (let seedIndex = 0; seedIndex < campaigns.length; seedIndex += 1) {
    const campaign = campaigns[seedIndex];
    const progress = `seed=${seeds[seedIndex]}, day=${campaign.state.day}, gate=${campaign.state.gateStage}, stageDays=${JSON.stringify(campaign.stageDays)}`;
    if (campaign.state.day > maxTotalClearDays) {
      intervalFailures.push(
        `Total clear day ${campaign.state.day} exceeds ${maxTotalClearDays} days (${progress})`
      );
    }
    for (let gateIndex = 0; gateIndex < GATE_MAX_STAGE; gateIndex += 1) {
      const maxInterval = maxIntervalsByGate[gateIndex];
      const interval = intervalsByGate[gateIndex][seedIndex];
      if (interval > maxInterval) {
        intervalFailures.push(
          `Gate ${gateIndex + 1} interval ${interval} exceeds ${maxInterval} days (${progress})`
        );
      }
    }
  }

  for (let gateIndex = 0; gateIndex < GATE_MAX_STAGE; gateIndex += 1) {
    const gateIntervals = intervalsByGate[gateIndex];
    const maxMedian = maxMediansByGate[gateIndex];
    if (median(gateIntervals) > maxMedian) {
      intervalFailures.push(
        `Gate ${gateIndex + 1} median interval ${median(gateIntervals)} exceeds ${maxMedian} days: ${gateIntervals.join(', ')}`
      );
    }
  }
  assert.deepEqual(intervalFailures, [], intervalFailures.join('\n'));
});
