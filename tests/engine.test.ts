import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GENRES,
  ITEMS,
  getItem,
  getItemIconUrl,
  validateMasterData,
} from '../src/data/registry.ts';
import { createDefaultState, normalizeState } from '../src/engine/state.ts';
import { CLEAR_PHASE_CONFIG, PHASE_CONFIG } from '../src/config/balance.ts';
import {
  canBuyFromMarket,
  getDailyEnergyMax,
  getEffectivePhaseConfig,
  getMarketDailyCap,
  getMarketStock,
  getMasteryLevel,
  getMutationProbability,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildMaxCost,
  getStorageUsed,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isWholesaleUnlocked,
} from '../src/engine/selectors.ts';
import {
  buyItem,
  buyWholesaleItem,
  promoteRank,
  purchaseInterstellarRoute,
  rebuildItem,
  removeShelfSlot,
  repayDebt,
  setShelfSlot,
  toggleMorningAuto,
  toggleRealtimeAuto,
  tryRealtimeAutoOrderSlot,
  upgradeFacility,
} from '../src/engine/actions.ts';
import {
  createRuntimeState,
  skipBusinessDay,
  startBusinessDay,
} from '../src/engine/simulation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('マスターデータの整合性と48アイテム・アイコンファイルの存在を検証', () => {
  assert.deepEqual(validateMasterData(), []);
  assert.equal(GENRES.length, 4);
  assert.equal(ITEMS.length, 48);

  const publicDir = path.resolve(__dirname, '../public');
  for (const item of ITEMS) {
    const rel = getItemIconUrl(item).replace(/^\.\//, '');
    const abs = path.join(publicDir, rel);
    assert.ok(fs.existsSync(abs), `Missing icon file for ${item.id}: ${abs}`);
  }
});

test('全48種の価格序列不変条件・回転係数・解禁フェーズを検証', () => {
  let marketCount = 0;
  let rebuildNormalCount = 0;
  let mutationCount = 0;

  for (const item of ITEMS) {
    assert.ok(item.turnoverRate > 0, `${item.id} turnoverRate must be > 0`);

    if (item.isMutation) {
      mutationCount += 1;
      assert.equal(item.buyPrice, 0, `${item.id} mutation buyPrice`);
      assert.equal(item.wholesalePrice, 0, `${item.id} mutation wholesalePrice`);
      assert.equal(item.autoBuyPrice, 0, `${item.id} mutation autoBuyPrice`);
      assert.equal(item.wholesaleEligible, false, `${item.id} mutation wholesaleEligible`);
    } else if (item.buyPrice > 0) {
      marketCount += 1;
      assert.ok(
        item.sellPrice > item.autoBuyPrice &&
          item.autoBuyPrice > item.buyPrice &&
          item.buyPrice > item.wholesalePrice &&
          item.wholesalePrice > 0,
        `${item.id} must satisfy sell > auto > buy > wholesale > 0`
      );
      if (item.route === 'r1') assert.equal(item.unlockPhase, 1);
      if (item.route === 'special') assert.equal(item.unlockPhase, 2);
      if (item.route === 'r2') assert.equal(item.unlockPhase, 6);
    } else {
      rebuildNormalCount += 1;
      assert.ok(
        item.sellPrice > item.autoBuyPrice &&
          item.autoBuyPrice > item.wholesalePrice &&
          item.wholesalePrice > 0,
        `${item.id} must satisfy sell > auto > wholesale > 0`
      );
      assert.equal(item.wholesaleEligible, true, `${item.id} rebuild normal wholesaleEligible`);
    }
  }

  assert.equal(marketCount, 12);
  assert.equal(rebuildNormalCount, 24);
  assert.equal(mutationCount, 12);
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
    assert.equal(mut.wholesaleEligible, false);
  }
});

test('初期値・市場日次在庫消費・倉庫枠制限・リビルド効率・変異率を検証', () => {
  const state = createDefaultState();

  // v2.0 初期状態: CR 500, 借金 3,500, 棚2枠, 倉庫3枠
  assert.equal(state.cr, 500);
  assert.equal(state.debt, 3500);
  assert.equal(state.shelf.length, 2);
  assert.equal(getMarketDailyCap(state, 'food_r1_base'), 12);
  assert.equal(getMarketStock(state, 'food_r1_base'), 12);

  // 市場日次在庫を消費し、上限超過・売り切れ時は購入不可
  state.cr = 2000;
  assert.equal(buyItem(state, 'food_r1_base', 10).ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), 2);
  assert.equal(buyItem(state, 'food_r1_base', 5).ok, false);
  assert.equal(buyItem(state, 'food_r1_base', 2).ok, true);
  assert.equal(getMarketStock(state, 'food_r1_base'), 0);
  const soldOut = buyItem(state, 'food_r1_base', 1);
  assert.equal(soldOut.ok, false);
  assert.match(soldOut.toast ?? '', /売り切れ/);

  // 倉庫3枠テスト
  assert.equal(buyItem(state, 'med_r1_base', 2).ok, true);
  assert.equal(buyItem(state, 'arm_r1_base', 2).ok, true);
  assert.equal(getStorageUsed(state), 3);
  const overflow = buyItem(state, 'gad_r1_base', 1);
  assert.equal(overflow.ok, false);
  assert.match(overflow.toast ?? '', /倉庫の枠/);

  // 棚にセットすると倉庫枠が1つ空く
  assert.equal(setShelfSlot(state, 0, 'food_r1_base').ok, true);
  assert.equal(state.shelf[0].q, 12);
  assert.equal(getStorageUsed(state), 2);
  assert.equal(removeShelfSlot(state, 0).ok, true);
  assert.equal(getStorageUsed(state), 3);

  // リビルド効率: food_r1_base (38) -> food_r1_mid (125) => kmax = 3
  assert.equal(getRebuildMaxCost('food_r1_base'), 3);
  state.sold.food_r1_base = 10;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 3);
  state.sold.food_r1_base = 110;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 2);

  // 変異率とリビルド実行
  state.news = 'interstellar_virus';
  const probWithoutScanner = getMutationProbability(state, 'med_r1_mid');
  assert.ok(Math.abs(probWithoutScanner - (0.15 * 0.05 + 0.1)) < 1e-9);

  state.inv = { med_r1_mid: 3 };
  state.sold.med_r1_mid = 15;
  const rbRes = rebuildItem(state, 'med_r1_mid', 1, false, () => 0.0);
  assert.equal(rbRes.ok, true);
  assert.equal(rbRes.mutationCount, 1);
  assert.equal(state.inv.med_r1_mut, 1);
  assert.equal(state.en, 64);
  assert.equal(state.xp, 20);
  assert.equal(getMasteryLevel(state), 0);
  assert.equal(getRebuildEnergyCost(state, 'med_r1_mid'), 16);
});

test('9段階フェーズ進行（借金完済→ランクG〜A→星間交易ルート買収→Clear）を検証', () => {
  const state = createDefaultState();

  // Phase 1: print はロック、shelf Lv1 は解放
  state.cr = 10000;
  assert.equal(upgradeFacility(state, 'print').ok, false);
  assert.equal(upgradeFacility(state, 'shelf').ok, true);
  assert.equal(canBuyFromMarket(state, 'food_sp_base'), false);

  // Phase 1 -> Phase 2 (ランクG)
  assert.equal(repayDebt(state, true).ok, true);
  assert.equal(state.phase, 2);
  assert.equal(getDailyEnergyMax(state), 100);
  assert.equal(canBuyFromMarket(state, 'food_sp_base'), true);
  assert.equal(canBuyFromMarket(state, 'food_r2_base'), false);
  assert.equal(upgradeFacility(state, 'print').ok, true);

  // Phase 2 -> 3 -> 4 -> 5 -> 6 (ランクCでR2解禁) -> 7 -> 8 (ランクA)
  for (const item of ITEMS) {
    state.disc[item.id] = 1;
  }
  state.total = 2000000;
  state.cr = 2000000;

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

  assert.equal(PHASE_CONFIG[5].maxPurchaseQty, 3);
  assert.equal(PHASE_CONFIG[8].baseCustomers, 55);

  // Phase 8 -> Clear (星間交易オーナー・来客60人)
  state.cr = 1000000;
  assert.equal(purchaseInterstellarRoute(state).ok, true);
  assert.equal(state.end, true);
  assert.equal(getEffectivePhaseConfig(state).baseCustomers, CLEAR_PHASE_CONFIG.baseCustomers);
  assert.equal(getEffectivePhaseConfig(state).baseCustomers, 60);
});

test('2段階自動仕入れ（朝イチ100個 / 卸＆随時999個）と市場在庫日次全回復を検証', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  state.cr = 50000;

  // 累計100個で朝イチ自動仕入れ解放（市場素材）
  state.sold.food_r1_base = 100;
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_base'), true);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_base'), false);
  assert.equal(isWholesaleUnlocked(state, 'food_r1_base'), false);
  assert.equal(toggleMorningAuto(state, 'food_r1_base').ok, true);
  assert.equal(state.autoMorning.food_r1_base, true);

  // 棚在庫5個で営業開始すると20個まで autoBuyPrice (35 CR) で一括補充
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  const crBefore = state.cr;
  assert.equal(startBusinessDay(state, runtime, () => 0.15), true);
  assert.equal(state.shelf[0].q, 20);
  assert.equal(state.cr, crBefore - 15 * 35);

  // 営業終了で市場在庫が全回復
  state.marketStock.food_r1_base = 0;
  const summary = skipBusinessDay(state, runtime, () => 0.15);
  assert.ok(summary);
  assert.equal(getMarketStock(state, 'food_r1_base'), getMarketDailyCap(state, 'food_r1_base'));

  // 累計999個で図鑑卸発注（市場在庫非消費・wholesalePrice）＆随時自動仕入れ解放
  state.sold.food_r1_mid = 999;
  assert.equal(isWholesaleUnlocked(state, 'food_r1_mid'), true);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_mid'), true);
  assert.equal(toggleRealtimeAuto(state, 'food_r1_mid').ok, true);

  const crBeforeWholesale = state.cr;
  assert.equal(buyWholesaleItem(state, 'food_r1_mid', 10).ok, true);
  assert.equal(state.cr, crBeforeWholesale - 10 * 78);

  // 随時自動仕入れ: 棚在庫が10未満になったら20まで autoBuyPrice (102 CR) で補充
  state.shelf[1] = { id: 'food_r1_mid', q: 9 };
  const crBeforeRt = state.cr;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[1]), true);
  assert.equal(state.shelf[1].q, 20);
  assert.equal(state.cr, crBeforeRt - 11 * 102);

  // 変異品は999個売っても卸・自動仕入れ対象外
  state.sold.food_r1_mut = 999;
  assert.equal(isWholesaleUnlocked(state, 'food_r1_mut'), false);
  assert.equal(isMorningAutoUnlocked(state, 'food_r1_mut'), false);
  assert.equal(isRealtimeAutoUnlocked(state, 'food_r1_mut'), false);
});

test('旧プロトタイプ＆旧v3セーブデータが安全にv4スキーマへマイグレーションされる', () => {
  const legacyV1Save = {
    day: 5,
    cr: 4200,
    debt: 0,
    phase: 2,
    total: 9800,
    inv: { 0: 12, 7: 4 },
    disc: { 0: 1, 1: 1, 7: 1 },
    sold: { 0: 35, 7: 10 },
    shelf: [
      { id: 1, q: 6 },
      { id: null, q: 0 },
    ],
    lv: { shelf: 0, store: 1, print: 1, scan: 0, drone: 0, mkt: 0 },
    sat: { food: 20, med: 0, arm: 0, gad: 0 },
    news: 4,
    auto: { 0: true },
  };

  const migrated = normalizeState(legacyV1Save);
  assert.equal(migrated.version, 4);
  assert.equal(migrated.phase, 2);
  assert.equal(migrated.inv.food_r1_base, 12);
  assert.equal(migrated.inv.food_sp_base, 4);
  assert.equal(migrated.shelf[0].id, 'food_r1_mid');
  assert.equal(migrated.autoMorning.food_r1_base, true);
  assert.equal(migrated.autoRealtime.food_r1_base, true);
  assert.equal(migrated.marketStock.food_r1_base, PHASE_CONFIG[2].marketCaps.r1);
  assert.equal(migrated.news, 'new_comm_protocol');

  // 旧v3のPhase 3（ランクA）は新Phase 8へ移行される
  const legacyV3RankA = {
    version: 3,
    day: 30,
    cr: 500000,
    debt: 0,
    phase: 3,
    end: false,
    total: 900000,
  };
  const migratedA = normalizeState(legacyV3RankA);
  assert.equal(migratedA.phase, 8);
  assert.equal(migratedA.marketStock.food_r2_base, PHASE_CONFIG[8].marketCaps.r2);
});
