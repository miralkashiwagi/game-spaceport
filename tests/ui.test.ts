import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GATE_STAGES, SHOP_CONFIG, SUPPLY_CONFIG, TP_UPGRADES } from '../src/config/balance.ts';
import {
  FACILITIES,
  ITEMS,
  getItem,
  getItemIconUrl,
  hasFinalMutation,
  isFinalMutationItem,
} from '../src/data/registry.ts';
import {
  DEBT_DRONE_MORNING_LINES,
  DEBT_DRONE_OVERDUE_LINES,
  OWNER_SCAVENGE_LINES,
  getDebtDroneEarlyClearLine,
  getStoryBeat,
} from '../src/data/stories.ts';
import {
  deliverGateRepairPart,
  payGateRepairCredits,
  repayDebt,
  sortWarehouseInventory,
  toggleAutoShelfLock,
  toggleMorningAuto,
} from '../src/engine/actions.ts';
import { cleanupZeroInventory } from '../src/engine/inventory.ts';
import { createDefaultState } from '../src/engine/state.ts';
import { createRuntimeState, finishBusinessDay } from '../src/engine/simulation.ts';
import { getStartDayShelfWarnings } from '../src/engine/selectors.ts';
import {
  createDayResultModalPayload,
  openDexDetailDialog,
  openDiscardInventoryConfirmDialog,
  openDiscardShelfConfirmDialog,
  openGateDialog,
  openInfoDialog,
  openLogDialog,
  openPickDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openStartDayConfirmDialog,
  openTpUpgradeDialog,
  openWarehouseMenuDialog,
  renderGateContentHtml,
} from '../src/ui/modals.ts';
import {
  formatMutationTargetsText,
  renderSegmentToggle,
  renderSoldProgress,
} from '../src/ui/components.ts';
import { formatNumber } from '../src/ui/format.ts';
import { getItemUseEffectDescriptions, renderDexViewHtml, renderItemSource } from '../src/ui/renderDex.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import {
  renderAutoProducerListHtml,
  renderFacilitiesLeftPaneHtml,
  renderFacilityListHtml,
} from '../src/ui/renderFacilities.ts';
import { renderHeaderTop, renderNewsTicker, renderPrepTabs } from '../src/ui/renderHeader.ts';
import { renderMain } from '../src/ui/renderMain.ts';
import {
  enterMarketTab,
  getUnlockedMarketVenues,
  renderMarketViewHtml,
  resolveInitialMarketVenue,
} from '../src/ui/renderMarket.ts';
import { renderLogBox, renderOpsBox } from '../src/ui/renderOps.ts';
import { renderSalvageContent, renderSalvageViewHtml } from '../src/ui/renderSalvage.ts';
import {
  renderBustleHtml,
  renderOverflowDockHtml,
  renderShelfSlotsHtml,
  renderShopStatusBannerHtml,
  renderWarehouseBodyHtml,
} from '../src/ui/renderShop.ts';
import type { UiState } from '../src/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

function createUiState(overrides: Partial<UiState> = {}): UiState {
  return {
    prepTab: 'shop',
    marketVenue: 'lobby',
    lastMarketVisitDay: null,
    drawerOpen: false,
    dexFilter: 'all',
    sourceFilter: 'all',
    analysisFilter: 'all',
    resetArmed: false,
    displayCredits: 1000,
    closedSections: {},
    lastDaySummary: null,
    soldFlashUntil: {},
    muted: false,
    ...overrides,
  };
}

function createMockDialog() {
  const dialogState = {
    open: false,
    innerHTML: '',
    scrollTop: 0,
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
    querySelector() {
      return null;
    },
  };
  return dialogState;
}

function createMockClassListTarget() {
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  return {
    classes,
    attrs,
    dataset: {} as Record<string, string>,
    tabIndex: -1,
    title: '',
    hidden: false,
    innerHTML: '',
    parentElement: {
      setAttribute() {},
      style: {} as Record<string, string>,
      classList: { contains: () => false },
      hidden: false,
    },
    classList: {
      toggle(name: string, force?: boolean) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return force;
      },
      contains(name: string) {
        return classes.has(name);
      },
      remove(name: string) {
        classes.delete(name);
      },
    },
    setAttribute(k: string, v: string) {
      attrs.set(k, v);
    },
  };
}

// ===========================================================================
// 1. アイコンSVG 174件過不足ゼロ検証
// ===========================================================================
test('全174件のitem.iconに対応する.svgがpublic/assets/icons/items/に過不足なく存在する', () => {
  const iconDir = join(__dirname, '../public/assets/icons/items');
  const actualFiles = readdirSync(iconDir).filter((f) => f.endsWith('.svg')).sort();
  const expectedFiles = ITEMS.map((item) => {
    const rel = getItemIconUrl(item);
    return rel.split('/').pop()!;
  }).sort();

  assert.equal(ITEMS.length, 174);
  assert.equal(actualFiles.length, 174);
  assert.deepEqual(actualFiles, expectedFiles);
});

// ===========================================================================
// 2. ヘッダー（ゲート修復ピル・4ステートニュース・5タブ）
// ===========================================================================
test('ヘッダー: ゲート修復ピル(借金→GATE 0%〜100%)、4ステートニュースティッカー、5タブを検証', () => {
  const headerEl = createMockClassListTarget();
  const uiState = createUiState();
  const state = createDefaultState();

  // 借金状態
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /<span class="rank-badge">借金 10,000<\/span>/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  // 借金完済可能コールアウト（準備中は表示、営業中は非表示）
  state.cr = 10000;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /完済可能!/);
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  assert.doesNotMatch(headerEl.innerHTML, /完済可能!/);

  // 期日超過中コールアウト（営業中は非表示）
  const overdueRunningState = createDefaultState();
  overdueRunningState.day = 31;
  overdueRunningState.cr = 2000;
  renderHeaderTop(headerEl as unknown as HTMLElement, overdueRunningState, uiState);
  assert.match(headerEl.innerHTML, /<span class="rank-callout" aria-label="期日超過中">期日超過中<\/span>/);
  renderHeaderTop(headerEl as unknown as HTMLElement, overdueRunningState, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  assert.doesNotMatch(headerEl.innerHTML, /\/ 期日超過中）/);

  // ゲート修復: 納品可能パーツ所持時の「納品可能」コールアウト & 修復可能優先
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.cr = 0;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  state.inv.gad_r1_mid = 1;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /<span class="rank-callout is-subtle" aria-label="納品可能">納品可能<\/span>/);
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  assert.doesNotMatch(headerEl.innerHTML, /納品可能/);

  state.cr = GATE_STAGES[0].cost;
  state.inv.food_r1_mid = 5;
  state.inv.gad_r1_mid = 5;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /<span class="rank-callout" aria-label="修復可能!">修復可能!<\/span>/);
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  assert.doesNotMatch(headerEl.innerHTML, /\/ 修復可能!）/);
  delete state.inv.food_r1_mid;
  delete state.inv.gad_r1_mid;

  // ゲート修復 0%〜100%
  state.debt = 0;
  state.debtCleared = true;
  for (const stage of [0, 1, 2, 3, 4, 5] as const) {
    state.gateStage = stage;
    renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
    assert.match(
      headerEl.innerHTML,
      new RegExp(`<span class="rank-badge">GATE ${stage * 20}%</span>`)
    );
  }

  // 4ステートニュースティッカー
  const ticker = createMockClassListTarget();
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【通常】/);
  assert.equal(ticker.classes.has('is-calm'), true);

  state.news = 'pirate_fleet';
  state.newsPhase = 'rumor';
  state.newsDaysLeft = 2;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【うわさ】/);
  assert.match(ticker.innerHTML, /あと2日/);
  assert.equal(ticker.classes.has('is-rumor'), true);

  state.newsPhase = 'active';
  state.newsDaysLeft = 3;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【特需】/);
  assert.equal(ticker.classes.has('is-active'), true);

  state.news = 'rich_cruiser_visit';
  state.newsPhase = 'surprise';
  state.newsDaysLeft = 1;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【突発】/);
  assert.equal(ticker.classes.has('is-surprise'), true);
  assert.equal(ticker.classes.has('is-rare'), true);

  // 5タブ（探査機 初期解放、店頭 ドック未回収ドット）
  const tabsEl = createMockClassListTarget();
  const fresh = createDefaultState();
  renderPrepTabs(tabsEl as unknown as HTMLElement, fresh, uiState, false);
  assert.match(tabsEl.innerHTML, /data-tab="shop"/);
  assert.match(tabsEl.innerHTML, /data-tab="market"/);
  assert.match(tabsEl.innerHTML, /data-tab="salvage"[\s\S]*?<span class="prep-tab-label">探査機<\/span>/);
  assert.doesNotMatch(tabsEl.innerHTML, /data-tab="salvage"[^>]*disabled/);
  assert.match(tabsEl.innerHTML, /data-tab="facility"/);
  assert.match(tabsEl.innerHTML, /data-tab="dex"/);
  const shopButtonBefore = tabsEl.innerHTML.match(/<button[^>]*data-tab="shop"[\s\S]*?<\/button>/)?.[0] ?? '';
  assert.ok(shopButtonBefore.length > 0);
  assert.doesNotMatch(shopButtonBefore, /tab-dot/);

  fresh.overflowDock.food_g_base = 1;
  renderPrepTabs(tabsEl as unknown as HTMLElement, fresh, uiState, false);
  const shopButtonAfter = tabsEl.innerHTML.match(/<button[^>]*data-tab="shop"[\s\S]*?<\/button>/)?.[0] ?? '';
  assert.match(shopButtonAfter, /tab-dot/);
});

// ===========================================================================
// 3. 店頭（一時保管ドック・倉庫ヘッダー・使うボタン・空枠掃除なし）
// ===========================================================================
test('店頭: 一時保管ドック折りたたみバー、倉庫ヘッダー(TP/空枠掃除なし・給電/振る舞いチップ廃止)、使うボタンを検証', () => {
  const emptyState = createDefaultState();
  const emptyWarehouseHtml = renderWarehouseBodyHtml(emptyState, createUiState(), false);
  assert.doesNotMatch(emptyWarehouseHtml, /⚡ 給電 3\/3/);
  assert.doesNotMatch(emptyWarehouseHtml, /🍽 振る舞い可/);
  assert.doesNotMatch(emptyWarehouseHtml, /🍽 振る舞い済/);

  const state = createDefaultState();
  state.en = 50;
  state.tp = 42;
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
  assert.match(dockHtml, /<details class="overflow-dock-bar card-item"/);
  assert.match(dockHtml, /一時保管ドック（1種 \/ 3個）/);
  assert.match(dockHtml, /data-action="claim-all-dock"/);
  assert.match(dockHtml, /data-action="discard-all-dock"/);
  assert.match(dockHtml, /data-action="claim-dock-item"/);
  assert.match(dockHtml, /data-action="discard-dock-item"/);
  assert.doesNotMatch(dockHtml, /data-action="sell-all-dock"/);
  assert.doesNotMatch(dockHtml, /data-action="sell-dock-item"/);
  assert.doesNotMatch(dockHtml, /50%処分/);

  const warehouseHtml = renderWarehouseBodyHtml(state, createUiState(), false);
  assert.match(warehouseHtml, /枠 8\/8/);
  assert.doesNotMatch(warehouseHtml, /⚡ 給電 3\/3/);
  assert.doesNotMatch(warehouseHtml, /🍽 振る舞い可/);
  assert.doesNotMatch(warehouseHtml, /🍽 振る舞い済/);
  assert.match(warehouseHtml, /data-action="open-tp-modal"[^>]*>TP <span class="mono">42<\/span>/);
  // 空枠掃除ボタンは存在しないこと
  assert.doesNotMatch(warehouseHtml, /clear-zero|discard-zero|空枠/);
  // 「使う」4種ボタンが対象品にのみ存在し、除外品には出ないこと
  assert.doesNotMatch(warehouseHtml, /data-action="use-item" data-id="food_r1_base"/);
  assert.doesNotMatch(warehouseHtml, /data-action="use-item" data-id="food_r1_mid"/);
  assert.doesNotMatch(warehouseHtml, /data-action="use-item" data-id="gad_r1_base"/);
  assert.doesNotMatch(warehouseHtml, /data-action="use-item" data-id="arm_r1_base"/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="food_r1_final" data-use-kind="boost_buzz"/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="med_r1_final" data-use-kind="tune_success"/);
  assert.match(
    warehouseHtml,
    /data-action="use-item" data-id="gad_d2_base" data-use-kind="charge_en"[^>]*>⚡ 給電\(\+35EN\)<\/button>/
  );
  assert.doesNotMatch(warehouseHtml, /残\d|本日上限/);
  assert.match(warehouseHtml, /data-action="use-item" data-id="arm_r1_final" data-use-kind="analyze_tp"/);
  // リビルドボタン
  assert.match(warehouseHtml, /data-action="rebuild" data-id="food_r1_base" data-count="1"/);

  const mutationState = createDefaultState();
  mutationState.inv = { food_r1_mut: 1, med_r1_fast_final: 1 };
  const mutationHtml = renderWarehouseBodyHtml(mutationState, createUiState(), false);
  const getMutationCardTag = (itemId: string) => {
    const itemIndex = mutationHtml.indexOf(`data-id="${itemId}"`);
    const cardStart = mutationHtml.lastIndexOf('<div class="card-item', itemIndex);
    const cardEnd = mutationHtml.indexOf('>', cardStart);
    return mutationHtml.slice(cardStart, cardEnd + 1);
  };
  assert.match(getMutationCardTag('food_r1_mut'), /border-color:rgba\(245,197,66,0\.5\)/);
  assert.doesNotMatch(getMutationCardTag('med_r1_fast_final'), /border-color/);
  assert.equal(hasFinalMutation('food_r1_mid'), true);
  assert.equal(hasFinalMutation('med_r1_base'), false);
  assert.equal(isFinalMutationItem('food_r1_mut'), true);
  assert.equal(isFinalMutationItem('med_r1_fast_final'), false);

  // 給電・振る舞い・調合・解析の効果量表示、1日回数制限の表記が出ないこと
  const dialog = createMockDialog();
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_d2_base', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="charge_en">⚡ リアクター給電に使う \(\+35 EN\)<\/button>/
  );
  assert.doesNotMatch(dialog.innerHTML, /残\d|本日上限/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_r1_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /data-action="use-item"/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="boost_buzz">🍽 店頭振る舞いに使う \(賑わい \+50%\)<\/button>/
  );
  assert.doesNotMatch(dialog.innerHTML, /本日済/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_final', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="tune_success">🧪 工房チューニングに使う \(成功率 \+30%\)<\/button>/
  );

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'arm_r1_final', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="analyze_tp">🔬 技術解析する \(\+\d+ TP\)<\/button>/
  );

  // 特殊効果バリアント（EN全回復+翌日上限UP / EN全回復のみ / 賑わいMAX / ブーム中 / 消費EN50% / 当日成功率100%）
  state.inv.gad_r2_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_r2_mut_b', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="charge_en">⚡ リアクター給電に使う \(EN全回復 \+ 翌日上限\+50\)<\/button>/
  );
  state.inv.gad_f2_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_f2_mut_b', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="charge_en">⚡ リアクター給電に使う \(EN全回復\)<\/button>/
  );
  state.inv.food_e2_mut = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_e2_mut', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="boost_buzz">🍽 店頭振る舞いに使う \(賑わいMAX\)<\/button>/
  );
  state.boomDaysLeft = 2;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="boost_buzz" disabled>🍽 店頭振る舞い（すでにブーム中）<\/button>/
  );
  state.boomDaysLeft = 0;
  state.inv.med_e1_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_e1_mut_b', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="tune_success">🧪 工房チューニングに使う \(消費EN 50%\)<\/button>/
  );
  state.inv.med_e2_mut_b = 1;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_e2_mut_b', false, false);
  assert.match(
    dialog.innerHTML,
    /data-use-kind="tune_success">🧪 工房チューニングに使う \(当日成功率100%\)<\/button>/
  );

  // EN MAX時は倉庫リスト・アイテムメニューモーダルともに給電ボタンがdisabledになること
  state.en = 100;
  const fullEnWarehouseHtml = renderWarehouseBodyHtml(state, createUiState(), false);
  assert.match(
    fullEnWarehouseHtml,
    /data-id="gad_d2_base" data-use-kind="charge_en" title="すでにエネルギーがMAXです" disabled>⚡ EN MAX<\/button>/
  );
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_d2_base', false, false);
  assert.match(
    dialog.innerHTML,
    /data-id="gad_d2_base" data-use-kind="charge_en" disabled>⚡ リアクター給電（すでにEN MAX）<\/button>/
  );

  const foodDescs = getItemUseEffectDescriptions(getItem('food_r1_final')!);
  assert.ok(foodDescs.some((d) => d.includes('店頭振る舞い') && !d.includes('1日1回')));
  assert.deepEqual(getItemUseEffectDescriptions(getItem('gad_r1_base')!), []);
  assert.deepEqual(getItemUseEffectDescriptions(getItem('arm_r1_base')!), []);
  assert.deepEqual(getItemUseEffectDescriptions(getItem('food_r1_mut')!), []);
  assert.equal(getItemUseEffectDescriptions(getItem('gad_d2_mut_b')!).length, 1);

  const reactorFac = FACILITIES.find((f) => f.id === 'reactor')!;
  assert.doesNotMatch(reactorFac.description, /給電スロット/);
  const stage3Def = GATE_STAGES.find((s) => s.stage === 3)!;
  assert.doesNotMatch(stage3Def.rewardSummary, /給電スロット/);
  assert.doesNotMatch(getStoryBeat('gate_stage_3').hint, /給電スロット/);
});

// ===========================================================================
// 4. 市場（行商ビーコン/カウントダウン/船長セリフ・未契約店舗契約金・ドックロック）
// ===========================================================================
test('市場: 行商ビーコン/カウントダウン/船長セリフ、未契約店舗契約金、ドック未回収ロックを検証', () => {
  const state = createDefaultState();
  state.cr = 50000;
  const uiState = createUiState({ prepTab: 'market', marketVenue: 'lobby' });

  // 初期ロビー: ビーコン未設置・未契約3店舗
  const lobbyInitial = renderMarketViewHtml(state, uiState);
  assert.match(lobbyInitial, /data-action="install-trader-beacon"/);
  assert.match(lobbyInitial, /毎日入荷/);
  assert.match(lobbyInitial, /在庫 15/);
  assert.doesNotMatch(lobbyInitial, /15\/15/);
  assert.doesNotMatch(lobbyInitial, /常時仕入可/);
  for (const shop of SHOP_CONFIG.filter((s) => s.id !== 'junk')) {
    assert.match(
      lobbyInitial,
      new RegExp(`data-action="unlock-shop" data-shop-id="${shop.id}"`)
    );
  }

  // 在庫0の商品は SOLD OUT 表示＆購入ボタン disabled
  state.marketStock.food_r1_base = 0;
  const junkSoldOutHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  assert.match(junkSoldOutHtml, /SOLD OUT/);
  assert.match(junkSoldOutHtml, /data-action="buy" data-id="food_r1_base" data-qty="1" disabled/);
  state.marketStock.food_r1_base = 15;

  // ビーコン稼働中カウントダウン
  state.traderBeacon = true;
  state.trader.nextArrivalDay = 5;
  state.day = 2;
  const countdownHtml = renderMarketViewHtml(state, uiState);
  assert.match(countdownHtml, /定期行商ビーコン稼働中/);
  assert.match(countdownHtml, /次回あと3日/);

  // 行商入港中の船長セリフバナー
  state.trader.route = 'e1';
  state.trader.activeRoutes = ['e1'];
  state.trader.stock = { food_e1_base: 8 };
  state.trader.prices = { food_e1_base: 100 };
  const arrivedHtml = renderMarketViewHtml(state, uiState);
  assert.match(arrivedHtml, /定期行商 入港中【外縁便】/);
  assert.match(arrivedHtml, /「[^」]+」/);

  // ドック未回収ロック表示（新規商品は disabled、棚・倉庫にある商品は購入可）
  state.overflowDock.food_g_base = 1;
  state.inv.med_r1_base = 1;
  const lockedHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  assert.match(lockedHtml, /一時保管ドックに未回収品があります/);
  assert.match(lockedHtml, /新規商品の仕入れはロックされます（陳列棚・倉庫にある商品は購入可）/);
  assert.match(lockedHtml, /data-action="buy" data-id="food_r1_base" data-qty="1" disabled/);
  assert.match(lockedHtml, /data-action="buy" data-id="food_r1_base" data-qty="10" disabled/);
  assert.match(lockedHtml, /data-action="buy" data-id="med_r1_base" data-qty="1">/);

  // 初期表示店舗の自動選択
  const fresh = createDefaultState();
  assert.deepEqual(getUnlockedMarketVenues(fresh), ['junk']);
  assert.equal(resolveInitialMarketVenue(fresh), 'junk');
  enterMarketTab(fresh, uiState);
  assert.equal(uiState.marketVenue, 'junk');
});

// ===========================================================================
// 5. 探査機（探索Lv・狙い撃ち探索ネタバレ防止・未派遣時グレーアウト・派遣中ロック）
// ===========================================================================
test('探査機: 探索Lv表示・未回収品ネタバレ防止・未派遣時自動再派遣グレーアウト・派遣中ロックを検証', () => {
  const state = createDefaultState();
  const html = renderSalvageViewHtml(state);
  // 探索Lvステータス・初期枠 0/1
  assert.match(html, /探索Lv <span class="mono">1<\/span> \/ 20/);
  assert.doesNotMatch(html, /持ち帰り倍率/);
  assert.match(html, /派遣中 0\/1機/);
  assert.match(html, /派遣中の探査機（0\/1）/);
  assert.match(html, /<progress class="salvage-exp-progress"/);

  // 未解禁宙域は探索Lv条件のみ表示（ネタバレなし）
  assert.match(html, /近宙域/);
  assert.match(html, /🔒 中宙域/);
  assert.match(html, /探索Lv 3 で解放（現在 Lv 1）/);
  assert.match(html, /🔒 深宙域/);
  assert.match(html, /探索Lv 6 で解放（現在 Lv 1）/);

  // 未回収品が1つもない時は「おまかせ」＋「？？？」4個＋控えめ案内のみ、未回収アイテム名は非表示
  assert.match(html, /data-action="set-salvage-target" data-zone="f1" data-item-id="" aria-pressed="true"/);
  assert.equal((html.match(/class="btn-sm salvage-target-chip is-undiscovered" disabled[^>]*>？？？<\/button>/g) ?? []).length, 4);
  assert.match(html, /一度持ち帰った素材を狙い撃ちできます/);
  assert.doesNotMatch(html, /漂流非常食缶|救命ポッドの救急箱|漂流ブイの通信機|破損した船外カッター/);

  // 未派遣時: 探索方針は操作可能、自動再派遣トグルは表示されない
  assert.match(html, /data-action="set-salvage-policy" data-zone="f1" data-policy="normal" aria-pressed="true">/);
  assert.match(html, /data-action="set-salvage-policy" data-zone="f1" data-policy="deep" aria-pressed="false">/);
  assert.match(html, /data-action="dispatch-salvage" data-zone="f1"/);
  assert.doesNotMatch(html, /salvage-active-status/);
  assert.doesNotMatch(html, /data-action="toggle-salvage-auto"/);

  // 発見済み素材のみ狙うアイテムに表示（未回収の med_f1_base 等は出ず ？？？3個が出る）
  state.salvageDiscovered.food_f1_base = 1;
  state.salvageTargets.f1 = 'food_f1_base';
  const discoveredHtml = renderSalvageContent(state);
  assert.match(discoveredHtml, /data-item-id="food_f1_base" aria-pressed="true">漂流非常食缶<\/button>/);
  assert.equal((discoveredHtml.match(/class="btn-sm salvage-target-chip is-undiscovered" disabled[^>]*>？？？<\/button>/g) ?? []).length, 3);
  assert.doesNotMatch(discoveredHtml, /救命ポッドの救急箱/);
  assert.doesNotMatch(discoveredHtml, /一度持ち帰った素材を狙い撃ちできます/);

  // 4種すべて発見済みの場合は ？？？ は0個になる
  state.salvageDiscovered.med_f1_base = 1;
  state.salvageDiscovered.gad_f1_base = 1;
  state.salvageDiscovered.arm_f1_base = 1;
  const allDiscoveredHtml = renderSalvageContent(state);
  assert.equal((allDiscoveredHtml.match(/is-undiscovered/g) ?? []).length, 0);

  // 探索Lv6 (EXP=42, f2/f3解放)、probe Lv1 (2枠)、f1派遣中 & 自動再派遣ON、f2は深層スキャン未派遣
  state.salvageExp = 42;
  state.lv.probe = 1;
  state.salvagePolicies.f2 = 'deep';
  state.salvageAutoDispatch.f1 = true;
  state.salvageMissions.push({
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: 'food_f1_base',
    launchedDay: 1,
    arrivalDay: 2,
    rewardResolved: false,
    rewardItemId: null,
  });
  const unlockedAndDispatched = renderSalvageContent(state);
  assert.match(unlockedAndDispatched, /探索Lv <span class="mono">6<\/span> \/ 20/);
  assert.match(unlockedAndDispatched, /派遣中 1\/2機/);
  assert.match(unlockedAndDispatched, /data-action="dispatch-salvage" data-zone="f2"/);
  assert.match(unlockedAndDispatched, /data-action="dispatch-salvage" data-zone="f3"/);
  // 派遣中f1は現在探索中・方針/ターゲットロック・現在探索中バナー内の自動再派遣トグル＆ミッション行チップ表示
  assert.match(unlockedAndDispatched, /現在探索中：<b>通常回収（狙い：漂流非常食缶）<\/b>/);
  assert.match(unlockedAndDispatched, /狙い: 漂流非常食缶/);
  assert.match(
    unlockedAndDispatched,
    /class="salvage-mission-row"[\s\S]*?<span class="status-chip is-auto">自動再派遣ON<\/span>/
  );
  assert.match(
    unlockedAndDispatched,
    /data-action="set-salvage-policy" data-zone="f1" data-policy="normal" aria-pressed="true" disabled/
  );
  assert.match(
    unlockedAndDispatched,
    /data-action="set-salvage-target" data-zone="f1" data-item-id="food_f1_base" aria-pressed="true" disabled/
  );
  assert.match(
    unlockedAndDispatched,
    /<div class="salvage-active-status">[\s\S]*?role="switch" aria-label="近宙域 自動再派遣" aria-checked="true" data-action="toggle-salvage-auto" data-zone="f1">/
  );
  // 未派遣深層スキャンf2には狙うアイテム欄も自動再派遣トグルも出ない
  assert.match(
    unlockedAndDispatched,
    /data-action="set-salvage-policy" data-zone="f2" data-policy="deep" aria-pressed="true">/
  );
  assert.doesNotMatch(unlockedAndDispatched, /data-action="set-salvage-target" data-zone="f2"/);
  assert.doesNotMatch(unlockedAndDispatched, /data-action="toggle-salvage-auto" data-zone="f2"/);
});

// ===========================================================================
// 6. 設備（左ペイン7設備＋5自動生産、右ペインゲート修復パネル）
// ===========================================================================
test('設備: 左ペイン2セクション(設備7種+自動生産5種)と右ペインゲート修復パネルを検証', () => {
  const state = createDefaultState();
  const leftHtml = renderFacilitiesLeftPaneHtml(state);
  assert.match(leftHtml, /店舗・工房設備/);
  assert.match(leftHtml, /自動生産ユニット/);

  const facHtml = renderFacilityListHtml(state);
  for (const name of [
    '陳列棚拡張',
    '倉庫拡張',
    '工房リアクター',
    '高精度スキャナ',
    '自動陳列ドローン',
    '亜空間マーケティング',
    '探査ドローン増設',
  ]) {
    assert.match(facHtml, new RegExp(name));
  }
  const droneDescription = FACILITIES.find((facility) => facility.id === 'drone')?.description ?? '';
  assert.match(droneDescription, /未納品ゲート素材・重要素材・ロック品は保護/);
  assert.doesNotMatch(droneDescription, /(?:food|med|gad|arm)_f3_(?:base|mid|mut)/);
  // 借金完済前は自動陳列ドローンが「借金完済で解放」(disabled)、資金不足時は設備購入ボタンがdisabled
  assert.match(facHtml, /自動陳列ドローン[\s\S]*?<button type="button" disabled>借金完済で解放<\/button>/);
  assert.match(facHtml, /data-action="upgrade-facility" data-id="scan" disabled>/);

  const poorState = createDefaultState();
  poorState.cr = 0;
  assert.match(
    renderFacilityListHtml(poorState),
    /data-action="upgrade-facility" data-id="shelf" disabled>/
  );

  const richClearedState = createDefaultState();
  richClearedState.debt = 0;
  richClearedState.debtCleared = true;
  richClearedState.cr = 100000;
  const richFacHtml = renderFacilityListHtml(richClearedState);
  assert.match(richFacHtml, /data-action="upgrade-facility" data-id="shelf">\s*3,000 CR/);
  assert.match(richFacHtml, /data-action="upgrade-facility" data-id="drone">\s*20,000 CR/);

  const prodHtml = renderAutoProducerListHtml(state);
  for (const name of [
    '水耕バイオ培養槽',
    'ソーラー蓄電ラック',
    'スクラップ回収ドローン',
    '無重力菌糸ラボ',
    '星間ダスト凝縮炉',
  ]) {
    assert.match(prodHtml, new RegExp(name));
  }
  assert.match(prodHtml, /0\/5台/);
  assert.match(prodHtml, /0\/2台/);
  assert.match(prodHtml, /ゲート60%で解放/);
  assert.match(leftHtml, /自動生産ユニット（定額・維持費 0 CR・毎朝自動納品）/);

  // 借金返済中の2台上限表示
  const debtCapState = createDefaultState();
  debtCapState.autoProducers.hydroponic = 2;
  const debtCapHtml = renderAutoProducerListHtml(debtCapState);
  assert.match(debtCapHtml, /2\/2台/);
  assert.match(debtCapHtml, /完済で最大5台/);
  assert.doesNotMatch(debtCapHtml, /data-action="buy-auto-producer" data-id="hydroponic"/);

  // 完済後の5台MAX表示
  const maxProdState = createDefaultState();
  maxProdState.debt = 0;
  maxProdState.debtCleared = true;
  maxProdState.autoProducers.hydroponic = 5;
  maxProdState.autoProducers.scrap = 2;
  const maxProdHtml = renderAutoProducerListHtml(maxProdState);
  assert.match(maxProdHtml, /5\/5台/);
  assert.match(maxProdHtml, /2\/2台/);
  assert.match(maxProdHtml, /<span class="mono qty-accent">MAX<\/span>/);
  assert.doesNotMatch(maxProdHtml, /data-action="buy-auto-producer" data-id="hydroponic"/);
  assert.doesNotMatch(maxProdHtml, /data-action="buy-auto-producer" data-id="scrap"/);

  // 右ペインの描画
  const container = createMockClassListTarget();
  const runtime = createRuntimeState();
  renderMain(
    container as unknown as HTMLElement,
    state,
    runtime,
    createUiState({ prepTab: 'facility' })
  );
  assert.match(container.innerHTML, /設備・自動生産/);
  assert.match(container.innerHTML, /借金返済 ― 正規ショップ認可/);

  state.debt = 0;
  state.debtCleared = true;
  renderMain(
    container as unknown as HTMLElement,
    state,
    runtime,
    createUiState({ prepTab: 'facility' })
  );
  assert.match(container.innerHTML, /星間ゲート修復（0%）/);
  assert.match(container.innerHTML, /data-action="repair-gate"/);
});

// ===========================================================================
// 7. 図鑑・モーダル（ネタバレ防止・TP強化・ゲート修復＆Stage 5記念カード）
// ===========================================================================
test('図鑑・モーダル: 未発見マスク・2種変異マスク・変異なし・TP強化・Stage5記念カードを検証', () => {
  const state = createDefaultState();

  // renderSoldProgress は 300 基準
  assert.match(renderSoldProgress(0), /販売 <span class="mono">0\/300<\/span>/);
  assert.match(renderSoldProgress(300), /is-mastered">販売 <span class="mono">300\/300<\/span>/);

  // formatMutationTargetsText のネタバレ防止
  const noMut = getItem('food_g_mid')!;
  const oneMut = getItem('food_r1_mid')!;
  const twoMut = getItem('med_d1_mid')!;
  assert.equal(formatMutationTargetsText(state, noMut), '変異なし');
  assert.equal(formatMutationTargetsText(state, oneMut), '？？？');
  assert.equal(formatMutationTargetsText(state, twoMut), '？？？ / ？？？');

  state.disc.med_d1_mut_a = 1;
  assert.equal(formatMutationTargetsText(state, twoMut), '[利] 細胞再生エリクサー / ？？？');

  // 図鑑一覧: 未発見マスク & 自動生産フィルタ/入手元ラベル
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 10;
  const dexHtml = renderDexViewHtml(state, createUiState({ prepTab: 'dex', dexFilter: 'food' }));
  assert.match(dexHtml, /登録 2 \/ 174/);
  assert.match(dexHtml, /data-source="producer"/);
  assert.match(dexHtml, /<b class="item-name">？？？<\/b>/);
  assert.doesNotMatch(dexHtml, /data-action="open-dex-detail" data-id="food_r1_mid"/);
  assert.equal(renderItemSource(getItem('food_p1_base')!), '自動生産ユニット');
  assert.equal(renderItemSource(getItem('food_p1_final')!), '自動生産（リビルド）');
  assert.equal(renderItemSource(getItem('med_p1_mut')!), '自動生産（変異）');

  const producerDexHtml = renderDexViewHtml(
    state,
    createUiState({ prepTab: 'dex', dexFilter: 'all', sourceFilter: 'producer' })
  );
  assert.match(producerDexHtml, /自動生産（4）/);

  // 図鑑詳細 & リビルド詳細モーダル
  const dialog = createMockDialog();
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'med_d1_mid', false);
  assert.equal(dialog.open, false); // 未発見は開かない

  state.disc.med_d1_mid = 1;
  state.inv.med_d1_mid = 3;
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_d1_mid', false);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /<span>通常成果物<\/span><b>？？？ ×1<\/b>/);
  assert.match(dialog.innerHTML, /<span>変異枠<\/span><b class="dialog-stat-value-wrap">\[利\] 細胞再生エリクサー \/ ？？？<\/b>/);

  // tier: 'mut' からのリビルド詳細・図鑑詳細（変異なし・通常成果物のみ）
  state.disc.med_p1_sp_mut = 1;
  state.sold.med_p1_sp_mut = 60;
  state.inv.med_p1_sp_mut = 3;
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_p1_sp_mut', false);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /<span>通常成果物<\/span><b>？？？ ×1<\/b>/);
  assert.match(dialog.innerHTML, /<span>変異<\/span><b>変異なし<\/b>/);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'med_p1_sp_mut', false);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /<span>リビルド解放<\/span><b class="mono">解放済み<\/b>/);
  assert.match(dialog.innerHTML, /<span>変異枠<\/span><b class="dialog-stat-value-wrap">変異なし<\/b>/);

  // TP強化モーダル
  state.tp = 100;
  openTpUpgradeDialog(dialog as unknown as HTMLDialogElement, state, false);
  assert.match(dialog.innerHTML, /TP恒久強化（技術ポイント）/);
  for (const upg of TP_UPGRADES) {
    assert.match(dialog.innerHTML, new RegExp(`data-action="upgrade-tp" data-id="${upg.id}"`));
  }

  // ゲート修復モーダル & Stage 5 記念カード
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  openGateDialog(dialog as unknown as HTMLDialogElement, state, false);
  assert.match(dialog.innerHTML, /外縁ビーコン＆補給処復旧/);
  assert.match(dialog.innerHTML, /GATE 0%/);

  state.gateStage = 5;
  state.end = true;
  state.clearDay = 38;
  state.total = 55000000;
  state.totalRebuilds = 420;
  state.sold.food_r2_final = 123;
  const completeHtml = renderGateContentHtml(state, false);
  assert.match(completeHtml, /達成記念カード/);
  assert.match(completeHtml, /38 日/);
  assert.match(completeHtml, /420 回/);
  assert.match(completeHtml, /55,000,000 CR/);
  assert.match(completeHtml, /GATE 100%/);
});

// ===========================================================================
// 8. システム内部数値のUI非露出チェック
// ===========================================================================
test('システム内部数値（基準来客数・1回購入上限・市場日次在庫枠）がUIに露出していないこと', () => {
  const forbidden = /(基準来客数|1回購入上限|市場日次在庫枠)/;
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.inv.food_r1_base = 5;
  state.inv.med_r1_base = 5;
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  state.sold.food_r1_base = 60;
  state.overflowDock = { food_g_base: 2 };
  state.traderBeacon = true;
  state.trader.route = 'e1';
  state.trader.activeRoutes = ['e1'];
  state.trader.stock = { food_e1_base: 5 };

  const uiState = createUiState();
  const runtime = createRuntimeState();
  const fragments: string[] = [
    renderShelfSlotsHtml(state, uiState),
    renderBustleHtml(state),
    renderOverflowDockHtml(state, false),
    renderWarehouseBodyHtml(state, uiState, false),
    renderMarketViewHtml(state, { ...uiState, marketVenue: 'lobby' }),
    renderMarketViewHtml(state, { ...uiState, marketVenue: 'junk' }),
    renderMarketViewHtml(state, { ...uiState, marketVenue: 'trader' }),
    renderSalvageViewHtml(state),
    renderFacilitiesLeftPaneHtml(state),
    renderDexViewHtml(state, uiState),
    renderGateContentHtml(state, false),
  ];

  const box = createMockClassListTarget();
  renderHeaderTop(box as unknown as HTMLElement, state, uiState);
  fragments.push(box.innerHTML);
  renderOpsBox(box as unknown as HTMLElement, state, runtime, uiState);
  fragments.push(box.innerHTML);
  renderLogBox(box as unknown as HTMLElement, state);
  fragments.push(box.innerHTML);

  const drawer = createMockDialog();
  renderDrawer(drawer as unknown as HTMLDialogElement, state, uiState);
  fragments.push(drawer.innerHTML);

  const dialog = createMockDialog();
  openGateDialog(dialog as unknown as HTMLDialogElement, state, false);
  fragments.push(dialog.innerHTML);
  openTpUpgradeDialog(dialog as unknown as HTMLDialogElement, state, false);
  fragments.push(dialog.innerHTML);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  fragments.push(dialog.innerHTML);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  fragments.push(dialog.innerHTML);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  fragments.push(dialog.innerHTML);
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  fragments.push(dialog.innerHTML);
  openStartDayConfirmDialog(
    dialog as unknown as HTMLDialogElement,
    getStartDayShelfWarnings(state)
  );
  fragments.push(dialog.innerHTML);
  openLogDialog(dialog as unknown as HTMLDialogElement, state);
  fragments.push(dialog.innerHTML);

  const summaryPayload = createDayResultModalPayload(
    {
      finishedDay: 1,
      revenue: 1200,
      profit: 500,
      endReason: 'time',
      endTick: 120,
    },
    state
  );
  openInfoDialog(dialog as unknown as HTMLDialogElement, summaryPayload);
  fragments.push(dialog.innerHTML);

  for (const html of fragments) {
    assert.doesNotMatch(html, forbidden);
  }
  assert.equal(SUPPLY_CONFIG.autoMorningUnlockSold, 25);
  assert.equal(formatNumber(1000), '1,000');
});

// ===========================================================================
// 9. 借金返済期日・取り立てドローン反応・延滞自動返済モーダル表示
// ===========================================================================
test('借金返済期日UI: ヘッダー/店頭バナー/返済モーダル/日次リザルト/早期完済反応を検証', () => {
  const headerEl = createMockClassListTarget();
  const uiState = createUiState();
  const dialog = createMockDialog();

  // 1) 期日内表示（Day 2: 残り28日、取り立てドローン2番目の期日告知セリフ）
  const onTimeState = createDefaultState();
  onTimeState.day = 2;
  renderHeaderTop(headerEl as unknown as HTMLElement, onTimeState, uiState);
  assert.match(headerEl.innerHTML, /返済期日：Day 30 \/ 残り28日/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  const onTimeShopBanner = renderShopStatusBannerHtml(onTimeState);
  assert.match(onTimeShopBanner, /data-action="open-gate-modal"/);
  assert.match(onTimeShopBanner, /返済期日：Day 30（残り28日）/);
  assert.ok(
    onTimeShopBanner.includes(
      '廃港予定宙域での零細営業、ご苦労さまです。返済期日はDay 30、自動監視されています。'
    )
  );
  assert.equal(
    DEBT_DRONE_MORNING_LINES[1],
    '廃港予定宙域での零細営業、ご苦労さまです。返済期日はDay 30、自動監視されています。'
  );
  assert.doesNotMatch(renderShelfSlotsHtml(onTimeState, uiState), /debt-drone-banner/);

  const onTimeGateHtml = renderGateContentHtml(onTimeState, false);
  assert.match(onTimeGateHtml, /<span>返済期日<\/span><b class="mono">Day 30（残り28日）<\/b>/);
  assert.match(onTimeGateHtml, /早期完済ボーナス（\+50 TP）/);
  assert.match(onTimeGateHtml, /10日以上前で最大 \+50 TP/);

  // 2) 期日超過表示（Day 31: 期日超過中、ミニバー赤色 #ff6b7a、超過セリフ）
  const overdueState = createDefaultState();
  overdueState.day = 31;
  overdueState.cr = 2000; // 一部返済可能だが完済不可
  renderHeaderTop(headerEl as unknown as HTMLElement, overdueState, uiState);
  assert.match(headerEl.innerHTML, /期日超過中/);
  assert.match(headerEl.innerHTML, /background:#ff6b7a/);

  const overdueShopBanner = renderShopStatusBannerHtml(overdueState);
  assert.match(
    overdueShopBanner,
    /期日超過中（売上5%自動天引き＋日利1%・上限100CRの延滞利息）/
  );
  assert.ok(DEBT_DRONE_OVERDUE_LINES.some((line) => overdueShopBanner.includes(line)));

  const overdueGateHtml = renderGateContentHtml(overdueState, false);
  assert.match(
    overdueGateHtml,
    /期日超過中（売上5%自動天引き＋日利1%・上限100CRの延滞利息）/
  );

  const drawer = createMockDialog();
  renderDrawer(drawer as unknown as HTMLDialogElement, onTimeState, uiState);
  assert.match(drawer.innerHTML, /期日Day 30・残り28日/);
  renderDrawer(drawer as unknown as HTMLDialogElement, overdueState, uiState);
  assert.match(drawer.innerHTML, /期日超過中/);

  // 3) 期日内完済時の取り立てドローン称賛反応（モーダル）
  const clearState = createDefaultState();
  clearState.day = 20;
  clearState.cr = 30000;
  const clearRes = repayDebt(clearState, true);
  assert.equal(clearRes.ok, true);
  assert.ok(clearRes.modal);
  openInfoDialog(dialog as unknown as HTMLDialogElement, clearRes.modal!);
  assert.ok(dialog.innerHTML.includes(getDebtDroneEarlyClearLine(50)));
  assert.match(dialog.innerHTML, /早期完済ボーナス達成（Day 20 \/ 期日 Day 30）：\+50 TP/);

  // 4) 延滞自動天引き＋延滞利息が発生した日のリザルトモーダル表示
  const summaryState = createDefaultState();
  summaryState.day = 31;
  summaryState.cr = 3000;
  summaryState.debt = 5000;
  summaryState.dayRev = 2000;
  const summary = finishBusinessDay(summaryState, createRuntimeState(), () => 0.5);
  const resultPayload = createDayResultModalPayload(summary, summaryState);
  openInfoDialog(dialog as unknown as HTMLDialogElement, resultPayload);
  assert.match(dialog.innerHTML, /延滞自動返済：-100 CR/);
  assert.match(dialog.innerHTML, /延滞利息：\+49 CR（残債 4,949 CR）/);
  assert.ok(dialog.innerHTML.includes(DEBT_DRONE_OVERDUE_LINES[0]));

  // 5) 売上0で延滞利息のみ発生した日のリザルトモーダル表示
  const interestOnlyState = createDefaultState();
  interestOnlyState.day = 31;
  interestOnlyState.cr = 500;
  interestOnlyState.debt = 5000;
  interestOnlyState.dayRev = 0;
  const interestOnlySummary = finishBusinessDay(interestOnlyState, createRuntimeState(), () => 0.5);
  const interestOnlyPayload = createDayResultModalPayload(interestOnlySummary, interestOnlyState);
  openInfoDialog(dialog as unknown as HTMLDialogElement, interestOnlyPayload);
  assert.doesNotMatch(dialog.innerHTML, /延滞自動返済/);
  assert.match(dialog.innerHTML, /延滞利息：\+50 CR（残債 5,050 CR）/);
  assert.ok(dialog.innerHTML.includes(DEBT_DRONE_OVERDUE_LINES[0]));
});

// ===========================================================================
// 10. 港の市場動向（売値UPバッジ表示）
// ===========================================================================
test('店頭: 港の市場動向で売値UPバッジがニュース状態に応じて表示されること', () => {
  // 1) 平常時（calm）: 売値UPバッジが出ないこと
  const calmState = createDefaultState();
  const calmHtml = renderBustleHtml(calmState);
  assert.match(calmHtml, /<div class="demand-subhead">港の市場動向<\/div>/);
  assert.match(calmHtml, /銀河ニュースによってジャンルごとの需要や売値が変動します。/);
  assert.doesNotMatch(calmHtml, /売値UP/);

  // 2) うわさ期間（rumor）: 売値UPバッジが出ないこと
  const rumorState = createDefaultState();
  rumorState.news = 'pirate_fleet';
  rumorState.newsPhase = 'rumor';
  rumorState.newsDaysLeft = 2;
  const rumorHtml = renderBustleHtml(rumorState);
  assert.doesNotMatch(rumorHtml, /売値UP/);

  // 3) 売値UP特需発動中（active, interstellar_virus）: 薬品のみ売値UP、他ジャンルには出ないこと
  const virusState = createDefaultState();
  virusState.news = 'interstellar_virus';
  virusState.newsPhase = 'active';
  virusState.newsDaysLeft = 3;
  const virusHtml = renderBustleHtml(virusState);
  assert.match(virusHtml, /<div class="demand-subhead">港の市場動向<\/div>/);
  assert.match(virusHtml, /銀河ニュースによってジャンルごとの需要や売値が変動します。/);
  const virusUpMatches = virusHtml.match(/turnover-price-badge is-up">売値UP<\/span>/g) ?? [];
  assert.equal(virusUpMatches.length, 1);
  assert.match(
    virusHtml,
    /<div class="turnover-col is-normal">\s*<div class="turnover-main">[\s\S]*?>薬品<\/span>[\s\S]*?<span class="turnover-status">安定<\/span>\s*<\/div>\s*<span class="turnover-price-badge is-up">売値UP<\/span>/
  );
  for (const genreName of ['食品', '武具', '機器']) {
    const colRegex = new RegExp(
      `<div class="turnover-col [^"]+">\\s*<div class="turnover-main">[\\s\\S]*?>${genreName}<\\/span>[\\s\\S]*?<\\/div>\\s*<\\/div>`
    );
    assert.match(virusHtml, colRegex);
  }

  // 4) 全ジャンル売値UP突発（surprise, rich_cruiser_visit）: 4ジャンルすべてに売値UPが表示されること
  const surpriseState = createDefaultState();
  surpriseState.news = 'rich_cruiser_visit';
  surpriseState.newsPhase = 'surprise';
  surpriseState.newsDaysLeft = 1;
  const surpriseHtml = renderBustleHtml(surpriseState);
  const surpriseUpMatches = surpriseHtml.match(/turnover-price-badge is-up">売値UP<\/span>/g) ?? [];
  assert.equal(surpriseUpMatches.length, 4);
});

// ===========================================================================
// 11. 店の賑わいブームUI表示・振る舞いボタン無効化・リザルト文言
// ===========================================================================
test('店の賑わいブームUI: renderBustleHtml・倉庫boost_buzzボタン・操作ドック・モーダル表示を検証', () => {
  const state = createDefaultState();
  state.inv.food_r1_final = 2;
  state.bustle = 100;
  state.boomDaysLeft = 3;

  // renderBustleHtml はブーム状態をゲージに反映し、バッジと残り日数は簡潔に表示すること
  const bustleHtml = renderBustleHtml(state);
  assert.match(bustleHtml, /class="bustle-panel"/);
  assert.match(bustleHtml, /class="bustle-boom-badge">🔥 ブーム中<\/span>/);
  assert.doesNotMatch(bustleHtml, /🔥 ブーム中（あと3日）/);
  assert.match(bustleHtml, /class="bustle-gauge is-boom"/);
  assert.match(bustleHtml, /aria-label="ブーム中 100%"/);

  // 倉庫HTMLで boost_buzz ボタンが disabled かつブーム中表示になること
  const warehouseHtml = renderWarehouseBodyHtml(state, createUiState(), false);
  assert.match(
    warehouseHtml,
    /data-id="food_r1_final" data-use-kind="boost_buzz" title="すでにブーム中です" disabled>🔥 ブーム中<\/button>/
  );

  // 倉庫メニューモーダルでも boost_buzz ボタンが disabled かつブーム中表示になること
  const dialog = createMockDialog();
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false);
  assert.match(
    dialog.innerHTML,
    /data-id="food_r1_final" data-use-kind="boost_buzz" disabled>🍽 店頭振る舞い（すでにブーム中）<\/button>/
  );

  // 操作ドック（準備中・営業中）のブーム表示
  const opsEl = createMockClassListTarget();
  const runtime = createRuntimeState();
  renderOpsBox(opsEl as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'shop' }));
  assert.match(opsEl.innerHTML, /class="mono ops-bustle-inline is-boom">🔥 ブーム中 100%（残3日）<\/span>/);

  runtime.running = true;
  renderOpsBox(opsEl as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'shop' }));
  assert.match(opsEl.innerHTML, /class="live-bustle mono is-boom" id="live-bustle">🔥 ブーム中 残3日<\/div>/);

  // 日次リザルトモーダル（ブーム継続・ブーム終了）
  const boomContinuePayload = createDayResultModalPayload(
    {
      finishedDay: 4,
      revenue: 5000,
      profit: 2000,
      endReason: 'time',
      endTick: 120,
      boomDaysRemaining: 2,
    },
    state
  );
  assert.ok(boomContinuePayload.lines?.includes('🔥 ブーム継続中！（あと2日・賑わい100%維持）'));

  const boomEndPayload = createDayResultModalPayload(
    {
      finishedDay: 6,
      revenue: 4000,
      profit: 1500,
      endReason: 'time',
      endTick: 120,
      boomEnded: true,
      morningAutoProducers: [
        {
          producerName: '水耕バイオ培養槽',
          itemName: '軌道スピルリナ株',
          qty: 5,
          storedToOverflow: false,
          isLucky: true,
        },
        {
          producerName: 'ソーラー蓄電ラック',
          itemName: '太陽光蓄電セル',
          qty: 8,
          storedToOverflow: true,
          isLucky: true,
        },
      ],
    },
    state
  );
  assert.ok(boomEndPayload.lines?.includes('ブームが去りました（店の賑わい 10% から再スタート）'));
  assert.ok(boomEndPayload.lines?.includes('自動生産（水耕バイオ培養槽）: 軌道スピルリナ株 ×5（好調！）'));
  assert.ok(
    boomEndPayload.lines?.includes(
      '自動生産（ソーラー蓄電ラック）: 太陽光蓄電セル ×8（好調！）（一時保管ドックへ）'
    )
  );
});

// ===========================================================================
// 12. 棚・倉庫メニュー統一、戻り導線、倉庫カード表面表示
// ===========================================================================
test('棚・倉庫のメニューモーダル統一構造・二次モーダル戻り導線・倉庫カード表示を検証', () => {
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.disc.med_r1_base = 1;
  state.sold.food_r1_base = 300;
  state.sold.med_r1_base = 60;
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  state.inv = { med_r1_base: 4 };
  state.autoMorning.food_r1_base = true;
  state.autoMorningQty.food_r1_base = 12;
  state.autoMorning.med_r1_base = true;
  state.autoMorningQty.med_r1_base = 15;
  state.autoRealtime.food_r1_base = true;
  state.autoRealtimeQty.food_r1_base = 8;
  // 売値変動矢印の確認用（薬品売値UPニュース）
  state.news = 'interstellar_virus';
  state.newsPhase = 'active';
  state.newsDaysLeft = 2;

  const dialog = createMockDialog();

  // 1) 棚メニュー: 4項目ステータス・リビルド(詳細ボタン内包)・自動補充・商品を変更
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.match(dialog.innerHTML, /#1/);
  assert.match(dialog.innerHTML, /<span>売値<\/span>/);
  assert.match(dialog.innerHTML, /<span>棚在庫<\/span>/);
  assert.match(dialog.innerHTML, /<span>累計販売数<\/span>/);
  assert.match(dialog.innerHTML, /<span>次の販売解放目安<\/span>/);
  assert.match(dialog.innerHTML, /<section class="detail-section">\s*<div class="detail-section-title">リビルド<\/div>[\s\S]*?data-action="shelf-rebuild" data-id="food_r1_base" data-slot="0"[\s\S]*?data-action="open-rebuild" data-id="food_r1_base" data-return-menu="shelf:0">リビルド詳細（成果物・確率）<\/button>\s*<\/section>/);
  assert.match(dialog.innerHTML, /<div class="detail-section-title">自動補充設定<\/div>/);
  assert.match(dialog.innerHTML, /shelf-auto-morning/);
  assert.match(dialog.innerHTML, /data-action="open-dex-detail" data-id="food_r1_base" data-return-menu="shelf:0"/);
  assert.match(dialog.innerHTML, /data-action="shelf-menu-pick" data-slot="0">商品を変更<\/button>/);
  assert.match(dialog.innerHTML, /data-action="remove-slot" data-slot="0" data-return-menu="shelf:0"/);

  // 2) 倉庫メニュー（空き棚あり -> 棚に陳列、売値矢印付き）
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, false);
  assert.match(dialog.innerHTML, /<span>売値<\/span><b class="mono">[^<]*CR <span class="price-up">▲<\/span><\/b>/);
  assert.match(dialog.innerHTML, /<span>倉庫在庫<\/span>/);
  assert.match(dialog.innerHTML, /<span>累計販売数<\/span>/);
  assert.match(dialog.innerHTML, /<span>次の販売解放目安<\/span>/);
  assert.match(dialog.innerHTML, /<section class="detail-section">\s*<div class="detail-section-title">リビルド<\/div>[\s\S]*?data-action="warehouse-menu-rebuild" data-id="med_r1_base"[\s\S]*?data-action="open-rebuild" data-id="med_r1_base" data-return-menu="warehouse:med_r1_base">リビルド詳細（成果物・確率）<\/button>\s*<\/section>/);
  assert.match(dialog.innerHTML, /<div class="detail-section-title">自動補充設定<\/div>/);
  assert.match(dialog.innerHTML, /warehouse-auto-morning/);
  assert.match(dialog.innerHTML, /data-action="open-dex-detail" data-id="med_r1_base" data-return-menu="warehouse:med_r1_base"/);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock" data-id="med_r1_base">棚に陳列<\/button>/);
  assert.match(dialog.innerHTML, /data-action="confirm-discard-dialog" data-id="med_r1_base" data-return-menu="warehouse:med_r1_base"/);

  // 一時停止中は配置操作が有効、営業中は無効
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', true, true);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock" data-id="med_r1_base">棚に陳列<\/button>/);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', true, false);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock" data-id="med_r1_base" disabled>棚に陳列<\/button>/);

  // 満棚時は「棚と入れ替え」になること
  for (let i = 0; i < state.shelf.length; i++) {
    state.shelf[i] = { id: 'food_r1_base', q: 1 };
  }
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, false);
  assert.match(dialog.innerHTML, /data-action="warehouse-menu-stock" data-id="med_r1_base">棚と入れ替え<\/button>/);

  // 3) 二次モーダル戻り導線（指定あり/なし）
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, 'warehouse:med_r1_base');
  assert.equal(dialog.dataset.returnMenu, 'warehouse:med_r1_base');
  assert.match(dialog.innerHTML, /data-action="return-to-menu" data-return-menu="warehouse:med_r1_base">← メニューに戻る<\/button>/);
  assert.match(dialog.innerHTML, /<button type="submit" class="btn-full" autofocus>閉じる<\/button>/);

  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false);
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);
  assert.match(dialog.innerHTML, /<button type="submit" class="btn-full" autofocus>閉じる<\/button>/);

  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, 'shelf:0');
  assert.equal(dialog.dataset.returnMenu, 'shelf:0');
  assert.match(dialog.innerHTML, /data-action="return-to-menu" data-return-menu="shelf:0">← メニューに戻る<\/button>/);
  assert.match(dialog.innerHTML, /<button type="submit" class="btn-full">閉じる<\/button>/);

  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);

  openDiscardInventoryConfirmDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', 'warehouse:med_r1_base');
  assert.equal(dialog.dataset.returnMenu, 'warehouse:med_r1_base');
  assert.match(dialog.innerHTML, /data-action="return-to-menu" data-return-menu="warehouse:med_r1_base" autofocus>キャンセル<\/button>/);

  openDiscardInventoryConfirmDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base');
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);
  assert.match(dialog.innerHTML, /<form method="dialog" class="dialog-confirm-form">\s*<button type="submit" class="btn-full" autofocus>キャンセル<\/button>/);

  openDiscardShelfConfirmDialog(dialog as unknown as HTMLDialogElement, state, 0, 'shelf:0');
  assert.equal(dialog.dataset.returnMenu, 'shelf:0');
  assert.match(dialog.innerHTML, /data-action="return-to-menu" data-return-menu="shelf:0" autofocus>キャンセル<\/button>/);

  openDiscardShelfConfirmDialog(dialog as unknown as HTMLDialogElement, state, 0);
  assert.equal(dialog.dataset.returnMenu, undefined);
  assert.doesNotMatch(dialog.innerHTML, /data-action="return-to-menu"/);

  // 4) 倉庫カード表面: 現在売値（変動矢印付き）と自動補充チップが表示されること
  state.inv.food_r1_base = 3;
  const warehouseHtml = renderWarehouseBodyHtml(state, createUiState(), false);
  assert.match(warehouseHtml, /<div class="card-meta-line">[\s\S]*?CR<\/span> <span class="price-up">▲<\/span><\/span>/);
  assert.match(warehouseHtml, /<div class="slot-auto-chips"><span class="status-chip is-auto mono">朝12<\/span><span class="status-chip is-auto mono">随時8<\/span><\/div>/);

  // 5) 在庫0の倉庫枠（自動補充ON）が is-zero-stock と ×0 付きで描画されること
  const zeroState = createDefaultState();
  zeroState.sold.food_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  zeroState.autoMorning.food_r1_base = true;
  zeroState.autoMorningQty.food_r1_base = 12;
  zeroState.inv = { food_r1_base: 0 };

  const zeroWarehouseHtml = renderWarehouseBodyHtml(zeroState, createUiState(), false);
  assert.match(
    zeroWarehouseHtml,
    /1枠1種類・在庫0で自動消滅（自動補充ONは枠を維持）。棚に出した商品は倉庫枠を使いません。/
  );
  assert.match(zeroWarehouseHtml, /枠 1\/8/);
  assert.match(zeroWarehouseHtml, /<div class="card-item is-zero-stock">/);
  assert.match(zeroWarehouseHtml, /<span class="mono qty-zero">×0<\/span>/);
  assert.match(zeroWarehouseHtml, /<span class="status-chip is-auto mono">朝12<\/span>/);
  assert.doesNotMatch(zeroWarehouseHtml, /倉庫は空です/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, zeroState, 'food_r1_base', false, false);
  assert.match(dialog.innerHTML, /<span>倉庫在庫<\/span><b class="mono qty-zero">0 個<\/b>/);
  assert.match(dialog.innerHTML, /data-action="confirm-discard-dialog" data-id="food_r1_base"[^>]*>撤去<\/button>/);
});

// ===========================================================================
// 12. ゲート修復UI（費用先払い・パーツ分割納品・完了チップ・費用省略）
// ===========================================================================
test('ゲート修復UI: 支払いボタン・パーツ納品ボタン・部分納品表示・支払済/納品済チップ・修復ボタン費用省略を検証', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0; // Stage 1: 30,000 CR, food_r1_mid x5, gad_r1_mid x5
  state.cr = 10000;
  state.inv.food_r1_mid = 2;

  const initialHtml = renderGateContentHtml(state, false);
  assert.match(initialHtml, /class="gate-req-list"/);
  assert.match(initialHtml, /class="gate-req-row"/);
  assert.match(
    initialHtml,
    /支払済 <span class="mono">0 \/ 20,000 CR<\/span>（残り <span class="mono">20,000 CR<\/span> \/ 所持 <span class="mono">10,000 CR<\/span>）/
  );
  assert.match(
    initialHtml,
    /data-action="pay-gate-credits" data-all="0">支払う \+2,000 CR<\/button>/
  );
  assert.match(
    initialHtml,
    /data-action="pay-gate-credits" data-all="1" disabled>残額全払<\/button>/
  );
  assert.match(
    initialHtml,
    /data-action="deliver-gate-part" data-part-index="0">納品 \+2<\/button>/
  );
  assert.match(initialHtml, /納品 <span class="mono">0 \/ 5<\/span>（所持 <span class="mono">2<\/span>）/);
  assert.match(
    initialHtml,
    /data-action="deliver-gate-part" data-part-index="1" disabled>納品<\/button>/
  );
  assert.match(
    initialHtml,
    /data-action="repair-gate" disabled>🔧 外縁ビーコン＆補給処復旧 を修復（−20,000 CR）<\/button>/
  );

  // 分割払い1回 + 部分納品後 + 資金充足後
  assert.equal(payGateRepairCredits(state, false).ok, true);
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  state.inv.food_r1_mid = 3;
  state.inv.gad_r1_mid = 5;
  state.cr = 30000;

  const partialHtml = renderGateContentHtml(state, false);
  assert.match(
    partialHtml,
    /支払済 <span class="mono">2,000 \/ 20,000 CR<\/span>（残り <span class="mono">18,000 CR<\/span>/
  );
  assert.match(
    partialHtml,
    /data-action="pay-gate-credits" data-all="0">支払う \+2,000 CR<\/button>/
  );
  assert.match(
    partialHtml,
    /data-action="pay-gate-credits" data-all="1">残額全払<\/button>/
  );
  assert.match(partialHtml, /を修復（−18,000 CR）/);
  assert.match(partialHtml, /納品 <span class="mono">2 \/ 5<\/span>（所持 <span class="mono">3<\/span>）/);
  assert.match(
    partialHtml,
    /data-action="deliver-gate-part" data-part-index="0">納品 \+3<\/button>/
  );
  assert.match(
    partialHtml,
    /data-action="deliver-gate-part" data-part-index="1">納品 \+5<\/button>/
  );

  // 営業中は個別操作ボタン・修復ボタンともに無効
  const runningHtml = renderGateContentHtml(state, true);
  assert.match(
    runningHtml,
    /data-action="pay-gate-credits" data-all="0" disabled>支払う \+2,000 CR<\/button>/
  );
  assert.match(
    runningHtml,
    /data-action="pay-gate-credits" data-all="1" disabled>残額全払<\/button>/
  );
  assert.match(
    runningHtml,
    /data-action="deliver-gate-part" data-part-index="0" disabled>納品 \+3<\/button>/
  );

  // 残額が1回分割単位以下のときは1ボタン表示になる
  state.gateRepair.creditsPaid = 18000;
  const finalStepHtml = renderGateContentHtml(state, false);
  assert.match(
    finalStepHtml,
    /data-action="pay-gate-credits" data-all="1">支払う \(2,000 CR\)<\/button>/
  );
  assert.doesNotMatch(finalStepHtml, /data-all="0"/);

  // 支払い完了・全パーツ納品完了後
  assert.equal(payGateRepairCredits(state, true).ok, true);
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  assert.equal(deliverGateRepairPart(state, 1).ok, true);

  const paidAndDeliveredHtml = renderGateContentHtml(state, false);
  assert.match(paidAndDeliveredHtml, /20,000 CR 支払済 ✓/);
  assert.match(paidAndDeliveredHtml, /<span class="status-chip is-auto">✓ 支払済<\/span>/);
  assert.match(paidAndDeliveredHtml, /納品済 5 \/ 5 ✓/);
  assert.match(paidAndDeliveredHtml, /<span class="status-chip is-auto">✓ 納品済<\/span>/);
  assert.doesNotMatch(paidAndDeliveredHtml, /data-action="pay-gate-credits"/);
  assert.doesNotMatch(paidAndDeliveredHtml, /data-action="deliver-gate-part"/);
  assert.match(
    paidAndDeliveredHtml,
    /data-action="repair-gate">🔧 外縁ビーコン＆補給処復旧 を修復<\/button>/
  );
  assert.doesNotMatch(paidAndDeliveredHtml, /−20,000 CR/);

  // Stage 5 で支払済みのときは費用表記なしになること
  state.gateStage = 4;
  state.gateRepair = { creditsPaid: 0, partsDelivered: [1, 1, 1, 1] };
  const stage5UnpaidHtml = renderGateContentHtml(state, false);
  assert.match(stage5UnpaidHtml, /1,000,000 CR/);

  state.gateRepair = { creditsPaid: 8000000, partsDelivered: [1, 1, 1, 1] };
  const stage5PaidHtml = renderGateContentHtml(state, false);
  assert.match(stage5PaidHtml, /data-action="repair-gate">🚀 星間ゲート再起動<\/button>/);
  assert.doesNotMatch(stage5PaidHtml, /−8,000,000 CR/);
});

// ===========================================================================
// 13. リビルド消費EN軽減ハイライト（うわさ/発動中）
// ===========================================================================
test('リビルド消費EN軽減表示: power_grid_surplus の rumor では is-news-down が付かず active で付く', () => {
  const state = createDefaultState();
  state.inv.med_r1_base = 5;
  state.sold.med_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  state.news = 'power_grid_surplus';
  state.newsPhase = 'rumor';

  const rumorWarehouseHtml = renderWarehouseBodyHtml(state, createUiState(), false);
  assert.doesNotMatch(rumorWarehouseHtml, /class="mono is-news-down">[^<]*EN<\/span>/);
  assert.match(rumorWarehouseHtml, /<span class="mono">12EN<\/span>/);

  const dialog = createMockDialog();
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /class="mono is-news-down">[^<]*EN<\/span>/);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false);
  assert.doesNotMatch(dialog.innerHTML, /is-news-down/);

  state.newsPhase = 'active';
  const activeWarehouseHtml = renderWarehouseBodyHtml(state, createUiState(), false);
  assert.match(activeWarehouseHtml, /<span class="mono is-news-down">9EN<\/span>/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false, false);
  assert.match(dialog.innerHTML, /<span class="mono is-news-down">9EN<\/span>/);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_base', false);
  assert.match(dialog.innerHTML, /class="mono is-news-down">9 EN<\/b>/);
});

// ===========================================================================
// 14. ドロワー再描画時のスクロール保持・autofocus制御
// ===========================================================================
test('ドロワー: 初回描画時のみ閉じるボタンにautofocusを付与し、オープン中再描画でscrollTopを保持する', () => {
  const state = createDefaultState();
  const uiState = createUiState();
  const drawer = createMockDialog();

  // 初回描画（open=false, innerHTML=''）
  renderDrawer(drawer as unknown as HTMLDialogElement, state, uiState);
  assert.match(drawer.innerHTML, /aria-label="メニューを閉じる" autofocus>/);
  assert.equal(drawer.scrollTop, 0);

  // オープン中のスクロール後の再描画（open=true）
  drawer.open = true;
  drawer.scrollTop = 240;
  renderDrawer(drawer as unknown as HTMLDialogElement, state, createUiState({ resetArmed: true }));
  assert.equal(drawer.scrollTop, 240);
  assert.doesNotMatch(drawer.innerHTML, /aria-label="メニューを閉じる" autofocus>/);
  assert.match(drawer.innerHTML, /aria-label="メニューを閉じる">/);
  assert.match(drawer.innerHTML, /class="btn-full btn-danger is-armed" data-action="reset"/);
});

// ===========================================================================
// 15. 営業終了モーダル：ゴミ回収表示と店主つぶやき優先表示
// ===========================================================================
test('営業終了モーダル: morningAutoScavenge 時にゴミ回収行と店主のつぶやきが最優先で表示される', () => {
  const state = createDefaultState();
  state.day = 3; // OWNER_SCAVENGE_LINES[(3 - 1) % 4] = index 2
  state.debt = 5000;
  state.debtCleared = false;
  const dialog = createMockDialog();

  // 1) storage格納 & 行商入港・延滞ペナルティと同時発生しても店主つぶやきが最優先
  const priorityPayload = createDayResultModalPayload(
    {
      finishedDay: 2,
      revenue: 0,
      profit: 0,
      endReason: 'soldOut',
      endTick: 45,
      traderArrivedRoutes: ['e1'],
      overdueDebtDeducted: 100,
      overdueDebtInterest: 50,
      overdueDebtRemaining: 5000,
      morningAutoScavenge: {
        itemId: 'food_g_base',
        itemName: '期限切れ合成ペースト',
        qty: 3,
        destination: 'storage',
      },
    },
    state
  );

  assert.ok(priorityPayload.lines?.includes('ゴミ回収: 期限切れ合成ペースト ×3'));
  assert.deepEqual(priorityPayload.dialogue, {
    speaker: 'owner',
    text: OWNER_SCAVENGE_LINES[2],
  });

  openInfoDialog(dialog as unknown as HTMLDialogElement, priorityPayload);
  assert.match(dialog.innerHTML, /ゴミ回収: 期限切れ合成ペースト ×3/);
  assert.match(dialog.innerHTML, /店主/);
  assert.ok(dialog.innerHTML.includes(OWNER_SCAVENGE_LINES[2]));

  // 2) shelf_new / dock 格納時の接尾辞表示
  const shelfPayload = createDayResultModalPayload(
    {
      finishedDay: 4,
      revenue: 0,
      profit: 0,
      endReason: 'time',
      endTick: 120,
      morningAutoScavenge: {
        itemId: 'gad_g_base',
        itemName: '焼損ジャンク基板',
        qty: 3,
        destination: 'shelf_new',
      },
    },
    state
  );
  assert.ok(shelfPayload.lines?.includes('ゴミ回収: 焼損ジャンク基板 ×3（陳列棚へ配置）'));

  const dockPayload = createDayResultModalPayload(
    {
      finishedDay: 5,
      revenue: 0,
      profit: 0,
      endReason: 'time',
      endTick: 120,
      morningAutoScavenge: {
        itemId: 'med_g_base',
        itemName: '変質医療アンプル',
        qty: 3,
        destination: 'dock',
      },
    },
    state
  );
  assert.ok(dockPayload.lines?.includes('ゴミ回収: 変質医療アンプル ×3（一時保管ドックへ）'));
});

// ===========================================================================
// 16. 朝補充ラベル（未解禁 / 解禁済みOFF / 解禁済みON）の図鑑・棚・倉庫表示
// ===========================================================================
test('朝補充チップ: 未解禁は非表示、解禁済みOFFは朝OFF、解禁済みONは図鑑で朝ON・棚と倉庫で目標数付き表示', () => {
  const uiState = createUiState();

  // 1) 朝補充が未解禁のとき: 図鑑・棚・倉庫のいずれにも朝OFF/朝ONが出ない
  const lockedState = createDefaultState();
  lockedState.disc = { food_r1_base: 1 };
  lockedState.sold = { food_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold - 1 };
  lockedState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  lockedState.shelf[0] = { id: 'food_r1_base', q: 3 };
  lockedState.inv = { food_r1_base: 2 };

  const lockedDexHtml = renderDexViewHtml(lockedState, uiState);
  const lockedShelfHtml = renderShelfSlotsHtml(lockedState, uiState);
  const lockedWarehouseHtml = renderWarehouseBodyHtml(lockedState, uiState, false);

  for (const html of [lockedDexHtml, lockedShelfHtml, lockedWarehouseHtml]) {
    assert.doesNotMatch(html, /朝OFF/);
    assert.doesNotMatch(html, /朝ON/);
    assert.doesNotMatch(html, /status-chip is-auto/);
  }

  // 2) 朝補充が解禁済みでOFFのとき: 図鑑・棚・倉庫で <span class="status-chip is-auto-off">朝OFF</span> が表示される
  const offState = createDefaultState();
  offState.disc = { food_r1_base: 1 };
  offState.sold = { food_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold };
  offState.autoMorning = { food_r1_base: false };
  offState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  offState.shelf[0] = { id: 'food_r1_base', q: 3 };
  offState.inv = { food_r1_base: 2 };

  const offDexHtml = renderDexViewHtml(offState, uiState);
  const offShelfHtml = renderShelfSlotsHtml(offState, uiState);
  const offWarehouseHtml = renderWarehouseBodyHtml(offState, uiState, false);

  for (const html of [offDexHtml, offShelfHtml, offWarehouseHtml]) {
    assert.match(html, /<span class="status-chip is-auto-off">朝OFF<\/span>/);
    assert.doesNotMatch(html, /<span class="status-chip is-auto(?:\s+mono)?">朝/);
  }

  // 3) 朝補充が解禁済みでONのとき: 図鑑で朝ON、棚・倉庫で目標数付き（朝12）が表示される
  const onState = createDefaultState();
  onState.disc = { food_r1_base: 1 };
  onState.sold = { food_r1_base: SUPPLY_CONFIG.autoMorningUnlockSold };
  onState.autoMorning = { food_r1_base: true };
  onState.autoMorningQty = { food_r1_base: 12 };
  onState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  onState.shelf[0] = { id: 'food_r1_base', q: 3 };
  onState.inv = { food_r1_base: 2 };

  const onDexHtml = renderDexViewHtml(onState, uiState);
  const onShelfHtml = renderShelfSlotsHtml(onState, uiState);
  const onWarehouseHtml = renderWarehouseBodyHtml(onState, uiState, false);

  assert.match(onDexHtml, /<span class="status-chip is-auto">朝ON<\/span>/);
  assert.doesNotMatch(onDexHtml, /朝OFF/);

  assert.match(onShelfHtml, /<span class="status-chip is-auto mono">朝12<\/span>/);
  assert.doesNotMatch(onShelfHtml, /朝OFF/);

  assert.match(onWarehouseHtml, /<span class="status-chip is-auto mono">朝12<\/span>/);
  assert.doesNotMatch(onWarehouseHtml, /朝OFF/);
});

// ===========================================================================
// 17. リビルド必要素材軽減の動的UI表示 & TP加工技術説明文
// ===========================================================================
test('リビルド必要素材軽減の動的表示: 倉庫カード・メニュー・リビルド詳細で次目標を表示し、下限到達時は非表示', () => {
  const uiState = createUiState();
  const dialog = createMockDialog();

  // 難度4 (food_r2_base) at 100 sold -> 次目標は300で消費1個化（あと200個販売）
  const state = createDefaultState();
  state.inv = { food_r2_base: 5 };
  state.sold.food_r2_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;

  const warehouseHtml = renderWarehouseBodyHtml(state, uiState, false);
  assert.match(warehouseHtml, /消費 2個/);
  assert.match(warehouseHtml, /あと200個販売で消費1個化/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false, false);
  assert.match(dialog.innerHTML, /消費 2個/);
  assert.match(dialog.innerHTML, /あと200個販売で消費1個化/);

  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false);
  assert.match(dialog.innerHTML, /<span>消費1個化まで<\/span><b class="mono">あと 200 個販売<\/b>/);

  // techCraft=15 で最小1個に到達すると「あと〜販売で消費〜個化」は非表示
  state.tpLv.techCraft = 15;
  const minWarehouseHtml = renderWarehouseBodyHtml(state, uiState, false);
  assert.match(minWarehouseHtml, /消費 1個/);
  assert.doesNotMatch(minWarehouseHtml, /販売で消費/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false, false);
  assert.doesNotMatch(dialog.innerHTML, /販売で消費/);

  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r2_base', false);
  assert.doesNotMatch(dialog.innerHTML, /個化まで/);

  // TPモーダルに新説明文が表示される
  openTpUpgradeDialog(dialog as unknown as HTMLDialogElement, state, false);
  assert.match(dialog.innerHTML, /Lv15・Lv30で必要素材 -1個/);
});

test('店頭ステータスバナー: 陳列棚外(#shop-status-banner)に配置され、借金返済前後でボタン描画が切り替わる', () => {
  const container = createMockClassListTarget();
  const runtime = createRuntimeState();
  const uiState = createUiState({ prepTab: 'shop' });

  // 1) 借金返済前: #shop-status-banner に返済ボットバナーボタンがあり、#shelf-body 内にはない
  const debtState = createDefaultState();
  debtState.day = 2;
  renderMain(container as unknown as HTMLElement, debtState, runtime, uiState);

  const shelfBodyStart = container.innerHTML.indexOf('<div id="shelf-body">');
  assert.ok(shelfBodyStart > 0);
  const beforeShelfHtml = container.innerHTML.slice(0, shelfBodyStart);
  const fromShelfHtml = container.innerHTML.slice(shelfBodyStart);

  assert.match(
    beforeShelfHtml,
    /<div id="shop-status-banner"><button type="button" class="debt-drone-banner shop-status-banner" data-action="open-gate-modal"/
  );
  assert.doesNotMatch(fromShelfHtml, /debt-drone-banner/);
  assert.doesNotMatch(fromShelfHtml, /shop-status-banner/);

  // 2) 完済後: 店主のつぶやきバナーが data-action="open-gate-modal" ボタンで表示され、未払い残額と未納品パーツを反映
  const gateState = createDefaultState();
  gateState.debt = 0;
  gateState.debtCleared = true;
  gateState.gateStage = 0;
  gateState.day = 1;
  gateState.gateRepair = { creditsPaid: 3000, partsDelivered: [2, 0] };

  renderMain(container as unknown as HTMLElement, gateState, runtime, uiState);
  const gateShelfStart = container.innerHTML.indexOf('<div id="shelf-body">');
  const gateBeforeShelf = container.innerHTML.slice(0, gateShelfStart);
  const gateFromShelf = container.innerHTML.slice(gateShelfStart);

  assert.match(
    gateBeforeShelf,
    /<div id="shop-status-banner"><button type="button" class="owner-hint-banner shop-status-banner" data-action="open-gate-modal"/
  );
  assert.match(gateBeforeShelf, /店主のつぶやき/);
  assert.match(gateBeforeShelf, /17,000 CR/);
  assert.match(gateBeforeShelf, /港の焼きクラッカー×3/);
  assert.match(gateBeforeShelf, /再生パワーパック×5/);
  assert.doesNotMatch(gateFromShelf, /owner-hint-banner/);
  assert.doesNotMatch(gateFromShelf, /debt-drone-banner/);
});

// ===========================================================================
// 19. 倉庫の並び順＆整頓ボタン・openPickDialog候補順
// ===========================================================================
test('倉庫の並び順維持・整頓ボタンの活性制御・openPickDialog候補順を検証', () => {
  const state = createDefaultState();
  const uiState = createUiState();
  const pickDialog = createMockDialog();

  // 空・1種時は整頓ボタン disabled
  assert.match(renderWarehouseBodyHtml(state, uiState, false), /data-action="sort-warehouse" disabled>整頓<\/button>/);
  state.inv = { arm_r1_base: 2 };
  assert.match(renderWarehouseBodyHtml(state, uiState, false), /data-action="sort-warehouse" disabled>整頓<\/button>/);

  // 2種以上で入力順を維持（arm_r1_base → food_r1_base）、整頓ボタン有効
  state.inv = { arm_r1_base: 2, food_r1_base: 3 };
  const unsortedHtml = renderWarehouseBodyHtml(state, uiState, false);
  assert.match(unsortedHtml, /data-action="sort-warehouse">整頓<\/button>/);
  assert.ok(unsortedHtml.indexOf('data-id="arm_r1_base"') < unsortedHtml.indexOf('data-id="food_r1_base"'));

  openPickDialog(pickDialog as unknown as HTMLDialogElement, state, 0);
  assert.ok(pickDialog.innerHTML.indexOf('data-id="arm_r1_base"') < pickDialog.innerHTML.indexOf('data-id="food_r1_base"'));

  // sortWarehouseInventory 後はジャンル順（food_r1_base → arm_r1_base）になる
  assert.equal(sortWarehouseInventory(state).ok, true);
  const sortedHtml = renderWarehouseBodyHtml(state, uiState, false);
  assert.ok(sortedHtml.indexOf('data-id="food_r1_base"') < sortedHtml.indexOf('data-id="arm_r1_base"'));

  openPickDialog(pickDialog as unknown as HTMLDialogElement, state, 0);
  assert.ok(pickDialog.innerHTML.indexOf('data-id="food_r1_base"') < pickDialog.innerHTML.indexOf('data-id="arm_r1_base"'));
});

// ===========================================================================
// 20. 保有倉庫のTPボタン「強化可能」ツールチップ
// ===========================================================================
test('保有倉庫TPボタン: 条件充足かつ準備中のみ「強化可能」ツールチップを表示する', () => {
  const state = createDefaultState();
  const uiState = createUiState();

  state.tp = 149;
  assert.doesNotMatch(renderWarehouseBodyHtml(state, uiState, false), /tp-upgrade-callout/);

  state.tp = 150;
  const readyHtml = renderWarehouseBodyHtml(state, uiState, false);
  assert.match(
    readyHtml,
    /<span class="tp-upgrade-btn-wrap">[\s\S]*?data-action="open-tp-modal"[\s\S]*?<span class="rank-callout is-subtle tp-upgrade-callout" aria-label="強化可能">強化可能<\/span>\s*<\/span>/
  );

  // 営業中は非表示
  assert.doesNotMatch(renderWarehouseBodyHtml(state, uiState, true), /tp-upgrade-callout/);
});

// ===========================================================================
// 21. ON/OFFトグルスイッチの全体ボタン化 & メニュー内EN/賑わい表示
// ===========================================================================
test('ON/OFFトグルの単一ボタン化とメニュー内「使う」の現在EN/賑わい表示を検証', () => {
  const toggleOnHtml = renderSegmentToggle({
    labelHtml: '自動棚出ししない',
    ariaLabel: '自動棚出ししない',
    action: 'toggle-auto-shelf-lock',
    enabled: true,
    attrs: { 'data-id': 'food_r1_base' },
  });
  assert.match(
    toggleOnHtml,
    /<button type="button" class="seg-toggle" role="switch" aria-label="自動棚出ししない" aria-checked="true" data-action="toggle-auto-shelf-lock" data-id="food_r1_base">/
  );
  assert.match(toggleOnHtml, /<span class="seg-toggle-opt is-off" aria-hidden="true">OFF<\/span>/);
  assert.match(toggleOnHtml, /<span class="seg-toggle-opt is-on is-active" aria-hidden="true">ON<\/span>/);
  assert.doesNotMatch(toggleOnHtml, /data-value=/);

  const state = createDefaultState();
  state.en = 45;
  state.bustle = 37;
  state.inv = { gad_d2_base: 1, food_r1_final: 1, med_r1_final: 1 };
  const dialog = createMockDialog();

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'gad_d2_base', false, false);
  assert.match(dialog.innerHTML, /class="use-menu-status">現在EN <span class="mono">45 \/ 100<\/span>/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false, false);
  assert.match(dialog.innerHTML, /class="use-menu-status">現在の賑わい <span class="mono">37%<\/span>/);

  state.boomDaysLeft = 2;
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false, false);
  assert.match(dialog.innerHTML, /class="use-menu-status">現在の賑わい <span class="mono">100%（ブーム中）<\/span>/);

  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'med_r1_final', false, false);
  assert.doesNotMatch(dialog.innerHTML, /use-menu-status/);
});

// ===========================================================================
// 22. 自動陳列ドローンLv1・倉庫自動棚出しロックUI・店主入手ルートヒント
// ===========================================================================
test('自動陳列ドローンLv1で自動編成ボタン、倉庫ロック表示＆トグル、店主の未登録素材ルートヒントを検証', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.day = 1;
  state.lv.drone = 1;
  state.inv = { food_r1_base: 2 };
  const uiState = createUiState();

  // ドローンLv1で自動編成ボタン表示
  const shelfHtml = renderShelfSlotsHtml(state, uiState, true, false);
  assert.match(shelfHtml, /data-action="auto-arrange-shelves"/);

  // 店主のつぶやき：未登録前提素材がある間は「辺境ジャンク屋」を案内し、登録済みなら出ない
  const bannerWithHint = renderShopStatusBannerHtml(state);
  assert.match(bannerWithHint, /辺境ジャンク屋/);
  state.disc.food_r1_base = 1;
  state.disc.gad_r1_base = 1;
  const bannerWithoutHint = renderShopStatusBannerHtml(state);
  assert.doesNotMatch(bannerWithoutHint, /辺境ジャンク屋/);

  // 倉庫ロックトグル（倉庫メニューにはあり、棚メニューにはなし）
  const dialog = createMockDialog();
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.match(
    dialog.innerHTML,
    /role="switch" aria-label="自動棚出ししない" aria-checked="false" data-action="toggle-auto-shelf-lock" data-id="food_r1_base"/
  );
  assert.doesNotMatch(renderWarehouseBodyHtml(state, uiState, false), /is-shelf-lock/);

  assert.equal(toggleAutoShelfLock(state, 'food_r1_base').ok, true);
  assert.match(
    renderWarehouseBodyHtml(state, uiState, false),
    /<span class="status-chip is-shelf-lock">🔒 自動棚出し除外<\/span>/
  );
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.match(
    dialog.innerHTML,
    /role="switch" aria-label="自動棚出ししない" aria-checked="true" data-action="toggle-auto-shelf-lock" data-id="food_r1_base"/
  );

  state.shelf[0] = { id: 'med_r1_base', q: 1 };
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.doesNotMatch(dialog.innerHTML, /toggle-auto-shelf-lock/);
});

// ===========================================================================
// 23. モーダル再描画時のスクロール位置維持 & 在庫0朝OFF遅延削除
// ===========================================================================
test('モーダル再描画時のdialog-innerスクロール維持と在庫0朝OFFの遅延片付けを検証', () => {
  const innerMock = { scrollTop: 0 };
  const dialogState = {
    open: false,
    innerHTML: '',
    scrollTop: 0,
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
    querySelector(selector: string) {
      return selector === '.dialog-inner' ? innerMock : null;
    },
  };

  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = SUPPLY_CONFIG.autoMorningUnlockSold;
  state.autoMorning.food_r1_base = true;
  state.inv = { food_r1_base: 0 };

  // 初回オープン
  openWarehouseMenuDialog(dialogState as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.equal(dialogState.open, true);
  innerMock.scrollTop = 185;

  // 在庫0・朝ONを deferZeroCleanup: true でOFFにしても倉庫枠は維持され、同モーダル再描画でscrollTopが維持される
  assert.equal(toggleMorningAuto(state, 'food_r1_base', { deferZeroCleanup: true }).ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(state.inv, 'food_r1_base'), true);
  openWarehouseMenuDialog(dialogState as unknown as HTMLDialogElement, state, 'food_r1_base', false, false);
  assert.equal(innerMock.scrollTop, 185);

  // 別モーダル（図鑑詳細）へ遷移時はscrollTopを引き継がない
  innerMock.scrollTop = 0;
  openDexDetailDialog(dialogState as unknown as HTMLDialogElement, state, 'food_r1_base', false, 'warehouse:food_r1_base');
  assert.equal(innerMock.scrollTop, 0);

  // モーダルクローズ時相当の cleanupZeroInventory で在庫0・非自動枠が片付く
  cleanupZeroInventory(state);
  assert.equal(Object.prototype.hasOwnProperty.call(state.inv, 'food_r1_base'), false);
});

