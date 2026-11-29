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
import { PHASE_CONFIG } from '../src/config/balance.ts';
import {
  getMutationProbability,
  getRebuildCost,
  getRebuildEnergyCost,
  getDailyEnergyMax,
  getMasteryLevel,
  getRebuildMaxCost,
  getStorageUsed,
  getTurnover,
  isAutoOrderUnlocked,
  isWholesaleUnlocked,
} from '../src/engine/selectors.ts';
import {
  buyItem,
  promoteToRankA,
  purchaseInterstellarRoute,
  rebuildItem,
  removeShelfSlot,
  repayDebt,
  setShelfSlot,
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

test('序盤の素売り粗利とフェーズ別基準来客数を検証', () => {
  const rawItems = [
    ['food_r1_base', 30, 36],
    ['med_r1_base', 50, 60],
    ['arm_r1_base', 80, 95],
    ['gad_r1_base', 40, 48],
  ] as const;
  for (const [id, buyPrice, sellPrice] of rawItems) {
    const item = getItem(id);
    assert.ok(item);
    assert.equal(item.buyPrice, buyPrice);
    assert.equal(item.sellPrice, sellPrice);
  }
  assert.equal(getItem('food_r1_mid')?.sellPrice, 120);
  assert.equal(getItem('med_r1_mid')?.sellPrice, 180);
  assert.equal(getItem('arm_r1_mid')?.sellPrice, 280);
  assert.equal(getItem('gad_r1_mid')?.sellPrice, 150);
  assert.equal(PHASE_CONFIG[1].baseCustomers, 16);
  assert.equal(PHASE_CONFIG[2].baseCustomers, 36);
  assert.equal(PHASE_CONFIG[3].baseCustomers, 54);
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

test('仕入れ・倉庫枠制限・陳列・リビルド効率・変異率の計算が仕様通り動作する', () => {
  const state = createDefaultState();

  // 初期状態: CR 900, 棚2枠, 倉庫3枠
  assert.equal(state.cr, 900);
  assert.equal(state.shelf.length, 2);

  // 3種類まで倉庫に入る
  assert.equal(buyItem(state, 'food_r1_base', 5).ok, true);
  assert.equal(buyItem(state, 'med_r1_base', 5).ok, true);
  assert.equal(buyItem(state, 'arm_r1_base', 5).ok, true);
  assert.equal(getStorageUsed(state), 3);

  // 4種類目は倉庫枠不足で失敗
  const overflow = buyItem(state, 'gad_r1_base', 1);
  assert.equal(overflow.ok, false);
  assert.match(overflow.toast ?? '', /倉庫の枠/);

  // 棚にセットすると倉庫枠が1つ空く
  assert.equal(setShelfSlot(state, 0, 'food_r1_base').ok, true);
  assert.equal(state.shelf[0].q, 5);
  assert.equal(getStorageUsed(state), 2);

  // 棚から外すと倉庫へ戻る
  assert.equal(removeShelfSlot(state, 0).ok, true);
  assert.equal(state.inv.food_r1_base, 5);
  assert.equal(getStorageUsed(state), 3);

  // リビルド効率: food_r1_base (50) -> food_r1_mid (120) => kmax = 2
  assert.equal(getRebuildMaxCost('food_r1_base'), 2);
  state.sold.food_r1_base = 10;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 2);
  state.sold.food_r1_base = 110;
  assert.equal(getRebuildCost(state, 'food_r1_base'), 1);

  // 変異率: スキャナ未導入でも 0.05 倍が残る + ニュース加算は設備非依存
  state.news = 'interstellar_virus'; // med +0.10
  const probWithoutScanner = getMutationProbability(state, 'med_r1_mid');
  assert.ok(Math.abs(probWithoutScanner - (0.15 * 0.05 + 0.1)) < 1e-9);

  // リビルド実行（決定論的乱数で変異発生を確認）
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
  state.xp = 500;
  assert.equal(getMasteryLevel(state), 5);
  assert.equal(getRebuildEnergyCost(state, 'med_r1_mid'), 15);
});

test('フェーズ進行（借金完済→ランクA昇格→星間交易ルート買収）と設備ロック解除', () => {
  const state = createDefaultState();

  // Phase 1 では print はロックされている
  state.cr = 10000;
  assert.equal(upgradeFacility(state, 'print').ok, false);
  // 棚の1段階目は Phase 1 でも購入可能
  assert.equal(upgradeFacility(state, 'shelf').ok, true);
  assert.equal(state.shelf.length, 3);

  // 借金完済 -> Phase 2
  const repayRes = repayDebt(state, true);
  assert.equal(repayRes.ok, true);
  assert.equal(state.phase, 2);
  assert.equal(getDailyEnergyMax(state), 120);
  assert.equal(upgradeFacility(state, 'reactor').ok, true);
  assert.equal(getDailyEnergyMax(state), 140);
  assert.equal(upgradeFacility(state, 'print').ok, true);

  // 卸契約・自動仕入れの解放判定
  state.sold.food_r1_mid = 100;
  assert.equal(isWholesaleUnlocked(state, 'food_r1_mid'), true);
  assert.equal(isAutoOrderUnlocked(state, 'food_r1_mid'), false);
  state.sold.food_r1_mid = 999;
  assert.equal(isAutoOrderUnlocked(state, 'food_r1_mid'), true);

  // Phase 2 -> Phase 3
  state.total = 25000;
  for (let i = 0; i < 10; i += 1) {
    state.disc[ITEMS[i].id] = 1;
  }
  state.cr = 7000;
  assert.equal(promoteToRankA(state).ok, true);
  assert.equal(state.phase, 3);

  // Phase 3 -> エンドレス
  state.cr = 1000000;
  const clearRes = purchaseInterstellarRoute(state);
  assert.equal(clearRes.ok, true);
  assert.equal(state.end, true);
});

test('1日の営業シミュレーション（スキップ完走・飽和度回復・3日ごとニュース更新）', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();

  buyItem(state, 'food_r1_base', 20);
  setShelfSlot(state, 0, 'food_r1_base');

  // 決定論的乱数（0.15を返し続ける）
  const deterministicRng = () => 0.15;
  assert.equal(startBusinessDay(state, runtime, deterministicRng), true);
  const summary = skipBusinessDay(state, runtime, deterministicRng);

  assert.ok(summary);
  assert.equal(runtime.running, false);
  assert.equal(summary.finishedDay, 1);
  assert.equal(summary.nextDay, 2);
  assert.ok(summary.revenue > 0);
  assert.ok((state.sold.food_r1_base ?? 0) > 0);
  assert.ok(getTurnover(state, 'food') >= 0.3);

  // Day 3 終了 -> Day 4 でニュース更新 ((4 - 1) % 3 === 0)
  state.day = 3;
  const prevNews = state.news;
  startBusinessDay(state, runtime, deterministicRng);
  skipBusinessDay(state, runtime, deterministicRng);
  assert.equal(state.day, 4);
  assert.notEqual(state.news, prevNews);
});

test('旧プロトタイプ（数値ID形式）のセーブデータが自動で新スキーマへマイグレーションされる', () => {
  const legacySave = {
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
    news: 4, // new_comm_protocol
    auto: { 0: true },
  };

  const migrated = normalizeState(legacySave);
  assert.equal(migrated.day, 5);
  assert.equal(migrated.inv.food_r1_base, 12);
  assert.equal(migrated.inv.food_sp_base, 4);
  assert.equal(migrated.shelf[0].id, 'food_r1_mid');
  assert.equal(migrated.shelf[0].q, 6);
  assert.equal(migrated.sold.food_r1_base, 35);
  assert.equal(migrated.auto.food_r1_base, true);
  assert.equal(migrated.news, 'new_comm_protocol');
});
