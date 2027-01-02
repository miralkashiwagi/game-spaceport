import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createClickActionDispatcher,
  executeActionResult,
  type ActionDeps,
} from '../src/app/actionHandlers.ts';
import type { AppContext } from '../src/app/context.ts';
import { createModalController } from '../src/app/modalController.ts';
import { createSaveController } from '../src/app/saveController.ts';
import { BONUS_BANQUET_CONFIG, SCHEMA_VERSION, SUPPLY_CONFIG } from '../src/config/balance.ts';
import { getItem, hasFinalMutation, isFinalMutationItem } from '../src/data/registry.ts';
import { DEBT_DRONE_MORNING_LINES, DEBT_DRONE_OVERDUE_LINES } from '../src/data/stories.ts';
import {
  setAutoShelfOverride,
  setDroneProtectGateParts,
  setDroneProtectRebuildable,
  sortWarehouseInventory,
} from '../src/engine/actions.ts';
import { createDroneRuleHistory } from '../src/engine/droneRuleHistory.ts';
import { getCurrentPrice, getItemAnalyzeTp } from '../src/engine/selectors.ts';
import { createRuntimeState } from '../src/engine/simulation.ts';
import { createDefaultState } from '../src/engine/state.ts';
import type { ActionResult } from '../src/types.ts';
import { formatNumber } from '../src/ui/format.ts';
import {
  formatAnalysisNextGoalText,
  renderDetailSection,
  renderMetricCard,
  renderSection,
  renderSegmentToggle,
} from '../src/ui/components.ts';
import {
  getItemUseEffectDescriptions,
  getUseActionButtonMeta,
  renderRebuildActionBlockHtml,
} from '../src/ui/itemActions.ts';
import { openDroneProtectDialog } from '../src/ui/modals/drone.ts';
import { openWorkshopStatusDialog } from '../src/ui/modals/gate.ts';
import {
  openDexDetailDialog,
  openDiscardInventoryConfirmDialog,
  openDiscardShelfConfirmDialog,
  openPickDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openSwapShelfDialog,
  openWarehouseMenuDialog,
} from '../src/ui/modals/item.ts';
import {
  formatQuickUseSummary,
  getQuickUseGroups,
  isUsableItem,
  openQuickUseDialog,
} from '../src/ui/modals/quickUse.ts';
import { renderDexViewHtml } from '../src/ui/renderDex.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import { renderMain, renderMainTickFrame } from '../src/ui/renderMain.ts';
import { renderOpsBox } from '../src/ui/renderOps.ts';
import {
  renderBustleHtml,
  renderOverflowDockHtml,
  renderShelfSlotsHtml,
  renderShopStatusBannerHtml,
  renderWarehouseBodyHtml,
} from '../src/ui/renderShop.ts';
import {
  createMemoryStorage,
  createMockClassListTarget,
  createMockDialog,
  createUiState,
} from './helpers.ts';

// ===========================================================================
// 1. 店頭ステータスバナー & 陳列棚
// ===========================================================================
test('店頭ステータスバナー: 陳列棚外(#shop-status-banner)に配置され、借金返済前後・店主ヒント表示が切り替わる', () => {
  const container = createMockClassListTarget();
  const runtime = createRuntimeState();
  const uiState = createUiState({ prepTab: 'shop' });

  // 1) 借金返済前: #shop-status-banner に返済ドローンバナーがあり、#shelf-body 内にはない
  const debtState = createDefaultState();
  debtState.day = 2;
  renderMain(container as unknown as HTMLElement, debtState, runtime, uiState);

  const shelfBodyStart = container.innerHTML.indexOf('id="shelf-body"');
  assert.ok(shelfBodyStart > 0);
  const beforeShelfHtml = container.innerHTML.slice(0, shelfBodyStart);
  const fromShelfHtml = container.innerHTML.slice(shelfBodyStart);

  assert.match(beforeShelfHtml, /id="shop-status-banner"/);
  assert.match(beforeShelfHtml, /debt-drone-banner/);
  assert.match(beforeShelfHtml, /data-action="open-gate-modal"/);
  assert.match(beforeShelfHtml, /返済期日：Day 30（残り28日）/);
  assert.ok(DEBT_DRONE_MORNING_LINES.some((line) => beforeShelfHtml.includes(line)));
  assert.doesNotMatch(fromShelfHtml, /debt-drone-banner/);
  assert.doesNotMatch(fromShelfHtml, /shop-status-banner/);

  // 延滞時バナー
  const overdueState = createDefaultState();
  overdueState.day = 31;
  const overdueBanner = renderShopStatusBannerHtml(overdueState);
  assert.match(
    overdueBanner,
    /期日超過中（売上5%自動天引き＋日利1%・上限100CRの延滞利息）/
  );
  assert.ok(DEBT_DRONE_OVERDUE_LINES.some((line) => overdueBanner.includes(line)));

  // 2) 完済後: 店主のつぶやきバナーが #shop-status-banner に表示され、未払い残額・パーツ・未登録素材ヒントを反映
  const gateState = createDefaultState();
  gateState.debt = 0;
  gateState.debtCleared = true;
  gateState.gateStage = 0;
  gateState.day = 1;
  gateState.gateRepair = { creditsPaid: 3000, partsDelivered: [2, 0] };

  renderMain(container as unknown as HTMLElement, gateState, runtime, uiState);
  const gateShelfStart = container.innerHTML.indexOf('id="shelf-body"');
  const gateBeforeShelf = container.innerHTML.slice(0, gateShelfStart);
  const gateFromShelf = container.innerHTML.slice(gateShelfStart);

  assert.match(gateBeforeShelf, /id="shop-status-banner"/);
  assert.match(gateBeforeShelf, /owner-hint-banner/);
  assert.match(gateBeforeShelf, /data-action="open-gate-modal"/);
  assert.match(gateBeforeShelf, /店主のつぶやき/);
  assert.match(gateBeforeShelf, /17,000 CR/);
  assert.match(gateBeforeShelf, /港の焼きクラッカー×3/);
  assert.match(gateBeforeShelf, /再生パワーパック×5/);
  assert.match(gateBeforeShelf, /辺境ジャンク屋/);
  assert.doesNotMatch(gateFromShelf, /owner-hint-banner/);
  assert.doesNotMatch(gateFromShelf, /debt-drone-banner/);

  // 基礎素材のみ図鑑登録されても、納品パーツ自体が未登録なら入手ルートヒントは残る
  gateState.disc.food_r1_base = 1;
  gateState.disc.gad_r1_base = 1;
  assert.match(renderShopStatusBannerHtml(gateState), /辺境ジャンク屋/);

  // 納品パーツ自体がすべて図鑑登録済み＆入手先解放済みになると入手ルートヒントは出ない
  gateState.disc.food_r1_mid = 1;
  gateState.disc.gad_r1_mid = 1;
  assert.doesNotMatch(renderShopStatusBannerHtml(gateState), /辺境ジャンク屋/);

  // 3) Stage 3（gateStage = 2）: カッコ付き仕様ラベルではなく口語 hintLabel が使われる
  const stage3State = createDefaultState();
  stage3State.debt = 0;
  stage3State.debtCleared = true;
  stage3State.gateStage = 2;
  stage3State.day = 1;
  const stage3Banner = renderShopStatusBannerHtml(stage3State);
  assert.match(stage3Banner, /700 CR級の機器×7/);
  assert.match(stage3Banner, /700 CR級の薬品×7/);
  assert.doesNotMatch(stage3Banner, /機器完成品（基準売値700 CR以上）/);
  assert.doesNotMatch(stage3Banner, /薬品完成品（基準売値700 CR以上）/);
});

test('陳列棚: 自動陳列ドローンLv1でも自動編成ボタンを表示しない', () => {
  const state = createDefaultState();
  const uiState = createUiState();
  assert.doesNotMatch(renderShelfSlotsHtml(state, uiState, true), /data-action="auto-arrange-shelves"/);

  state.lv.drone = 1;
  assert.doesNotMatch(renderShelfSlotsHtml(state, uiState, true), /data-action="auto-arrange-shelves"/);
});

test('renderSection: details/summary/sec-caretを出力せず非インタラクティブな見出しと#sec-*を出力する', () => {
  const html = renderSection('shelf', '陳列棚（0/4）', '<p>body</p>');
  assert.match(html, /<div class="sec" id="sec-shelf">/);
  assert.match(html, /<h2 class="sec-hd"><span class="sec-title">陳列棚（0\/4）<\/span><\/h2>/);
  assert.match(html, /<div class="sec-body"><p>body<\/p><\/div>/);
  assert.doesNotMatch(html, /<details/);
  assert.doesNotMatch(html, /<summary/);
  assert.doesNotMatch(html, /sec-caret/);
  assert.doesNotMatch(html, /data-sec=/);
});

// ===========================================================================
// 2. 店の賑わい・ブームUI・港の市場動向
// ===========================================================================
test('店頭: 港の市場動向で売値UPバッジがニュース状態に応じて表示されること', () => {
  const calmState = createDefaultState();
  const calmHtml = renderBustleHtml(calmState);
  assert.match(calmHtml, /港の市場動向/);
  assert.match(calmHtml, /銀河ニュースによってジャンルごとの需要や売値が変動します。/);
  assert.doesNotMatch(calmHtml, /売値UP/);

  const rumorState = createDefaultState();
  rumorState.news = 'pirate_fleet';
  rumorState.newsPhase = 'rumor';
  rumorState.newsDaysLeft = 2;
  assert.doesNotMatch(renderBustleHtml(rumorState), /売値UP/);

  // 特需発動中（interstellar_virus）: 薬品列のみ売値UPが表示される
  const virusState = createDefaultState();
  virusState.news = 'interstellar_virus';
  virusState.newsPhase = 'active';
  virusState.newsDaysLeft = 3;
  const virusHtml = renderBustleHtml(virusState);
  assert.equal((virusHtml.match(/売値UP/g) ?? []).length, 1);
  const virusCols = virusHtml.split('class="turnover-col').slice(1);
  assert.equal(virusCols.length, 4);
  const medCol = virusCols.find((col) => col.includes('薬品')) ?? '';
  assert.match(medCol, /売値UP/);
  for (const genreName of ['食品', '武具', '機器']) {
    const col = virusCols.find((c) => c.includes(genreName)) ?? '';
    assert.ok(col.length > 0);
    assert.doesNotMatch(col, /売値UP/);
  }

  // 全ジャンル売値UP突発（rich_cruiser_visit）
  const surpriseState = createDefaultState();
  surpriseState.news = 'rich_cruiser_visit';
  surpriseState.newsPhase = 'surprise';
  surpriseState.newsDaysLeft = 1;
  assert.equal((renderBustleHtml(surpriseState).match(/売値UP/g) ?? []).length, 4);
});

test('店の賑わいブームUI: renderBustleHtml・集客バフチップ・倉庫boost_buzz・操作ドックを検証', () => {
  const state = createDefaultState();
  state.inv.food_r1_final = 2;
  state.bustle = 100;
  state.boomDaysLeft = 3;

  const bustleHtml = renderBustleHtml(state);
  assert.match(bustleHtml, /bustle-panel/);
  assert.match(bustleHtml, /bustle-boom-badge/);
  assert.match(bustleHtml, /🔥 ブーム中/);
  assert.match(bustleHtml, /bustle-gauge[\s\S]*?is-boom/);
  assert.match(bustleHtml, /aria-label="ブーム中 100%"/);
  assert.doesNotMatch(bustleHtml, /bustle-synergy-badge|複数ジャンル相乗|✨/);

  // ブーム中でも dayFoodBuff が上限未満なら boost_buzz は使用可能
  const warehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(warehouseHtml, /data-id="food_r1_final"[\s\S]*?data-use-kind="boost_buzz"(?![^>]*disabled)[^>]*>🍽 集客UP \+30%/);

  const dialog = createMockDialog();
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false);
  assert.match(dialog.innerHTML, /data-id="food_r1_final"[\s\S]*?data-use-kind="boost_buzz"(?![^>]*disabled)[^>]*>🍽 当日集客UP \+30%/);

  // dayFoodBuff 付与時はブームバッジと並んで表示され、MAX到達時は disabled になる
  state.dayFoodBuff = { customerBonus: 30, buyProbBonus: 12 };
  const boomWithBuffHtml = renderBustleHtml(state);
  assert.match(boomWithBuffHtml, /bustle-badges[\s\S]*?bustle-boom-badge[\s\S]*?🍽 集客\+30%/);

  state.dayFoodBuff = { customerBonus: 80, buyProbBonus: 25 };
  const maxedBustleHtml = renderBustleHtml(state);
  assert.match(maxedBustleHtml, /🍽 集客\+80% MAX/);
  const maxedWarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(maxedWarehouseHtml, /data-id="food_r1_final"[\s\S]*?data-use-kind="boost_buzz"[^>]*disabled[^>]*>🍽 集客上限/);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false);
  assert.match(dialog.innerHTML, /data-id="food_r1_final"[\s\S]*?data-use-kind="boost_buzz"[^>]*disabled[^>]*>🍽 店頭集客（本日上限）/);

  // 操作ドック（準備中・営業中）のブーム表示（複数ジャンル相乗なし）
  const opsEl = createMockClassListTarget();
  const runtime = createRuntimeState();
  renderOpsBox(opsEl as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'shop' }));
  assert.match(opsEl.innerHTML, /ops-bustle-inline[\s\S]*?is-boom/);
  assert.match(opsEl.innerHTML, /🔥 ブーム中 100%（残3日）/);
  assert.doesNotMatch(opsEl.innerHTML, /is-synergy|✨/);

  runtime.running = true;
  renderOpsBox(opsEl as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'shop' }));
  assert.match(opsEl.innerHTML, /live-bustle[\s\S]*?is-boom/);
  assert.match(opsEl.innerHTML, /🔥 ブーム中 残3日/);
  assert.doesNotMatch(opsEl.innerHTML, /is-synergy|✨/);
});

// ===========================================================================
// 3. 一時保管ドック・倉庫本体・使うボタン・工房Lvボタン・EN軽減・ロック
// ===========================================================================
test('店頭: 一時保管ドック、倉庫ヘッダー、使う4種効果表示、工房Lv＆大成功表示、EN軽減表示を検証', () => {
  const state = createDefaultState();
  state.en = 50;
  state.workshopLevel = 3;
  state.dayWorkshopTp = 0;
  state.inv = {
    food_r1_base: 2,
    food_r1_mid: 2,
    food_r1_final: 2,
    med_r1_final: 2,
    gad_r1_base: 2,
    gad_d2_base: 2,
    arm_r1_base: 2,
    arm_r1_final: 2,
  };
  state.sold.food_r1_base = 60;
  state.overflowDock = { food_g_base: 3 };

  const dockHtml = renderOverflowDockHtml(state, false);
  assert.match(dockHtml, /overflow-dock-bar/);
  assert.match(dockHtml, /一時保管ドック（1種 \/ 3個）/);
  assert.match(dockHtml, /未回収あり/);
  assert.doesNotMatch(dockHtml, /<details/);
  assert.doesNotMatch(dockHtml, /<summary/);
  assert.doesNotMatch(dockHtml, /▾/);
  assert.match(dockHtml, /data-action="claim-all-dock"[^>]*>倉庫へ一括回収<\/button>/);
  assert.match(dockHtml, /data-action="discard-all-dock"[^>]*>すべて破棄<\/button>/);
  assert.match(dockHtml, /data-action="claim-dock-item"/);
  assert.match(dockHtml, /data-action="discard-dock-item"/);

  const warehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(warehouseHtml, /枠 8\/8/);
  assert.match(warehouseHtml, /data-action="open-workshop-modal"/);
  assert.match(warehouseHtml, /工房Lv[\s\S]*?3/);
  assert.doesNotMatch(warehouseHtml, /workshop-pending-tp/);

  // 「使う」ボタンは対象品にのみ出力される
  assert.doesNotMatch(warehouseHtml, /data-action="use-item" data-id="food_r1_base"/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="food_r1_mid" data-use-kind="boost_buzz"[^>]*>🍽 集客UP \+20%<\/button>/);
  assert.doesNotMatch(warehouseHtml, /data-action="use-item" data-id="gad_r1_base"/);
  assert.doesNotMatch(warehouseHtml, /data-action="use-item" data-id="arm_r1_base"/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="food_r1_final" data-use-kind="boost_buzz"[^>]*>🍽 集客UP \+30%<\/button>/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="med_r1_final" data-use-kind="tune_success"[^>]*>🧪 成功率UP \+25%<\/button>/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="gad_d2_base" data-use-kind="charge_en"[^>]*>⚡ EN回復 \+35<\/button>/);
  assert.doesNotMatch(warehouseHtml, /残\d|本日上限/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="arm_r1_final" data-use-kind="analyze_tp"[^>]*>🔬 工房EXP \+\d+<\/button>/);
  assert.match(warehouseHtml, /data-action="rebuild" data-id="food_r1_base" data-count="1"/);
  assert.doesNotMatch(warehouseHtml, /大成功/);

  // 変異カードと非変異カードの判別（インラインCSS直書きには依存しない）
  const mutationState = createDefaultState();
  mutationState.inv = { food_r1_mut: 1, med_r1_fast_final: 1 };
  const mutationHtml = renderWarehouseBodyHtml(mutationState, false);
  assert.match(mutationHtml, /data-id="food_r1_mut"/);
  assert.match(mutationHtml, /data-id="med_r1_fast_final"/);
  assert.equal(hasFinalMutation('food_r1_mid'), true);
  assert.equal(hasFinalMutation('med_r1_base'), false);
  assert.equal(isFinalMutationItem('food_r1_mut'), true);
  assert.equal(isFinalMutationItem('med_r1_fast_final'), false);

  // 倉庫メニューでの「使う」効果量＆現在EN/集客バフ表示
  const dialog = createMockDialog();
  state.en = 45;
  state.bustle = 37;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_d2_base', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="charge_en"[^>]*>⚡ EN回復 \+35<\/button>/);
  assert.match(dialog.innerHTML, /detail-section-meta">EN <span class="detail-section-meta-val">45 \/ 100<\/span>/);
  assert.doesNotMatch(dialog.innerHTML, /use-menu-status/);
  assert.doesNotMatch(dialog.innerHTML, /残\d|本日上限/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_r1_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /data-action="use-item"/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="boost_buzz"[^>]*>🍽 当日集客UP \+30%<\/button>/);
  assert.match(dialog.innerHTML, /detail-section-meta">集客バフ <span class="detail-section-meta-val">なし<\/span>/);
  assert.doesNotMatch(dialog.innerHTML, /use-menu-status/);
  assert.doesNotMatch(dialog.innerHTML, /本日済/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_final', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="tune_success"[^>]*>🧪 リビルド成功率UP \+25%<\/button>/);
  assert.doesNotMatch(dialog.innerHTML, /use-menu-status/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'arm_r1_final', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="analyze_tp"[^>]*>🔬 工房EXP獲得 \+\d+<\/button>/);

  // 特殊効果バリアント（全回復＋翌日上限UP、全回復のみ、集客MAX、薬品成功率UP）
  state.inv.gad_r2_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_r2_mut_b', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="charge_en"[^>]*>⚡ EN全回復・翌日EN上限 \+50<\/button>/);
  state.inv.gad_f2_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_f2_mut_b', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="charge_en"[^>]*>⚡ EN全回復<\/button>/);
  state.inv.food_e2_mut = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_e2_mut', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="boost_buzz"[^>]*>🍽 当日集客UP \+80%（MAX）<\/button>/);
  state.inv.med_e1_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_e1_mut_b', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="tune_success"[^>]*>🧪 リビルド成功率UP \+45%<\/button>/);
  state.inv.med_r2_final = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r2_final', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="tune_success"[^>]*>🧪 リビルド成功率UP \+45%<\/button>/);
  state.inv.med_e2_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_e2_mut_b', false, false);
  assert.match(dialog.innerHTML, /data-use-kind="tune_success"[^>]*>🧪 リビルド成功率UP \+60%<\/button>/);

  const buffedState = {
    ...state,
    dayMedBuff: {
      successBonus: 45,
    },
  };
  const combinedWarehouseHtml = renderWarehouseBodyHtml(buffedState, false);
  assert.match(combinedWarehouseHtml, /title="当日薬品バフ（成功率 \+45%）">🧪 成功率\+45%<\/span>/);
  assert.match(combinedWarehouseHtml, /data-id="gad_r2_mut_b"[^>]*data-use-kind="charge_en"[^>]*>⚡ EN全回復・翌日上限\+50<\/button>/);
  assert.match(combinedWarehouseHtml, /data-id="gad_f2_mut_b"[^>]*data-use-kind="charge_en"[^>]*>⚡ EN全回復<\/button>/);
  assert.match(combinedWarehouseHtml, /data-id="food_e2_mut"[^>]*data-use-kind="boost_buzz"[^>]*>🍽 集客MAX<\/button>/);
  assert.match(combinedWarehouseHtml, /🧪 成功率UP \+45%/);
  assert.match(combinedWarehouseHtml, /🧪 成功率UP \+60%/);
  // food_r1_base (85%) + 45% = 130% -> 大成功 22%
  assert.match(combinedWarehouseHtml, /（大成功 22%）/);

  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.doesNotMatch(dialog.innerHTML, /大成功/);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, buffedState, 'food_r1_base', false);
  assert.match(dialog.innerHTML, /100%（大成功 22%）/);
  assert.match(dialog.innerHTML, /当日薬品バフ/);
  assert.match(dialog.innerHTML, /成功率 \+45%/);
  assert.doesNotMatch(dialog.innerHTML, /試験薬/);
  assert.match(dialog.innerHTML, /大成功ボーナス/);
  assert.match(dialog.innerHTML, /発生率 22%/);

  // 薬品バフMAX（60%）時はチップにMAX表示・倉庫カードとメニューモーダルのtune_successがdisabledになる
  const maxedBuffState = {
    ...state,
    dayMedBuff: {
      successBonus: 60,
    },
  };
  const maxedWarehouseHtml = renderWarehouseBodyHtml(maxedBuffState, false);
  assert.match(maxedWarehouseHtml, /title="当日薬品バフ（成功率 \+60%）">🧪 成功率\+60% MAX<\/span>/);
  assert.match(
    maxedWarehouseHtml,
    /data-id="med_r1_final"[^>]*data-use-kind="tune_success"[^>]*disabled[^>]*>🧪 成功率上限<\/button>/
  );
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, maxedBuffState, 'med_r1_final', false, false);
  assert.match(
    dialog.innerHTML,
    /data-id="med_r1_final"[^>]*data-use-kind="tune_success"[^>]*disabled>🧪 リビルド成功率（本日上限）<\/button>/
  );
  openRebuildDialog(dialog as unknown as HTMLDialogElement, maxedBuffState, 'food_r1_base', false);
  assert.match(dialog.innerHTML, /成功率 \+60%（MAX）/);
  assert.doesNotMatch(dialog.innerHTML, /試験薬MAX/);

  state.dayFoodBuff = { customerBonus: 30, buyProbBonus: 12 };
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false, false);
  assert.match(dialog.innerHTML, /集客バフ <span class="detail-section-meta-val">\+30%<\/span>/);
  state.dayFoodBuff = { customerBonus: 80, buyProbBonus: 25 };
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false, false);
  assert.match(dialog.innerHTML, /集客バフ <span class="detail-section-meta-val">\+80%（MAX）<\/span>/);
  state.dayFoodBuff = null;

  // EN MAX時は給電ボタンがdisabledになる
  state.en = 100;
  const fullEnWarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(fullEnWarehouseHtml, /data-id="gad_d2_base"[\s\S]*?data-use-kind="charge_en"[\s\S]*?disabled[^>]*>⚡ EN満タン/);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_d2_base', false, false);
  assert.match(dialog.innerHTML, /data-id="gad_d2_base"[\s\S]*?data-use-kind="charge_en"[\s\S]*?disabled[^>]*>⚡ すでにEN満タン/);

  const foodDescs = getItemUseEffectDescriptions(getItem('food_r1_final')!);
  assert.ok(foodDescs.some((d) => d.includes('店頭振る舞い') && d.includes('当日の集客 +30%') && d.includes('上限 +80%')));
  assert.deepEqual(getItemUseEffectDescriptions(getItem('gad_r1_base')!), []);
  assert.deepEqual(getItemUseEffectDescriptions(getItem('arm_r1_base')!), []);
  assert.deepEqual(getItemUseEffectDescriptions(getItem('food_r1_mut')!), []);
  assert.equal(getItemUseEffectDescriptions(getItem('gad_d2_mut_b')!).length, 1);
  assert.match(
    getItemUseEffectDescriptions(getItem('med_e1_mut_b')!)[0] ?? '',
    /当日のリビルド成功率 \+45%（100%超過分は大成功確率に変換・当日加算、上限 \+60%）/
  );

  // 工房Lvボタンは「工房Lv X」のみ表示し、本日獲得予定(+X EXP)は工房モーダル・ドロワー内で表示
  state.dayWorkshopTp = 42;
  const pendingTpHtml = renderWarehouseBodyHtml(state, false);
  assert.match(
    pendingTpHtml,
    /<button[^>]*data-action="open-workshop-modal"[^>]*>工房Lv 3<\/button>/
  );
  assert.doesNotMatch(pendingTpHtml, /workshop-pending-tp/);

  openWorkshopStatusDialog(dialog as unknown as HTMLDialogElement, state);
  assert.match(dialog.innerHTML, /\+42 EXP/);

  const drawer = createMockDialog();
  renderDrawer(drawer as unknown as HTMLDialogElement, state, createUiState());
  assert.match(drawer.innerHTML, /本日\+42 EXP/);

  // リビルド消費EN軽減ハイライト（power_grid_surplus の rumor では付かず active で付く）
  const enNewsState = createDefaultState();
  enNewsState.inv.med_r1_base = 5;
  enNewsState.sold.med_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  enNewsState.news = 'power_grid_surplus';
  enNewsState.newsPhase = 'rumor';

  assert.doesNotMatch(renderWarehouseBodyHtml(enNewsState, false), /is-news-down/);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, enNewsState, 'med_r1_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /is-news-down/);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, enNewsState, 'med_r1_base', false);
  assert.doesNotMatch(dialog.innerHTML, /is-news-down/);

  enNewsState.newsPhase = 'active';
  assert.match(renderWarehouseBodyHtml(enNewsState, false), /class="is-news-down">9EN<\/span>/);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, enNewsState, 'med_r1_base', false, false);
  assert.match(dialog.innerHTML, /class="is-news-down">9EN<\/span>/);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, enNewsState, 'med_r1_base', false);
  assert.match(dialog.innerHTML, /is-news-down">9 EN/);
});

test('getUseActionButtonMeta: 全パターン(compact/menu・上限・翌日上限ボーナス・フォールバック)の文言とdisabledReasonを検証', () => {
  const state = createDefaultState();
  state.en = 40;

  const baseGad = getItem('gad_d2_base')!;
  const partialWithBonus = {
    ...baseGad,
    useEffect: { kind: 'charge_en' as const, enAmount: 50, nextDayMaxEnBonus: 20 },
  };
  const fallbackItem = { ...baseGad, useEffect: null };

  assert.deepEqual(getUseActionButtonMeta(state, partialWithBonus, 'charge_en', 'compact'), {
    label: '⚡ EN回復 +50・翌日上限+20',
    disabledReason: null,
  });
  assert.deepEqual(getUseActionButtonMeta(state, partialWithBonus, 'charge_en', 'menu'), {
    label: '⚡ EN回復 +50・翌日EN上限 +20',
    disabledReason: null,
  });
  assert.deepEqual(getUseActionButtonMeta(state, fallbackItem, 'charge_en', 'compact'), {
    label: '⚡ EN回復',
    disabledReason: null,
  });
  assert.deepEqual(getUseActionButtonMeta(state, fallbackItem, 'charge_en', 'menu'), {
    label: '⚡ EN回復',
    disabledReason: null,
  });
  assert.deepEqual(getUseActionButtonMeta(state, fallbackItem, 'boost_buzz', 'compact'), {
    label: '🍽 集客UP',
    disabledReason: null,
  });
  assert.deepEqual(getUseActionButtonMeta(state, fallbackItem, 'boost_buzz', 'menu'), {
    label: '🍽 集客UP',
    disabledReason: null,
  });

  // 上限時の disabledReason が維持されていること
  state.en = 100;
  assert.deepEqual(getUseActionButtonMeta(state, baseGad, 'charge_en', 'compact'), {
    label: '⚡ EN満タン',
    disabledReason: 'すでにエネルギーがMAXです',
  });
  assert.deepEqual(getUseActionButtonMeta(state, baseGad, 'charge_en', 'menu'), {
    label: '⚡ すでにEN満タン',
    disabledReason: 'すでにエネルギーがMAXです',
  });

  state.boomDaysLeft = 1;
  const foodFinal = getItem('food_r1_final')!;
  assert.deepEqual(getUseActionButtonMeta(state, foodFinal, 'boost_buzz', 'compact'), {
    label: '🍽 集客UP +30%',
    disabledReason: null,
  });
  assert.deepEqual(getUseActionButtonMeta(state, foodFinal, 'boost_buzz', 'menu'), {
    label: '🍽 当日集客UP +30%',
    disabledReason: null,
  });
  state.dayFoodBuff = { customerBonus: 80, buyProbBonus: 25 };
  assert.deepEqual(getUseActionButtonMeta(state, foodFinal, 'boost_buzz', 'compact'), {
    label: '🍽 集客上限',
    disabledReason: 'すでに本日の集客効果がMAXです',
  });
  assert.deepEqual(getUseActionButtonMeta(state, foodFinal, 'boost_buzz', 'menu'), {
    label: '🍽 店頭集客（本日上限）',
    disabledReason: 'すでに本日の集客効果がMAXです',
  });
  state.boomDaysLeft = 0;
  state.dayFoodBuff = null;

  state.dayMedBuff = { successBonus: 60 };
  const medFinal = getItem('med_r1_final')!;
  assert.deepEqual(getUseActionButtonMeta(state, medFinal, 'tune_success', 'compact'), {
    label: '🧪 成功率上限',
    disabledReason: 'すでにチューニング効果がMAXです',
  });
  assert.deepEqual(getUseActionButtonMeta(state, medFinal, 'tune_success', 'menu'), {
    label: '🧪 リビルド成功率（本日上限）',
    disabledReason: 'すでにチューニング効果がMAXです',
  });
});

test('ON/OFFトグルの単一ボタン化とアイテム詳細3択オーバーライド＆倉庫チップ表示を検証', () => {
  const toggleOnHtml = renderSegmentToggle({
    labelHtml: 'スキャナ',
    ariaLabel: '高精度スキャナ',
    action: 'toggle-facility',
    enabled: true,
    attrs: { 'data-id': 'scan' },
  });
  assert.match(toggleOnHtml, /<button[^>]*role="switch"/);
  assert.match(toggleOnHtml, /aria-label="高精度スキャナ"/);
  assert.match(toggleOnHtml, /aria-checked="true"/);
  assert.match(toggleOnHtml, /data-action="toggle-facility"/);
  assert.match(toggleOnHtml, /data-id="scan"/);
  assert.match(toggleOnHtml, /is-off[^>]*>OFF/);
  assert.match(toggleOnHtml, /is-on is-active[^>]*>ON/);

  const state = createDefaultState();
  state.inv = { food_r1_base: 2 };
  state.shelf[0] = { id: 'med_r1_base', q: 1 };
  const dialog = createMockDialog();

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /ドローン自動陳列/);
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.doesNotMatch(dialog.innerHTML, /ドローン自動陳列/);

  state.debt = 0;
  state.debtCleared = true;
  state.lv.drone = 1;

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.match(dialog.innerHTML, /role="group" aria-label="ドローン自動陳列"/);
  assert.match(dialog.innerHTML, /data-action="set-auto-shelf-override" data-id="food_r1_base" data-mode="auto" aria-pressed="true">ルール<\/button>/);
  assert.match(
    dialog.innerHTML,
    /data-action="set-auto-shelf-override" data-id="food_r1_base" data-mode="lock" aria-pressed="false">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?しない<\/button>/
  );
  assert.match(
    dialog.innerHTML,
    /data-action="set-auto-shelf-override" data-id="food_r1_base" data-mode="allow" aria-pressed="false">[\s\S]*?data-icon="lock-simple-open-fill"[\s\S]*?OK<\/button>/
  );
  assert.match(dialog.innerHTML, /ドローン陳列ルールに従います/);
  assert.doesNotMatch(renderWarehouseBodyHtml(state, false), /is-shelf-lock|is-shelf-allow/);

  assert.equal(setAutoShelfOverride(state, 'food_r1_base', 'lock').ok, true);
  const lockWarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(
    lockWarehouseHtml,
    /<span class="status-chip is-icon-only is-shelf-lock" role="img" aria-label="自動陳列しない（個別）" title="自動陳列しない（個別）">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );
  assert.doesNotMatch(lockWarehouseHtml, />[^<]*(?:自動陳列しない|自動陳列OK)[^<]*</);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.match(
    dialog.innerHTML,
    /data-mode="lock" aria-pressed="true">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?しない<\/button>/
  );
  assert.match(dialog.innerHTML, /ルールに関わらずドローンで自動陳列しません/);

  assert.equal(setAutoShelfOverride(state, 'food_r1_base', 'allow').ok, true);
  const allowWarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(
    allowWarehouseHtml,
    /<span class="status-chip is-icon-only is-shelf-allow" role="img" aria-label="自動陳列OK" title="自動陳列OK">[\s\S]*?data-icon="lock-simple-open-fill"[\s\S]*?<\/span>/
  );
  assert.doesNotMatch(allowWarehouseHtml, />[^<]*(?:自動陳列しない|自動陳列OK)[^<]*</);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.match(
    dialog.innerHTML,
    /data-mode="allow" aria-pressed="true">[\s\S]*?data-icon="lock-simple-open-fill"[\s\S]*?OK<\/button>/
  );
  assert.match(dialog.innerHTML, /ルール対象でも例外としてドローンで自動陳列します/);

  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.match(dialog.innerHTML, /role="group" aria-label="ドローン自動陳列"/);
  assert.match(dialog.innerHTML, /data-action="set-auto-shelf-override" data-id="med_r1_base" data-mode="auto" aria-pressed="true"/);

  assert.equal(setAutoShelfOverride(state, 'med_r1_base', 'lock').ok, true);
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.match(
    dialog.innerHTML,
    /data-mode="lock" aria-pressed="true">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?しない<\/button>/
  );
});

test('ドローン陳列ルール: 倉庫ボタン・ルール設定ダイアログ・3種チップ・Lv0非表示を検証', () => {
  const dialog = createMockDialog();

  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.inv = {
    food_r1_mid: 3, // 未納品ゲートパーツ（ルール対象）
    med_r1_base: 2, // 通常素材
  };
  state.shelf[0] = { id: 'gad_r1_mid', q: 1 }; // 未納品ゲートパーツ（棚上）

  // ドローンLv0: 設定ボタン・自動陳列しないチップ・メニュー注記は出ない
  const lv0WarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.doesNotMatch(lv0WarehouseHtml, /data-action="open-drone-protect-modal"/);
  assert.doesNotMatch(lv0WarehouseHtml, /is-auto-protect|is-shelf-lock|is-shelf-allow|自動陳列しない|自動陳列OK/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_mid', false, false);
  assert.doesNotMatch(dialog.innerHTML, /現在はルールにより自動陳列しません/);
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.doesNotMatch(dialog.innerHTML, /現在はルールにより自動陳列しません/);

  // ドローンLv1: 倉庫上部ボタン表示（サマリ付）、🔒自動陳列しない(アイコン専用)表示、メニューに理由付き注記表示
  state.lv.drone = 1;
  const lv1DefaultWarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(lv1DefaultWarehouseHtml, /data-action="open-drone-protect-modal"/);
  assert.match(lv1DefaultWarehouseHtml, /data-icon="gear-six"[\s\S]*?ドローン陳列ルール設定/);
  assert.match(lv1DefaultWarehouseHtml, /納品パーツ \/ リビルド\(効率化済\)/);
  assert.match(
    lv1DefaultWarehouseHtml,
    /<span class="status-chip is-icon-only is-auto-protect" role="img" aria-label="自動陳列しない" title="自動陳列しない">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );
  assert.equal((lv1DefaultWarehouseHtml.match(/is-auto-protect/g) ?? []).length, 1);
  assert.doesNotMatch(lv1DefaultWarehouseHtml, />[^<]*(?:自動陳列しない|自動陳列OK)[^<]*</);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_mid', false, false);
  assert.match(dialog.innerHTML, /現在はルールにより自動陳列しません（納品パーツ）/);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, false);
  assert.match(dialog.innerHTML, /ドローン陳列ルールに従います/);
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.match(dialog.innerHTML, /現在はルールにより自動陳列しません（納品パーツ）/);

  // 3種チップ同時確認: food_r1_mid(ルール対象), med_r1_base(lock), gad_r1_base(100個到達・allow)
  state.inv.gad_r1_base = 2;
  state.sold.gad_r1_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(setAutoShelfOverride(state, 'med_r1_base', 'lock').ok, true);
  assert.equal(setAutoShelfOverride(state, 'gad_r1_base', 'allow').ok, true);
  const threeChipsHtml = renderWarehouseBodyHtml(state, false);
  assert.match(threeChipsHtml, /納品パーツ \/ リビルド\(効率化済\) ・ 個別2件/);
  assert.match(
    threeChipsHtml,
    /<span class="status-chip is-icon-only is-auto-protect" role="img" aria-label="自動陳列しない" title="自動陳列しない">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );
  assert.match(
    threeChipsHtml,
    /<span class="status-chip is-icon-only is-shelf-lock" role="img" aria-label="自動陳列しない（個別）" title="自動陳列しない（個別）">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );
  assert.match(
    threeChipsHtml,
    /<span class="status-chip is-icon-only is-shelf-allow" role="img" aria-label="自動陳列OK" title="自動陳列OK">[\s\S]*?data-icon="lock-simple-open-fill"[\s\S]*?<\/span>/
  );
  assert.equal((threeChipsHtml.match(/is-auto-protect/g) ?? []).length, 1);
  assert.equal((threeChipsHtml.match(/is-shelf-lock/g) ?? []).length, 1);
  assert.equal((threeChipsHtml.match(/is-shelf-allow/g) ?? []).length, 1);
  assert.doesNotMatch(threeChipsHtml, />[^<]*(?:自動陳列しない|自動陳列OK)[^<]*</);

  // openDroneProtectDialog: ルール2項目、倉庫ルール対象プレビュー（所持品のみ）、個別設定一覧、Undo/Redoバー
  openDroneProtectDialog(dialog as unknown as HTMLDialogElement, state);
  assert.equal(dialog.open, true);
  assert.equal(dialog.dataset.droneProtectModal, '1');
  assert.match(dialog.innerHTML, /data-icon="gear-six"[\s\S]*?ドローン陳列ルール設定/);
  assert.match(dialog.innerHTML, /role="group" aria-label="陳列ルール履歴操作"/);
  assert.match(
    dialog.innerHTML,
    /<button[^>]*data-action="undo-drone-rules"[^>]*title="元に戻す \(Ctrl\+Z\)"[^>]*disabled>↶ 元に戻す<\/button>/
  );
  assert.match(
    dialog.innerHTML,
    /<button[^>]*data-action="redo-drone-rules"[^>]*title="やり直す \(Ctrl\+Y\)"[^>]*disabled>↷ やり直す<\/button>/
  );
  assert.doesNotMatch(dialog.innerHTML, /data-action="(?:undo|redo)-drone-rules"[^>]*aria-pressed/);
  assert.match(dialog.innerHTML, /自動陳列しないルール/);
  assert.match(dialog.innerHTML, /未納品のゲート改修パーツ/);
  assert.match(dialog.innerHTML, /リビルド可能なアイテム全般/);
  assert.doesNotMatch(dialog.innerHTML, /納品パーツの加工元素材/);
  assert.match(dialog.innerHTML, /data-action="set-drone-protect-gate-parts" data-value="on" aria-pressed="true"/);
  assert.match(dialog.innerHTML, /data-action="set-drone-protect-rebuildable" data-value="efficient" aria-pressed="true"/);
  assert.match(dialog.innerHTML, /現在ルールで自動陳列しない在庫（1種）/);
  assert.match(dialog.innerHTML, /港の焼きクラッカー/);
  assert.match(dialog.innerHTML, /data-action="set-auto-shelf-override" data-id="food_r1_mid" data-mode="allow">陳列OKにする/);
  assert.doesNotMatch(dialog.innerHTML, /再生パワーパック/); // 棚上(倉庫外)の gad_r1_mid はプレビューに出ない
  assert.match(dialog.innerHTML, /個別設定中のアイテム（2種）/);
  assert.match(
    dialog.innerHTML,
    /is-shelf-lock[^>]*>[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?自動陳列しない（個別）</
  );
  assert.match(
    dialog.innerHTML,
    /is-shelf-allow[^>]*>[\s\S]*?data-icon="lock-simple-open-fill"[\s\S]*?自動陳列OK</
  );
  assert.match(dialog.innerHTML, /data-action="set-auto-shelf-override" data-id="med_r1_base" data-mode="auto">ルールに戻す/);

  // historyCounts 指定時: Undo/Redo ボタンが両方有効になり件数・title・aria-pressed非付与が反映される
  openDroneProtectDialog(dialog as unknown as HTMLDialogElement, state, {
    undoCount: 2,
    redoCount: 1,
    nextUndoLabel: '未納品ゲートパーツ保護をOFF',
    nextRedoLabel: 'リビルド保護を解放済',
  });
  assert.match(
    dialog.innerHTML,
    /<button[^>]*data-action="undo-drone-rules"[^>]*title="元に戻す: 未納品ゲートパーツ保護をOFF \(Ctrl\+Z\)">↶ 元に戻す \(2\)<\/button>/
  );
  assert.match(
    dialog.innerHTML,
    /<button[^>]*data-action="redo-drone-rules"[^>]*title="やり直す: リビルド保護を解放済 \(Ctrl\+Y\)">↷ やり直す \(1\)<\/button>/
  );
  assert.doesNotMatch(dialog.innerHTML, /data-action="undo-drone-rules"[^>]*disabled/);
  assert.doesNotMatch(dialog.innerHTML, /data-action="redo-drone-rules"[^>]*disabled/);
  assert.doesNotMatch(dialog.innerHTML, /data-action="(?:undo|redo)-drone-rules"[^>]*aria-pressed/);

  // ルールをすべてOFF＋個別解除でサマリと0件案内が更新される
  assert.equal(setDroneProtectGateParts(state, false).ok, true);
  assert.equal(setDroneProtectRebuildable(state, 'off').ok, true);
  assert.equal(setAutoShelfOverride(state, 'med_r1_base', 'auto').ok, true);
  assert.equal(setAutoShelfOverride(state, 'gad_r1_base', 'auto').ok, true);
  openDroneProtectDialog(dialog as unknown as HTMLDialogElement, state);
  assert.match(dialog.innerHTML, /現在ルールで自動陳列しない在庫（0種）/);
  assert.match(dialog.innerHTML, /現在、倉庫でルールにより自動陳列しない在庫はありません/);
  assert.match(dialog.innerHTML, /個別設定中のアイテム（0種）/);
  assert.match(dialog.innerHTML, /個別に設定しているアイテムはありません/);

  const allOffWarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(allOffWarehouseHtml, /ルールなし/);
  assert.doesNotMatch(allOffWarehouseHtml, /is-auto-protect|is-shelf-lock|is-shelf-allow|自動陳列しない|自動陳列OK/);
});

// ===========================================================================
// 4. 朝補充チップ・リビルド素材軽減動的表示・倉庫並び順＆整頓
// ===========================================================================
test('朝補充チップ: 未解禁は非表示、解禁済みOFFは朝OFF、解禁済みONは図鑑で朝ON・棚と倉庫で目標数付き表示', () => {
  const uiState = createUiState();

  const lockedState = createDefaultState();
  lockedState.disc = { food_r1_base: 1 };
  lockedState.sold = { food_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold - 1 };
  lockedState.shelf[0] = { id: 'food_r1_base', q: 3 };
  lockedState.inv = { food_r1_base: 2 };

  for (const html of [
    renderDexViewHtml(lockedState, uiState),
    renderShelfSlotsHtml(lockedState, uiState),
    renderWarehouseBodyHtml(lockedState, false),
  ]) {
    assert.doesNotMatch(html, /朝OFF/);
    assert.doesNotMatch(html, /朝ON/);
    assert.doesNotMatch(html, /status-chip is-auto/);
  }

  const offState = createDefaultState();
  offState.disc = { food_r1_base: 1 };
  offState.sold = { food_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold };
  offState.autoMorning = { food_r1_base: false };
  offState.shelf[0] = { id: 'food_r1_base', q: 3 };
  offState.inv = { food_r1_base: 2 };

  for (const html of [
    renderDexViewHtml(offState, uiState),
    renderShelfSlotsHtml(offState, uiState),
    renderWarehouseBodyHtml(offState, false),
  ]) {
    assert.match(html, /is-auto-off[^>]*>朝OFF/);
    assert.doesNotMatch(html, /class="status-chip is-auto">朝/);
  }

  const onState = createDefaultState();
  onState.disc = { food_r1_base: 1 };
  onState.sold = { food_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold };
  onState.autoMorning = { food_r1_base: true };
  onState.autoMorningQty = { food_r1_base: 12 };
  onState.shelf[0] = { id: 'food_r1_base', q: 3 };
  onState.inv = { food_r1_base: 2 };

  const onDexHtml = renderDexViewHtml(onState, uiState);
  const onShelfHtml = renderShelfSlotsHtml(onState, uiState);
  const onWarehouseHtml = renderWarehouseBodyHtml(onState, false);

  assert.match(onDexHtml, /is-auto[^>]*>朝ON/);
  assert.doesNotMatch(onDexHtml, /朝OFF/);
  assert.match(onShelfHtml, /is-auto[^>]*>朝12/);
  assert.doesNotMatch(onShelfHtml, /朝OFF/);
  assert.match(onWarehouseHtml, /is-auto[^>]*>朝12/);
  assert.doesNotMatch(onWarehouseHtml, /朝OFF/);
});

test('店頭カードレイアウト: ステータス／マイルストーンラベルが右側チップ枠(.slot-auto-chips)に配置される', () => {
  const uiState = createUiState();

  // 1) 未解放時 (sold=0): 「朝補充あと25個」が倉庫・陳列棚ともに右側 .slot-auto-chips に入り、stats枠には入らない
  const initialState = createDefaultState();
  initialState.inv = { food_r1_base: 2 };
  initialState.sold = { food_r1_base: 0 };
  initialState.shelf[0] = { id: 'food_r1_base', q: 3 };

  const initialWarehouseHtml = renderWarehouseBodyHtml(initialState, false);
  const initialWarehouseMeta = initialWarehouseHtml.match(
    /<div class="card-meta-line">\s*<div class="card-meta-stats">([\s\S]*?)<\/div>\s*<div class="slot-auto-chips">([\s\S]*?)<\/div>\s*<\/div>/
  );
  assert.ok(initialWarehouseMeta, '倉庫カードの .card-meta-line に .card-meta-stats と .slot-auto-chips がある');
  assert.doesNotMatch(initialWarehouseMeta[1], /朝補充あと|rebuild-remain-tag/);
  assert.match(initialWarehouseMeta[2], /rebuild-remain-tag[^>]*>朝補充あと25個<\/span>/);

  const initialShelfHtml = renderShelfSlotsHtml(initialState, uiState);
  const initialShelfMeta = initialShelfHtml.match(
    /<div class="slot-meta">\s*<div class="slot-stats">([\s\S]*?)<\/div>\s*<div class="slot-auto-chips">([\s\S]*?)<\/div>\s*<\/div>/
  );
  assert.ok(initialShelfMeta, '陳列棚カードの .slot-meta に .slot-stats と .slot-auto-chips がある');
  assert.doesNotMatch(initialShelfMeta[1], /朝補充あと|rebuild-remain-tag/);
  assert.match(initialShelfMeta[2], /rebuild-remain-tag[^>]*>朝補充あと25個<\/span>/);

  // 2) 朝補充解放時 (sold=25, OFF): 「朝OFF」「リビルドあと25個」が右側 .slot-auto-chips に配置される
  const unlockedOffState = createDefaultState();
  unlockedOffState.inv = { food_r1_base: 2 };
  unlockedOffState.sold = { food_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold };
  unlockedOffState.autoMorning = { food_r1_base: false };
  unlockedOffState.shelf[0] = { id: 'food_r1_base', q: 3 };

  const offWarehouseMeta = renderWarehouseBodyHtml(unlockedOffState, false).match(
    /<div class="card-meta-line">\s*<div class="card-meta-stats">([\s\S]*?)<\/div>\s*<div class="slot-auto-chips">([\s\S]*?)<\/div>\s*<\/div>/
  );
  assert.ok(offWarehouseMeta);
  assert.doesNotMatch(offWarehouseMeta[1], /朝OFF|リビルドあと|rebuild-remain-tag/);
  assert.match(offWarehouseMeta[2], /is-auto-off[^>]*>朝OFF<\/span>/);
  assert.match(offWarehouseMeta[2], /rebuild-remain-tag[^>]*>リビルドあと25個<\/span>/);

  // 3) 朝補充ON + リビルド解放時 (sold=50, ON デフォルト20): 「朝20」「効率化あと50個」が右側 .slot-auto-chips に配置される
  const unlockedOnState = createDefaultState();
  unlockedOnState.inv = { food_r1_base: 2 };
  unlockedOnState.sold = { food_r1_base: SUPPLY_CONFIG.rebuildUnlockSold };
  unlockedOnState.autoMorning = { food_r1_base: true };
  unlockedOnState.shelf[0] = { id: 'food_r1_base', q: 3 };

  const onWarehouseMeta = renderWarehouseBodyHtml(unlockedOnState, false).match(
    /<div class="card-meta-line">\s*<div class="card-meta-stats">([\s\S]*?)<\/div>\s*<div class="slot-auto-chips">([\s\S]*?)<\/div>\s*<\/div>/
  );
  assert.ok(onWarehouseMeta);
  assert.doesNotMatch(onWarehouseMeta[1], /朝20|効率化あと|rebuild-remain-tag/);
  assert.match(onWarehouseMeta[2], /is-auto[^>]*>朝20<\/span>/);
  assert.match(onWarehouseMeta[2], /rebuild-remain-tag[^>]*>効率化あと50個<\/span>/);

  const onShelfMeta = renderShelfSlotsHtml(unlockedOnState, uiState).match(
    /<div class="slot-meta">\s*<div class="slot-stats">([\s\S]*?)<\/div>\s*<div class="slot-auto-chips">([\s\S]*?)<\/div>\s*<\/div>/
  );
  assert.ok(onShelfMeta);
  assert.doesNotMatch(onShelfMeta[1], /朝20|効率化あと|rebuild-remain-tag/);
  assert.match(onShelfMeta[2], /is-auto[^>]*>朝20<\/span>/);
  assert.match(onShelfMeta[2], /rebuild-remain-tag[^>]*>効率化あと50個<\/span>/);
});

test('リビルド必要素材軽減の動的表示 & 倉庫並び順・整頓ボタン・openPickDialog候補順', () => {
  const dialog = createMockDialog();

  const state = createDefaultState();
  state.inv = { food_r2_base: 5 };
  state.sold.food_r2_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;

  const warehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(warehouseHtml, /消費 2個/);
  assert.match(warehouseHtml, /あと200個販売で消費1個化/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false, false);
  assert.match(dialog.innerHTML, /消費 2個/);
  assert.match(dialog.innerHTML, /あと200個販売で消費1個化/);

  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false);
  assert.match(dialog.innerHTML, /消費1個化まで/);
  assert.match(dialog.innerHTML, /あと 200 個販売/);

  state.workshopLevel = 10;
  const minWarehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(minWarehouseHtml, /消費 1個/);
  assert.doesNotMatch(minWarehouseHtml, /販売で消費/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /販売で消費/);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false);
  assert.doesNotMatch(dialog.innerHTML, /個化まで/);

  // 倉庫並び順＆整頓ボタン＆openPickDialog候補順
  const sortState = createDefaultState();
  assert.match(renderWarehouseBodyHtml(sortState, false), /data-action="sort-warehouse"\s*disabled/);
  sortState.inv = { arm_r1_base: 2 };
  assert.match(renderWarehouseBodyHtml(sortState, false), /data-action="sort-warehouse"\s*disabled/);

  sortState.inv = { arm_r1_base: 2, food_r1_base: 3 };
  const unsortedHtml = renderWarehouseBodyHtml(sortState, false);
  assert.match(unsortedHtml, /data-action="sort-warehouse">整頓/);
  assert.ok(unsortedHtml.indexOf('data-id="arm_r1_base"') < unsortedHtml.indexOf('data-id="food_r1_base"'));

  openPickDialog(dialog as unknown as HTMLDialogElement, sortState, 0);
  assert.ok(dialog.innerHTML.indexOf('data-id="arm_r1_base"') < dialog.innerHTML.indexOf('data-id="food_r1_base"'));

  assert.equal(sortWarehouseInventory(sortState).ok, true);
  const sortedHtml = renderWarehouseBodyHtml(sortState, false);
  assert.ok(sortedHtml.indexOf('data-id="food_r1_base"') < sortedHtml.indexOf('data-id="arm_r1_base"'));

  openPickDialog(dialog as unknown as HTMLDialogElement, sortState, 0);
  assert.ok(dialog.innerHTML.indexOf('data-id="food_r1_base"') < dialog.innerHTML.indexOf('data-id="arm_r1_base"'));
});

// ===========================================================================
// 5. 棚・倉庫メニュー統一＆戻り導線・モーダル再描画スクロール維持・ドロワー
// ===========================================================================
test('棚・倉庫メニューモーダル統一構造・二次モーダル戻り導線・在庫0表示・カード表示', () => {
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.disc.med_r1_base = 1;
  state.sold.food_r1_base = 300;
  state.sold.med_r1_base = 60;
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  state.inv = { med_r1_base: 4 };
  state.autoRealtime.food_r1_base = true;
  state.autoRealtimeQty.food_r1_base = 8;
  state.news = 'interstellar_virus';
  state.newsPhase = 'active';
  state.newsDaysLeft = 2;

  const dialog = createMockDialog();

  // 1) 棚メニュー
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.match(dialog.innerHTML, /#1/);
  assert.match(dialog.innerHTML, /売値/);
  assert.match(dialog.innerHTML, /棚在庫/);
  assert.match(dialog.innerHTML, /累計販売/);
  assert.match(dialog.innerHTML, /dialog-metric-footer is-completed">★ 解析完了（卸解放済み）/);
  assert.match(dialog.innerHTML, /リビルド/);
  assert.match(dialog.innerHTML, /detail-section-meta">残EN <span class="detail-section-meta-val">100<\/span>/);
  assert.match(dialog.innerHTML, /data-action="shelf-rebuild"[^>]*data-id="food_r1_base"[^>]*data-slot="0"/);
  assert.match(dialog.innerHTML, /class="btn-sm shelf-rebuild-detail-btn" data-action="open-rebuild" data-id="food_r1_base"[^>]*data-return-menu="shelf:0"[^>]*>詳細<\/button>/);
  assert.doesNotMatch(dialog.innerHTML, /リビルド詳細（成果物・確率）/);
  assert.match(dialog.innerHTML, /自動補充設定/);
  assert.match(dialog.innerHTML, /shelf-auto-morning/);
  assert.match(dialog.innerHTML, /menu-modal-actions-pair[\s\S]*?data-action="open-dex-detail"[^>]*data-id="food_r1_base"[^>]*data-return-menu="shelf:0"[^>]*>図鑑詳細<\/button>/);
  assert.match(dialog.innerHTML, /data-action="shelf-menu-pick"[^>]*data-slot="0"[^>]*>商品を変更/);
  assert.match(dialog.innerHTML, /data-action="remove-slot"[^>]*data-slot="0"[^>]*data-return-menu="shelf:0"/);

  // 2) 倉庫メニュー（売値矢印付き・空き棚あり -> 棚に陳列）
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, false);
  assert.match(dialog.innerHTML, /売値/);
  assert.match(dialog.innerHTML, /CR[\s\S]*?price-up[^>]*>▲/);
  assert.match(dialog.innerHTML, /倉庫在庫/);
  assert.match(dialog.innerHTML, /累計販売/);
  assert.match(dialog.innerHTML, /リビルド効率化（素材-1個）まであと40個/);
  assert.match(dialog.innerHTML, /リビルド/);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-rebuild"[^>]*data-id="med_r1_base"/);
  assert.match(dialog.innerHTML, /class="btn-sm shelf-rebuild-detail-btn" data-action="open-rebuild" data-id="med_r1_base"[^>]*data-return-menu="warehouse:med_r1_base"[^>]*>詳細<\/button>/);
  assert.doesNotMatch(dialog.innerHTML, /リビルド詳細（成果物・確率）/);
  assert.match(dialog.innerHTML, /自動補充設定/);
  assert.match(dialog.innerHTML, /warehouse-auto-morning/);
  assert.match(dialog.innerHTML, /menu-modal-actions-pair[\s\S]*?data-action="open-dex-detail"[^>]*data-id="med_r1_base"[^>]*data-return-menu="warehouse:med_r1_base"[^>]*>図鑑詳細<\/button>/);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock"[^>]*data-id="med_r1_base"[^>]*>棚に陳列/);
  assert.match(dialog.innerHTML, /data-action="confirm-discard-dialog"[^>]*data-id="med_r1_base"[^>]*data-return-menu="warehouse:med_r1_base"/);

  // 一時停止中は配置可・営業中は無効
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', true, true);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock"[^>]*data-id="med_r1_base"[^>]*>棚に陳列/);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', true, false);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock"[^>]*data-id="med_r1_base"[^>]*disabled/);

  // 満棚時は「棚と入れ替え」
  for (let i = 0; i < state.shelf.length; i += 1) {
    state.shelf[i] = { id: 'food_r1_base', q: 1 };
  }
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, false);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock"[^>]*data-id="med_r1_base"[^>]*>棚と入れ替え/);

  // 3) 二次モーダル戻り導線（指定あり/なし）
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, 'warehouse:med_r1_base');
  assert.equal(dialog.dataset.returnMenu, 'warehouse:med_r1_base');
  assert.match(
    dialog.innerHTML,
    /data-action="return-to-menu"[^>]*data-return-menu="warehouse:med_r1_base"[^>]*>[\s\S]*?data-icon="arrow-left"[\s\S]*?メニューに戻る/
  );
  assert.match(dialog.innerHTML, /autofocus[^>]*>閉じる/);

  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false);
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);

  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, 'shelf:0');
  assert.equal(dialog.dataset.returnMenu, 'shelf:0');
  assert.match(
    dialog.innerHTML,
    /data-action="return-to-menu"[^>]*data-return-menu="shelf:0"[^>]*>[\s\S]*?data-icon="arrow-left"[\s\S]*?メニューに戻る/
  );

  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);

  openDiscardInventoryConfirmDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', 'warehouse:med_r1_base');
  assert.equal(dialog.dataset.returnMenu, 'warehouse:med_r1_base');
  assert.match(dialog.innerHTML, /data-action="return-to-menu"[^>]*data-return-menu="warehouse:med_r1_base"[^>]*autofocus[^>]*>キャンセル/);

  openDiscardInventoryConfirmDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base');
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);
  assert.match(dialog.innerHTML, /method="dialog"/);
  assert.match(dialog.innerHTML, /autofocus[^>]*>キャンセル/);

  openDiscardShelfConfirmDialog(dialog as unknown as HTMLDialogElement, state, 0, 'shelf:0');
  assert.equal(dialog.dataset.returnMenu, 'shelf:0');
  assert.match(dialog.innerHTML, /data-action="return-to-menu"[^>]*data-return-menu="shelf:0"[^>]*autofocus[^>]*>キャンセル/);

  openDiscardShelfConfirmDialog(dialog as unknown as HTMLDialogElement, state, 0);
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);

  // 4) 倉庫カード表面: 売値（変動矢印付き）と随時補充チップ表示
  state.inv.food_r1_base = 3;
  const warehouseHtml = renderWarehouseBodyHtml(state, false);
  assert.match(warehouseHtml, /card-meta-line[\s\S]*?CR[\s\S]*?price-up[^>]*>▲/);
  assert.match(warehouseHtml, /slot-auto-chips[\s\S]*?随時8/);

  // 5) 在庫0の倉庫枠（自動補充ON）が is-zero-stock と ×0 付きで描画され、メニューに撤去ボタンがある
  const zeroState = createDefaultState();
  zeroState.sold.food_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  zeroState.autoMorning.food_r1_base = true;
  zeroState.inv = { food_r1_base: 0 };

  const zeroWarehouseHtml = renderWarehouseBodyHtml(zeroState, false);
  assert.match(zeroWarehouseHtml, /枠 1\/8/);
  assert.match(zeroWarehouseHtml, /is-zero-stock/);
  assert.match(zeroWarehouseHtml, /qty-zero[^>]*>×0/);
  assert.doesNotMatch(zeroWarehouseHtml, /倉庫は空です/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, zeroState, 'food_r1_base', false, false);
  assert.match(dialog.innerHTML, /倉庫在庫[\s\S]*?0 個/);
  assert.match(dialog.innerHTML, /data-action="confirm-discard-dialog"[^>]*data-id="food_r1_base"[^>]*>撤去/);

  // A-14: 在庫0の「使う」対象アイテムでも、倉庫カードとモーダル双方で「使う」セクションが disabled + title で残る
  zeroState.sold.food_r1_final = SUPPLY_CONFIG.autoMorningUnlockSold;
  zeroState.autoMorning.food_r1_final = true;
  zeroState.inv = { food_r1_final: 0 };

  const zeroUseWarehouseHtml = renderWarehouseBodyHtml(zeroState, false);
  assert.match(
    zeroUseWarehouseHtml,
    /data-action="use-item" data-id="food_r1_final" data-use-kind="boost_buzz"[^>]*title="在庫がありません"[^>]*disabled/
  );
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, zeroState, 'food_r1_final', false, false);
  assert.match(dialog.innerHTML, /「使う」アクション/);
  assert.match(
    dialog.innerHTML,
    /data-action="use-item" data-id="food_r1_final" data-use-kind="boost_buzz"[^>]*title="在庫がありません"[^>]*disabled/
  );

  // 棚在庫0かつ倉庫在庫0なら棚メニューでも disabled、倉庫在庫ありなら有効
  zeroState.inv = {};
  zeroState.shelf[0] = { id: 'food_r1_final', q: 0 };
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, zeroState, 0, false, false);
  assert.match(
    dialog.innerHTML,
    /data-action="use-item" data-id="food_r1_final" data-use-kind="boost_buzz"[^>]*title="在庫がありません"[^>]*disabled/
  );
  zeroState.inv = { food_r1_final: 1 };
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, zeroState, 0, false, false);
  assert.match(
    dialog.innerHTML,
    /data-action="use-item" data-id="food_r1_final" data-use-kind="boost_buzz"(?![^>]*disabled)[^>]*>/
  );
});

test('モーダル再描画時のdialog-bodyスクロール維持・3段固定フレームとドロワーautofocus/scrollTop制御', () => {
  // 1) モーダル再描画時の .dialog-body スクロール維持（別モーダル遷移でリセット）& 3段フレーム検証
  const dialogState = createMockDialog({ withInnerScroll: true });
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.inv = { food_r1_base: 2 };

  openWarehouseMenuDialog(dialogState as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.equal(dialogState.open, true);
  assert.match(
    dialogState.innerHTML,
    /<header class="dialog-head">[\s\S]*?<form method="dialog" class="dialog-head-close-form">[\s\S]*?<button type="submit" class="btn-sm dialog-close-btn" aria-label="閉じる">[\s\S]*?data-icon="x"[\s\S]*?<\/button>[\s\S]*?<\/header>/
  );
  assert.doesNotMatch(
    dialogState.innerHTML,
    /<button[^>]*dialog-close-btn[^>]*autofocus/
  );
  assert.match(dialogState.innerHTML, /<div class="dialog-body">[\s\S]*?<\/div>\s*<footer class="dialog-footer">/);
  assert.match(dialogState.innerHTML, /<footer class="dialog-footer">[\s\S]*?<form method="dialog" class="dialog-close-form">[\s\S]*?autofocus[^>]*>閉じる<\/button>/);
  dialogState.innerMock!.scrollTop = 185;

  openWarehouseMenuDialog(dialogState as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.equal(dialogState.innerMock!.scrollTop, 185);

  openDexDetailDialog(dialogState as unknown as HTMLDialogElement, state, 'food_r1_base', false, 'warehouse:food_r1_base');
  assert.equal(dialogState.innerMock!.scrollTop, 0);

  // 確認モーダルでも .dialog-head の右上 ✕・.dialog-body・.dialog-footer が出力される
  openDiscardInventoryConfirmDialog(dialogState as unknown as HTMLDialogElement, state, 'food_r1_base');
  assert.equal(dialogState.innerMock!.scrollTop, 0);
  assert.match(
    dialogState.innerHTML,
    /<header class="dialog-head">[\s\S]*?<form method="dialog" class="dialog-head-close-form">[\s\S]*?aria-label="閉じる">[\s\S]*?data-icon="x"[\s\S]*?<\/button>[\s\S]*?<\/header>/
  );
  assert.doesNotMatch(dialogState.innerHTML, /<button[^>]*dialog-close-btn[^>]*autofocus/);
  assert.match(dialogState.innerHTML, /<div class="dialog-body">[\s\S]*?<\/div>\s*<footer class="dialog-footer">/);
  assert.match(
    dialogState.innerHTML,
    /<footer class="dialog-footer">[\s\S]*?class="dialog-confirm-actions"[\s\S]*?autofocus>キャンセル<\/button>/
  );

  state.debt = 0;
  state.debtCleared = true;
  state.lv.drone = 1;
  openDroneProtectDialog(dialogState as unknown as HTMLDialogElement, state);
  assert.equal(dialogState.innerMock!.scrollTop, 0);
  dialogState.innerMock!.scrollTop = 140;
  openDroneProtectDialog(dialogState as unknown as HTMLDialogElement, state);
  assert.equal(dialogState.innerMock!.scrollTop, 140);

  // 2) ドロワー: 初回描画時のみ閉じるボタンに autofocus、オープン中再描画で .drawer-inner の scrollTop 保持
  const drawer = createMockDialog({ withInnerScroll: true });
  const uiState = createUiState();

  renderDrawer(drawer as unknown as HTMLDialogElement, state, uiState);
  assert.match(drawer.innerHTML, /aria-label="メニューを閉じる"[^>]*autofocus/);
  assert.equal(drawer.innerMock!.scrollTop, 0);

  drawer.open = true;
  drawer.innerMock!.scrollTop = 240;
  renderDrawer(drawer as unknown as HTMLDialogElement, state, createUiState({ resetArmed: true }));
  assert.equal(drawer.innerMock!.scrollTop, 240);
  assert.doesNotMatch(drawer.innerHTML, /aria-label="メニューを閉じる"[^>]*autofocus/);
  assert.match(drawer.innerHTML, /aria-label="メニューを閉じる"/);
  assert.match(drawer.innerHTML, /is-armed[^>]*data-action="reset"/);

  // 閉じてから再度開く場合はスクロール位置が先頭に戻る
  drawer.open = false;
  renderDrawer(drawer as unknown as HTMLDialogElement, state, uiState);
  assert.equal(drawer.innerMock!.scrollTop, 0);
});

test('U-2: 一時保管ドックの一括破棄・個別破棄で確認ダイアログが開き即破棄されないこと', () => {
  const infoDialog = createMockDialog();
  const state = createDefaultState();
  state.overflowDock = { food_g_base: 2, med_g_base: 3 };
  const runtime = createRuntimeState();
  const results: ActionResult[] = [];

  const ctx = {
    dom: {
      headerTop: createMockClassListTarget(),
      newsTicker: createMockClassListTarget(),
      prepTabs: createMockClassListTarget(),
      appMain: createMockClassListTarget(),
      opsDock: createMockClassListTarget(),
      opsBox: createMockClassListTarget(),
      navDrawer: createMockDialog(),
      infoDialog,
      pickDialog: createMockDialog(),
      fxLayer: createMockClassListTarget(),
      toast: createMockClassListTarget(),
      saveFile: {},
    },
    debugSession: { enabled: false, memoryOnly: false },
    state,
    runtime,
    uiState: createUiState(),
    pendingImportState: null,
    persistState() {},
    activateDebugMemoryMode() {},
    syncBodyClasses() {},
    renderAll() {},
    renderTickFrame() {},
    syncHeaderOnDrawerChange() {},
    scrollToTop() {},
    handleActionResult(res: ActionResult | null | undefined) {
      if (res) results.push(res);
    },
  } as unknown as AppContext;

  const dispatch = createClickActionDispatcher({
    ctx,
    fx: { showToast() {}, triggerMutationFlash() {}, spawnGateCelebrationFx() {} },
    modals: {
      showInfoDialog() {},
      maybeShowOpeningStory() {},
      async openLazyDebugDialog() {},
      async syncOpenInfoDialog() {},
      refreshOpenAutoDialog() {},
      isShelfMenuOpen: () => false,
      bindDialogListeners() {},
    },
    gameLoop: {
      beginStartBusinessDayFlow() {},
      startBusinessDayNow() {},
      togglePauseBusinessDay() {},
      setGameSpeed() {},
      skipCurrentBusinessDay() {},
    },
    save: {
      exportSave() {},
      triggerImportSave() {},
      confirmImportSave() {},
      handleReset() {},
    },
  } as unknown as ActionDeps);

  // 1) 個別破棄: discard-dock-item では即破棄されず確認モーダルが開く
  dispatch({ dataset: { action: 'discard-dock-item', id: 'food_g_base', qty: '2' } } as unknown as HTMLButtonElement);
  assert.equal(infoDialog.open, true);
  assert.deepEqual(state.overflowDock, { food_g_base: 2, med_g_base: 3 });
  assert.equal(results.length, 0);
  const foodName = getItem('food_g_base')!.name;
  assert.ok(
    infoDialog.innerHTML.includes(
      `一時保管ドックの『${foodName} ×2』を破棄しますか？破棄したアイテムは元に戻せません。`
    )
  );
  assert.match(
    infoDialog.innerHTML,
    /data-action="confirm-discard-dock-item" data-id="food_g_base" data-qty="2"/
  );

  // 確認OKで初めて破棄実行される
  dispatch({
    dataset: { action: 'confirm-discard-dock-item', id: 'food_g_base', qty: '2' },
  } as unknown as HTMLButtonElement);
  assert.equal(infoDialog.open, false);
  assert.deepEqual(state.overflowDock, { med_g_base: 3 });
  assert.equal(results.at(-1)?.ok, true);

  // 2) 一括破棄: discard-all-dock では即破棄されず確認モーダルが開く
  state.overflowDock = { food_g_base: 2, med_g_base: 3 };
  dispatch({ dataset: { action: 'discard-all-dock' } } as unknown as HTMLButtonElement);
  assert.equal(infoDialog.open, true);
  assert.deepEqual(state.overflowDock, { food_g_base: 2, med_g_base: 3 });
  assert.ok(
    infoDialog.innerHTML.includes(
      '一時保管ドックの未回収品（2種 / 計5個）をすべて破棄しますか？破棄したアイテムは元に戻せません。'
    )
  );
  assert.match(infoDialog.innerHTML, /data-action="confirm-discard-all-dock"/);

  // 確認OKで一括破棄実行される
  dispatch({ dataset: { action: 'confirm-discard-all-dock' } } as unknown as HTMLButtonElement);
  assert.equal(infoDialog.open, false);
  assert.deepEqual(state.overflowDock, {});
  assert.equal(results.at(-1)?.ok, true);
});

test('ドローン陳列ルール: クリックディスパッチャ経由で変更記録・Undo/Redo・ダイアログ再描画が動作する', async () => {
  const { createDroneRuleHistory, getDroneRuleHistoryCounts } = await import(
    '../src/engine/droneRuleHistory.ts'
  );
  const infoDialog = createMockDialog();
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.lv.drone = 1;
  state.inv = { food_r1_mid: 2 };
  const droneRuleHistory = createDroneRuleHistory();
  const results: ActionResult[] = [];

  const ctx = {
    dom: {
      headerTop: createMockClassListTarget(),
      newsTicker: createMockClassListTarget(),
      prepTabs: createMockClassListTarget(),
      appMain: createMockClassListTarget(),
      opsDock: createMockClassListTarget(),
      opsBox: createMockClassListTarget(),
      navDrawer: createMockDialog(),
      infoDialog,
      pickDialog: createMockDialog(),
      fxLayer: createMockClassListTarget(),
      toast: createMockClassListTarget(),
      saveFile: {},
    },
    debugSession: { enabled: false, memoryOnly: false },
    state,
    runtime: createRuntimeState(),
    uiState: createUiState(),
    droneRuleHistory,
    pendingImportState: null,
    persistState() {},
    activateDebugMemoryMode() {},
    syncBodyClasses() {},
    renderAll() {},
    renderTickFrame() {},
    syncHeaderOnDrawerChange() {},
    scrollToTop() {},
    handleActionResult(res: ActionResult | null | undefined) {
      if (res) results.push(res);
    },
  } as unknown as AppContext;

  const dispatch = createClickActionDispatcher({
    ctx,
    fx: { showToast() {}, triggerMutationFlash() {}, spawnGateCelebrationFx() {} },
    modals: {
      showInfoDialog() {},
      maybeShowOpeningStory() {},
      async openLazyDebugDialog() {},
      async syncOpenInfoDialog() {
        if (infoDialog.open) {
          openDroneProtectDialog(
            infoDialog as unknown as HTMLDialogElement,
            ctx.state,
            getDroneRuleHistoryCounts(ctx.droneRuleHistory)
          );
        }
      },
      refreshOpenAutoDialog() {},
      isShelfMenuOpen: () => false,
      bindDialogListeners() {},
    },
    gameLoop: {
      beginStartBusinessDayFlow() {},
      startBusinessDayNow() {},
      togglePauseBusinessDay() {},
      setGameSpeed() {},
      skipCurrentBusinessDay() {},
    },
    save: {
      exportSave() {},
      triggerImportSave() {},
      confirmImportSave() {},
      handleReset() {},
    },
  } as unknown as ActionDeps);

  dispatch({ dataset: { action: 'open-drone-protect-modal' } } as unknown as HTMLButtonElement);
  assert.equal(infoDialog.open, true);
  assert.match(infoDialog.innerHTML, /data-action="undo-drone-rules"[^>]*disabled/);

  dispatch({
    dataset: { action: 'set-drone-protect-gate-parts', value: 'off' },
  } as unknown as HTMLButtonElement);
  dispatch({
    dataset: { action: 'set-drone-protect-rebuildable', value: 'unlocked' },
  } as unknown as HTMLButtonElement);
  dispatch({
    dataset: { action: 'set-auto-shelf-override', id: 'food_r1_mid', mode: 'allow' },
  } as unknown as HTMLButtonElement);

  assert.equal(droneRuleHistory.past.length, 3);
  assert.equal(state.droneProtect.gateParts, false);
  assert.equal(state.droneProtect.rebuildable, 'unlocked');
  assert.equal(state.autoShelfOverride.food_r1_mid, 'allow');
  assert.match(infoDialog.innerHTML, /↶ 元に戻す \(3\)/);

  dispatch({ dataset: { action: 'undo-drone-rules' } } as unknown as HTMLButtonElement);
  assert.equal(state.autoShelfOverride.food_r1_mid, undefined);
  assert.match(results.at(-1)?.toast ?? '', /^元に戻しました: 「.+」を陳列OK$/);
  assert.match(infoDialog.innerHTML, /↶ 元に戻す \(2\)/);
  assert.match(infoDialog.innerHTML, /↷ やり直す \(1\)/);

  dispatch({ dataset: { action: 'redo-drone-rules' } } as unknown as HTMLButtonElement);
  assert.equal(state.autoShelfOverride.food_r1_mid, 'allow');
  assert.match(results.at(-1)?.toast ?? '', /^やり直しました: 「.+」を陳列OK$/);
});

test('A-5: executeActionResultはmodal後にtoastを表示し、初回分岐変異でもmutationフラッシュを呼ぶ', () => {
  // 1) modal と toast が両方ある場合: showInfoDialog が showToast より先に呼ばれる（Top Layer 最前面化）
  const callOrder: string[] = [];
  const toastCalls: Array<{ message: string; tone?: string }> = [];
  const flashCalls: Array<{ kind: string; itemId: string; slotIndex?: number }> = [];

  const state = createDefaultState();
  state.sold.med_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  state.inv.med_r1_base = 5;
  state.en = 50;
  const runtime = createRuntimeState();

  const ctx = {
    dom: {
      headerTop: createMockClassListTarget(),
      newsTicker: createMockClassListTarget(),
      prepTabs: createMockClassListTarget(),
      appMain: createMockClassListTarget(),
      opsDock: createMockClassListTarget(),
      opsBox: createMockClassListTarget(),
      navDrawer: createMockDialog(),
      infoDialog: createMockDialog(),
      pickDialog: createMockDialog(),
      fxLayer: createMockClassListTarget(),
      toast: createMockClassListTarget(),
      saveFile: {},
    },
    debugSession: { enabled: false, memoryOnly: false },
    state,
    runtime,
    uiState: createUiState(),
    pendingImportState: null,
    persistState() {
      callOrder.push('persistState');
    },
    activateDebugMemoryMode() {},
    syncBodyClasses() {},
    renderAll() {
      callOrder.push('renderAll');
    },
    renderTickFrame() {},
    syncHeaderOnDrawerChange() {},
    scrollToTop() {},
    handleActionResult(res: ActionResult | null | undefined, options?: { replaceModal?: boolean; toastTone?: 'default' | 'unlock' | 'mutation' }) {
      executeActionResult(
        {
          ctx,
          fx: fx as unknown as ActionDeps['fx'],
          modals: modals as unknown as ActionDeps['modals'],
        },
        res,
        options
      );
    },
  } as unknown as AppContext;

  const fx = {
    showToast(message: string, tone?: 'default' | 'unlock' | 'mutation') {
      callOrder.push('showToast');
      toastCalls.push({ message, tone });
    },
    triggerMutationFlash(kind: 'profit' | 'use' | 'key', itemId: string, slotIndex?: number) {
      flashCalls.push({ kind, itemId, slotIndex });
    },
    spawnGateCelebrationFx() {},
  };

  const modals = {
    showInfoDialog() {
      callOrder.push('showInfoDialog');
    },
    maybeShowOpeningStory() {},
    async openLazyDebugDialog() {},
    async syncOpenInfoDialog() {},
    refreshOpenAutoDialog() {},
    isShelfMenuOpen: () => false,
    bindDialogListeners() {},
  };

  executeActionResult(
    { ctx, fx: fx as unknown as ActionDeps['fx'], modals: modals as unknown as ActionDeps['modals'] },
    {
      ok: true,
      toast: '初変異！',
      modal: { title: '初変異の発生', lines: ['test'] },
    },
    { toastTone: 'mutation' }
  );

  assert.deepEqual(callOrder, ['persistState', 'renderAll', 'showInfoDialog', 'showToast']);
  assert.equal(toastCalls.at(-1)?.tone, 'mutation');

  // !result.ok（modalなし）でも showToast が呼ばれる
  callOrder.length = 0;
  executeActionResult(
    { ctx, fx: fx as unknown as ActionDeps['fx'], modals: modals as unknown as ActionDeps['modals'] },
    { ok: false, toast: '失敗しました' }
  );
  assert.deepEqual(callOrder, ['showToast']);

  // 2) 初回分岐変異（hasFinalMutation === false の med_r1_base）でも triggerMutationFlash が呼ばれる
  assert.equal(hasFinalMutation('med_r1_base'), false);
  const dispatch = createClickActionDispatcher({
    ctx,
    fx,
    modals,
    gameLoop: {
      beginStartBusinessDayFlow() {},
      startBusinessDayNow() {},
      togglePauseBusinessDay() {},
      setGameSpeed() {},
      skipCurrentBusinessDay() {},
    },
    save: {
      exportSave() {},
      triggerImportSave() {},
      confirmImportSave() {},
      handleReset() {},
    },
  } as unknown as ActionDeps);

  const prevRandom = Math.random;
  Math.random = () => 0.0001;
  try {
    callOrder.length = 0;
    dispatch({
      dataset: { action: 'rebuild', id: 'med_r1_base', count: '1' },
    } as unknown as HTMLButtonElement);
  } finally {
    Math.random = prevRandom;
  }

  assert.equal(flashCalls.length, 1);
  assert.equal(flashCalls[0].itemId, 'med_r1_base');
  assert.equal(flashCalls[0].kind, getItem('med_r1_fast_final')!.mutationKind);
  assert.ok(callOrder.includes('showInfoDialog'));
  assert.ok(callOrder.includes('showToast'));
  assert.ok(callOrder.indexOf('showInfoDialog') < callOrder.indexOf('showToast'));
});

test('A-6: 一時停止中の自動補充数入力(input)およびrenderMainTickFrameで棚スロットがdisabledにならないこと', () => {
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  const uiState = createUiState();
  const runtime = createRuntimeState();
  runtime.running = true;
  runtime.paused = true;

  const shelfBodyMock = {
    innerHTML: '',
    childNodes: { length: 0 },
    querySelectorAll() {
      return [];
    },
  };

  const prevDocument = (globalThis as Record<string, unknown>).document;
  const prevInputCtor = (globalThis as Record<string, unknown>).HTMLInputElement;

  class MockHTMLInputElement {
    dataset: Record<string, string> = {};
    value = '';
  }

  (globalThis as Record<string, unknown>).HTMLInputElement = MockHTMLInputElement;
  (globalThis as Record<string, unknown>).document = {
    getElementById(id: string) {
      return id === 'shelf-body' ? shelfBodyMock : null;
    },
    querySelector() {
      return null;
    },
  };

  try {
    // 1) renderMainTickFrame 直接呼び出し: canEditShelf = true で有効、false で disabled
    renderMainTickFrame(state, uiState, false);
    assert.match(shelfBodyMock.innerHTML, /class="lock-shelf slot-pick"[^>]*disabled/);

    renderMainTickFrame(state, uiState, true);
    assert.doesNotMatch(shelfBodyMock.innerHTML, /class="lock-shelf slot-pick"[^>]*disabled/);

    // 2) modalController の input ハンドラ経由（営業一時停止中）でも棚が disabled にならない
    const infoListeners = new Map<string, Array<(event: unknown) => void>>();
    const infoDialog = {
      ...createMockDialog(),
      addEventListener(type: string, fn: (event: unknown) => void) {
        const list = infoListeners.get(type) ?? [];
        list.push(fn);
        infoListeners.set(type, list);
      },
    };

    const ctx = {
      dom: {
        headerTop: createMockClassListTarget(),
        newsTicker: createMockClassListTarget(),
        prepTabs: createMockClassListTarget(),
        appMain: createMockClassListTarget(),
        opsDock: createMockClassListTarget(),
        opsBox: createMockClassListTarget(),
        navDrawer: { ...createMockDialog(), addEventListener() {} },
        infoDialog,
        pickDialog: { ...createMockDialog(), addEventListener() {} },
        fxLayer: createMockClassListTarget(),
        toast: createMockClassListTarget(),
        saveFile: {},
      },
      debugSession: { enabled: false, memoryOnly: false },
      state,
      runtime,
      uiState,
      pendingImportState: null,
      persistState() {},
      activateDebugMemoryMode() {},
      syncBodyClasses() {},
      renderAll() {},
      renderTickFrame() {},
      syncHeaderOnDrawerChange() {},
      scrollToTop() {},
      handleActionResult() {},
    } as unknown as AppContext;

    const modalCtrl = createModalController(ctx, {
      showToast() {},
    } as unknown as ActionDeps['fx']);
    modalCtrl.bindDialogListeners();

    const inputEl = new MockHTMLInputElement();
    inputEl.dataset = { autoQtyInput: 'morning', id: 'food_r1_base' };
    inputEl.value = '12';

    for (const handler of infoListeners.get('input') ?? []) {
      handler({ target: inputEl });
    }

    assert.equal(state.autoMorningQty.food_r1_base, 12);
    assert.doesNotMatch(shelfBodyMock.innerHTML, /class="lock-shelf slot-pick"[^>]*disabled/);
  } finally {
    (globalThis as Record<string, unknown>).document = prevDocument;
    (globalThis as Record<string, unknown>).HTMLInputElement = prevInputCtor;
  }
});

test('A-9: 店頭店主バナーは大宴会未達成(未解禁/解禁済)では「やるべき納品はもう残ってねえ」を出さず達成後のみ候補に含む', () => {
  const preBanquetState = createDefaultState();
  preBanquetState.debt = 0;
  preBanquetState.debtCleared = true;
  preBanquetState.gateStage = 6;
  preBanquetState.end = true;

  for (let day = 1; day <= 15; day += 1) {
    preBanquetState.day = day;
    const html = renderShopStatusBannerHtml(preBanquetState);
    assert.doesNotMatch(html, /やるべき納品はもう残ってねえ/);
    assert.doesNotMatch(html, /大宴会|星間大宴会|打ち上げ/);
  }

  preBanquetState.seenStories.push(BONUS_BANQUET_CONFIG.unlockStoryId);
  for (let day = 1; day <= 15; day += 1) {
    preBanquetState.day = day;
    const html = renderShopStatusBannerHtml(preBanquetState);
    assert.doesNotMatch(html, /やるべき納品はもう残ってねえ/);
    assert.match(html, /打ち上げ|大宴会/);
  }

  const clearedState = createDefaultState();
  clearedState.debt = 0;
  clearedState.debtCleared = true;
  clearedState.gateStage = 6;
  clearedState.end = true;
  clearedState.bonusProgress = {
    banquet: {
      paid: BONUS_BANQUET_CONFIG.cost,
      delivered: {
        food_e1_mut: true,
        food_e2_mut: true,
        food_f2_vintage_final: true,
      },
      cleared: true,
    },
  };
  const clearedTexts = [1, 2, 3].map((day) => {
    clearedState.day = day;
    return renderShopStatusBannerHtml(clearedState);
  });
  assert.ok(clearedTexts.some((html) => html.includes('やるべき納品はもう残ってねえ')));
});

test('A-13: exportSaveはlocalStorageに依存せず現在のctx.stateを書き出し、renderDrawerは更新後の累計表示を反映する', async () => {
  const state = createDefaultState();
  state.day = 7;
  state.cr = 43210;
  state.total = 98765;
  state.shelf[0] = { id: 'food_r1_base', q: 4 };

  const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const prevCreateObjectURL = URL.createObjectURL;
  const prevRevokeObjectURL = URL.revokeObjectURL;

  const memoryStorage = createMemoryStorage();
  let capturedBlob: Blob | null = null;
  let revokedUrl = '';
  const createdLink = {
    href: '',
    download: '',
    clicked: false,
    click() {
      this.clicked = true;
    },
  };
  const toasts: string[] = [];

  (globalThis as Record<string, unknown>).localStorage = memoryStorage;
  (globalThis as Record<string, unknown>).document = {
    createElement(tag: string) {
      assert.equal(tag, 'a');
      return createdLink;
    },
  };
  URL.createObjectURL = ((obj: Blob) => {
    capturedBlob = obj;
    return 'blob:mock-save';
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = ((url: string) => {
    revokedUrl = url;
  }) as typeof URL.revokeObjectURL;

  try {
    const ctx = {
      dom: {
        headerTop: createMockClassListTarget(),
        newsTicker: createMockClassListTarget(),
        prepTabs: createMockClassListTarget(),
        appMain: createMockClassListTarget(),
        opsDock: createMockClassListTarget(),
        opsBox: createMockClassListTarget(),
        navDrawer: createMockDialog({ withInnerScroll: true }),
        infoDialog: createMockDialog(),
        pickDialog: createMockDialog(),
        fxLayer: createMockClassListTarget(),
        toast: createMockClassListTarget(),
        saveFile: {},
      },
      debugSession: { enabled: false, memoryOnly: true },
      state,
      runtime: createRuntimeState(),
      uiState: createUiState(),
      droneRuleHistory: { past: [], future: [] },
      pendingImportState: null,
      persistState() {},
      activateDebugMemoryMode() {},
      syncBodyClasses() {},
      renderAll() {},
      renderTickFrame() {},
      syncHeaderOnDrawerChange() {},
      scrollToTop() {},
      handleActionResult() {},
    } as unknown as AppContext;

    const saveCtrl = createSaveController(
      ctx,
      { showToast(msg: string) { toasts.push(msg); } } as unknown as ActionDeps['fx'],
      { maybeShowOpeningStory() {} } as unknown as ActionDeps['modals'],
      { stopTickTimer() {} } as unknown as ActionDeps['gameLoop']
    );

    // localStorageが空でも、また営業中に数値が変わっても、最新のctx.stateが書き出される
    saveCtrl.exportSave();
    assert.ok(capturedBlob !== null);
    assert.equal(createdLink.clicked, true);
    assert.equal(createdLink.download, 'starport-rebuilder-day-7.json');
    assert.equal(revokedUrl, 'blob:mock-save');
    assert.equal(toasts.at(-1), 'セーブデータを書き出しました');

    const exported = JSON.parse(await (capturedBlob as Blob).text()) as Record<string, unknown>;
    assert.equal(exported.version, SCHEMA_VERSION);
    assert.equal(exported.day, 7);
    assert.equal(exported.cr, 43210);
    assert.equal(exported.total, 98765);

    // ドロワー開いたまま状態が進んだ際、スクロール位置を保持しつつ累計売上が最新化される
    const drawer = createMockDialog({ withInnerScroll: true });
    const uiState = createUiState();
    renderDrawer(drawer as unknown as HTMLDialogElement, state, uiState);
    assert.match(drawer.innerHTML, /98,765 CR/);

    drawer.open = true;
    drawer.innerMock!.scrollTop = 180;
    state.total = 123456;
    state.shelf[0].q = 0;
    renderDrawer(drawer as unknown as HTMLDialogElement, state, uiState);
    assert.match(drawer.innerHTML, /123,456 CR/);
    assert.match(drawer.innerHTML, new RegExp(`0 / ${state.shelf.length} 枠`));
    assert.equal(drawer.innerMock!.scrollTop, 180);
  } finally {
    (globalThis as Record<string, unknown>).localStorage = prevLocalStorage;
    (globalThis as Record<string, unknown>).document = prevDocument;
    URL.createObjectURL = prevCreateObjectURL;
    URL.revokeObjectURL = prevRevokeObjectURL;
  }
});

test('共通コンポーネントと3詳細モーダル(棚/倉庫メニュー・図鑑詳細・リビルド詳細)のコンパクト表示を検証', () => {
  // 1) formatAnalysisNextGoalText
  assert.equal(
    formatAnalysisNextGoalText({ current: 300, target: 300, nextGoal: '解析完了', completed: true }),
    '★ 解析完了（卸解放済み）'
  );
  assert.equal(
    formatAnalysisNextGoalText({ current: 15, target: 50, nextGoal: 'リビルド解放', completed: false }),
    'リビルド解放まであと35個'
  );
  assert.equal(
    formatAnalysisNextGoalText({ current: 999, target: 50, nextGoal: 'リビルド解放', completed: false }),
    'リビルド解放まであと0個'
  );

  // 2) renderDetailSection（オプション有無）
  const plainSection = renderDetailSection('見出し', '<p>本文</p>');
  assert.match(plainSection, /class="detail-section-head"/);
  assert.match(plainSection, /class="detail-section-title-group"/);
  assert.doesNotMatch(plainSection, /detail-section-meta/);

  const richSection = renderDetailSection('リビルド', '<p>内容</p>', {
    tag: 'div',
    titleBadgeHtml: '<span class="tag-unknown">未知の成果物あり</span>',
    headerMetaHtml: '残EN <span class="detail-section-meta-val">80</span>',
  });
  assert.match(richSection, /^<div class="detail-section">/);
  assert.match(richSection, /detail-section-title-group[\s\S]*?リビルド[\s\S]*?tag-unknown">未知の成果物あり/);
  assert.match(richSection, /<div class="detail-section-meta">残EN <span class="detail-section-meta-val">80<\/span><\/div>/);

  // 3) renderMetricCard（span-2・フッター有無）
  const cardNoFooter = renderMetricCard([
    { label: '所持数', value: '5 個' },
    { label: '成功率', valueHtml: '90%', span: 2, color: 'var(--accent)' },
  ]);
  assert.match(cardNoFooter, /class="dialog-metric-card"/);
  assert.match(cardNoFooter, /class="dialog-metric-grid"/);
  assert.match(cardNoFooter, /class="dialog-metric-cell is-span-2"/);
  assert.match(cardNoFooter, /style="color:var\(--accent\)"/);
  assert.doesNotMatch(cardNoFooter, /dialog-metric-footers/);

  const cardWithFooter = renderMetricCard(
    [{ label: '売値', value: '100 CR' }],
    [{ text: '★ 解析完了（卸解放済み）', className: 'is-completed' }]
  );
  assert.match(cardWithFooter, /<div class="dialog-metric-footers"><div class="dialog-metric-footer is-completed">★ 解析完了（卸解放済み）<\/div><\/div>/);

  // 4) renderRebuildActionBlockHtml（未知タグ・詳細ボタンオプション）
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 50;
  state.inv.food_r1_base = 4;
  state.en = 75;
  const foodBase = getItem('food_r1_base')!;

  const defaultRebuildBlock = renderRebuildActionBlockHtml(state, {
    item: foodBase,
    qty: 4,
    isRunning: false,
    action: 'rebuild',
  });
  assert.match(defaultRebuildBlock, /tag-unknown">未知の成果物あり/);
  assert.doesNotMatch(defaultRebuildBlock, /残EN/);

  const compactRebuildBlock = renderRebuildActionBlockHtml(state, {
    item: foodBase,
    qty: 4,
    isRunning: false,
    action: 'warehouse-menu-rebuild',
    showCurrentEn: false,
    showUnknownTag: false,
    detailButtonHtml: '<button type="button" class="btn-sm shelf-rebuild-detail-btn" data-action="open-rebuild">詳細</button>',
  });
  assert.doesNotMatch(compactRebuildBlock, /tag-unknown/);
  assert.doesNotMatch(compactRebuildBlock, /残EN/);
  assert.match(compactRebuildBlock, /shelf-rebuild-detail-btn[^>]*>詳細<\/button>/);

  // 5) 倉庫メニュー: 未知タグがリビルド見出し側へ移り、既知なら非表示、自動補充の旧hint行がない
  const dialog = createMockDialog();
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.match(dialog.innerHTML, /detail-section-title">リビルド<\/div>\s*<span class="tag-unknown">未知の成果物あり<\/span>/);
  assert.match(dialog.innerHTML, /detail-section-meta">残EN <span class="detail-section-meta-val">75<\/span>/);
  assert.doesNotMatch(dialog.innerHTML, /shelf-rebuild-box[\s\S]*?tag-unknown/);
  assert.match(dialog.innerHTML, /detail-section-title">自動補充設定<\/div>[\s\S]*?detail-section-meta"><span class="detail-section-meta-val">18 CR\/個<\/span>/);
  assert.doesNotMatch(dialog.innerHTML, /自動補充単価:/);
  assert.match(dialog.innerHTML, /data-action="toggle-auto-morning"/);

  state.disc.food_r1_mid = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /tag-unknown/);

  // 6) 図鑑詳細: 2枚のメトリクスカード、解析完了時の次目標非表示、卸発注のヘッダメタ統合
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.match(dialog.innerHTML, /倉庫在庫[\s\S]*?4 個[\s\S]*?棚在庫[\s\S]*?0 個[\s\S]*?累計販売[\s\S]*?50 個/);
  assert.match(dialog.innerHTML, /dialog-metric-footer">入手元:/);
  assert.match(dialog.innerHTML, /<p class="analysis-next-goal">リビルド効率化（素材-1個）まであと50個<\/p>/);
  assert.doesNotMatch(dialog.innerHTML, /自動補充単価:/);

  state.sold.food_r1_base = 300;
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.doesNotMatch(dialog.innerHTML, /analysis-next-goal/);
  assert.doesNotMatch(dialog.innerHTML, /dialog-metric-sub/);
  assert.match(dialog.innerHTML, /detail-section-title">卸発注<\/div>[\s\S]*?detail-section-meta">卸単価 <span class="detail-section-meta-val">14 CR\/個<\/span> ・ 所持 <span class="detail-section-meta-val">3,000 CR<\/span>/);
  assert.doesNotMatch(dialog.innerHTML, /dex-wholesale-meta/);

  state.news = 'gourmet_fest';
  state.newsPhase = 'active';
  state.newsDaysLeft = 2;
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  const boostedPrice = getCurrentPrice(state, 'food_r1_base');
  assert.match(
    dialog.innerHTML,
    new RegExp(
      `<b class="dialog-metric-value">${formatNumber(foodBase.sellPrice)} CR<span class="dialog-metric-sub price-up">（現在 ${formatNumber(boostedPrice)} CR）</span></b>`
    )
  );

  // 7) リビルド詳細: 上部5セルメトリクスカード
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.match(dialog.innerHTML, /dialog-metric-label">所持数<\/span>[\s\S]*?4 個/);
  assert.match(dialog.innerHTML, /dialog-metric-label">消費数<\/span>/);
  assert.match(dialog.innerHTML, /dialog-metric-label">消費EN<\/span>/);
  assert.match(dialog.innerHTML, /dialog-metric-label">残EN<\/span>[\s\S]*?75 EN/);
  assert.match(dialog.innerHTML, /dialog-metric-cell is-span-2[\s\S]*?dialog-metric-label">リビルド成功率<\/span>/);
});

test('棚入れ替えダイアログ(openPickDialog / openSwapShelfDialog): 販売マイルストーン・ロックアイコン・メタ情報を表示する', () => {
  const dialog = createMockDialog();

  // 1) 販売数に応じたマイルストーンタグ（朝補充あと / リビルドあと / 効率化あと / 達成後非表示）
  //    および ドローンLv0かつ個別設定なしではロックアイコン非表示
  const milestoneCases = [
    {
      sold: 0,
      expectedTag: '朝補充あと25個',
    },
    {
      sold: SUPPLY_CONFIG.autoMorningUnlockSold,
      expectedTag: 'リビルドあと25個',
    },
    {
      sold: SUPPLY_CONFIG.rebuildUnlockSold,
      expectedTag: '効率化あと50個',
    },
    {
      sold: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
      expectedTag: null,
    },
  ] as const;

  for (const { sold, expectedTag } of milestoneCases) {
    // openPickDialog: 倉庫側候補を表示
    const pickState = createDefaultState();
    pickState.inv = { food_r1_base: 3 };
    pickState.sold = { food_r1_base: sold };
    openPickDialog(dialog as unknown as HTMLDialogElement, pickState, 0);

    assert.match(dialog.innerHTML, /<small class="pick-opt-meta">/);
    assert.match(dialog.innerHTML, /class="badge"[^>]*>食品<\/span>/);
    assert.match(dialog.innerHTML, /売値 \d[\d,]* CR/);
    assert.doesNotMatch(dialog.innerHTML, /is-rebuild-locked|is-rebuild-ready|リビルド可/);
    assert.doesNotMatch(dialog.innerHTML, /is-shelf-lock|is-shelf-allow|is-auto-protect/);
    if (expectedTag) {
      assert.match(dialog.innerHTML, new RegExp(`<span class="rebuild-remain-tag">${expectedTag}</span>`));
    } else {
      assert.doesNotMatch(dialog.innerHTML, /rebuild-remain-tag/);
    }

    // openSwapShelfDialog: 棚側商品を表示（ジャンル・売値・マイルストーン・ロックアイコン非表示）
    const swapState = createDefaultState();
    swapState.inv = { med_r1_base: 2 };
    swapState.shelf[0] = { id: 'food_r1_base', q: 4 };
    swapState.sold = { food_r1_base: sold };
    openSwapShelfDialog(dialog as unknown as HTMLDialogElement, swapState, 'med_r1_base');

    assert.match(dialog.innerHTML, /pick-opt-shelf-row[\s\S]*?#1[\s\S]*?<small class="pick-opt-meta">/);
    assert.match(dialog.innerHTML, /class="badge"[^>]*>食品<\/span>/);
    assert.match(dialog.innerHTML, /売値 \d[\d,]* CR/);
    assert.doesNotMatch(dialog.innerHTML, /is-rebuild-locked|is-rebuild-ready|リビルド可/);
    assert.doesNotMatch(dialog.innerHTML, /is-shelf-lock|is-shelf-allow|is-auto-protect/);
    if (expectedTag) {
      assert.match(dialog.innerHTML, new RegExp(`<span class="rebuild-remain-tag">${expectedTag}</span>`));
    } else {
      assert.doesNotMatch(dialog.innerHTML, /rebuild-remain-tag/);
    }
  }

  // 2) ドローンLv1以上での自動棚だしロックアイコン（個別lock / 個別allow / 自動保護 / 通常品非表示）
  //    openPickDialog で 4パターンの候補を同時に確認
  const lockPickState = createDefaultState();
  lockPickState.debt = 0;
  lockPickState.debtCleared = true;
  lockPickState.lv.drone = 1;
  lockPickState.inv = {
    food_r1_mid: 2, // 未納品ゲートパーツ -> 自動保護 (is-auto-protect)
    med_r1_base: 2, // 個別ロック (is-shelf-lock)
    gad_r1_base: 2, // 効率化済 + 個別OK (is-shelf-allow)
    arm_r1_base: 2, // 通常品（保護対象外・個別設定なし -> アイコンなし）
  };
  lockPickState.sold.gad_r1_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(setAutoShelfOverride(lockPickState, 'med_r1_base', 'lock').ok, true);
  assert.equal(setAutoShelfOverride(lockPickState, 'gad_r1_base', 'allow').ok, true);

  openPickDialog(dialog as unknown as HTMLDialogElement, lockPickState, 0);
  const pickButtons = dialog.innerHTML.split('<button type="button" class="pick-opt"').slice(1);
  assert.equal(pickButtons.length, 4);

  const pickAutoProtect = pickButtons.find((b) => b.includes('data-id="food_r1_mid"')) ?? '';
  assert.match(
    pickAutoProtect,
    /<span class="status-chip is-icon-only is-auto-protect" role="img" aria-label="自動陳列しない" title="自動陳列しない">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );
  const pickShelfLock = pickButtons.find((b) => b.includes('data-id="med_r1_base"')) ?? '';
  assert.match(
    pickShelfLock,
    /<span class="status-chip is-icon-only is-shelf-lock" role="img" aria-label="自動陳列しない（個別）" title="自動陳列しない（個別）">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );
  const pickShelfAllow = pickButtons.find((b) => b.includes('data-id="gad_r1_base"')) ?? '';
  assert.match(
    pickShelfAllow,
    /<span class="status-chip is-icon-only is-shelf-allow" role="img" aria-label="自動陳列OK" title="自動陳列OK">[\s\S]*?data-icon="lock-simple-open-fill"[\s\S]*?<\/span>/
  );
  const pickPlain = pickButtons.find((b) => b.includes('data-id="arm_r1_base"')) ?? '';
  assert.doesNotMatch(pickPlain, /is-auto-protect|is-shelf-lock|is-shelf-allow/);

  // 3) openSwapShelfDialog でも同じ4パターン（ジャンル・売値・マイルストーン・ロックアイコン）を確認
  const lockSwapState = createDefaultState();
  lockSwapState.debt = 0;
  lockSwapState.debtCleared = true;
  lockSwapState.lv.drone = 1;
  lockSwapState.inv = { food_g_base: 1 };
  lockSwapState.shelf = [
    { id: 'food_r1_mid', q: 3 },
    { id: 'med_r1_base', q: 3 },
    { id: 'gad_r1_base', q: 3 },
    { id: 'arm_r1_base', q: 3 },
  ];
  lockSwapState.sold = {
    food_r1_mid: 10,
    med_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold,
    gad_r1_base: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
    arm_r1_base: SUPPLY_CONFIG.rebuildUnlockSold,
  };
  assert.equal(setAutoShelfOverride(lockSwapState, 'med_r1_base', 'lock').ok, true);
  assert.equal(setAutoShelfOverride(lockSwapState, 'gad_r1_base', 'allow').ok, true);

  openSwapShelfDialog(dialog as unknown as HTMLDialogElement, lockSwapState, 'food_g_base');
  const swapButtons = dialog.innerHTML.split('<button type="button" class="pick-opt"').slice(1);
  assert.equal(swapButtons.length, 4);

  const swapSlot0 = swapButtons.find((b) => b.includes('data-slot="0"')) ?? '';
  assert.match(swapSlot0, /#1/);
  assert.match(swapSlot0, /class="badge"[^>]*>食品<\/span>/);
  assert.match(swapSlot0, /売値 \d[\d,]* CR/);
  assert.match(swapSlot0, /<span class="rebuild-remain-tag">朝補充あと15個<\/span>/);
  assert.match(
    swapSlot0,
    /<span class="status-chip is-icon-only is-auto-protect" role="img" aria-label="自動陳列しない" title="自動陳列しない">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );

  const swapSlot1 = swapButtons.find((b) => b.includes('data-slot="1"')) ?? '';
  assert.match(swapSlot1, /#2/);
  assert.match(swapSlot1, /class="badge"[^>]*>薬品<\/span>/);
  assert.match(swapSlot1, /売値 \d[\d,]* CR/);
  assert.match(swapSlot1, /<span class="rebuild-remain-tag">リビルドあと25個<\/span>/);
  assert.match(
    swapSlot1,
    /<span class="status-chip is-icon-only is-shelf-lock" role="img" aria-label="自動陳列しない（個別）" title="自動陳列しない（個別）">[\s\S]*?data-icon="lock-simple-fill"[\s\S]*?<\/span>/
  );

  const swapSlot2 = swapButtons.find((b) => b.includes('data-slot="2"')) ?? '';
  assert.match(swapSlot2, /#3/);
  assert.match(swapSlot2, /class="badge"[^>]*>機器<\/span>/);
  assert.match(swapSlot2, /売値 \d[\d,]* CR/);
  assert.doesNotMatch(swapSlot2, /rebuild-remain-tag/);
  assert.match(
    swapSlot2,
    /<span class="status-chip is-icon-only is-shelf-allow" role="img" aria-label="自動陳列OK" title="自動陳列OK">[\s\S]*?data-icon="lock-simple-open-fill"[\s\S]*?<\/span>/
  );

  const swapSlot3 = swapButtons.find((b) => b.includes('data-slot="3"')) ?? '';
  assert.match(swapSlot3, /#4/);
  assert.match(swapSlot3, /class="badge"[^>]*>武具<\/span>/);
  assert.match(swapSlot3, /売値 \d[\d,]* CR/);
  assert.match(swapSlot3, /<span class="rebuild-remain-tag">効率化あと50個<\/span>/);
  assert.doesNotMatch(swapSlot3, /is-auto-protect|is-shelf-lock|is-shelf-allow/);
});

test('倉庫絞り込みフィルタ(すべて/リビルド/使える)とアクション・0件案内を検証', () => {
  const emptyState = createDefaultState();
  const emptyHtml = renderWarehouseBodyHtml(emptyState, false, createUiState());
  assert.doesNotMatch(emptyHtml, /warehouse-filter-bar/);
  assert.doesNotMatch(emptyHtml, /1枠1種類|棚に出した商品は倉庫枠を使いません/);
  assert.match(emptyHtml, /倉庫は空です。市場タブから調達しましょう。/);

  const state = createDefaultState();
  state.inv = {
    food_r1_base: 2, // リビルドのみ（解禁済み）
    gad_d2_base: 3, // リビルド（解禁済み） かつ 使える(charge_en)
    med_r1_base: 2, // リビルドレシピあり・未解禁
    med_r1_final: 1, // 使えるのみ(tune_success)
    food_r1_mut: 1, // リビルド不可・使用不可
  };
  state.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  state.sold.gad_d2_base = SUPPLY_CONFIG.rebuildUnlockSold;
  state.sold.med_r1_base = Math.max(0, SUPPLY_CONFIG.rebuildUnlockSold - 1);

  // デフォルト(uiState省略 / 'all'): 全5件＋件数表示（3種のみ）
  const allHtml = renderWarehouseBodyHtml(state, false);
  assert.doesNotMatch(allHtml, /1枠1種類|棚に出した商品は倉庫枠を使いません/);
  assert.match(
    allHtml,
    /<div class="warehouse-toolbar">\s*<div class="filter-bar warehouse-filter-bar"[\s\S]*?<\/div>\s*<button[^>]*data-action="sort-warehouse"[^>]*>整頓<\/button>\s*<\/div>/
  );
  assert.match(allHtml, /class="filter-bar warehouse-filter-bar" role="group" aria-label="倉庫フィルタ"/);
  assert.match(allHtml, /data-action="set-warehouse-filter" data-filter="all"[^>]*aria-pressed="true"[^>]*>すべて（5）<\/button>/);
  assert.match(allHtml, /data-action="set-warehouse-filter" data-filter="rebuild"[^>]*aria-pressed="false"[^>]*>リビルド（2）<\/button>/);
  assert.match(allHtml, /data-action="set-warehouse-filter" data-filter="usable"[^>]*aria-pressed="false"[^>]*>使える（2）<\/button>/);
  assert.doesNotMatch(allHtml, /data-filter="sell"|売る用/);
  for (const id of ['food_r1_base', 'gad_d2_base', 'med_r1_base', 'med_r1_final', 'food_r1_mut']) {
    assert.match(allHtml, new RegExp(`data-action="stock-to-shelf" data-id="${id}"`));
  }

  // 'rebuild': 解禁済みの food_r1_base, gad_d2_base のみカード表示（未解禁の med_r1_base は除外）
  const rebuildHtml = renderWarehouseBodyHtml(state, false, createUiState({ warehouseFilter: 'rebuild' }));
  assert.match(rebuildHtml, /data-action="stock-to-shelf" data-id="food_r1_base"/);
  assert.match(rebuildHtml, /data-action="stock-to-shelf" data-id="gad_d2_base"/);
  assert.doesNotMatch(rebuildHtml, /data-action="stock-to-shelf" data-id="med_r1_base"/);
  assert.doesNotMatch(rebuildHtml, /data-action="stock-to-shelf" data-id="med_r1_final"/);
  assert.doesNotMatch(rebuildHtml, /data-action="stock-to-shelf" data-id="food_r1_mut"/);

  // 'usable': gad_d2_base, med_r1_final のみカード表示
  const usableHtml = renderWarehouseBodyHtml(state, false, createUiState({ warehouseFilter: 'usable' }));
  assert.doesNotMatch(usableHtml, /data-action="stock-to-shelf" data-id="food_r1_base"/);
  assert.match(usableHtml, /data-action="stock-to-shelf" data-id="gad_d2_base"/);
  assert.doesNotMatch(usableHtml, /data-action="stock-to-shelf" data-id="med_r1_base"/);
  assert.match(usableHtml, /data-action="stock-to-shelf" data-id="med_r1_final"/);
  assert.doesNotMatch(usableHtml, /data-action="stock-to-shelf" data-id="food_r1_mut"/);

  // 条件一致0件時は案内表示（「倉庫は空です」ではない）
  const noMatchState = createDefaultState();
  noMatchState.inv = { food_r1_base: 2 };
  const noMatchHtml = renderWarehouseBodyHtml(noMatchState, false, createUiState({ warehouseFilter: 'usable' }));
  assert.match(noMatchHtml, /warehouse-filter-bar/);
  assert.match(noMatchHtml, /使える（0）/);
  assert.match(noMatchHtml, /この条件に一致する商品はありません。「すべて」に戻すと確認できます。/);
  assert.doesNotMatch(noMatchHtml, /倉庫は空です/);

  // 未解禁のリビルド対象アイテムのみ所持している状態で 'rebuild' 指定時も 0件案内
  const noUnlockedRebuildHtml = renderWarehouseBodyHtml(
    noMatchState,
    false,
    createUiState({ warehouseFilter: 'rebuild' })
  );
  assert.match(noUnlockedRebuildHtml, /warehouse-filter-bar/);
  assert.match(noUnlockedRebuildHtml, /リビルド（0）/);
  assert.match(noUnlockedRebuildHtml, /この条件に一致する商品はありません。「すべて」に戻すと確認できます。/);
  assert.doesNotMatch(noUnlockedRebuildHtml, /倉庫は空です/);

  // クリックディスパッチャ経由で set-warehouse-filter が uiState.warehouseFilter を更新して再描画する
  const appMain = createMockClassListTarget();
  const runtime = createRuntimeState();
  const uiState = createUiState({ prepTab: 'shop', warehouseFilter: 'all' });
  const ctx: AppContext = {
    dom: { appMain: appMain as unknown as HTMLElement } as AppContext['dom'],
    debugSession: { enabled: false, memoryOnly: false, activateMemoryOnly() {} },
    state,
    runtime,
    uiState,
    droneRuleHistory: createDroneRuleHistory(),
    pendingImportState: null,
    persistState() {},
    activateDebugMemoryMode() {},
    syncBodyClasses() {},
    renderAll() {
      renderMain(appMain as unknown as HTMLElement, ctx.state, ctx.runtime, ctx.uiState);
    },
    renderTickFrame() {},
    syncHeaderOnDrawerChange() {},
    scrollToTop() {},
    handleActionResult() {},
  };
  const dispatchAction = createClickActionDispatcher({
    ctx,
    fx: { showToast() {} } as unknown as ActionDeps['fx'],
    modals: {} as unknown as ActionDeps['modals'],
    gameLoop: {} as unknown as ActionDeps['gameLoop'],
    save: {} as unknown as ActionDeps['save'],
  });

  dispatchAction({ dataset: { action: 'set-warehouse-filter', filter: 'usable' } } as unknown as HTMLButtonElement);
  assert.equal(ctx.uiState.warehouseFilter, 'usable');
  assert.match(appMain.innerHTML, /data-action="stock-to-shelf" data-id="gad_d2_base"/);
  assert.match(appMain.innerHTML, /data-action="stock-to-shelf" data-id="med_r1_final"/);
  assert.doesNotMatch(appMain.innerHTML, /data-action="stock-to-shelf" data-id="food_r1_base"/);

  // 不正な filter 値('sell' 等)は無視される
  dispatchAction({ dataset: { action: 'set-warehouse-filter', filter: 'sell' } } as unknown as HTMLButtonElement);
  assert.equal(ctx.uiState.warehouseFilter, 'usable');
  dispatchAction({ dataset: { action: 'set-warehouse-filter', filter: 'invalid' } } as unknown as HTMLButtonElement);
  assert.equal(ctx.uiState.warehouseFilter, 'usable');
});

test('操作ドック・クイック使用ボタン＆目的別モーダル: 全保有在庫集計・並び順・無効状態・使用同期・0件表示・使えるフィルタ一致を検証', async () => {
  const opsEl = createMockClassListTarget();
  const prepRuntime = createRuntimeState();
  const shopUiState = createUiState({ prepTab: 'shop' });

  // 1) 対象外（useEffect === null の通常アイテムのみ） / 在庫0のみでは倉庫にも操作ドックにも出力しない
  const excludedState = createDefaultState();
  excludedState.sold.med_r1_final = SUPPLY_CONFIG.autoMorningUnlockSold;
  excludedState.autoMorning.med_r1_final = true;
  excludedState.inv = {
    food_r1_base: 2, // useEffect: null
    gad_r1_base: 2, // useEffect: null
    med_r1_final: 0, // 在庫0（対象外）
    food_r1_final: 0, // 在庫0（対象外）
    arm_r1_final: 0, // 在庫0（対象外）
  };
  excludedState.shelf[0] = { id: 'food_r1_base', q: 2 };
  excludedState.shelf[1] = { id: 'med_r1_final', q: 0 };
  const noQuickWarehouseHtml = renderWarehouseBodyHtml(excludedState, false, createUiState());
  assert.doesNotMatch(noQuickWarehouseHtml, /warehouse-quick-use-bar|open-quick-use-modal/);
  renderOpsBox(opsEl as unknown as HTMLElement, excludedState, prepRuntime, shopUiState);
  assert.doesNotMatch(opsEl.innerHTML, /open-quick-use-modal|ops-quick-use-btn/);

  // 2) 単一カテゴリごとのサマリー・操作ドック配置・営業中非表示・陳列棚のみ対応の確認
  const tuneOnlyState = createDefaultState();
  tuneOnlyState.inv = { med_r1_final: 2 };
  assert.doesNotMatch(
    renderWarehouseBodyHtml(tuneOnlyState, false, createUiState()),
    /open-quick-use-modal/
  );
  renderOpsBox(opsEl as unknown as HTMLElement, tuneOnlyState, prepRuntime, shopUiState);
  assert.match(opsEl.innerHTML, /data-action="open-quick-use-modal"/);
  assert.match(opsEl.innerHTML, /title="クイック使用（成功率UP 1種）"/);
  assert.match(opsEl.innerHTML, /aria-label="クイック使用を開く（成功率UP 1種）"/);
  assert.match(opsEl.innerHTML, />⚡ クイック使用<\/button>/);

  const chargeOnlyState = createDefaultState();
  chargeOnlyState.inv = { gad_d2_base: 2 };
  renderOpsBox(opsEl as unknown as HTMLElement, chargeOnlyState, prepRuntime, shopUiState);
  assert.match(opsEl.innerHTML, /title="クイック使用（EN回復 1種）"/);

  const buzzOnlyState = createDefaultState();
  buzzOnlyState.inv = { food_r1_final: 2 };
  renderOpsBox(opsEl as unknown as HTMLElement, buzzOnlyState, prepRuntime, shopUiState);
  assert.match(opsEl.innerHTML, /title="クイック使用（集客UP 1種）"/);

  const analyzeOnlyState = createDefaultState();
  analyzeOnlyState.inv = { arm_r1_final: 2 };
  renderOpsBox(opsEl as unknown as HTMLElement, analyzeOnlyState, prepRuntime, shopUiState);
  assert.match(opsEl.innerHTML, /title="クイック使用（工房EXP 1種）"/);

  // 陳列棚のみに対象アイテムがある場合も操作ドックに表示される
  const shelfOnlyOpsState = createDefaultState();
  shelfOnlyOpsState.shelf[0] = { id: 'gad_d2_base', q: 2 };
  renderOpsBox(opsEl as unknown as HTMLElement, shelfOnlyOpsState, prepRuntime, shopUiState);
  assert.match(opsEl.innerHTML, /data-action="open-quick-use-modal"/);
  assert.match(opsEl.innerHTML, /title="クイック使用（EN回復 1種）"/);
  assert.match(opsEl.innerHTML, />⚡ クイック使用<\/button>/);

  // 営業中（running = true）ではクイック使用ボタンを出力しない
  const runningOpsState = createRuntimeState();
  runningOpsState.running = true;
  renderOpsBox(opsEl as unknown as HTMLElement, tuneOnlyState, runningOpsState, shopUiState);
  assert.doesNotMatch(opsEl.innerHTML, /open-quick-use-modal|ops-quick-use-btn/);

  // boost_buzz も dayFoodBuff もブーム中もない場合、集客・ブームチップは出ない
  const noBuzzDialog = createMockDialog();
  openQuickUseDialog(noBuzzDialog as unknown as HTMLDialogElement, tuneOnlyState, false);
  assert.doesNotMatch(noBuzzDialog.innerHTML, /🍽 集客|🔥 ブーム中/);

  // boost_buzz がなくてもブーム中ならブームチップが出、dayFoodBuff があれば集客チップも出る
  tuneOnlyState.boomDaysLeft = 2;
  openQuickUseDialog(noBuzzDialog as unknown as HTMLDialogElement, tuneOnlyState, false);
  assert.match(noBuzzDialog.innerHTML, /<span class="status-chip is-accent">🔥 ブーム中 100%<\/span>/);
  tuneOnlyState.dayFoodBuff = { customerBonus: 30, buyProbBonus: 12 };
  openQuickUseDialog(noBuzzDialog as unknown as HTMLDialogElement, tuneOnlyState, false);
  assert.match(noBuzzDialog.innerHTML, /<span class="status-chip is-accent">🍽 集客\+30%<\/span>/);
  assert.match(noBuzzDialog.innerHTML, /<span class="status-chip is-accent">🔥 ブーム中 100%<\/span>/);
  tuneOnlyState.boomDaysLeft = 0;
  tuneOnlyState.dayFoodBuff = null;

  // 全4カテゴリ＋対象外＋在庫0を含めた状態で検証（特例midのfood_r1_midも含む）
  const state = createDefaultState();
  state.en = 40;
  state.bustle = 25;
  state.lv.scan = 1;
  state.inv = {
    gad_r2_mut_b: 1, // fullEn + nextDayMaxEnBonus: 50
    gad_r1_final: 2, // +90
    med_e2_mut_b: 1, // +60%
    gad_f2_mut_b: 3, // fullEn
    med_r1_final: 4, // +25%
    gad_d2_base: 5, // +35
    med_d1_mut_b: 2, // +40%
    food_e2_mut: 1, // customerBonus: 80
    food_e1_mut: 2, // customerBonus: 55
    food_r1_final: 3, // customerBonus: 30
    food_r1_mid: 2, // customerBonus: 20 (特例mid)
    arm_f2_mut: 1, // analyze_tp (大)
    arm_r1_final: 2, // analyze_tp (小)
    arm_g_mut: 3, // analyze_tp (中)
    food_r1_base: 4, // useEffect: null（対象外）
    med_e1_mut_b: 0, // 在庫0（クイック使用対象外）
  };

  const html = renderWarehouseBodyHtml(state, false, createUiState());
  assert.doesNotMatch(html, /warehouse-quick-use-bar|open-quick-use-modal/);

  renderOpsBox(opsEl as unknown as HTMLElement, state, prepRuntime, shopUiState);
  assert.match(
    opsEl.innerHTML,
    /<div class="ops-prep-actions">[\s\S]*?data-action="start-day"[\s\S]*?class="ops-quick-use-btn" data-action="open-quick-use-modal" title="クイック使用（EN回復 4種 \/ 成功率UP 3種 \/ 集客UP 4種 \/ 工房EXP 3種）" aria-label="クイック使用を開く（EN回復 4種 \/ 成功率UP 3種 \/ 集客UP 4種 \/ 工房EXP 3種）">⚡ クイック使用<\/button>[\s\S]*?<\/div>/
  );
  assert.equal(formatQuickUseSummary(getQuickUseGroups(excludedState)), '');

  // 倉庫の「使える」フィルタの対象アイテム種別（在庫>0）とクイック使用の対象が一致すること
  const usableWarehouseHtml = renderWarehouseBodyHtml(
    state,
    false,
    createUiState({ warehouseFilter: 'usable' })
  );
  const usableCardIds = Array.from(
    usableWarehouseHtml.matchAll(/data-action="stock-to-shelf" data-id="([^"]+)"/g),
    (m) => m[1]
  );
  const expectedUsableIds = Object.keys(state.inv).filter((id) => isUsableItem(getItem(id)!));
  assert.deepEqual(usableCardIds, expectedUsableIds);
  assert.match(
    usableWarehouseHtml,
    new RegExp(`data-filter="usable"[^>]*>使える（${expectedUsableIds.length}）</button>`)
  );
  assert.doesNotMatch(usableWarehouseHtml, /data-action="stock-to-shelf" data-id="food_r1_base"/);

  const groups = getQuickUseGroups(state);
  const quickUseIds = new Set([
    ...groups.tuneSuccess.map((e) => e.item.id),
    ...groups.chargeEn.map((e) => e.item.id),
    ...groups.boostBuzz.map((e) => e.item.id),
    ...groups.analyzeTp.map((e) => e.item.id),
  ]);
  const usableInStockIds = new Set(
    usableCardIds.filter((id) => (state.inv[id] ?? 0) > 0)
  );
  assert.deepEqual(quickUseIds, usableInStockIds);

  // 3) open-quick-use-modal ディスパッチでモーダルが開き、4見出し・並び順・効果表示・在庫表示・全体タップボタンが正しいこと
  const appMain = createMockClassListTarget();
  const infoDialog = createMockDialog();
  const runtime = createRuntimeState();
  const uiState = createUiState({ prepTab: 'shop' });
  const fxMock = { showToast() {} } as unknown as ActionDeps['fx'];

  const ctx = {
    dom: {
      appMain: appMain as unknown as HTMLElement,
      infoDialog: infoDialog as unknown as HTMLDialogElement,
      navDrawer: createMockDialog() as unknown as HTMLDialogElement,
      pickDialog: createMockDialog() as unknown as HTMLDialogElement,
    } as AppContext['dom'],
    debugSession: { enabled: false, memoryOnly: false, activateMemoryOnly() {} },
    state,
    runtime,
    uiState,
    droneRuleHistory: createDroneRuleHistory(),
    pendingImportState: null,
    persistState() {},
    activateDebugMemoryMode() {},
    syncBodyClasses() {},
    renderAll() {
      renderMain(appMain as unknown as HTMLElement, ctx.state, ctx.runtime, ctx.uiState);
    },
    renderTickFrame() {},
    syncHeaderOnDrawerChange() {},
    scrollToTop() {},
    handleActionResult(res: ActionResult) {
      if (res?.ok) ctx.renderAll();
    },
  } as unknown as AppContext;

  const modals = createModalController(ctx, fxMock);
  const dispatchAction = createClickActionDispatcher({
    ctx,
    fx: fxMock,
    modals,
    gameLoop: {} as unknown as ActionDeps['gameLoop'],
    save: {} as unknown as ActionDeps['save'],
  });

  dispatchAction({
    dataset: { action: 'open-quick-use-modal' },
  } as unknown as HTMLButtonElement);

  assert.equal(infoDialog.open, true);
  assert.equal(infoDialog.dataset.quickUseModal, '1');
  assert.match(infoDialog.innerHTML, /⚡ クイック使用/);
  assert.match(infoDialog.innerHTML, /工房エネルギー 40 \/ 100/);
  assert.match(infoDialog.innerHTML, /<span class="status-chip">🧪 成功率バフ なし<\/span>/);
  assert.match(infoDialog.innerHTML, /<span class="status-chip">🍽 集客バフ なし<\/span>/);
  assert.doesNotMatch(infoDialog.innerHTML, /quick-use-row|quick-use-action|>使う<\/button>/);
  assert.doesNotMatch(
    infoDialog.innerHTML,
    /quick-use-section|is-charge-en|is-tune-success|is-boost-buzz|is-analyze-tp/
  );

  assert.match(
    infoDialog.innerHTML,
    /<section class="detail-section">[\s\S]*?<div class="detail-section-title">⚡ 工房エネルギーを回復する<\/div>/
  );
  assert.match(
    infoDialog.innerHTML,
    /<section class="detail-section">[\s\S]*?<div class="detail-section-title">🧪 リビルド成功率を上げる<\/div>/
  );
  assert.match(
    infoDialog.innerHTML,
    /<section class="detail-section">[\s\S]*?<div class="detail-section-title">🍽 本日の集客を上げる<\/div>/
  );
  assert.match(
    infoDialog.innerHTML,
    /<section class="detail-section">[\s\S]*?<div class="detail-section-title">🔬 工房EXPを獲得する<\/div>/
  );

  const chargeHeadingIdx = infoDialog.innerHTML.indexOf('⚡ 工房エネルギーを回復する');
  const tuneHeadingIdx = infoDialog.innerHTML.indexOf('🧪 リビルド成功率を上げる');
  const buzzHeadingIdx = infoDialog.innerHTML.indexOf('🍽 本日の集客を上げる');
  const analyzeHeadingIdx = infoDialog.innerHTML.indexOf('🔬 工房EXPを獲得する');
  assert.ok(
    chargeHeadingIdx > 0 &&
      tuneHeadingIdx > chargeHeadingIdx &&
      buzzHeadingIdx > tuneHeadingIdx &&
      analyzeHeadingIdx > buzzHeadingIdx
  );

  const chargeSectionHtml = infoDialog.innerHTML.slice(chargeHeadingIdx, tuneHeadingIdx);
  const tuneSectionHtml = infoDialog.innerHTML.slice(tuneHeadingIdx, buzzHeadingIdx);
  const buzzSectionHtml = infoDialog.innerHTML.slice(buzzHeadingIdx, analyzeHeadingIdx);
  const analyzeSectionHtml = infoDialog.innerHTML.slice(analyzeHeadingIdx);

  assert.deepEqual(
    Array.from(chargeSectionHtml.matchAll(/data-id="([^"]+)"/g), (m) => m[1]),
    ['gad_d2_base', 'gad_r1_final', 'gad_f2_mut_b', 'gad_r2_mut_b']
  );
  assert.deepEqual(
    Array.from(tuneSectionHtml.matchAll(/data-id="([^"]+)"/g), (m) => m[1]),
    ['med_r1_final', 'med_d1_mut_b', 'med_e2_mut_b']
  );
  assert.deepEqual(
    Array.from(buzzSectionHtml.matchAll(/data-id="([^"]+)"/g), (m) => m[1]),
    ['food_r1_mid', 'food_r1_final', 'food_e1_mut', 'food_e2_mut']
  );
  assert.deepEqual(
    Array.from(analyzeSectionHtml.matchAll(/data-id="([^"]+)"/g), (m) => m[1]),
    ['arm_r1_final', 'arm_g_mut', 'arm_f2_mut']
  );

  // 倉庫カードと同じラベル表示・全体タップボタン（効果・在庫・アイテム名）になっていること
  for (const [kind, entries] of [
    ['charge_en', groups.chargeEn],
    ['tune_success', groups.tuneSuccess],
    ['boost_buzz', groups.boostBuzz],
    ['analyze_tp', groups.analyzeTp],
  ] as const) {
    for (const { item, qty } of entries) {
      const meta = getUseActionButtonMeta(state, item, kind, 'compact');
      const escapedLabel = meta.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const escapedName = item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      assert.match(
        html,
        new RegExp(
          `data-action="use-item" data-id="${item.id}" data-use-kind="${kind}"[^>]*>${escapedLabel}</button>`
        )
      );
      assert.match(
        infoDialog.innerHTML,
        new RegExp(
          `<button type="button" class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="${item.id}" data-use-kind="${kind}"[^>]*>[\\s\\S]*?<span class="quick-use-item-effect">${escapedLabel}</span>[\\s\\S]*?<span class="quick-use-item-qty">×${qty}</span>[\\s\\S]*?<span class="quick-use-item-sub">[\\s\\S]*?${escapedName}[\\s\\S]*?</span>[\\s\\S]*?</button>`
        )
      );
    }
  }

  assert.match(
    chargeSectionHtml,
    /data-action="use-item" data-id="gad_d2_base" data-use-kind="charge_en" title="[^"]+: ⚡ EN回復 \+35">[\s\S]*?<span class="quick-use-item-effect">⚡ EN回復 \+35<\/span>[\s\S]*?<span class="quick-use-item-qty">×5<\/span>[\s\S]*?<span class="quick-use-item-sub">[\s\S]*?軍用リアクターセル[\s\S]*?<\/span>/
  );
  assert.match(
    chargeSectionHtml,
    /data-action="use-item" data-id="gad_f2_mut_b" data-use-kind="charge_en"[^>]*>[\s\S]*?<span class="quick-use-item-effect">⚡ EN全回復<\/span>[\s\S]*?<span class="quick-use-item-qty">×3<\/span>/
  );
  assert.match(
    chargeSectionHtml,
    /data-action="use-item" data-id="gad_r2_mut_b" data-use-kind="charge_en"[^>]*>[\s\S]*?<span class="quick-use-item-effect">⚡ EN全回復・翌日上限\+50<\/span>[\s\S]*?<span class="quick-use-item-qty">×1<\/span>/
  );
  assert.match(
    tuneSectionHtml,
    new RegExp(
      `data-action="use-item" data-id="med_r1_final" data-use-kind="tune_success" title="[^"]+: 🧪 成功率UP \\+25%">[\\s\\S]*?<span class="quick-use-item-effect">🧪 成功率UP \\+25%<\\/span>[\\s\\S]*?<span class="quick-use-item-qty">×4<\\/span>[\\s\\S]*?<span class="quick-use-item-sub">[\\s\\S]*?${getItem('med_r1_final')!.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?<\\/span>`
    )
  );
  assert.match(
    buzzSectionHtml,
    /data-action="use-item" data-id="food_r1_final" data-use-kind="boost_buzz"[^>]*>[\s\S]*?<span class="quick-use-item-effect">🍽 集客UP \+30%<\/span>[\s\S]*?<span class="quick-use-item-qty">×3<\/span>/
  );
  assert.match(
    buzzSectionHtml,
    /data-action="use-item" data-id="food_e2_mut" data-use-kind="boost_buzz"[^>]*>[\s\S]*?<span class="quick-use-item-effect">🍽 集客MAX<\/span>[\s\S]*?<span class="quick-use-item-qty">×1<\/span>/
  );
  assert.match(
    analyzeSectionHtml,
    new RegExp(
      `data-action="use-item" data-id="arm_r1_final" data-use-kind="analyze_tp"[^>]*>[\\s\\S]*?<span class="quick-use-item-effect">🔬 工房EXP \\+${getItemAnalyzeTp('arm_r1_final')}</span>[\\s\\S]*?<span class="quick-use-item-qty">×2</span>`
    )
  );

  // 4) 営業中(isRunning=true)・EN満タン時・薬品上限到達時・集客上限到達時/ブーム中の disabled と title
  const checkDialog = createMockDialog();
  openQuickUseDialog(checkDialog as unknown as HTMLDialogElement, state, true);
  assert.match(checkDialog.innerHTML, /営業中はアイテムを使用できません。/);
  const runningBtns = checkDialog.innerHTML.match(/<button[^>]*data-action="use-item"[^>]*>/g) ?? [];
  assert.equal(runningBtns.length, 14);
  for (const btnTag of runningBtns) {
    assert.match(btnTag, /class="btn-full quick-use-item-btn lock-run"/);
    assert.match(btnTag, /disabled/);
  }

  state.en = 100;
  openQuickUseDialog(checkDialog as unknown as HTMLDialogElement, state, false);
  assert.match(
    checkDialog.innerHTML,
    /class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="gad_d2_base" data-use-kind="charge_en" title="すでにエネルギーがMAXです" disabled>[\s\S]*?<span class="quick-use-item-effect">⚡ EN満タン<\/span>/
  );
  assert.match(
    checkDialog.innerHTML,
    /class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="med_r1_final" data-use-kind="tune_success" title="[^"]+"(?![^>]*disabled)>[\s\S]*?<span class="quick-use-item-effect">🧪 成功率UP \+25%<\/span>/
  );

  state.en = 40;
  state.dayMedBuff = { successBonus: 60 };
  openQuickUseDialog(checkDialog as unknown as HTMLDialogElement, state, false);
  assert.match(checkDialog.innerHTML, /🧪 成功率\+60% MAX/);
  assert.match(
    checkDialog.innerHTML,
    /class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="med_r1_final" data-use-kind="tune_success" title="すでにチューニング効果がMAXです" disabled>[\s\S]*?<span class="quick-use-item-effect">🧪 成功率上限<\/span>/
  );
  assert.match(
    checkDialog.innerHTML,
    /class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="gad_d2_base" data-use-kind="charge_en" title="[^"]+"(?![^>]*disabled)>[\s\S]*?<span class="quick-use-item-effect">⚡ EN回復 \+35<\/span>/
  );

  state.dayMedBuff = null;
  state.boomDaysLeft = 2;
  openQuickUseDialog(checkDialog as unknown as HTMLDialogElement, state, false);
  assert.match(
    checkDialog.innerHTML,
    /<span class="status-chip is-accent">🔥 ブーム中 100%<\/span>/
  );
  assert.match(
    checkDialog.innerHTML,
    /<span class="status-chip">🍽 集客バフ なし<\/span>/
  );
  for (const id of ['food_r1_mid', 'food_r1_final', 'food_e1_mut', 'food_e2_mut']) {
    assert.match(
      checkDialog.innerHTML,
      new RegExp(
        `class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="${id}" data-use-kind="boost_buzz" title="[^"]+"(?![^>]*disabled)>`
      )
    );
  }
  state.dayFoodBuff = { customerBonus: 80, buyProbBonus: 25 };
  openQuickUseDialog(checkDialog as unknown as HTMLDialogElement, state, false);
  assert.match(
    checkDialog.innerHTML,
    /<span class="status-chip is-accent">🍽 集客\+80% MAX<\/span>/
  );
  for (const id of ['food_r1_mid', 'food_r1_final', 'food_e1_mut', 'food_e2_mut']) {
    assert.match(
      checkDialog.innerHTML,
      new RegExp(
        `class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="${id}" data-use-kind="boost_buzz" title="すでに本日の集客効果がMAXです" disabled>[\\s\\S]*?<span class="quick-use-item-effect">🍽 集客上限</span>`
      )
    );
  }
  state.boomDaysLeft = 0;
  state.dayFoodBuff = null;

  // 5) モーダル内で use-item を実行すると4種すべてアイテム消費・適用され、syncOpenInfoDialog でモーダル内容が更新される
  dispatchAction({
    dataset: { action: 'open-quick-use-modal' },
  } as unknown as HTMLButtonElement);

  dispatchAction({
    dataset: { action: 'use-item', id: 'med_r1_final', useKind: 'tune_success' },
  } as unknown as HTMLButtonElement);
  await Promise.resolve();
  assert.deepEqual(ctx.state.dayMedBuff, { successBonus: 25 });
  assert.equal(state.inv.med_r1_final, 3);
  assert.match(infoDialog.innerHTML, /🧪 成功率\+25%<\/span>/);
  assert.match(infoDialog.innerHTML, /data-id="med_r1_final"[\s\S]*?<span class="quick-use-item-qty">×3<\/span>/);

  dispatchAction({
    dataset: { action: 'use-item', id: 'gad_d2_base', useKind: 'charge_en' },
  } as unknown as HTMLButtonElement);
  await Promise.resolve();
  assert.equal(state.en, 75);
  assert.equal(state.inv.gad_d2_base, 4);
  assert.match(infoDialog.innerHTML, /工房エネルギー 75 \/ 100/);
  assert.match(infoDialog.innerHTML, /data-id="gad_d2_base"[\s\S]*?<span class="quick-use-item-qty">×4<\/span>/);

  dispatchAction({
    dataset: { action: 'use-item', id: 'food_r1_final', useKind: 'boost_buzz' },
  } as unknown as HTMLButtonElement);
  await Promise.resolve();
  assert.deepEqual(state.dayFoodBuff, { customerBonus: 30, buyProbBonus: 12 });
  assert.equal(state.bustle, 25);
  assert.equal(state.inv.food_r1_final, 2);
  assert.match(infoDialog.innerHTML, /<span class="status-chip is-accent">🍽 集客\+30%<\/span>/);
  assert.match(infoDialog.innerHTML, /data-id="food_r1_final"[\s\S]*?<span class="quick-use-item-qty">×2<\/span>/);

  const expectedArmTp = getItemAnalyzeTp('arm_r1_final');
  dispatchAction({
    dataset: { action: 'use-item', id: 'arm_r1_final', useKind: 'analyze_tp' },
  } as unknown as HTMLButtonElement);
  await Promise.resolve();
  assert.equal(state.dayWorkshopTp, expectedArmTp);
  assert.equal(state.inv.arm_r1_final, 1);
  assert.match(infoDialog.innerHTML, /data-id="arm_r1_final"[\s\S]*?<span class="quick-use-item-qty">×1<\/span>/);

  // 6) 対象アイテムが0種になった状態で openQuickUseDialog を呼ぶと空ヒントが表示されること
  openQuickUseDialog(checkDialog as unknown as HTMLDialogElement, excludedState, false);
  assert.match(checkDialog.innerHTML, /現在、クイック使用できるアイテムはありません。/);
  assert.doesNotMatch(
    checkDialog.innerHTML,
    /⚡ 工房エネルギーを回復する|🧪 リビルド成功率を上げる|🍽 本日の集客を上げる|🔬 工房EXPを獲得する/
  );

  // 7) 陳列棚のみ・棚＋倉庫の両方にあるアイテムの合計在庫表示と棚消費＆モーダル同期更新
  const shelfMixedState = createDefaultState();
  shelfMixedState.en = 30;
  shelfMixedState.bustle = 20;
  shelfMixedState.inv = {
    gad_d2_base: 3, // 倉庫3 + 棚2 = 合計5
  };
  shelfMixedState.shelf[0] = { id: 'gad_d2_base', q: 2 };
  shelfMixedState.shelf[1] = { id: 'food_r1_final', q: 2 }; // 陳列棚のみ2
  ctx.state = shelfMixedState;

  renderOpsBox(opsEl as unknown as HTMLElement, shelfMixedState, prepRuntime, shopUiState);
  assert.match(
    opsEl.innerHTML,
    /title="クイック使用（EN回復 1種 \/ 集客UP 1種）"/
  );

  dispatchAction({
    dataset: { action: 'open-quick-use-modal' },
  } as unknown as HTMLButtonElement);
  assert.match(
    infoDialog.innerHTML,
    /data-id="gad_d2_base"[\s\S]*?<span class="quick-use-item-qty">×5<\/span>/
  );
  assert.match(
    infoDialog.innerHTML,
    /data-id="food_r1_final"[\s\S]*?<span class="quick-use-item-qty">×2<\/span>/
  );

  // 陳列棚のみのアイテムを使用すると棚在庫から消費され、モーダル表示が ×2 -> ×1 に更新される
  dispatchAction({
    dataset: { action: 'use-item', id: 'food_r1_final', useKind: 'boost_buzz' },
  } as unknown as HTMLButtonElement);
  await Promise.resolve();
  assert.equal(shelfMixedState.shelf[1].q, 1);
  assert.deepEqual(shelfMixedState.dayFoodBuff, { customerBonus: 30, buyProbBonus: 12 });
  assert.equal(shelfMixedState.bustle, 20);
  assert.match(
    infoDialog.innerHTML,
    /data-id="food_r1_final"[\s\S]*?<span class="quick-use-item-qty">×1<\/span>/
  );

  // 棚＋倉庫の両方にあるアイテムを使用すると合計在庫が 5 -> 4 に更新される
  dispatchAction({
    dataset: { action: 'use-item', id: 'gad_d2_base', useKind: 'charge_en' },
  } as unknown as HTMLButtonElement);
  await Promise.resolve();
  assert.equal(shelfMixedState.en, 65);
  assert.equal(
    (shelfMixedState.inv.gad_d2_base ?? 0) + shelfMixedState.shelf[0].q,
    4
  );
  assert.match(
    infoDialog.innerHTML,
    /data-id="gad_d2_base"[\s\S]*?<span class="quick-use-item-qty">×4<\/span>/
  );
});

