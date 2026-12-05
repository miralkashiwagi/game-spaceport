import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDefaultState } from '../src/engine/state.ts';
import { createRuntimeState } from '../src/engine/simulation.ts';
import { ITEMS, getItem } from '../src/data/registry.ts';
import { PHASE_CONFIG } from '../src/config/balance.ts';
import { renderSegmentToggle, renderSoldProgress } from '../src/ui/components.ts';
import { formatNumber } from '../src/ui/format.ts';
import { renderDexViewHtml } from '../src/ui/renderDex.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import { renderFacilityListHtml } from '../src/ui/renderFacilities.ts';
import { renderHeaderTop, renderNewsTicker, renderPrepTabs } from '../src/ui/renderHeader.ts';
import {
  enterMarketTab,
  getUnlockedMarketVenues,
  renderMarketViewHtml,
  resolveInitialMarketVenue,
} from '../src/ui/renderMarket.ts';
import { renderMain } from '../src/ui/renderMain.ts';
import { renderLogBox, renderOpsBox } from '../src/ui/renderOps.ts';
import { renderSalvageContent, renderSalvageViewHtml } from '../src/ui/renderSalvage.ts';
import {
  renderBustleHtml,
  renderShelfSlotsHtml,
  renderWarehouseBodyHtml,
} from '../src/ui/renderShop.ts';
import {
  createDayResultModalPayload,
  openDexDetailDialog,
  openDiscardInventoryConfirmDialog,
  openDiscardShelfConfirmDialog,
  openImportSaveConfirmDialog,
  openInfoDialog,
  openLogDialog,
  openPickDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openStartDayConfirmDialog,
  openStoryLogDialog,
  openSwapShelfDialog,
  openWarehouseMenuDialog,
  renderRankContentHtml,
} from '../src/ui/modals.ts';
import { getStoryBeat } from '../src/data/stories.ts';
import { setShelfSlot } from '../src/engine/actions.ts';
import { getStartDayShelfWarnings, getStorageCapacity } from '../src/engine/selectors.ts';
import type { UiState } from '../src/types.ts';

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
    displayCredits: 2000,
    closedSections: {},
    lastDaySummary: null,
    soldFlashUntil: {},
    muted: false,
    ...overrides,
  };
}

test('renderSoldProgress は999未満と999以上で表示を切り替える', () => {
  const below = renderSoldProgress(1);
  assert.match(below, /販売 <span class="mono">1\/999<\/span>/);
  assert.doesNotMatch(below, /is-mastered/);

  const mastered = renderSoldProgress(999);
  assert.match(mastered, /is-mastered/);
  assert.match(mastered, /販売 <span class="mono">999\/999<\/span>/);
  assert.match(mastered, /★/);
});

test('倉庫カードはリビルド解放前の解析ゲージを隠し、全アイテムに総販売個数を表示する', () => {
  const state = createDefaultState();
  state.inv = {
    food_r1_base: 5, // unlockSold: 15 (未解放)
    food_r1_final: 2, // rebuildなし
  };
  state.sold.food_r1_base = 3;
  state.sold.food_r1_final = 999;

  const html = renderWarehouseBodyHtml(state, createUiState());
  assert.doesNotMatch(html, /解析中:/);
  assert.match(html, /販売 <span class="mono">3\/999<\/span>/);
  assert.match(html, /is-mastered">販売 <span class="mono">999\/999<\/span>/);

  state.sold.food_r1_base = 15;
  const unlockedHtml = renderWarehouseBodyHtml(state, createUiState());
  assert.match(unlockedHtml, /data-action="open-warehouse-menu"/);
  assert.match(unlockedHtml, /data-action="rebuild" data-id="food_r1_base" data-count="1"/);
  assert.match(unlockedHtml, /販売 <span class="mono">15\/999<\/span>/);
});

test('陳列棚カードに総販売個数を表示し、図鑑カードの解析ゲージは維持する', () => {
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.shelf[0] = { id: 'food_r1_base', q: 4 };
  state.sold.food_r1_base = 7;

  const shelfHtml = renderShelfSlotsHtml(state, createUiState());
  assert.match(shelfHtml, /slot-meta/);
  assert.match(shelfHtml, /販売 <span class="mono">7\/999<\/span>/);
  assert.match(shelfHtml, /<span class="rebuild-remain-tag">リビルドあと8個<\/span>/);

  const dexHtml = renderDexViewHtml(state, createUiState({ prepTab: 'dex' }));
  assert.match(dexHtml, /解析 7 \/ 15/);
});

test('商業区ロビーとジャンク屋ヒントは次ランク解禁分のみ段階的にほのめかす', () => {
  const state = createDefaultState();
  const phase1Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
  assert.match(phase1Lobby, /辺境ジャンク屋/);
  assert.match(phase1Lobby, /未開放施設/);
  assert.match(phase1Lobby, /🔒 ランクGで解禁/);
  assert.match(phase1Lobby, /ランクGで新たな素材の取扱いが解禁されます/);
  assert.doesNotMatch(phase1Lobby, /定期行商ドック/);
  assert.doesNotMatch(phase1Lobby, /サルベージ探査機|サルベージ管制卓/);
  assert.doesNotMatch(phase1Lobby, /星間バイオ・メディカル商会/);
  assert.doesNotMatch(phase1Lobby, /未開発区画/);
  assert.doesNotMatch(phase1Lobby, /ランクCで上位素材の取扱いが解禁されます/);

  state.phase = 2;
  const phase2Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
  assert.match(phase2Lobby, /定期行商ドック/);
  assert.doesNotMatch(phase2Lobby, /未開放施設/);
  assert.doesNotMatch(phase2Lobby, /未開発区画/);
  assert.doesNotMatch(phase2Lobby, /星間バイオ・メディカル商会/);
  assert.doesNotMatch(phase2Lobby, /軌道軍需払い下げデポ/);
  assert.doesNotMatch(phase2Lobby, /サルベージ探査機|サルベージ管制卓/);
  assert.match(renderSalvageViewHtml(state), /宙域サルベージはランクFで解禁されます。/);

  state.phase = 3;
  const phase3Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
  assert.doesNotMatch(phase3Lobby, /サルベージ探査機|サルベージ管制卓/);
  assert.match(phase3Lobby, /未開発区画/);
  assert.match(phase3Lobby, /🔒 ランクEで開店/);
  assert.doesNotMatch(phase3Lobby, /星間バイオ・メディカル商会/);
  assert.doesNotMatch(phase3Lobby, /軌道軍需払い下げデポ/);

  state.phase = 4;
  const phase4Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
  assert.match(phase4Lobby, /星間バイオ・メディカル商会/);
  assert.match(phase4Lobby, /未開発区画/);
  assert.match(phase4Lobby, /🔒 ランクDで開店/);
  assert.doesNotMatch(phase4Lobby, /軌道軍需払い下げデポ/);

  state.phase = 5;
  const phase5Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
  assert.match(phase5Lobby, /軌道軍需払い下げデポ/);
  assert.match(phase5Lobby, /ランクCで上位素材の取扱いが解禁されます/);
  assert.doesNotMatch(phase5Lobby, /古代遺物・深宇宙ブローカー/);
  assert.match(phase5Lobby, /🔒 ランクCで開店/);
});

test('設備一覧は次ランク解禁分のみ伏せカードで表示し、2ランク以上先は非表示にする', () => {
  const state = createDefaultState();
  state.lv.shelf = 1; // Phase 1でLv1導入済みの設備はそのまま表示される

  const phase1Html = renderFacilityListHtml(state);
  assert.match(phase1Html, /陳列棚拡張/);
  assert.match(phase1Html, /Lv1\/4/);
  assert.match(phase1Html, /倉庫拡張/);
  assert.match(phase1Html, /新規設備/);
  assert.match(phase1Html, /正規ショップ認可（ランクG）で導入可能になります/);
  assert.doesNotMatch(phase1Html, /量子3Dプリンタ/);
  assert.doesNotMatch(phase1Html, /工房リアクター/);
  assert.doesNotMatch(phase1Html, /高精度スキャナ/);
  assert.doesNotMatch(phase1Html, /要ランクF/);
  assert.doesNotMatch(phase1Html, /要ランクE/);

  state.phase = 2;
  const phase2Html = renderFacilityListHtml(state);
  assert.doesNotMatch(phase2Html, /量子3Dプリンタ/);
  assert.match(phase2Html, /工房リアクター/);
  assert.match(phase2Html, /次のLvでEN上限 \+50/);
  assert.match(phase2Html, /ランクFへ昇格すると導入可能になります/);
  assert.doesNotMatch(phase2Html, /高精度スキャナ/);
  assert.doesNotMatch(phase2Html, /サルベージ探査機|サルベージ管制卓/);
  assert.doesNotMatch(phase2Html, /要ランクE/);
});

test('リビルド詳細の成果物プレビューは図鑑未開放の通常成果物と変異をマスクする', () => {
  const dialogState = {
    open: false,
    innerHTML: '',
    showModal() {
      dialogState.open = true;
    },
  };
  const dialog = dialogState as unknown as HTMLDialogElement;

  const state = createDefaultState();
  state.inv.med_r1_mid = 3;
  // med_r1_mid -> to: med_r1_final, mutation: med_r1_mut
  openRebuildDialog(dialog, state, 'med_r1_mid', false);
  assert.match(dialogState.innerHTML, /<h2 id="info-dialog-title" class="dialog-title">/);
  assert.match(dialogState.innerHTML, /<span>通常成果物<\/span><b>？？？ ×1<\/b>/);
  assert.match(dialogState.innerHTML, /<span>変異<\/span><b>変異発生の可能性あり<\/b>/);
  assert.doesNotMatch(dialogState.innerHTML, /変異発生率/);

  // 通常成果物と変異の両方を開放すると実名と確率が表示される
  state.disc.med_r1_final = 1;
  state.disc.med_r1_mut = 1;
  openRebuildDialog(dialog, state, 'med_r1_mid', false);
  assert.match(dialogState.innerHTML, /<span>通常成果物<\/span><b>高速細胞修復アンプル ×1<\/b>/);
  assert.match(dialogState.innerHTML, /<span>変異先<\/span><b>ナノ医療オートリペア剤<\/b>/);
  assert.match(dialogState.innerHTML, /<span>変異発生率<\/span><b class="mono">0\.8%<\/b>/);

  // 変異が存在しないアイテムでは「変異: なし」のみ表示し、0.0%は出さない
  state.inv.food_sp_base = 2;
  openRebuildDialog(dialog, state, 'food_sp_base', false);
  assert.match(dialogState.innerHTML, /<span>変異<\/span><b>なし<\/b>/);
  assert.doesNotMatch(dialogState.innerHTML, /変異発生率/);

  // 店舗ランクモーダルの次ランク特典は具体名のまま維持
  const rankHtml = renderRankContentHtml(state, false);
  assert.match(rankHtml, /正規ショップ認可\(ランクG\)・特殊素材・定期行商解禁/);
});

test('市場・行商・サルベージ・リビルドENのニュース価格/消費ハイライトとCR判定を検証', () => {
  // 1. 市場ショップ割引 (frontier_supply_surplus: food 0.8x -> food_r1_base 30 -> 24 CR)
  const shopDiscountState = createDefaultState();
  shopDiscountState.news = 'frontier_supply_surplus';
  shopDiscountState.cr = 25; // 通常価格30 CRでは買えないが割引24 CRなら+1とMAX(1個)が有効
  const discountHtml = renderMarketViewHtml(
    shopDiscountState,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  assert.match(discountHtml, /market-price-line mono is-news-down">24 CR/);
  assert.match(discountHtml, /data-action="buy" data-id="food_r1_base" data-qty="1">/);
  assert.match(discountHtml, /data-action="buy" data-id="food_r1_base" data-qty="1" title="最大 1個購入">/);
  assert.match(discountHtml, /data-action="buy" data-id="med_r1_base" data-qty="1" disabled/);

  // 市場ショップ高騰 (military_inspection: arm 1.2x -> arm_r1_base 80 -> 96 CR)
  const shopUpState = createDefaultState();
  shopUpState.phase = 4;
  shopUpState.news = 'military_inspection';
  shopUpState.cr = 85; // 通常80 CRなら買えたが96 CR高騰で買えない
  const upHtml = renderMarketViewHtml(
    shopUpState,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  assert.match(upHtml, /market-price-line mono is-news-up">96 CR/);
  assert.match(upHtml, /data-action="buy" data-id="arm_r1_base" data-qty="1" disabled/);

  // 2. 定期行商割引 (merchant_caravan: 0.8x -> food_e1_base 630 -> 504 CR)
  const traderState = createDefaultState();
  traderState.phase = 3;
  traderState.news = 'merchant_caravan';
  traderState.cr = 550; // 通常630 CRでは買えないが504 CRなら購入可能
  traderState.trader = {
    nextArrivalDay: 5,
    arrivalCount: 1,
    route: 'e1',
    stock: { food_e1_base: 5 },
    bargainIds: [],
    prices: {},
    lastItemIds: [],
  };
  const traderHtml = renderMarketViewHtml(
    traderState,
    createUiState({ prepTab: 'market', marketVenue: 'trader' })
  );
  assert.match(traderHtml, /market-price-line mono is-news-down">504 CR/);
  assert.match(traderHtml, /data-action="buy-trader" data-id="food_e1_base" data-qty="1">/);
  assert.match(traderHtml, /data-action="buy-trader" data-id="food_e1_base" data-qty="1" title="最大 1個購入">/);

  // 3. サルベージ派遣費割引 (debris_storm: 0.7x -> nearbyDebris 250 -> 175 CR)
  const salvageState = createDefaultState();
  salvageState.phase = 4;
  salvageState.lv.salvage = 1;
  salvageState.news = 'debris_storm';
  salvageState.cr = 180; // 通常250 CRでは不足だが175 CRなら派遣可能
  const salvageHtml = renderSalvageContent(salvageState);
  assert.match(salvageHtml, /is-news-down">175 CR<\/span>/);
  assert.match(salvageHtml, /data-action="dispatch-salvage" data-zone="nearbyDebris">/);

  salvageState.cr = 100; // 175 CR未満ならdisabled
  const salvageShortHtml = renderSalvageContent(salvageState);
  assert.match(salvageShortHtml, /data-action="dispatch-salvage" data-zone="nearbyDebris" disabled>/);

  // 4. リビルドEN軽減 (power_grid_surplus: 0.75x -> med_r1_mid 24 -> 18 EN)
  const enState = createDefaultState();
  enState.phase = 2;
  enState.news = 'power_grid_surplus';
  enState.sold.med_r1_mid = 25;
  enState.inv.med_r1_mid = 3;
  const warehouseHtml = renderWarehouseBodyHtml(enState, createUiState());
  assert.match(warehouseHtml, /<span class="mono is-news-down">18EN<\/span>/);

  const dialogState = { open: false, innerHTML: '', showModal() { dialogState.open = true; } };
  openRebuildDialog(dialogState as unknown as HTMLDialogElement, enState, 'med_r1_mid', false);
  assert.match(dialogState.innerHTML, /<b class="mono is-news-down">18 EN<\/b>/);
});

test('レアニュース時にティッカーとドロワーへ .is-rare クラスを付与する', () => {
  const createMockTicker = () => {
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    return {
      classes,
      attrs,
      dataset: {} as Record<string, string>,
      tabIndex: -1,
      title: '',
      innerHTML: '',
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
      },
      setAttribute(k: string, v: string) {
        attrs.set(k, v);
      },
    };
  };

  const state = createDefaultState();
  const ticker = createMockTicker();
  const drawer = { innerHTML: '' } as unknown as HTMLDialogElement;

  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.equal(ticker.classes.has('is-rare'), false);
  renderDrawer(drawer, state, createUiState());
  assert.doesNotMatch(drawer.innerHTML, /drawer-news-box is-rare/);

  state.news = 'meteor_market_rush';
  state.newsDaysLeft = 2;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.equal(ticker.classes.has('is-rare'), true);
  assert.match(ticker.innerHTML, /更新まであと2日/);
  renderDrawer(drawer, state, createUiState());
  assert.match(drawer.innerHTML, /drawer-news-box is-rare/);
  assert.match(drawer.innerHTML, /更新まであと2日/);
});

test('図鑑一覧は発見済みカードをシンプル化し、未発見カードのネタバレを防ぐ', () => {
  const state = createDefaultState();
  const baseItem = getItem('food_r1_base')!;
  state.lv.autoSupply = 2;
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 999;
  state.autoMorning.food_r1_base = true;
  state.autoRealtime.food_r1_base = true;

  const dexHtml = renderDexViewHtml(
    state,
    createUiState({ prepTab: 'dex', dexFilter: 'food', sourceFilter: 'all' })
  );

  assert.match(dexHtml, /<button type="button" class="dex-card is-interactive is-mastered"[^>]*data-action="open-dex-detail" data-id="food_r1_base">/);
  assert.match(dexHtml, new RegExp(`売値 <span class="mono">${formatNumber(baseItem.sellPrice)} CR</span>`));
  assert.match(dexHtml, /販売 <span class="mono">999<\/span>個/);
  assert.match(dexHtml, /★ 解析完了/);
  assert.match(dexHtml, /<span class="status-chip is-wholesale">卸可<\/span>/);
  assert.match(dexHtml, /<span class="status-chip is-auto">朝ON<\/span>/);
  assert.match(dexHtml, /<span class="status-chip is-auto">随時ON<\/span>/);

  assert.doesNotMatch(dexHtml, /dex-prices/);
  assert.doesNotMatch(dexHtml, /入手元:/);
  assert.doesNotMatch(dexHtml, /data-action="buy-wholesale"/);
  assert.doesNotMatch(dexHtml, /data-action="toggle-auto-morning"/);
  assert.doesNotMatch(dexHtml, /data-action="toggle-auto-realtime"/);

  // 未発見アイテム（food_r1_mid 等）は ???・ジャンル・未発見のみ表示し、入手元や解析ゲージ・詳細遷移を付けない
  const midItem = getItem('food_r1_mid')!;
  assert.match(dexHtml, /<article class="dex-card is-undiscovered"[^>]*>\s*<div class="dex-card-head">\s*<b class="item-name">？？？<\/b>/);
  assert.match(dexHtml, /<small>未発見<\/small>/);
  assert.doesNotMatch(dexHtml, new RegExp(midItem.name));
  assert.doesNotMatch(dexHtml, /data-action="open-dex-detail" data-id="food_r1_mid"/);
  assert.doesNotMatch(dexHtml, /解析 0 \//);
});

test('図鑑詳細モーダルは未発見で開かず、詳細情報・ネタバレマスク・卸発注2ボタンを描画する', () => {
  const createMockDialog = () => {
    const dialogState = {
      open: false,
      innerHTML: '',
      dataset: {} as Record<string, string>,
      showModal() {
        dialogState.open = true;
      },
    };
    return dialogState;
  };

  // 1. 未発見アイテムでは開かない
  const state = createDefaultState();
  const closedDialog = createMockDialog();
  openDexDetailDialog(closedDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
  assert.equal(closedDialog.open, false);
  assert.equal(closedDialog.innerHTML, '');
  assert.equal(closedDialog.dataset.dexItemId, undefined);

  // 2. リビルド対象・変異先ありのアイテム：未開放の成果物と変異先を ??? にマスク
  state.disc.med_r1_mid = 1;
  state.sold.med_r1_mid = 5;
  state.inv.med_r1_mid = 3;
  state.shelf[0] = { id: 'med_r1_mid', q: 4 };
  state.cr = 1234;

  const medDialog = createMockDialog();
  openDexDetailDialog(medDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
  assert.equal(medDialog.open, true);
  assert.equal(medDialog.dataset.dexItemId, 'med_r1_mid');
  assert.match(medDialog.innerHTML, /入手元/);
  assert.match(medDialog.innerHTML, /累計販売数.*5 個/);
  assert.match(medDialog.innerHTML, /倉庫 3個 \/ 棚 4個/);
  assert.match(medDialog.innerHTML, /1,234 CR/);
  assert.match(medDialog.innerHTML, /売値/);
  assert.match(medDialog.innerHTML, /市場価格/);
  assert.match(medDialog.innerHTML, /卸単価/);
  assert.match(medDialog.innerHTML, /自動補充単価/);
  assert.match(medDialog.innerHTML, /解析 5 \//);
  assert.match(medDialog.innerHTML, /<span>通常成果物<\/span><b>？？？<\/b>/);
  assert.match(medDialog.innerHTML, /<span>変異先<\/span><b>？？？<\/b>/);

  // 成果物・変異先を開放すると実名＋基礎発生率が表示される
  const medItem = getItem('med_r1_mid')!;
  const medTarget = getItem(medItem.rebuild!.to)!;
  const medMut = getItem(medItem.rebuild!.mutation!.itemId)!;
  state.disc[medTarget.id] = 1;
  state.disc[medMut.id] = 1;
  openDexDetailDialog(medDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
  assert.match(medDialog.innerHTML, new RegExp(`<span>通常成果物</span><b>${medTarget.name}</b>`));
  const expectedBaseRate = Math.round(medItem.rebuild!.mutation!.baseRate * 100);
  assert.match(
    medDialog.innerHTML,
    new RegExp(`<span>変異先</span><b>${medMut.name}（基礎発生率 ${expectedBaseRate}%）</b>`)
  );

  // 3. 卸発注セクション（+50, +100 のみ）と割引後の自動補充単価・CR不足時の disabled
  const foodBase = getItem('food_r1_base')!;
  state.lv.autoSupply = 2;
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 999;
  state.cr = foodBase.wholesalePrice * 50; // +50 は購入可能、+100 は不足

  const foodDialog = createMockDialog();
  openDexDetailDialog(foodDialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.match(
    foodDialog.innerHTML,
    new RegExp(`自動補充単価: <span class="mono">${formatNumber(foodBase.buyPrice)} CR/個</span>（基本 ${formatNumber(foodBase.autoBuyPrice)} CRから割引中）`)
  );
  assert.match(foodDialog.innerHTML, /<span>自動補充単価<\/span><b class="mono">30 CR（基本 34 CRから割引）<\/b>/);
  assert.match(foodDialog.innerHTML, /data-action="toggle-auto-morning"/);
  assert.match(foodDialog.innerHTML, /data-action="toggle-auto-realtime"/);
  assert.match(foodDialog.innerHTML, /data-action="buy-wholesale" data-id="food_r1_base" data-qty="50">/);
  assert.match(foodDialog.innerHTML, new RegExp(`\\+50[\\s\\S]*${formatNumber(foodBase.wholesalePrice * 50)} CR`));
  assert.match(foodDialog.innerHTML, /data-action="buy-wholesale" data-id="food_r1_base" data-qty="100" disabled>/);
  assert.match(foodDialog.innerHTML, new RegExp(`\\+100[\\s\\S]*${formatNumber(foodBase.wholesalePrice * 100)} CR`));
  assert.doesNotMatch(foodDialog.innerHTML, /data-qty="(?:1|10|25)"/);

  // 営業中は両方 disabled
  openDexDetailDialog(foodDialog as unknown as HTMLDialogElement, state, 'food_r1_base', true);
  assert.match(foodDialog.innerHTML, /data-action="buy-wholesale" data-id="food_r1_base" data-qty="50" disabled>/);
  assert.match(foodDialog.innerHTML, /data-action="buy-wholesale" data-id="food_r1_base" data-qty="100" disabled>/);
});

test('図鑑の段階的解析ゲージ・解析状態フィルタ・変異品詳細モーダルを検証', () => {
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 45; // 段階2: 45 / 100
  state.disc.food_r1_final = 1;
  state.sold.food_r1_final = 320; // リビルドなし品: 320 / 999
  state.disc.food_r1_mut = 1;
  state.sold.food_r1_mut = 999; // 変異品解析完了

  const allHtml = renderDexViewHtml(
    state,
    createUiState({ prepTab: 'dex', dexFilter: 'food', analysisFilter: 'all' })
  );
  assert.match(allHtml, /解析 45 \/ 100/);
  assert.match(allHtml, /解析 320 \/ 500/);
  assert.match(allHtml, /★ 解析完了/);
  assert.match(allHtml, /data-action="set-analysis-filter" data-analysis="all"[^>]*>[\s\S]*すべて（40）/);
  assert.match(allHtml, /data-action="set-analysis-filter" data-analysis="incomplete"[^>]*>[\s\S]*未完了（2）/);
  assert.match(allHtml, /data-action="set-analysis-filter" data-analysis="complete"[^>]*>[\s\S]*解析完了（1）/);

  // 未完了フィルタ: 発見済みかつ999未満の2種のみ表示（未発見・999完了は非表示）
  const incompleteHtml = renderDexViewHtml(
    state,
    createUiState({ prepTab: 'dex', dexFilter: 'food', analysisFilter: 'incomplete' })
  );
  assert.match(incompleteHtml, /data-id="food_r1_base"/);
  assert.match(incompleteHtml, /data-id="food_r1_final"/);
  assert.doesNotMatch(incompleteHtml, /data-id="food_r1_mut"/);
  assert.doesNotMatch(incompleteHtml, /is-undiscovered/);

  // 解析完了フィルタ: 999到達の1種のみ表示
  const completeHtml = renderDexViewHtml(
    state,
    createUiState({ prepTab: 'dex', dexFilter: 'food', analysisFilter: 'complete' })
  );
  assert.match(completeHtml, /class="dex-card is-interactive is-mastered"[^>]*data-id="food_r1_mut"/);
  assert.doesNotMatch(completeHtml, /data-id="food_r1_base"/);
  assert.doesNotMatch(completeHtml, /is-undiscovered/);

  // 詳細モーダル: 全商品に次の解放目標を表示し、変異品999でも自動補充・卸発注を表示
  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  const dialog = dialogState as unknown as HTMLDialogElement;

  openDexDetailDialog(dialog, state, 'food_r1_base', false);
  assert.match(dialogState.innerHTML, /<span>次の解放目標<\/span><b>自動仕入れ手数料30%減<\/b>/);

  state.sold.food_r1_base = 120;
  openDexDetailDialog(dialog, state, 'food_r1_base', false);
  assert.match(dialogState.innerHTML, /<span>次の解放目標<\/span><b>自動仕入れ手数料60%減<\/b>/);

  state.sold.food_r1_base = 500;
  openDexDetailDialog(dialog, state, 'food_r1_base', false);
  assert.match(dialogState.innerHTML, /<span>次の解放目標<\/span><b>メーカー卸契約・手数料無料<\/b>/);

  openDexDetailDialog(dialog, state, 'food_r1_final', false);
  assert.match(dialogState.innerHTML, /<span>次の解放目標<\/span><b>自動仕入れ手数料60%減<\/b>/);

  state.sold.food_r1_final = 500;
  openDexDetailDialog(dialog, state, 'food_r1_final', false);
  assert.match(dialogState.innerHTML, /<span>次の解放目標<\/span><b>メーカー卸契約・自動仕入れ解放<\/b>/);

  state.sold.food_r1_mut = 100;
  openDexDetailDialog(dialog, state, 'food_r1_mut', false);
  assert.match(dialogState.innerHTML, /<span>次の解放目標<\/span><b>自動仕入れ手数料60%減<\/b>/);
  assert.doesNotMatch(dialogState.innerHTML, /data-action="buy-wholesale"/);

  state.lv.autoSupply = 2;
  state.sold.food_r1_mut = 999;
  state.cr = 500000;
  openDexDetailDialog(dialog, state, 'food_r1_mut', false);
  assert.match(dialogState.innerHTML, /<span>次の解放目標<\/span><b>解析完了<\/b>/);
  assert.match(dialogState.innerHTML, /data-action="toggle-auto-morning" data-id="food_r1_mut"/);
  assert.match(dialogState.innerHTML, /data-action="toggle-auto-realtime" data-id="food_r1_mut"/);
  assert.match(dialogState.innerHTML, /data-action="buy-wholesale" data-id="food_r1_mut" data-qty="50"/);
  assert.match(dialogState.innerHTML, /data-action="buy-wholesale" data-id="food_r1_mut" data-qty="100"/);
});

test('renderHeaderTop はランク名のみを表示し、状況に応じたコールアウト吹き出しを切り替える', () => {
  const headerEl = { innerHTML: '' } as unknown as HTMLElement;
  const uiState = createUiState();

  // Phase 1 DAY 1〜3: 返済未達 / 2,000 CR でも吹き出しなし
  const state = createDefaultState();
  state.cr = 500;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /<span class="rank-badge">無認可<\/span>/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-summary/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  state.day = 3;
  state.cr = 2000;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /class="rank-pill is-ready"/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  // Phase 1 DAY 1〜3: 全額返済可能 -> 通常の昇格可能!
  state.cr = 10000;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /class="rank-callout"[^>]*>昇格可能!<\/span>/);

  // Phase 1 DAY 4: 1,000〜2,999 CR ではピルのハイライトのみで吹き出しなし
  state.day = 4;
  for (const cr of [1000, 2000, 2999]) {
    state.cr = cr;
    renderHeaderTop(headerEl, state, uiState);
    assert.match(headerEl.innerHTML, /class="rank-pill is-ready"/);
    assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  }

  // Phase 1 DAY 4: 3,000 CR で控えめな返済可能コールアウト
  state.cr = 3000;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /class="rank-callout is-subtle"[^>]*>返済可能<\/span>/);

  // 一度でも返済済みなら DAY 4・3,000 CR でも吹き出しなし
  state.debt = 9000;
  renderHeaderTop(headerEl, state, uiState);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  state.debt = 10000;

  // Phase 1 DAY 4: 全額返済可能 -> 昇格可能!（is-subtleなし）
  state.cr = 10000;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /class="rank-callout"[^>]*>昇格可能!<\/span>/);

  // Phase 2: 条件未達 -> 吹き出しなし / 条件達成 -> 昇格可能!
  state.phase = 2;
  state.debt = 0;
  state.cr = PHASE_CONFIG[2].examFee;
  state.total = PHASE_CONFIG[2].requiredTotalSales - 1;
  for (let i = 0; i < PHASE_CONFIG[2].requiredDiscovered; i += 1) {
    state.disc[ITEMS[i].id] = 1;
    state.sold[ITEMS[i].id] = 1;
  }
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /<span class="rank-badge">RANK G<\/span>/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  state.total = PHASE_CONFIG[2].requiredTotalSales;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /class="rank-callout"[^>]*>昇格可能!<\/span>/);

  // Phase 8: 買収可能!
  state.phase = 8;
  state.cr = PHASE_CONFIG[8].routePrice;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /class="rank-callout"[^>]*>買収可能!<\/span>/);

  // Clear: OWNER で吹き出しなし
  state.end = true;
  renderHeaderTop(headerEl, state, uiState);
  assert.match(headerEl.innerHTML, /<span class="rank-badge">OWNER<\/span>/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
});

test('市場の常設店舗は在庫あり時に店舗バッジを非表示にし、在庫0で「在庫切れ」を表示する', () => {
  const state = createDefaultState();
  const inStockLobby = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'lobby' })
  );
  // ジャンク屋カード・詳細ヘッダーに「在庫 ○」バッジは出ない（ロック中施設のバッジのみ）
  assert.doesNotMatch(inStockLobby, /<span class="venue-badge is-available/);
  assert.doesNotMatch(inStockLobby, /在庫切れ/);
  // 各商品行の在庫ラベルは維持される
  assert.match(inStockLobby, /<span class="stock-label mono ">在庫 22<\/span>/);

  // ジャンク屋の全取扱商品を在庫0にする
  for (const item of ITEMS) {
    if (item.shopId === 'junk') {
      state.marketStock[item.id] = 0;
    }
  }
  const soldOutHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  assert.match(soldOutHtml, /<span class="venue-badge is-soldout mono">在庫切れ<\/span>/);
  assert.match(soldOutHtml, /<span class="stock-label mono is-empty">SOLD OUT<\/span>/);
});

test('resolveInitialMarketVenue は本日実際に利用できる施設数に応じて junk または lobby を返す', () => {
  const state = createDefaultState();
  assert.deepEqual(getUnlockedMarketVenues(state), ['junk']);
  assert.equal(resolveInitialMarketVenue(state), 'junk');

  // Phase 2: 行商不在なら junk、入港中なら lobby
  state.phase = 2;
  assert.deepEqual(getUnlockedMarketVenues(state), ['junk', 'trader']);
  assert.equal(resolveInitialMarketVenue(state), 'junk');
  state.trader.route = 'e1';
  assert.equal(resolveInitialMarketVenue(state), 'lobby');

  // Phase 3: サルベージは市場から独立したため、行商不在なら junk、入港中なら lobby
  state.phase = 3;
  state.trader.route = null;
  assert.deepEqual(getUnlockedMarketVenues(state), ['junk', 'trader']);
  assert.equal(resolveInitialMarketVenue(state), 'junk');
  state.trader.route = 'e1';
  assert.equal(resolveInitialMarketVenue(state), 'lobby');

  // Phase 4: バイオ商会開店後は行商不在でも lobby
  state.phase = 4;
  state.trader.route = null;
  assert.deepEqual(getUnlockedMarketVenues(state), ['junk', 'bio', 'trader']);
  assert.equal(resolveInitialMarketVenue(state), 'lobby');

  // Phase 5: 軍需デポも解禁
  state.phase = 5;
  assert.deepEqual(getUnlockedMarketVenues(state), ['junk', 'bio', 'defense', 'trader']);
  assert.equal(resolveInitialMarketVenue(state), 'lobby');
});

test('openStartDayConfirmDialog は未セット棚・在庫0棚と安全なキャンセル・開始ボタンを描画する', () => {
  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: { dexItemId: 'food_r1_base' } as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  const state = createDefaultState();
  state.shelf = [
    { id: 'food_r1_base', q: 0 },
    { id: null, q: 0 },
  ];
  const warnings = getStartDayShelfWarnings(state);
  openStartDayConfirmDialog(dialogState as unknown as HTMLDialogElement, warnings);

  assert.equal(dialogState.open, true);
  assert.equal(dialogState.dataset.dexItemId, undefined);
  assert.match(dialogState.innerHTML, /このまま営業を開始しますか？/);
  assert.match(dialogState.innerHTML, /未セットの棚:/);
  assert.match(dialogState.innerHTML, /#2（1枠）/);
  assert.match(dialogState.innerHTML, /在庫0の棚:/);
  assert.match(dialogState.innerHTML, new RegExp(`#1 ${getItem('food_r1_base')!.name}`));
  assert.match(dialogState.innerHTML, /data-action="confirm-start-day"/);
  assert.match(dialogState.innerHTML, /<button type="submit" class="btn-full" autofocus>キャンセル<\/button>/);
});

test('renderLogBox は重要イベント固定枠やフィルタを出さず新しい順の時系列で描画する', () => {
  const container = { innerHTML: '' } as unknown as HTMLElement;
  const state = createDefaultState();
  state.log = [];

  renderLogBox(container, state);
  assert.match(container.innerHTML, /営業ログはまだありません。/);
  assert.doesNotMatch(container.innerHTML, /重要イベント|log-pinned|log-filter-bar|set-log-filter/);

  state.log = [
    { t: '1日目 営業開始', c: 'sys' },
    { t: '新商品解禁', c: 'unl' },
    { t: '突然変異が発生', c: 'mut' },
    { t: '銀河ニュース更新', c: 'news' },
  ];
  renderLogBox(container, state);

  assert.doesNotMatch(container.innerHTML, /重要イベント|log-pinned|log-filter-bar|set-log-filter/);
  assert.match(container.innerHTML, /<div class="log-entry news">銀河ニュース更新<\/div>/);
  assert.match(container.innerHTML, /<div class="log-entry mut">突然変異が発生<\/div>/);
  assert.match(container.innerHTML, /<div class="log-entry unl">新商品解禁<\/div>/);
  assert.match(container.innerHTML, /<div class="log-entry sys">1日目 営業開始<\/div>/);

  const idxNews = container.innerHTML.indexOf('銀河ニュース更新');
  const idxMut = container.innerHTML.indexOf('突然変異が発生');
  const idxUnl = container.innerHTML.indexOf('新商品解禁');
  const idxSys = container.innerHTML.indexOf('1日目 営業開始');
  assert.ok(idxNews >= 0 && idxNews < idxMut && idxMut < idxUnl && idxUnl < idxSys);
});

test('renderDrawer は営業ログ確認ボタンを含み、openLogDialog がモーダルにログを描画する', () => {
  const state = createDefaultState();
  state.log = [
    { t: '古いログ', c: 'sys' },
    { t: '新しいイベント', c: 'unl' },
  ];

  const drawer = { innerHTML: '' } as unknown as HTMLDialogElement;
  renderDrawer(drawer, state, createUiState());
  assert.match(drawer.innerHTML, /drawer-actions-col/);
  assert.match(drawer.innerHTML, /data-action="open-rank-modal"/);
  assert.match(drawer.innerHTML, /data-action="open-log-modal"[^>]*>営業ログを確認<\/button>/);

  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: { dexItemId: 'food_r1_base' } as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  openLogDialog(dialogState as unknown as HTMLDialogElement, state);

  assert.equal(dialogState.open, true);
  assert.equal(dialogState.dataset.dexItemId, undefined);
  assert.match(dialogState.innerHTML, /<h2 id="info-dialog-title" class="dialog-title">営業ログ<\/h2>/);
  assert.match(dialogState.innerHTML, /class="log-box log-box-modal"/);
  assert.match(dialogState.innerHTML, /<form method="dialog" class="dialog-close-form">/);
  assert.ok(dialogState.innerHTML.indexOf('新しいイベント') < dialogState.innerHTML.indexOf('古いログ'));
});

test('renderMain の営業中は店頭画面を統合描画し、営業ログパネルを出さず棚・需要動向・倉庫を配置する', () => {
  const state = createDefaultState();
  state.log = [{ t: '営業開始ログ', c: 'sys' }];
  const runtime = createRuntimeState();
  runtime.running = true;
  runtime.paused = true;
  runtime.soldOutPaused = true;

  const container = { innerHTML: '' } as unknown as HTMLElement;
  renderMain(container, state, runtime, createUiState());

  assert.doesNotMatch(container.innerHTML, /id="sec-log"|id="log-box"|営業ログ/);

  const panes = container.innerHTML.split('<section class="pane ');
  assert.equal(panes.length, 3);
  const leftPane = panes[1];
  const rightPane = panes[2];

  assert.match(leftPane, /id="sec-shelf"/);
  assert.match(leftPane, /id="shelf-body"/);
  assert.match(leftPane, /id="sec-bustle"/);
  assert.match(leftPane, /id="bustle-body"/);
  assert.match(leftPane, /店の賑わい/);
  assert.match(leftPane, /港の需要動向/);
  assert.ok(leftPane.indexOf('id="sec-shelf"') < leftPane.indexOf('id="sec-bustle"'));

  assert.match(rightPane, /id="sec-inv"/);
  assert.match(rightPane, /id="warehouse-body"/);
  assert.match(rightPane, /保有倉庫（0\/\d+）/);
});

test('renderOpsBox は完売終了時のみ前日サマリーに終了時刻付き完売バッジを表示する', () => {
  const createMockContainer = () => {
    const classes = new Set<string>();
    return {
      innerHTML: '',
      classList: {
        toggle(name: string, force?: boolean) {
          if (force) classes.add(name);
          else classes.delete(name);
          return Boolean(force);
        },
        remove(name: string) {
          classes.delete(name);
        },
      },
    };
  };

  const state = createDefaultState();
  const runtime = createRuntimeState();
  const soldOutContainer = createMockContainer();

  renderOpsBox(
    soldOutContainer as unknown as HTMLElement,
    state,
    runtime,
    createUiState({
      lastDaySummary: {
        finishedDay: 1,
        revenue: 360,
        profit: 160,
        endReason: 'soldOut',
        endTick: 50, // 10:00 + 50 * 6min = 15:00
      },
    })
  );
  assert.match(soldOutContainer.innerHTML, /<span class="ops-end-badge">15:00 完売終了<\/span>/);

  const timeContainer = createMockContainer();
  renderOpsBox(
    timeContainer as unknown as HTMLElement,
    state,
    runtime,
    createUiState({
      lastDaySummary: {
        finishedDay: 1,
        revenue: 360,
        profit: 160,
        endReason: 'time',
        endTick: 120,
      },
    })
  );
  assert.doesNotMatch(timeContainer.innerHTML, /ops-end-badge/);
  assert.doesNotMatch(timeContainer.innerHTML, /完売終了/);
});

test('renderPrepTabs は営業中も非表示にせず全タブを disabled 化し、準備中は従来どおりアクティブとドットを描画する', () => {
  const createMockTabsContainer = () => {
    const classes = new Set<string>();
    return {
      hidden: true,
      innerHTML: '',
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
      },
    };
  };

  const state = createDefaultState();
  state.phase = 3;
  state.cr = 10000;
  state.trader.route = 'e1';
  const uiState = createUiState({ prepTab: 'shop' });
  const container = createMockTabsContainer();

  renderPrepTabs(container as unknown as HTMLElement, state, uiState, true);
  assert.equal(container.hidden, false);
  assert.equal(container.classList.contains('is-running'), true);
  const runningButtons = container.innerHTML.match(/<button type="button"[^>]*>/g) ?? [];
  assert.equal(runningButtons.length, 5);
  for (const btn of runningButtons) {
    assert.match(btn, /\sdisabled(?:>|\s)/);
  }
  assert.doesNotMatch(container.innerHTML, /is-active/);
  assert.doesNotMatch(container.innerHTML, /aria-current/);
  assert.doesNotMatch(container.innerHTML, /tab-dot/);
  assert.doesNotMatch(container.innerHTML, /tab-count/);

  renderPrepTabs(container as unknown as HTMLElement, state, uiState, false);
  assert.equal(container.hidden, false);
  assert.equal(container.classList.contains('is-running'), false);
  assert.doesNotMatch(container.innerHTML, /\sdisabled(?:>|\s)/);
  assert.match(container.innerHTML, /class="prep-tab is-active"[^>]*data-tab="shop"[^>]*aria-current="page"/);
  assert.match(container.innerHTML, /<span class="tab-dot" aria-hidden="true"><\/span>/);
});

test('renderMain の店頭タブは shop-status-bar を出さず「保有倉庫（...）」を描画する', () => {
  const state = createDefaultState();
  const runtime = createRuntimeState();
  const container = { innerHTML: '' } as unknown as HTMLElement;

  renderMain(container, state, runtime, createUiState({ prepTab: 'shop' }));

  assert.doesNotMatch(container.innerHTML, /shop-status-bar|status-chip/);
  assert.match(container.innerHTML, /保有倉庫（0\/\d+）/);
  assert.doesNotMatch(container.innerHTML, /保有倉庫・リビルド/);
  assert.match(container.innerHTML, /aria-label="保有倉庫"/);
});

test('renderWarehouseBodyHtml は ×5・詳細・廃棄ボタンを廃止し、⋮メニューとリビルド（消費数→1）・初期から全リビルドを描画する', () => {
  const state = createDefaultState();
  state.inv.food_r1_base = 10;
  state.sold.food_r1_base = 15; // unlockSold: 15 (解放済み)

  const html = renderWarehouseBodyHtml(state, createUiState());

  assert.match(html, /工房エネルギー \d+ \/ \d+/);
  assert.doesNotMatch(html, /倉庫枠/);
  assert.doesNotMatch(html, /rebuild-label/);
  assert.match(html, /data-action="rebuild" data-id="food_r1_base" data-count="1"[^>]*>リビルド（4→1）<\/button>/);
  assert.match(html, /data-action="rebuild" data-id="food_r1_base" data-count="all"[^>]*>全リビルド<\/button>/);
  assert.doesNotMatch(html, /data-count="5"|×5/);
  assert.doesNotMatch(html, /data-action="open-rebuild"|data-action="discard"/);
  assert.match(html, /data-action="open-warehouse-menu" data-id="food_r1_base"[^>]*>⋮<\/button>/);
  assert.match(html, /あと50個販売で消費-1個/);

  // 最小消費到達時は「最小消費」表記を出さない
  state.sold.food_r1_base = 165;
  const minCostHtml = renderWarehouseBodyHtml(state, createUiState());
  assert.match(minCostHtml, /data-action="rebuild" data-id="food_r1_base" data-count="1"[^>]*>リビルド（1→1）<\/button>/);
  assert.match(minCostHtml, /data-action="rebuild" data-id="food_r1_base" data-count="all"[^>]*>全リビルド<\/button>/);
  assert.doesNotMatch(minCostHtml, /最小消費|消費-1/);
});

test('図鑑タブの一括自動補充ヒント・行商/サルベージ品の自動補充単価・設備説明文を検証する', () => {
  const state = createDefaultState();
  const dexHtml = renderDexViewHtml(state, createUiState({ prepTab: 'dex' }));
  assert.match(
    dexHtml,
    /設備「自動仕入れ端末」を導入すると、図鑑登録済みのリビルド素材（最終加工品は累計999個販売）で自動仕入れが使えます/
  );
  assert.doesNotMatch(dexHtml, /常設店品は累計100個で朝補充/);

  // 行商・サルベージ品も図鑑詳細で自動補充単価が表示される
  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  const dialog = dialogState as unknown as HTMLDialogElement;
  state.disc.food_e1_base = 1;
  const traderItem = getItem('food_e1_base')!;
  openDexDetailDialog(dialog, state, 'food_e1_base', false);
  assert.match(
    dialogState.innerHTML,
    new RegExp(`<span>自動補充単価<\\/span><b class="mono">${formatNumber(traderItem.autoBuyPrice)} CR<\\/b>`)
  );

  state.disc.food_f1_base = 1;
  const salvageItem = getItem('food_f1_base')!;
  openDexDetailDialog(dialog, state, 'food_f1_base', false);
  assert.match(
    dialogState.innerHTML,
    new RegExp(`<span>自動補充単価<\\/span><b class="mono">${formatNumber(salvageItem.autoBuyPrice)} CR<\\/b>`)
  );

  // 自動仕入れ端末・高精度スキャナ・サルベージ探査機の説明文
  state.phase = 3;
  const facHtml = renderFacilityListHtml(state);
  assert.match(facHtml, /自動仕入れ端末/);
  assert.match(facHtml, /Lv1: 朝補充を解放 ／ Lv2: 随時補充（営業中＆リビルド後）を解放/);
  assert.match(facHtml, /変異率の倍率を強化（基本5%→Lv1:50%／Lv2:80%／Lv3:100%）。OFFで基本値に戻せる/);
  assert.match(facHtml, /サルベージ探査機/);
  assert.match(facHtml, /宙域サルベージの派遣枠を\+1（最大3枠）。Lv2・Lv3で上位宙域も解禁/);
});

test('openImportSaveConfirmDialog は上書き警告・エスケープ済みファイル名・日数・所持金を描画する', () => {
  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: { dexItemId: 'food_r1_base' } as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  const imported = createDefaultState();
  imported.day = 24;
  imported.cr = 123456;

  openImportSaveConfirmDialog(
    dialogState as unknown as HTMLDialogElement,
    'save_<test>&"backup".json',
    imported
  );

  assert.equal(dialogState.open, true);
  assert.equal(dialogState.dataset.dexItemId, undefined);
  assert.match(dialogState.innerHTML, /<h2 id="info-dialog-title" class="dialog-title">セーブデータを読み込みますか？<\/h2>/);
  assert.match(dialogState.innerHTML, /現在のセーブデータは読み込んだ内容で上書きされます。/);
  assert.match(
    dialogState.innerHTML,
    /<span>ファイル名<\/span>\s*<b class="dialog-stat-value-wrap">save_&lt;test&gt;&amp;&quot;backup&quot;\.json<\/b>/
  );
  assert.match(dialogState.innerHTML, /<span>進行日数<\/span>\s*<b class="mono">24 日目<\/b>/);
  assert.match(dialogState.innerHTML, /<span>所持金<\/span>\s*<b class="mono">123,456 CR<\/b>/);
  assert.match(dialogState.innerHTML, /<form method="dialog" class="dialog-confirm-form">\s*<button type="submit" class="btn-full" autofocus>キャンセル<\/button>\s*<\/form>/);
  assert.match(
    dialogState.innerHTML,
    /<button type="button" class="btn-danger btn-full" data-action="confirm-import-save">置き換える<\/button>/
  );
});

test('src 配下に window.confirm / window.alert / window.prompt が残っていない', () => {
  const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const collectFiles = (dir: string): string[] => {
    const entries = readdirSync(dir, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const fullPath = join(dir, entry.name);
      return entry.isDirectory() ? collectFiles(fullPath) : [fullPath];
    });
  };

  for (const filePath of collectFiles(srcRoot)) {
    const content = readFileSync(filePath, 'utf8');
    assert.doesNotMatch(
      content,
      /\bwindow\.(?:confirm|alert|prompt)\b/,
      `${filePath} にブラウザ標準ダイアログが残っています`
    );
  }
});

test('倉庫の在庫0商品は qty-zero で描画され、棚選択ダイアログでも選択できる', () => {
  const state = createDefaultState();
  state.inv = {
    food_r1_base: 0,
    med_r1_base: 2,
  };

  const warehouseHtml = renderWarehouseBodyHtml(state, createUiState());
  assert.match(warehouseHtml, new RegExp(`${getItem('food_r1_base')!.name}[\\s\\S]*?<span class="mono qty-zero">×0</span>`));
  assert.match(warehouseHtml, new RegExp(`${getItem('med_r1_base')!.name}[\\s\\S]*?<span class="mono qty-accent">×2</span>`));

  const createMockDialog = () => {
    const dialogState = {
      open: false,
      innerHTML: '',
      showModal() {
        dialogState.open = true;
      },
    };
    return dialogState;
  };

  const pickDialog = createMockDialog();
  openPickDialog(pickDialog as unknown as HTMLDialogElement, state, 0);
  assert.equal(pickDialog.open, true);
  assert.match(
    pickDialog.innerHTML,
    /data-id="food_r1_base"[\s\S]*?<span class="pick-opt-main">[\s\S]*?<small class="pick-opt-meta"><span class="badge"[\s\S]*?<span class="mono qty-zero pick-opt-qty">在庫 0<\/span>/
  );
  assert.match(
    pickDialog.innerHTML,
    /data-id="med_r1_base"[\s\S]*?<span class="pick-opt-main">[\s\S]*?<small class="pick-opt-meta"><span class="badge"[\s\S]*?<span class="mono qty-accent pick-opt-qty">在庫 2<\/span>/
  );
});

test('openInfoDialog は story 付きのとき SVGポートレート・話者名・セリフ・次の目安を描画する', () => {
  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  const beat = getStoryBeat('rank_g');
  openInfoDialog(dialogState as unknown as HTMLDialogElement, {
    title: '借金完済 ― 正規ショップ認可（ランクG）',
    story: beat,
    lines: ['テスト補足'],
  });

  assert.equal(dialogState.open, true);
  assert.match(dialogState.innerHTML, /<div class="story-card is-visitor">/);
  assert.match(dialogState.innerHTML, /<svg viewBox="0 0 48 48" aria-hidden="true"/);
  assert.match(dialogState.innerHTML, /港湾管理局員/);
  assert.match(dialogState.innerHTML, /辺境宇宙港 商業認可課/);
  assert.match(dialogState.innerHTML, /借金の完済を確認しました。本日より正規ショップ「ランクG」として認可します。/);
  assert.match(dialogState.innerHTML, /次の目安: 特殊規格ジャンクや新設備を活用し、ランクF昇格を目指す/);
});

test('openStoryLogDialog は seenStories の項目のみを表示し未到達をネタバレせず、renderDrawer に日誌ボタンを表示する', () => {
  const state = createDefaultState();
  state.seenStories = ['opening', 'first_trader'];

  const drawer = { innerHTML: '' } as unknown as HTMLDialogElement;
  renderDrawer(drawer, state, createUiState());
  assert.match(
    drawer.innerHTML,
    /data-action="open-story-log"[^>]*>店舗日誌を読む（2件）<\/button>/
  );

  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: { dexItemId: 'food_r1_base' } as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  openStoryLogDialog(dialogState as unknown as HTMLDialogElement, state);

  assert.equal(dialogState.open, true);
  assert.equal(dialogState.dataset.dexItemId, undefined);
  assert.match(dialogState.innerHTML, /<h2 id="info-dialog-title" class="dialog-title">店舗日誌<\/h2>/);
  assert.match(dialogState.innerHTML, /開店初日/);
  assert.match(dialogState.innerHTML, /ボロい店だが、工具はまだ生きてる。/);
  assert.match(dialogState.innerHTML, /定期行商の入港/);
  assert.match(dialogState.innerHTML, /こっちの港にも顔を出すことにした。珍しい品も積んである、気が向いたら覗きな。/);
  // 未到達のストーリーは表示されない
  const unseenRankA = getStoryBeat('rank_a');
  const unseenClear = getStoryBeat('clear');
  assert.doesNotMatch(dialogState.innerHTML, new RegExp(unseenRankA.title));
  assert.doesNotMatch(dialogState.innerHTML, new RegExp(unseenRankA.text));
  assert.doesNotMatch(dialogState.innerHTML, new RegExp(unseenClear.title));
  assert.doesNotMatch(dialogState.innerHTML, new RegExp(unseenClear.text));

  // 0件のときは空状態メッセージを表示
  const emptyState = createDefaultState();
  openStoryLogDialog(dialogState as unknown as HTMLDialogElement, emptyState);
  assert.match(dialogState.innerHTML, /まだ記録がありません。/);
});

test('陳列棚カードは⋮メニューと稼働中自動補充チップを表示し、棚・倉庫メニューと図鑑詳細目標数UIを描画する', () => {
  const createMockDialog = () => {
    const dialogState = {
      open: false,
      innerHTML: '',
      dataset: {} as Record<string, string>,
      showModal() {
        dialogState.open = true;
      },
    };
    return dialogState;
  };

  const state = createDefaultState();
  state.lv.autoSupply = 2;
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 999;
  state.autoMorning.food_r1_base = true;
  state.autoRealtime.food_r1_base = true;
  state.autoMorningQty.food_r1_base = 50;
  state.autoRealtimeQty.food_r1_base = 35;
  state.shelf[0] = { id: 'food_r1_base', q: 12 };
  state.inv.med_r1_base = 4;
  state.disc.med_r1_base = 1;
  state.sold.med_r1_base = 15;

  const shelfHtml = renderShelfSlotsHtml(state, createUiState());
  assert.match(shelfHtml, /data-action="open-shelf-menu" data-slot="0"/);
  assert.match(shelfHtml, /朝50/);
  assert.match(shelfHtml, /随時35/);
  assert.doesNotMatch(shelfHtml, /data-action="toggle-auto-morning"|data-action="toggle-auto-realtime"|data-action="remove-slot"/);

  // 棚⋮メニュー（営業外は「棚から外す」有効、営業中非一時停止時は disabled）
  const shelfDialog = createMockDialog();
  openShelfMenuDialog(shelfDialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.equal(shelfDialog.dataset.shelfMenuSlot, '0');
  assert.match(shelfDialog.innerHTML, /data-action="toggle-auto-morning" data-id="food_r1_base"/);
  assert.match(shelfDialog.innerHTML, /data-action="set-auto-morning-qty" data-id="food_r1_base" data-qty="50"/);
  assert.match(shelfDialog.innerHTML, /data-action="set-auto-morning-qty" data-id="food_r1_base" data-qty="100"/);
  assert.match(shelfDialog.innerHTML, /data-action="set-auto-morning-qty" data-id="food_r1_base" data-qty="200"/);
  assert.match(shelfDialog.innerHTML, /value="50"[^>]*data-auto-qty-input="morning" data-id="food_r1_base"/);
  assert.match(shelfDialog.innerHTML, /value="35"[^>]*data-auto-qty-input="realtime" data-id="food_r1_base"/);
  assert.match(shelfDialog.innerHTML, /在庫 17個未満で目標数まで自動補充/);
  assert.match(shelfDialog.innerHTML, /data-action="open-dex-detail" data-id="food_r1_base"/);
  assert.match(shelfDialog.innerHTML, /data-action="remove-slot" data-slot="0">/);

  openShelfMenuDialog(shelfDialog as unknown as HTMLDialogElement, state, 0, true, false);
  assert.match(shelfDialog.innerHTML, /data-action="remove-slot" data-slot="0" disabled>/);

  // 倉庫⋮メニュー＆廃棄確認ダイアログ
  const whDialog = createMockDialog();
  openWarehouseMenuDialog(whDialog as unknown as HTMLDialogElement, state, 'med_r1_base', false);
  assert.equal(whDialog.dataset.warehouseMenuItemId, 'med_r1_base');
  assert.match(whDialog.innerHTML, /data-action="open-rebuild" data-id="med_r1_base"/);
  assert.match(whDialog.innerHTML, /data-action="open-dex-detail" data-id="med_r1_base"/);
  assert.match(whDialog.innerHTML, /data-action="confirm-discard-dialog" data-id="med_r1_base">/);

  openWarehouseMenuDialog(whDialog as unknown as HTMLDialogElement, state, 'med_r1_base', true);
  assert.match(whDialog.innerHTML, /data-action="confirm-discard-dialog" data-id="med_r1_base" disabled>/);

  openDiscardInventoryConfirmDialog(whDialog as unknown as HTMLDialogElement, state, 'med_r1_base');
  assert.match(whDialog.innerHTML, /data-action="confirm-discard-item" data-id="med_r1_base"/);

  // 図鑑詳細モーダルにもプリセット・数値入力が含まれる
  const dexDialog = createMockDialog();
  openDexDetailDialog(dexDialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.match(dexDialog.innerHTML, /data-action="set-auto-morning-qty" data-id="food_r1_base" data-qty="50"/);
  assert.match(dexDialog.innerHTML, /data-action="set-auto-realtime-qty" data-id="food_r1_base" data-qty="100"/);
  assert.match(dexDialog.innerHTML, /data-action="set-auto-realtime-qty" data-id="food_r1_base" data-qty="200"/);
  assert.match(dexDialog.innerHTML, /data-auto-qty-input="morning" data-id="food_r1_base"/);
  assert.match(dexDialog.innerHTML, /data-auto-qty-input="realtime" data-id="food_r1_base"/);
});

test('renderBustleHtml は店の賑わいゲージ・相乗バッジと港の需要動向5段階バーを表示する', () => {
  const state = createDefaultState();
  state.news = 'cargo_convoy'; // food 2.0x -> 特需, gad 2.0x -> 特需
  state.bustle = 75;
  state.daySoldGenres = ['food', 'med'];

  const html = renderBustleHtml(state);
  assert.match(html, /class="bustle-title">店の賑わい<\/span>/);
  assert.match(html, /class="bustle-synergy-badge">✨ 複数ジャンル相乗中<\/span>/);
  assert.match(html, /class="bustle-gauge is-high"/);
  assert.match(html, /賑わい 75%/);
  assert.match(html, /turnover-row is-boom/);
  assert.match(html, /特需/);
  assert.match(html, /turnover-row is-normal/);
  assert.match(html, /安定/);
  assert.match(html, /turnover-center-line/);
  assert.match(html, /turnover-bar is-positive/);

  const demandPart = html.split('<div class="demand-subsection">')[1] ?? '';
  const demandText = demandPart.replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(demandText, /×\d|\d+%/);

  state.news = 'dock_festival'; // food 1.4x -> 高需要
  state.bustle = 35;
  state.daySoldGenres = ['food'];
  const highHtml = renderBustleHtml(state);
  assert.match(highHtml, /class="bustle-gauge is-warm"/);
  assert.doesNotMatch(highHtml, /bustle-synergy-badge/);
  assert.match(highHtml, /turnover-row is-high/);
  assert.match(highHtml, /高需要/);
  assert.match(highHtml, /turnover-row is-normal/);
  assert.match(highHtml, /安定/);

  state.news = 'luxury_banquet'; // arm 0.75x -> 低調
  const lowHtml = renderBustleHtml(state);
  assert.match(lowHtml, /turnover-row is-low/);
  assert.match(lowHtml, /低調/);
  assert.match(lowHtml, /turnover-bar is-negative/);
});

test('renderOpsBox は店頭タブ・営業中のみ表示し、市場・設備・図鑑タブでは非表示にする', () => {
  const createMockContainer = () => ({
    hidden: false,
    innerHTML: '',
    parentElement: { classList: { contains: (c: string) => c === 'ops-dock' }, hidden: false },
    classList: { toggle() { return false; }, remove() {} },
  });

  const state = createDefaultState();
  const runtime = createRuntimeState();

  for (const tab of ['market', 'salvage', 'facility', 'dex'] as const) {
    const box = createMockContainer();
    renderOpsBox(box as unknown as HTMLElement, state, runtime, createUiState({ prepTab: tab }));
    assert.equal(box.hidden, true);
    assert.equal(box.parentElement.hidden, true);
    assert.equal(box.innerHTML, '');
  }

  const shopBox = createMockContainer();
  renderOpsBox(shopBox as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'shop' }));
  assert.equal(shopBox.hidden, false);
  assert.equal(shopBox.parentElement.hidden, false);
  assert.match(shopBox.innerHTML, /営業開始（Day 1）/);

  runtime.running = true;
  const runBox = createMockContainer();
  renderOpsBox(runBox as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'market' }));
  assert.equal(runBox.hidden, false);
  assert.equal(runBox.parentElement.hidden, false);
  assert.match(runBox.innerHTML, /class="ops-run-row"/);
  assert.match(runBox.innerHTML, /class="ops-speed-btn" data-action="set-speed" data-speed="1"/);
  assert.match(runBox.innerHTML, /class="ops-speed-btn" data-action="set-speed" data-speed="2"/);
  assert.match(runBox.innerHTML, /class="btn-warn ops-skip-btn" data-action="skip-day"/);
  assert.doesNotMatch(runBox.innerHTML, /data-speed="4"/);
});

test('enterMarketTab は1日の初回訪問時のみ初期ロビーを解決し、同日再訪問時は直前の店舗を保持する', () => {
  const state = createDefaultState();
  state.phase = 4; // junk, bio, trader unlocked -> lobby
  state.day = 5;
  const uiState = createUiState({ marketVenue: 'bio', lastMarketVisitDay: null });

  enterMarketTab(state, uiState);
  assert.equal(uiState.marketVenue, 'lobby');
  assert.equal(uiState.lastMarketVisitDay, 5);

  // 同日中に別店舗を選んだ後、別タブから市場に戻っても選択店舗を保持
  uiState.marketVenue = 'bio';
  enterMarketTab(state, uiState);
  assert.equal(uiState.marketVenue, 'bio');

  // 翌日になったら初回訪問としてロビーに戻る
  state.day = 6;
  enterMarketTab(state, uiState);
  assert.equal(uiState.marketVenue, 'lobby');
  assert.equal(uiState.lastMarketVisitDay, 6);
});

test('createDayResultModalPayload は営業結果・朝補充明細・2回目以降の行商(便名非表示)・サルベージ帰還を描画する', () => {
  const state = createDefaultState();
  const summary = {
    finishedDay: 4,
    revenue: 1200,
    profit: 500,
    endReason: 'soldOut' as const,
    endTick: 40,
    morningAutoOrders: [{ itemName: '圧縮栄養ブロック', qty: 10, cost: 320 }],
    traderArrivedRoute: 'e1' as const,
    salvageArrivedCount: 2,
  };

  // 1回目の行商入港日（first_trader 未既読）は店主ひとこと行商予告を出さない
  const firstTraderModal = createDayResultModalPayload(summary, state);
  assert.equal(firstTraderModal.title, 'Day 4 営業終了');
  assert.ok(firstTraderModal.stats?.some((s) => s.label === '売上' && s.value === '1,200 CR'));
  assert.ok(firstTraderModal.stats?.some((s) => s.label === '純利益' && s.value === '+500 CR'));
  assert.ok(firstTraderModal.stats?.some((s) => s.label === '終了時刻' && s.value.includes('完売終了')));
  assert.ok(firstTraderModal.lines?.some((l) => l.includes('朝補充: 圧縮栄養ブロック ×10（−320 CR）')));
  assert.ok(firstTraderModal.lines?.some((l) => l.includes('サルベージ回収: 探査機 2件が帰還しました')));
  assert.equal(firstTraderModal.lines?.some((l) => l.includes('定期行商')), false);
  assert.equal(firstTraderModal.dialogue, undefined);

  // 2回目以降の行商入港日（first_trader 既読済み）は dialogue として営業結果の下に描画する
  state.seenStories.push('first_trader');
  const secondTraderModal = createDayResultModalPayload(
    { ...summary, traderArrivedRoute: 'e2' },
    state
  );
  assert.equal(secondTraderModal.lines?.some((l) => l.includes('定期行商')), false);
  assert.deepEqual(secondTraderModal.dialogue, {
    speaker: 'owner',
    text: '明日は定期行商が来る日だな。珍しい品があるか覗いてみるか。',
  });
  assert.doesNotMatch(secondTraderModal.dialogue!.text, /外縁便|深域便/);

  // ゴミ回収が発生した日は、定期行商の予告よりゴミ回収の店主つぶやきを優先し、回収結果行も表示する
  const scavengeModal = createDayResultModalPayload(
    {
      ...summary,
      traderArrivedRoute: 'e2',
      morningScavenge: {
        itemId: 'food_g_by1',
        itemName: '賞味期限ギリギリの配給缶',
        qty: 5,
        placedOnShelf: true,
      },
    },
    state
  );
  assert.ok(
    scavengeModal.lines?.some((l) => l.includes('ゴミ回収: 賞味期限ギリギリの配給缶 ×5（陳列棚へ配置）'))
  );
  assert.deepEqual(scavengeModal.dialogue, {
    speaker: 'owner',
    text: '資金が尽きちまった。その辺で拾えるもんでどうにかするか',
  });

  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  openInfoDialog(dialogState as unknown as HTMLDialogElement, secondTraderModal);
  assert.match(dialogState.innerHTML, /class="story-card is-compact is-owner"/);
  assert.doesNotMatch(dialogState.innerHTML, /story-hint/);
  assert.match(dialogState.innerHTML, /明日は定期行商が来る日だな。珍しい品があるか覗いてみるか。/);
  assert.doesNotMatch(dialogState.innerHTML, /外縁便|深域便|「明日は定期行商/);
  const statsIdx = dialogState.innerHTML.indexOf('dialog-stats');
  const linesIdx = dialogState.innerHTML.indexOf('dialog-lines');
  const dialogueIdx = dialogState.innerHTML.indexOf('story-card is-compact is-owner');
  assert.ok(statsIdx >= 0 && linesIdx > statsIdx && dialogueIdx > linesIdx);
});

test('行商市場行は重複タグ・掘り出し物バッジを出さず/出し、ロビーバッジ・図鑑入手元・昇格特典表記が日本語化・新ルールに準拠する', () => {
  const state = createDefaultState();
  state.phase = 5;
  state.trader = {
    nextArrivalDay: 8,
    arrivalCount: 1,
    route: 'e1',
    stock: { food_e1_base: 5, food_f2_base: 2 },
    bargainIds: ['food_f2_base'],
    prices: { food_f2_base: 500 },
    lastItemIds: [],
  };
  const traderHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'trader' })
  );
  assert.match(traderHtml, /★ 外縁便 入港中/);
  assert.match(traderHtml, /class="market-bargain-badge">掘り出し物<\/span>/);
  assert.match(traderHtml, /class="row market-row is-bargain"/);
  assert.doesNotMatch(traderHtml, /行商 E1|tag-high/);

  // ランク特典表記：次店舗名を伏せ「新たな店舗」「市場の在庫数アップ」「深域便」を使う
  state.phase = 2;
  const rankGHtml = renderRankContentHtml(state, false);
  assert.match(rankGHtml, /サルベージ探査機・高精度スキャナ解禁/);
  assert.match(rankGHtml, /市場の在庫数アップ/);
  assert.doesNotMatch(rankGHtml, /市場の仕入れ枠拡大|星間バイオ/);

  // openRebuildDialog: ×5 と 最小消費到達 を出さず、全リビルド は初期から表示する
  state.sold.food_r1_base = 165; // 最小消費到達 (kmax=4)
  state.inv.food_r1_base = 10;
  const rbDialog = { open: false, innerHTML: '', dataset: {}, showModal() { this.open = true; } };
  openRebuildDialog(rbDialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.match(rbDialog.innerHTML, /data-action="rebuild-dialog-run" data-id="food_r1_base" data-count="1"[^>]*>リビルド（1→1）<\/button>/);
  assert.match(rbDialog.innerHTML, /data-action="rebuild-dialog-run" data-id="food_r1_base" data-count="all"[^>]*>全リビルド<\/button>/);
  assert.doesNotMatch(rbDialog.innerHTML, /まとめ加工|全加工|リビルド（1個）|data-count="5"|最小消費到達/);
});

test('陳列棚カードと倉庫カードは狭いモバイル幅向けに棚番号を省きジャンルバッジを2行目へ配置する', () => {
  const state = createDefaultState();
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  state.shelf[1] = { id: null, q: 0 };
  state.inv.med_r1_base = 3;

  const shelfHtml = renderShelfSlotsHtml(state, createUiState());
  assert.doesNotMatch(shelfHtml, /slot-num/);
  assert.match(shelfHtml, /aria-label="棚 #1 のメニュー"/);
  assert.match(shelfHtml, /<span class="slot-pick-main"><span class="item-label">/);
  assert.match(shelfHtml, /<span class="slot-pick-main"><span style="color:var\(--text-dim\)">＋ 商品をセット<\/span><\/span>/);
  assert.match(shelfHtml, /<span class="slot-pick-action">変更 ▾<\/span>/);
  const slotPickMatches = shelfHtml.match(/<button type="button" class="lock-shelf slot-pick"[\s\S]*?<\/button>/g) ?? [];
  assert.equal(slotPickMatches.length, state.shelf.length);
  for (const slotPick of slotPickMatches) {
    assert.doesNotMatch(slotPick, /class="badge"/);
  }
  assert.match(
    shelfHtml,
    /<div class="slot-meta">\s*<div class="slot-stats">\s*<span class="badge"[^>]*>食品<\/span>/
  );

  const warehouseHtml = renderWarehouseBodyHtml(state, createUiState());
  const titleGroupMatch = warehouseHtml.match(
    /<button type="button" class="card-title-group stock-to-shelf"[\s\S]*?<\/button>/
  );
  assert.ok(titleGroupMatch);
  assert.doesNotMatch(titleGroupMatch[0], /class="badge"/);
  assert.match(
    warehouseHtml,
    /<div class="card-meta-line"><span class="badge"[^>]*>薬品<\/span><span class="sold-progress/
  );
});

test('renderWarehouseBodyHtml には手動ゴミ回収ボタンを描画せず工房エネルギーゲージを表示する', () => {
  const state = createDefaultState();
  state.en = 30;
  const readyHtml = renderWarehouseBodyHtml(state, createUiState(), false);
  assert.doesNotMatch(readyHtml, /data-action="scavenge-junk"|ゴミ回収/);
  assert.match(readyHtml, /工房エネルギー 30 \//);

  const runningHtml = renderWarehouseBodyHtml(state, createUiState(), true);
  assert.doesNotMatch(runningHtml, /data-action="scavenge-junk"|ゴミ回収/);
});

test('市場UIは全行に所持数（棚+倉庫）と売値を表示する', () => {
  const state = createDefaultState();
  state.news = 'gourmet_fest';
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  state.inv.food_r1_base = 7; // 合計 12
  state.disc.food_r1_base = 1; // 発見済み
  // med_r1_base は未発見 (所持 0)

  const html = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );

  // food_r1_base: 所持 12 & 売値 60 CR ▲（gourmet_fest 1.5倍・発見済み）
  assert.match(
    html,
    /粗製栄養ペースト[\s\S]*?売値 <span class="mono">60 CR<\/span> <span class="price-up">▲<\/span>[\s\S]*?所持 12<\/span>/
  );

  // med_r1_base: 所持 0、未発見でも売値 (65 CR) を表示する
  const medRowMatch = html.match(/期限切れ生理食塩水[\s\S]*?data-id="med_r1_base"/);
  assert.ok(medRowMatch);
  assert.match(medRowMatch[0], /所持 0<\/span>/);
  assert.match(medRowMatch[0], /売値 <span class="mono">65 CR<\/span>/);
});

test('createDayResultModalPayload は最高売上更新(NEW RECORD!)と本日の売れ筋No.1を描画する', () => {
  const state = createDefaultState();
  const payload = createDayResultModalPayload(
    {
      finishedDay: 5,
      revenue: 4200,
      profit: 2100,
      endReason: 'time',
      endTick: 120,
      isNewRecord: true,
      topItem: {
        itemId: 'food_r1_mid',
        itemName: '合成ステーキ',
        qty: 20,
        revenue: 2400,
      },
    },
    state
  );

  assert.ok(payload.lines?.includes('★ 最高売上更新！（NEW RECORD!）'));
  assert.ok(
    payload.stats?.some(
      (row) =>
        row.label === '本日の売れ筋No.1' &&
        row.value === '合成ステーキ ×20 (2,400 CR)'
    )
  );
  const revRow = payload.stats?.find((row) => row.label === '売上');
  assert.equal(revRow?.color, 'var(--warn)');
});

test('設備一覧の量子量産モジュールはPhase 6で伏せカード、Phase 7で導入可能になる', () => {
  const state = createDefaultState();
  state.phase = 5;
  assert.doesNotMatch(renderFacilityListHtml(state), /要ランクB/);

  state.phase = 6;
  const phase6Html = renderFacilityListHtml(state);
  assert.match(phase6Html, /ランクBへ昇格すると導入可能になります/);
  assert.doesNotMatch(phase6Html, /量子量産モジュール/);

  state.phase = 7;
  const phase7Html = renderFacilityListHtml(state);
  assert.match(phase7Html, /量子量産モジュール/);
});

test('棚が満杯でも倉庫のワンタップ品出しボタンが有効で、入れ替え用aria-labelになる', () => {
  const state = createDefaultState();
  state.inv = { med_r1_base: 4 };

  // 空き棚があるときは「陳列」
  state.shelf = [
    { id: 'food_r1_base', q: 3 },
    { id: null, q: 0 },
  ];
  const emptyShelfHtml = renderWarehouseBodyHtml(state, createUiState());
  assert.match(
    emptyShelfHtml,
    /<button type="button" class="card-title-group stock-to-shelf" data-action="stock-to-shelf" data-id="med_r1_base" aria-label="期限切れ生理食塩水を陳列">/
  );

  // 棚が満杯のときも disabled にならず「棚と入れ替え」
  state.shelf = [
    { id: 'food_r1_base', q: 3 },
    { id: 'food_r1_mid', q: 1 },
  ];
  const fullShelfHtml = renderWarehouseBodyHtml(state, createUiState());
  const btnMatch = fullShelfHtml.match(
    /<button type="button" class="card-title-group stock-to-shelf"[^>]*>/
  );
  assert.ok(btnMatch);
  assert.doesNotMatch(btnMatch[0], /\bdisabled\b/);
  assert.match(btnMatch[0], /aria-label="期限切れ生理食塩水を棚と入れ替え"/);
});

test('openSwapShelfDialog は在庫0の棚があっても棚番号順で表示し、倉庫在庫0個の商品でも開ける', () => {
  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  const dialog = dialogState as unknown as HTMLDialogElement;

  const state = createDefaultState();
  state.inv = { med_r1_base: 0 };
  state.shelf = [
    { id: 'food_r1_base', q: 5 },
    { id: 'food_r1_mid', q: 0 },
    { id: 'med_r1_mid', q: 2 },
    { id: 'arm_r1_base', q: 0 },
  ];

  openSwapShelfDialog(dialog, state, 'med_r1_base');
  assert.equal(dialogState.open, true);
  assert.match(dialogState.innerHTML, /<h2 id="pick-dialog-title" class="dialog-title dialog-title--item">/);
  assert.match(dialogState.innerHTML, /期限切れ生理食塩水[\s\S]*と入れ替える棚を選択/);
  assert.match(dialogState.innerHTML, /選んだ棚の商品は倉庫へ戻ります/);
  assert.match(dialogState.innerHTML, /キャンセル/);

  // 並び順: 棚番号順 #1, #2, #3, #4 (index 0, 1, 2, 3)
  const slotMatches = [...dialogState.innerHTML.matchAll(
    /<button type="button" class="pick-opt" data-action="swap-shelf-slot" data-slot="(\d+)" data-id="med_r1_base">[\s\S]*?<\/button>/g
  )];
  assert.deepEqual(
    slotMatches.map((m) => Number(m[1])),
    [0, 1, 2, 3]
  );

  // 各行の表示: 棚番号・商品名・在庫数 (1以上は qty-accent, 0は qty-zero)
  assert.match(slotMatches[0][0], /#1<\/span>/);
  assert.match(slotMatches[0][0], /粗製栄養ペースト/);
  assert.match(slotMatches[0][0], /qty-accent pick-opt-qty">在庫 5<\/span>/);

  assert.match(slotMatches[1][0], /#2<\/span>/);
  assert.match(slotMatches[1][0], /圧縮プロテインブロック/);
  assert.match(slotMatches[1][0], /qty-zero pick-opt-qty">在庫 0<\/span>/);
});

test('倉庫が満杯の状態でも setShelfSlot で棚と倉庫の商品を正しく入れ替えられる', () => {
  const state = createDefaultState();
  const cap = getStorageCapacity(state);
  const invIds = ITEMS.slice(0, cap).map((item) => item.id);
  state.inv = Object.fromEntries(invIds.map((id, idx) => [id, idx === 0 ? 7 : 1]));
  assert.equal(Object.keys(state.inv).length, cap);

  const incomingId = invIds[0];
  const shelfTargetItem = ITEMS[cap].id;
  state.shelf = [
    { id: shelfTargetItem, q: 4 },
    { id: ITEMS[cap + 1].id, q: 2 },
  ];

  const res = setShelfSlot(state, 0, incomingId, true);
  assert.equal(res.ok, true);
  assert.deepEqual(state.shelf[0], { id: incomingId, q: 7 });
  assert.equal(state.inv[shelfTargetItem], 4);
  assert.equal(Object.prototype.hasOwnProperty.call(state.inv, incomingId), false);
  assert.equal(Object.keys(state.inv).length, cap);
});

test('倉庫と陳列棚の在庫0一括撤去ボタンと棚メニューの直接リビルド・棚在庫対応リビルド詳細を検証する', () => {
  // 1. renderWarehouseBodyHtml の在庫0一括撤去ボタン
  const whState = createDefaultState();
  whState.inv = { food_r1_base: 2 };
  assert.doesNotMatch(renderWarehouseBodyHtml(whState, createUiState(), false), /data-action="discard-zero-stock"/);

  whState.inv = { food_r1_base: 0, med_r1_base: 0, arm_r1_base: 1 };
  const readyWhHtml = renderWarehouseBodyHtml(whState, createUiState(), false);
  assert.match(readyWhHtml, /data-action="discard-zero-stock">在庫0を一括撤去（2件）<\/button>/);

  const runningWhHtml = renderWarehouseBodyHtml(whState, createUiState(), true);
  assert.match(runningWhHtml, /data-action="discard-zero-stock" disabled>在庫0を一括撤去（2件）<\/button>/);

  // 2. openShelfMenuDialog の直接リビルド & openRebuildDialog の棚在庫対応
  const dialogState = {
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      dialogState.open = true;
    },
  };
  const dialog = dialogState as unknown as HTMLDialogElement;

  const rbState = createDefaultState();
  rbState.sold.food_r1_base = 15; // k=4, unlockSold=15
  rbState.en = 50;
  rbState.shelf[0] = { id: 'food_r1_base', q: 6 };

  openShelfMenuDialog(dialog, rbState, 0, false, false);
  assert.match(dialogState.innerHTML, /<div class="detail-section-title">リビルド<\/div>/);
  assert.match(dialogState.innerHTML, /data-action="shelf-rebuild" data-id="food_r1_base" data-slot="0" data-count="1">リビルド（4→1）<\/button>/);
  assert.match(dialogState.innerHTML, /data-action="shelf-rebuild" data-id="food_r1_base" data-slot="0" data-count="all">全リビルド<\/button>/);
  assert.match(dialogState.innerHTML, /data-action="open-rebuild" data-id="food_r1_base">リビルド詳細<\/button>/);
  assert.match(dialogState.innerHTML, /未知の成果物あり/);

  // 営業中は直接リビルドボタンが disabled
  openShelfMenuDialog(dialog, rbState, 0, true, true);
  assert.match(dialogState.innerHTML, /data-action="shelf-rebuild" data-id="food_r1_base" data-slot="0" data-count="1" disabled>/);

  // openRebuildDialog は棚在庫 6個を現在所持数として表示しボタンを有効化する
  openRebuildDialog(dialog, rbState, 'food_r1_base', false);
  assert.match(dialogState.innerHTML, /<span>現在所持数<\/span><b class="mono">6 個<\/b>/);
  assert.match(dialogState.innerHTML, /data-action="rebuild-dialog-run" data-id="food_r1_base" data-count="1">リビルド（4→1）<\/button>/);
});

test('5タブバーは Phase 1〜2 で探査機タブを未開放・disabled にしてネタバレを防ぎ、Phase 3 で探査機タブと通知ドットを有効化する', () => {
  const createMockTabsContainer = () => ({
    hidden: true,
    innerHTML: '',
    classList: { toggle() { return false; } },
  });

  const state = createDefaultState();
  state.cr = 10000;
  const uiState = createUiState({ prepTab: 'shop' });
  const container = createMockTabsContainer();

  // Phase 1〜2: 5タブ並び順 & 第3タブが「未開放」disabled・is-locked、ネタバレなし
  for (const phase of [1, 2] as const) {
    state.phase = phase;
    renderPrepTabs(container as unknown as HTMLElement, state, uiState, false);
    const buttons = [...container.innerHTML.matchAll(/<button type="button"[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);
    assert.equal(buttons.length, 5);
    assert.match(buttons[0], /data-tab="shop"[^>]*data-shortcut-tab="1"[^>]*>[\s\S]*店頭/);
    assert.match(buttons[1], /data-tab="market"[^>]*data-shortcut-tab="2"[^>]*>[\s\S]*市場/);
    assert.match(buttons[2], /class="prep-tab is-locked"[^>]*data-tab="salvage"[^>]*data-shortcut-tab="3"[^>]*disabled>[\s\S]*未開放/);
    assert.match(buttons[3], /data-tab="facility"[^>]*data-shortcut-tab="4"[^>]*>[\s\S]*設備/);
    assert.match(buttons[4], /data-tab="dex"[^>]*data-shortcut-tab="5"[^>]*>[\s\S]*図鑑/);
    assert.doesNotMatch(container.innerHTML, /探査機|サルベージ|tab-count/);
  }

  // Phase 3: 探査機タブが有効化される（設備未導入かつドック空ならドットなし）
  state.phase = 3;
  state.lv.salvage = 0;
  state.cr = 500;
  renderPrepTabs(container as unknown as HTMLElement, state, uiState, false);
  const salvageBtnNoFacility = container.innerHTML.match(/<button type="button"[^>]*data-tab="salvage"[\s\S]*?<\/button>/);
  assert.ok(salvageBtnNoFacility);
  assert.doesNotMatch(salvageBtnNoFacility[0], /\sdisabled(?:>|\s)|is-locked/);
  assert.match(salvageBtnNoFacility[0], />[\s\S]*探査機/);
  assert.doesNotMatch(salvageBtnNoFacility[0], /tab-dot/);

  // 設備導入済・空き枠あり・派遣可能CRあり -> 探査機タブにドット点灯
  state.lv.salvage = 1;
  state.cr = 250;
  renderPrepTabs(container as unknown as HTMLElement, state, uiState, false);
  const salvageBtnReady = container.innerHTML.match(/<button type="button"[^>]*data-tab="salvage"[\s\S]*?<\/button>/);
  assert.ok(salvageBtnReady);
  assert.match(salvageBtnReady[0], /tab-dot/);

  // CR不足時は空き枠があっても点灯しない
  state.cr = 249;
  renderPrepTabs(container as unknown as HTMLElement, state, uiState, false);
  const salvageBtnPoor = container.innerHTML.match(/<button type="button"[^>]*data-tab="salvage"[\s\S]*?<\/button>/);
  assert.ok(salvageBtnPoor);
  assert.doesNotMatch(salvageBtnPoor[0], /tab-dot/);

  // 受取待ちがあればCR不足でも探査機タブに点灯し、市場タブには点灯しない
  state.salvageDock = { food_f1_base: 2 };
  renderPrepTabs(container as unknown as HTMLElement, state, uiState, false);
  const salvageBtnDock = container.innerHTML.match(/<button type="button"[^>]*data-tab="salvage"[\s\S]*?<\/button>/);
  const marketBtnDock = container.innerHTML.match(/<button type="button"[^>]*data-tab="market"[\s\S]*?<\/button>/);
  assert.ok(salvageBtnDock && marketBtnDock);
  assert.match(salvageBtnDock[0], /tab-dot/);
  assert.doesNotMatch(marketBtnDock[0], /tab-dot/);
});

test('図鑑タブボタンに発見数カウントを出さず、図鑑画面の pane-head 内に発見数を表示する', () => {
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.disc.med_r1_base = 1;
  const uiState = createUiState({ prepTab: 'dex' });

  const tabsEl = { hidden: true, innerHTML: '', classList: { toggle() { return false; } } };
  renderPrepTabs(tabsEl as unknown as HTMLElement, state, uiState, false);
  assert.doesNotMatch(tabsEl.innerHTML, /tab-count/);
  assert.doesNotMatch(tabsEl.innerHTML, new RegExp(`2\\s*/\\s*${ITEMS.length}`));

  const dexHtml = renderDexViewHtml(state, uiState);
  assert.match(
    dexHtml,
    new RegExp(`<div class="pane-head dex-pane-head">[\\s\\S]*?<h2 class="pane-title">商品図鑑</h2>[\\s\\S]*?2 / ${ITEMS.length}`)
  );
});

test('renderSalvageViewHtml と renderMain は独立した探査機タブ2カラム画面と設備タブ導線を描画する', () => {
  const state = createDefaultState();
  state.phase = 3;
  state.lv.salvage = 0;
  state.salvageDock = { food_f1_base: 3 };

  const runtime = createRuntimeState();
  const container = { innerHTML: '' } as unknown as HTMLElement;
  renderMain(container, state, runtime, createUiState({ prepTab: 'salvage' }));

  assert.match(container.innerHTML, /class="view-grid-2col view-salvage-grid"/);
  assert.match(container.innerHTML, /<section class="pane" aria-label="宙域サルベージ">/);
  assert.match(container.innerHTML, /<div class="salvage-side-col">/);
  assert.match(container.innerHTML, /<section class="pane" aria-label="派遣中の探査機">/);
  assert.match(container.innerHTML, /派遣中の探査機（0\/0）/);
  assert.match(container.innerHTML, /派遣中の探査機はありません。/);
  assert.match(container.innerHTML, /※ 設備タブで「サルベージ探査機」を導入すると探査機を派遣できます。/);
  assert.match(
    container.innerHTML,
    /<button type="button" class="btn-sm btn-pri" data-action="switch-prep-tab" data-tab="facility">設備タブを開く<\/button>/
  );
  assert.match(container.innerHTML, /探査機Lv1/);
  assert.doesNotMatch(container.innerHTML, /管制卓|調査機/);
  assert.match(container.innerHTML, /<section class="pane" aria-label="一時保管ドック">/);
  assert.match(container.innerHTML, /一時保管ドック（1\/10種類）/);
  assert.match(container.innerHTML, /data-action="claim-salvage-all"/);
});

test('倉庫満杯時は棚メニュー・商品選択で廃棄ラベルを表示し、openDiscardShelfConfirmDialog が確認内容を描画する', () => {
  const createMockDialog = () => ({
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      this.open = true;
    },
  });

  const state = createDefaultState();
  state.inv = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 }; // 容量3満杯
  state.shelf = [
    { id: 'gad_r1_base', q: 5 }, // 倉庫に枠なし -> 廃棄ラベル
    { id: 'food_r1_base', q: 2 }, // 倉庫に既存枠あり -> 戻すラベル
  ];

  const menuDialog = createMockDialog();
  openShelfMenuDialog(menuDialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.match(menuDialog.innerHTML, /data-action="remove-slot" data-slot="0">棚から外して廃棄（倉庫満杯）<\/button>/);

  openShelfMenuDialog(menuDialog as unknown as HTMLDialogElement, state, 1, false, false);
  assert.match(menuDialog.innerHTML, /data-action="remove-slot" data-slot="1">棚から外す<\/button>/);

  const pickDialog = createMockDialog();
  openPickDialog(pickDialog as unknown as HTMLDialogElement, state, 0);
  assert.match(pickDialog.innerHTML, /data-action="pick-slot-item" data-slot="0" data-id="">\s*<span>✕ 棚から外して廃棄（倉庫満杯）<\/span>/);

  openPickDialog(pickDialog as unknown as HTMLDialogElement, state, 1);
  assert.match(pickDialog.innerHTML, /data-action="pick-slot-item" data-slot="1" data-id="">\s*<span>✕ 棚から外して倉庫へ戻す<\/span>/);

  const confirmDialog = createMockDialog();
  openDiscardShelfConfirmDialog(confirmDialog as unknown as HTMLDialogElement, state, 0);
  assert.equal(confirmDialog.open, true);
  assert.match(confirmDialog.innerHTML, /棚から外して廃棄しますか？/);
  assert.match(confirmDialog.innerHTML, /倉庫がいっぱいのため戻せません。棚からこの商品を廃棄します。/);
  assert.match(confirmDialog.innerHTML, /対象商品/);
  assert.match(confirmDialog.innerHTML, new RegExp(getItem('gad_r1_base')!.name));
  assert.match(confirmDialog.innerHTML, /廃棄される在庫/);
  assert.match(confirmDialog.innerHTML, /5 個/);
  assert.match(confirmDialog.innerHTML, /data-action="confirm-discard-shelf-slot" data-slot="0">廃棄する<\/button>/);
});

test('市場UIはローテーション品に「明日入荷なし」バッジと末尾の「明日入荷予定」控えめ表示（購入ボタンなし）を描画する', () => {
  const state = createDefaultState();
  state.phase = 4;
  state.day = 1; // 奇数日: sp(food/med)は当日入荷、sp(arm/gad)は未入荷、d1は当日入荷、d2は未入荷
  state.inv.arm_sp_base = 3;

  // 辺境ジャンク屋: R1(明日入荷なしなし), sp_food/med(明日入荷なしあり), sp_arm/gad(明日入荷予定・購入ボタンなし)
  const junkHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  const [todayPart, offdayPart] = junkHtml.split('<div class="market-offday-section">');
  assert.ok(todayPart);
  assert.ok(offdayPart);

  // R1行には「明日入荷なし」が付かない
  const r1BlockMatch = todayPart.match(/粗製栄養ペースト[\s\S]*?data-id="food_r1_base"[\s\S]*?<\/div>/);
  assert.ok(r1BlockMatch);
  assert.doesNotMatch(r1BlockMatch[0], /明日入荷なし/);

  // 奇数日入荷の特殊素材（food_sp_base）には「明日入荷なし」が付く
  const spFoodMatch = todayPart.match(/休眠培養シード[\s\S]*?data-id="food_sp_base"/);
  assert.ok(spFoodMatch);
  assert.match(spFoodMatch[0], /<span class="market-schedule-badge is-today-only">明日入荷なし<\/span>/);

  // 末尾の「明日入荷予定」セクションに arm_sp_base が .is-offday で描画され、購入ボタンがない
  assert.match(offdayPart, /<small class="hint market-offday-heading">明日入荷予定<\/small>/);
  assert.match(offdayPart, /class="row market-row is-offday"/);
  assert.match(offdayPart, /破損高出力コイル/);
  assert.match(offdayPart, /<span class="market-schedule-badge is-offday">明日入荷<\/span>/);
  assert.match(offdayPart, /所持 3<\/span>/);
  assert.doesNotMatch(offdayPart, /data-action="buy"/);

  // バイオ商会: d1 が上、d2 が末尾「明日入荷予定」
  const bioHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'bio' })
  );
  const [bioToday, bioOffday] = bioHtml.split('<div class="market-offday-section">');
  assert.ok(bioToday && bioOffday);
  assert.match(bioToday, /培養クロレラ原液/);
  assert.match(bioToday, /明日入荷なし/);
  assert.match(bioOffday, /未発酵スターター酵母/);
  assert.doesNotMatch(bioOffday, /data-action="buy"/);
});

test('平常日ニュース時にティッカーへ .is-calm クラスを付与し .is-rare を外す', () => {
  const createMockTicker = () => {
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    return {
      classes,
      attrs,
      dataset: {} as Record<string, string>,
      tabIndex: -1,
      title: '',
      innerHTML: '',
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
      },
      setAttribute(k: string, v: string) {
        attrs.set(k, v);
      },
    };
  };

  const state = createDefaultState();
  const ticker = createMockTicker();
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.equal(ticker.classes.has('is-calm'), false);

  state.news = 'calm_port';
  state.newsDaysLeft = 1;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.equal(ticker.classes.has('is-calm'), true);
  assert.equal(ticker.classes.has('is-rare'), false);
});

test('陳列棚の在庫0視覚強調・一括撤去ボタン・撤去ラベル・棚だしリビルドチップ・店頭リビルド残数を検証する', () => {
  const createMockDialog = () => ({
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      this.open = true;
    },
  });

  const state = createDefaultState();
  state.lv.shelf = 1; // 3枠
  state.lv.autoSupply = 2;
  state.disc.food_r1_base = 1;
  state.autoMorning.food_r1_base = true; // 朝ON -> 一括撤去保護

  state.shelf = [
    { id: 'food_r1_base', q: 0 }, // 自動補充ONだが表示は在庫0強調
    { id: 'med_r1_base', q: 0 }, // 撤去対象
    { id: 'arm_r1_base', q: 4 }, // 在庫あり
  ];
  state.sold.food_r1_base = 5; // unlockSold=15 -> あと10個
  state.sold.arm_r1_base = 15; // 解放済み

  const shelfHtml = renderShelfSlotsHtml(state, createUiState(), true);
  assert.match(shelfHtml, /data-action="clear-zero-stock-shelf">在庫0を一括撤去（1件）<\/button>/);
  assert.match(shelfHtml, /class="slot-card is-zero-stock" data-slot-index="0"/);
  assert.match(shelfHtml, /class="slot-card is-zero-stock" data-slot-index="1"/);
  assert.match(shelfHtml, /<span class="mono qty-zero">0<\/span><\/span>\s*<span class="status-chip is-sold-out">在庫切れ<\/span>/);
  assert.match(shelfHtml, /<span class="rebuild-remain-tag">リビルドあと10個<\/span>/);
  assert.doesNotMatch(shelfHtml, /arm_r1_base[\s\S]*rebuild-remain-tag/);

  const lockedShelfHtml = renderShelfSlotsHtml(state, createUiState(), false);
  assert.match(lockedShelfHtml, /data-action="clear-zero-stock-shelf" disabled>在庫0を一括撤去（1件）<\/button>/);

  // 棚メニュー・倉庫メニュー・棚だし選択の在庫0「撤去」ラベルとリビルドチップ
  state.inv = {
    gad_r1_base: 2, // sold=0 < 15 -> 解放まで15個
    food_r1_mid: 1, // sold=30 >= 25 -> リビルド可
    food_r1_final: 1, // 最終加工品 -> チップなし
  };
  state.sold.food_r1_mid = 30;
  state.inv.med_r1_mid = 0;

  const menuDialog = createMockDialog();
  openShelfMenuDialog(menuDialog as unknown as HTMLDialogElement, state, 1, false, false);
  assert.match(menuDialog.innerHTML, /<b class="mono qty-zero">0 個<\/b>/);
  assert.match(menuDialog.innerHTML, /data-action="remove-slot" data-slot="1">撤去<\/button>/);

  const whDialog = createMockDialog();
  openWarehouseMenuDialog(whDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
  assert.match(whDialog.innerHTML, /data-action="confirm-discard-dialog" data-id="med_r1_mid">撤去<\/button>/);
  openWarehouseMenuDialog(whDialog as unknown as HTMLDialogElement, state, 'gad_r1_base', false);
  assert.match(whDialog.innerHTML, /data-action="confirm-discard-dialog" data-id="gad_r1_base">廃棄<\/button>/);

  const pickDialog = createMockDialog();
  openPickDialog(pickDialog as unknown as HTMLDialogElement, state, 1);
  assert.match(pickDialog.innerHTML, /data-action="pick-slot-item" data-slot="1" data-id="">\s*<span>✕ 棚から撤去<\/span>/);
  assert.match(pickDialog.innerHTML, /data-id="gad_r1_base"[\s\S]*?<span class="status-chip is-rebuild-locked">リビルド解放まで15個<\/span>/);
  assert.match(pickDialog.innerHTML, /data-id="food_r1_mid"[\s\S]*?<span class="status-chip is-rebuild-ready">リビルド可<\/span>/);
  const finalOpt = pickDialog.innerHTML.match(/data-id="food_r1_final"[\s\S]*?<\/button>/);
  assert.ok(finalOpt);
  assert.doesNotMatch(finalOpt[0], /is-rebuild-/);
});

test('市場の戻るボタンは venue-back-btn クラスを持ち、PC幅CSSでは店舗切替チップを残して戻るボタンのみ非表示にする', () => {
  const state = createDefaultState();
  state.phase = 4;
  const html = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'bio' })
  );
  assert.match(
    html,
    /<button type="button" class="btn-sm venue-back-btn" data-action="enter-venue" data-venue="lobby">← 商業区<\/button>/
  );
  assert.match(html, /class="supplier-chips" role="group" aria-label="他店舗へ切替"/);

  const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'styles', 'components.css');
  const css = readFileSync(cssPath, 'utf8');
  assert.doesNotMatch(css, /@media\s*\(min-width:\s*1001px\)[\s\S]*?\.venue-nav-bar\s*\{\s*display:\s*none;/);
  const navBarPos = css.indexOf('.venue-nav-bar {');
  const backBtnHideMatch = css.match(/@media\s*\(min-width:\s*1001px\)\s*\{\s*\.venue-back-btn\s*\{\s*display:\s*none;/);
  assert.ok(backBtnHideMatch && backBtnHideMatch.index !== undefined);
  assert.ok(navBarPos >= 0 && backBtnHideMatch.index > navBarPos);
});

test('サルベージ画面は右列を2ペインに分離し、派遣中ミッションが左列の宙域リストを押し下げない', () => {
  const state = createDefaultState();
  state.phase = 2;
  const lockedHtml = renderSalvageViewHtml(state);
  assert.match(lockedHtml, /<div class="salvage-side-col">/);
  assert.match(lockedHtml, /<section class="pane" aria-label="派遣中の探査機">[\s\S]*?解禁後に派遣状況が表示されます。/);

  state.phase = 3;
  state.lv.salvage = 2;
  state.day = 5;
  state.salvageMissions = [
    {
      zoneId: 'nearbyDebris',
      launchedDay: 5,
      arrivalDay: 6,
      rewardItemId: null,
      rewardQty: 0,
      rewardResolved: false,
    },
  ];

  const html = renderSalvageViewHtml(state);
  const [leftCol, rightCol] = html.split('<div class="salvage-side-col">');
  assert.ok(leftCol && rightCol);
  assert.doesNotMatch(leftCol, /salvage-missions|salvage-mission-row/);
  assert.match(leftCol, /class="salvage-zone-list"/);

  const [missionsPane, dockPane] = rightCol.split('<section class="pane" aria-label="一時保管ドック">');
  assert.ok(missionsPane && dockPane);
  assert.match(missionsPane, /派遣中の探査機（1\/2）/);
  assert.match(missionsPane, /class="salvage-missions"/);
  assert.match(missionsPane, /class="salvage-mission-row"/);
  assert.match(missionsPane, /近傍デブリ帯/);
  assert.match(missionsPane, /Day 6 到着予定（あと1日）/);
  assert.match(dockPane, /一時保管ドック（0\/10種類）/);

  // 互換用 renderSalvageContent は両方含む
  const compatHtml = renderSalvageContent(state);
  assert.match(compatHtml, /class="salvage-missions"/);
  assert.match(compatHtml, /class="salvage-zone-list"/);
  assert.match(compatHtml, /class="salvage-dock"/);
});

test('全トグルUIが [ OFF | ON ] セグメントと aria-pressed を持ち、倉庫＆リビルド詳細のスキャナ切替が連動する', () => {
  const createMockDialog = () => ({
    open: false,
    innerHTML: '',
    dataset: {} as Record<string, string>,
    showModal() {
      this.open = true;
    },
  });

  // 0. 共通セグメントトグルヘルパー
  const segOff = renderSegmentToggle({
    labelHtml: 'テスト項目',
    ariaLabel: 'テスト項目',
    action: 'test-action',
    enabled: false,
    attrs: { 'data-id': 'sample' },
  });
  assert.match(segOff, /class="seg-toggle-row"/);
  assert.match(segOff, /class="seg-toggle" role="group" aria-label="テスト項目"/);
  assert.match(segOff, /class="seg-toggle-opt is-off is-active" data-action="test-action" data-id="sample" data-value="off" aria-pressed="true">OFF<\/button>/);
  assert.match(segOff, /class="seg-toggle-opt is-on" data-action="test-action" data-id="sample" data-value="on" aria-pressed="false">ON<\/button>/);

  // 1. 倉庫：スキャナ未導入時は非表示（ネタバレ防止）、導入時はLv別の効果目安と [ OFF | ON ] 表示
  const state = createDefaultState();
  state.phase = 4;
  state.lv.autoSupply = 2;
  state.disc.med_r1_mid = 1;
  state.disc.med_r1_final = 1;
  state.disc.med_r1_mut = 1;
  state.inv.med_r1_mid = 3;

  const whLocked = renderWarehouseBodyHtml(state, createUiState());
  assert.doesNotMatch(whLocked, /toggle-facility|スキャナ/);

  const rbDialog = createMockDialog();
  openRebuildDialog(rbDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
  assert.equal(rbDialog.dataset.rebuildItemId, 'med_r1_mid');
  assert.doesNotMatch(rbDialog.innerHTML, /toggle-facility|スキャナ/);

  // 2. スキャナLv1〜3 ON/OFF と 倉庫・リビルド詳細ダイアログの表示
  for (const [lv, expectedPct] of [
    [1, 50],
    [2, 80],
    [3, 100],
  ] as const) {
    state.lv.scan = lv;
    state.mutOff = false;
    const whOn = renderWarehouseBodyHtml(state, createUiState());
    assert.match(whOn, new RegExp(`スキャナ（変異率${expectedPct}%）`));
    assert.match(whOn, /class="seg-toggle-opt is-on is-active" data-action="toggle-facility" data-id="scan" data-value="on" aria-pressed="true">ON<\/button>/);
    assert.match(whOn, /class="seg-toggle-opt is-off" data-action="toggle-facility" data-id="scan" data-value="off" aria-pressed="false">OFF<\/button>/);

    openRebuildDialog(rbDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
    assert.match(rbDialog.innerHTML, new RegExp(`スキャナ（変異率${expectedPct}%）`));
    assert.match(rbDialog.innerHTML, /class="seg-toggle-opt is-on is-active" data-action="toggle-facility" data-id="scan" data-value="on" aria-pressed="true"/);
  }

  state.lv.scan = 1;
  state.mutOff = true;
  const whOff = renderWarehouseBodyHtml(state, createUiState());
  assert.match(whOff, /スキャナ（基本5%）/);
  assert.match(whOff, /class="seg-toggle-opt is-off is-active" data-action="toggle-facility" data-id="scan" data-value="off" aria-pressed="true">OFF<\/button>/);
  assert.match(whOff, /class="seg-toggle-opt is-on" data-action="toggle-facility" data-id="scan" data-value="on" aria-pressed="false">ON<\/button>/);

  openRebuildDialog(rbDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
  assert.match(rbDialog.innerHTML, /スキャナ（基本5%）/);
  assert.match(rbDialog.innerHTML, /<span>変異発生率<\/span><b class="mono">0\.8%<\/b>/);

  // 別モーダルを開くと rebuildItemId がクリアされる
  openLogDialog(rbDialog as unknown as HTMLDialogElement, state);
  assert.equal(rbDialog.dataset.rebuildItemId, undefined);

  // 3. 設備タブ：スキャナ＆ドローンのセグメントトグル
  state.lv.drone = 1;
  state.droneOff = false;
  const facHtml = renderFacilityListHtml(state);
  assert.match(facHtml, /class="seg-toggle-opt is-off is-active" data-action="toggle-facility" data-id="scan" data-value="off" aria-pressed="true">OFF<\/button>/);
  assert.match(facHtml, /class="seg-toggle-opt is-on is-active" data-action="toggle-facility" data-id="drone" data-value="on" aria-pressed="true">ON<\/button>/);

  // 4. 図鑑詳細＆棚メニュー：朝補充・随時補充のセグメントトグル
  state.autoMorning.med_r1_mid = true;
  state.autoRealtime.med_r1_mid = false;
  const dexDialog = createMockDialog();
  openDexDetailDialog(dexDialog as unknown as HTMLDialogElement, state, 'med_r1_mid', false);
  assert.match(dexDialog.innerHTML, /class="seg-toggle-opt is-on is-active" data-action="toggle-auto-morning" data-id="med_r1_mid" data-value="on" aria-pressed="true">ON<\/button>/);
  assert.match(dexDialog.innerHTML, /class="seg-toggle-opt is-off is-active" data-action="toggle-auto-realtime" data-id="med_r1_mid" data-value="off" aria-pressed="true">OFF<\/button>/);

  state.shelf[0] = { id: 'med_r1_mid', q: 2 };
  const shelfDialog = createMockDialog();
  openShelfMenuDialog(shelfDialog as unknown as HTMLDialogElement, state, 0, false, false);
  assert.match(shelfDialog.innerHTML, /class="seg-toggle-opt is-on is-active" data-action="toggle-auto-morning" data-id="med_r1_mid" data-value="on" aria-pressed="true">ON<\/button>/);
  assert.match(shelfDialog.innerHTML, /class="seg-toggle-opt is-off is-active" data-action="toggle-auto-realtime" data-id="med_r1_mid" data-value="off" aria-pressed="true">OFF<\/button>/);

  // 5. メニュードロワー：効果音のセグメントトグル
  const drawer = { innerHTML: '' } as unknown as HTMLDialogElement;
  renderDrawer(drawer, state, createUiState({ muted: false }));
  assert.match(drawer.innerHTML, /🔊 効果音/);
  assert.match(drawer.innerHTML, /class="seg-toggle-opt is-on is-active" data-action="toggle-mute" data-value="on" aria-pressed="true">ON<\/button>/);

  renderDrawer(drawer, state, createUiState({ muted: true }));
  assert.match(drawer.innerHTML, /🔇 効果音/);
  assert.match(drawer.innerHTML, /class="seg-toggle-opt is-off is-active" data-action="toggle-mute" data-value="off" aria-pressed="true">OFF<\/button>/);
});

test('サルベージ画面は所要日数(1/2/3日)と販売実績ジャンル表示を描画し、昇格モーダルは販売済み品目数を表示する', () => {
  const state = createDefaultState();
  state.phase = 3;
  state.lv.salvage = 2;
  state.sold.food_r1_base = 5;
  state.sold.med_r1_base = 3;

  const salvageHtml = renderSalvageViewHtml(state);
  assert.match(salvageHtml, /class="salvage-duration-badge mono">所要 1日<\/span>/);
  assert.match(salvageHtml, /class="salvage-duration-badge mono">所要 2日<\/span>/);
  assert.match(salvageHtml, /class="salvage-duration-badge mono">所要 3日<\/span>/);
  assert.match(salvageHtml, /現在販売実績のあるジャンルを中心に回収/);
  assert.match(salvageHtml, /class="salvage-genre-badges"[\s\S]*食品[\s\S]*薬品/);

  // 昇格条件モーダル: 販売済み品目数を表示し、図鑑登録だけではチェック(✓)が付かない
  const rankState = createDefaultState();
  rankState.phase = 2;
  rankState.debt = 0;
  rankState.total = PHASE_CONFIG[2].requiredTotalSales;
  rankState.cr = PHASE_CONFIG[2].examFee;
  for (let i = 0; i < PHASE_CONFIG[2].requiredDiscovered; i += 1) {
    rankState.disc[ITEMS[i].id] = 1;
  }
  const notSoldHtml = renderRankContentHtml(rankState, false);
  assert.match(notSoldHtml, /<span>販売済み品目<\/span><b class="mono"[^>]*>0 \/ 8 種 <\/b>/);

  for (let i = 0; i < PHASE_CONFIG[2].requiredDiscovered; i += 1) {
    rankState.sold[ITEMS[i].id] = 1;
  }
  const soldReadyHtml = renderRankContentHtml(rankState, false);
  assert.match(soldReadyHtml, /<span>販売済み品目<\/span><b class="mono"[^>]*>8 \/ 8 種 ✓<\/b>/);
});
