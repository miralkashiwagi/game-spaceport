import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultState } from '../src/engine/state.ts';
import { renderSoldProgress } from '../src/ui/components.ts';
import { renderDexViewHtml, renderShelfSlotsHtml } from '../src/ui/renderCenter.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import { renderNewsTicker } from '../src/ui/renderHeader.ts';
import { renderMarketViewHtml, renderWarehouseBodyHtml } from '../src/ui/renderLeft.ts';
import { renderFacilityListHtml } from '../src/ui/renderRight.ts';
import { renderSalvageContent } from '../src/ui/renderSalvage.ts';
import { openRebuildDialog, renderRankContentHtml } from '../src/ui/modals.ts';
import type { UiState } from '../src/types.ts';

function createUiState(overrides: Partial<UiState> = {}): UiState {
  return {
    prepTab: 'shop',
    marketVenue: 'lobby',
    drawerOpen: false,
    dexFilter: 'all',
    sourceFilter: 'all',
    resetArmed: false,
    discardArmedId: null,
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
    food_r1_base: 5, // unlockSold: 10 (未解放)
    food_r1_final: 2, // rebuildなし
  };
  state.sold.food_r1_base = 3;
  state.sold.food_r1_final = 999;

  const html = renderWarehouseBodyHtml(state, createUiState());
  assert.doesNotMatch(html, /解析中:/);
  assert.match(html, /販売 <span class="mono">3\/999<\/span>/);
  assert.match(html, /is-mastered">販売 <span class="mono">999\/999<\/span>/);

  state.sold.food_r1_base = 10;
  const unlockedHtml = renderWarehouseBodyHtml(state, createUiState());
  assert.match(unlockedHtml, /data-action="open-rebuild"/);
  assert.match(unlockedHtml, /販売 <span class="mono">10\/999<\/span>/);
});

test('陳列棚カードに総販売個数を表示し、図鑑カードの解析ゲージは維持する', () => {
  const state = createDefaultState();
  state.shelf[0] = { id: 'food_r1_base', q: 4 };
  state.sold.food_r1_base = 7;

  const shelfHtml = renderShelfSlotsHtml(state, createUiState());
  assert.match(shelfHtml, /slot-meta/);
  assert.match(shelfHtml, /販売 <span class="mono">7\/999<\/span>/);

  const dexHtml = renderDexViewHtml(state, createUiState({ prepTab: 'dex' }));
  assert.match(dexHtml, /解析 7 \/ 10/);
});

test('商業区ロビーとジャンク屋ヒントは次ランク解禁分のみ段階的にほのめかす', () => {
  const state = createDefaultState();
  const phase1Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
  assert.match(phase1Lobby, /辺境ジャンク屋/);
  assert.match(phase1Lobby, /未開放施設/);
  assert.match(phase1Lobby, /🔒 ランクGで解禁/);
  assert.match(phase1Lobby, /ランクGで新たな素材の取扱いが解禁されます/);
  assert.doesNotMatch(phase1Lobby, /定期行商ドック/);
  assert.doesNotMatch(phase1Lobby, /サルベージ管制卓/);
  assert.doesNotMatch(phase1Lobby, /星間バイオ・メディカル商会/);
  assert.doesNotMatch(phase1Lobby, /未開発区画/);
  assert.doesNotMatch(phase1Lobby, /ランクCで上位素材の取扱いが解禁されます/);

  state.phase = 2;
  const phase2Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
  assert.match(phase2Lobby, /定期行商ドック/);
  assert.match(phase2Lobby, /サルベージ管制卓/);
  assert.match(phase2Lobby, /未開発区画/);
  assert.match(phase2Lobby, /🔒 ランクFで開店/);
  assert.doesNotMatch(phase2Lobby, /星間バイオ・メディカル商会/);
  assert.doesNotMatch(phase2Lobby, /軌道軍需払い下げデポ/);

  state.phase = 5;
  const phase5Lobby = renderMarketViewHtml(state, createUiState({ prepTab: 'market', marketVenue: 'lobby' }));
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
  assert.match(phase2Html, /量子3Dプリンタ/);
  assert.match(phase2Html, /工房リアクター/);
  assert.match(phase2Html, /ランクFへ昇格すると導入可能になります/);
  assert.doesNotMatch(phase2Html, /高精度スキャナ/);
  assert.doesNotMatch(phase2Html, /サルベージ管制卓/);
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
  assert.match(dialogState.innerHTML, /<span>通常成果物<\/span><b>？？？ ×1<\/b>/);
  assert.match(dialogState.innerHTML, /<span>変異<\/span><b>変異発生の可能性あり<\/b>/);
  assert.doesNotMatch(dialogState.innerHTML, /変異発生率/);

  // 通常成果物と変異の両方を開放すると実名と確率が表示される
  state.disc.med_r1_final = 1;
  state.disc.med_r1_mut = 1;
  openRebuildDialog(dialog, state, 'med_r1_mid', false);
  assert.match(dialogState.innerHTML, /<span>通常成果物<\/span><b>万能再生エリクサー ×1<\/b>/);
  assert.match(dialogState.innerHTML, /<span>変異先<\/span><b>不老の遺伝子血清<\/b>/);
  assert.match(dialogState.innerHTML, /<span>変異発生率<\/span><b class="mono">0\.8%<\/b>/);

  // 変異が存在しないアイテムでは「変異: なし」のみ表示し、0.0%は出さない
  state.inv.food_r1_base = 3;
  openRebuildDialog(dialog, state, 'food_r1_base', false);
  assert.match(dialogState.innerHTML, /<span>変異<\/span><b>なし<\/b>/);
  assert.doesNotMatch(dialogState.innerHTML, /変異発生率/);

  // 店舗ランクモーダルの次ランク特典は具体名のまま維持
  const rankHtml = renderRankContentHtml(state, false);
  assert.match(rankHtml, /正規ショップ認可\(ランクG\)・特殊素材解禁/);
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

  // 2. 定期行商割引 (merchant_caravan: 0.8x -> food_e1_base 700 -> 560 CR)
  const traderState = createDefaultState();
  traderState.phase = 3;
  traderState.news = 'merchant_caravan';
  traderState.cr = 600; // 通常700 CRでは買えないが560 CRなら購入可能
  traderState.trader = {
    nextArrivalDay: 5,
    arrivalCount: 1,
    route: 'e1',
    stock: { food_e1_base: 5 },
  };
  const traderHtml = renderMarketViewHtml(
    traderState,
    createUiState({ prepTab: 'market', marketVenue: 'trader' })
  );
  assert.match(traderHtml, /market-price-line mono is-news-down">560 CR/);
  assert.match(traderHtml, /data-action="buy-trader" data-id="food_e1_base" data-qty="1">/);
  assert.match(traderHtml, /data-action="buy-trader" data-id="food_e1_base" data-qty="1" title="最大 1個購入">/);

  // 3. サルベージ派遣費割引 (debris_storm: 0.7x -> nearbyDebris 200 -> 140 CR)
  const salvageState = createDefaultState();
  salvageState.phase = 4;
  salvageState.lv.salvage = 1;
  salvageState.news = 'debris_storm';
  salvageState.cr = 150; // 通常200 CRでは不足だが140 CRなら派遣可能
  const salvageHtml = renderSalvageContent(salvageState);
  assert.match(salvageHtml, /is-news-down">140 CR<\/span>/);
  assert.match(salvageHtml, /data-action="dispatch-salvage" data-zone="nearbyDebris">/);

  salvageState.cr = 100; // 140 CR未満ならdisabled
  const salvageShortHtml = renderSalvageContent(salvageState);
  assert.match(salvageShortHtml, /data-action="dispatch-salvage" data-zone="nearbyDebris" disabled>/);

  // 4. リビルドEN軽減 (power_grid_surplus: 0.75x -> med_r1_mid 16 -> 12 EN)
  const enState = createDefaultState();
  enState.phase = 2;
  enState.news = 'power_grid_surplus';
  enState.sold.med_r1_mid = 15;
  enState.inv.med_r1_mid = 3;
  const warehouseHtml = renderWarehouseBodyHtml(enState, createUiState());
  assert.match(warehouseHtml, /<span class="mono is-news-down">12EN<\/span>/);

  const dialogState = { open: false, innerHTML: '', showModal() { dialogState.open = true; } };
  openRebuildDialog(dialogState as unknown as HTMLDialogElement, enState, 'med_r1_mid', false);
  assert.match(dialogState.innerHTML, /<b class="mono is-news-down">12 EN<\/b>/);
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
