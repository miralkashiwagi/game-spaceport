import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BONUS_BANQUET_CONFIG, SUPPLY_CONFIG } from '../src/config/balance.ts';
import { FACILITIES, ITEMS, getItem, getItemIconUrl } from '../src/data/registry.ts';
import { createDefaultState } from '../src/engine/state.ts';
import { createRuntimeState } from '../src/engine/simulation.ts';
import { getCurrentPrice, getStartDayShelfWarnings } from '../src/engine/selectors.ts';
import { formatMutationTargetsText } from '../src/ui/components.ts';
import { formatNumber } from '../src/ui/format.ts';
import { renderGateContentHtml } from '../src/ui/gatePanel.ts';
import { openDroneProtectDialog } from '../src/ui/modals/drone.ts';
import { openGateDialog, openWorkshopStatusDialog } from '../src/ui/modals/gate.ts';
import {
  openDexDetailDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openWarehouseMenuDialog,
} from '../src/ui/modals/item.ts';
import {
  createDayResultModalPayload,
  openInfoDialog,
  openLogDialog,
  openStartDayConfirmDialog,
} from '../src/ui/modals/story.ts';
import { renderDexViewHtml } from '../src/ui/renderDex.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import { renderFacilitiesLeftPaneHtml } from '../src/ui/renderFacilities.ts';
import { renderHeaderTop } from '../src/ui/renderHeader.ts';
import { renderMarketViewHtml } from '../src/ui/renderMarket.ts';
import { renderLogEntriesHtml, renderOpsBox } from '../src/ui/renderOps.ts';
import { renderSalvageViewHtml } from '../src/ui/renderSalvage.ts';
import {
  renderBustleHtml,
  renderOverflowDockHtml,
  renderShelfSlotsHtml,
  renderShopStatusBannerHtml,
  renderWarehouseBodyHtml,
} from '../src/ui/renderShop.ts';
import { createMockClassListTarget, createMockDialog, createUiState } from './helpers.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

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
// 2. システム内部数値のUI非露出チェック
// ===========================================================================
test('システム内部数値（基準来客数・1回購入上限・市場日次在庫枠・来客人数実数）がUIに露出していないこと', () => {
  const forbidden = /(基準来客数|基礎来客数|1回購入上限|市場日次在庫枠|\+\d+人)/;
  const state = createDefaultState();
  state.disc.food_r1_base = 1;
  state.disc.arm_r1_final = 1;
  state.inv.food_r1_base = 5;
  state.inv.food_r1_mid = 3;
  state.inv.food_r1_final = 2;
  state.inv.med_r1_base = 5;
  state.inv.arm_r1_final = 2;
  state.dayFoodBuff = { customerBonus: 30, buyProbBonus: 12 };
  state.shelf[0] = { id: 'food_r1_base', q: 5 };
  state.sold.food_r1_base = 60;
  state.overflowDock = { food_g_base: 2 };
  state.traderBeacon = true;
  state.trader.route = 'e1';
  state.trader.activeRoutes = ['e1'];
  state.trader.stock = { food_e1_base: 5 };
  state.workshopLevel = 4;
  state.workshopExp = 25;
  state.dayWorkshopTp = 12;
  state.workshopGrowthCounts = {
    enEfficiency: 1,
    successRate: 1,
    mutationRate: 1,
    reputation: 1,
  };

  const uiState = createUiState();
  const runtime = createRuntimeState();
  const fragments: string[] = [
    renderShelfSlotsHtml(state, uiState),
    renderBustleHtml(state),
    renderOverflowDockHtml(state, false),
    renderWarehouseBodyHtml(state, false),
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
  fragments.push(renderLogEntriesHtml(state));

  const drawer = createMockDialog();
  renderDrawer(drawer as unknown as HTMLDialogElement, state, uiState);
  fragments.push(drawer.innerHTML);

  const dialog = createMockDialog();
  openGateDialog(dialog as unknown as HTMLDialogElement, state, false);
  fragments.push(dialog.innerHTML);
  openWorkshopStatusDialog(dialog as unknown as HTMLDialogElement, state);
  fragments.push(dialog.innerHTML);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  fragments.push(dialog.innerHTML);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_mid', false);
  fragments.push(dialog.innerHTML);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false);
  fragments.push(dialog.innerHTML);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'arm_r1_final', false);
  fragments.push(dialog.innerHTML);
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  fragments.push(dialog.innerHTML);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  fragments.push(dialog.innerHTML);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false);
  fragments.push(dialog.innerHTML);
  openWarehouseMenuDialog(dialog as unknown as HTMLDialogElement, state, 'arm_r1_final', false);
  fragments.push(dialog.innerHTML);
  openShelfMenuDialog(dialog as unknown as HTMLDialogElement, state, 0, false, false);
  fragments.push(dialog.innerHTML);
  const droneDialogState = createDefaultState();
  droneDialogState.debt = 0;
  droneDialogState.debtCleared = true;
  droneDialogState.lv.drone = 1;
  droneDialogState.inv.food_r1_mid = 2;
  openDroneProtectDialog(dialog as unknown as HTMLDialogElement, droneDialogState);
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
      workshopGrowth: {
        tpGained: 120,
        prevLevel: 2,
        newLevel: 4,
        levelsGained: 2,
        gainedCounts: {
          enEfficiency: 0,
          successRate: 1,
          mutationRate: 0,
          reputation: 1,
        },
        unlockedMilestones: [],
      },
    },
    state
  );
  openInfoDialog(dialog as unknown as HTMLDialogElement, summaryPayload);
  fragments.push(dialog.innerHTML);

  for (const html of fragments) {
    assert.doesNotMatch(html, forbidden);
    assert.doesNotMatch(html, /\bTP\b|技術ポイント/);
  }
  assert.equal(SUPPLY_CONFIG.autoMorningUnlockSold, 25);
  assert.equal(formatNumber(1000), '1,000');
});

// ===========================================================================
// 3. 探査機・図鑑・リビルド詳細・自動陳列ドローン・店主ヒントのネタバレ防止
// ===========================================================================
test('ネタバレ防止: 探査機の未発見アイテム名・未解禁宙域の先出しを防止する', () => {
  const state = createDefaultState();
  const initialHtml = renderSalvageViewHtml(state);

  // 未解禁宙域は解放条件のみ（ネタバレなし）
  assert.match(initialHtml, /data-icon="lock-simple"[\s\S]*?中宙域/);
  assert.match(initialHtml, /探索Lv 5 で解放（現在 Lv 1）/);
  assert.match(initialHtml, /data-icon="lock-simple"[\s\S]*?深宙域/);
  assert.match(initialHtml, /探索Lv 10 ＆ 中宙域から1回帰還で解放（現在 Lv 1）/);
  assert.match(initialHtml, /data-icon="lock-simple"[\s\S]*?深宙域[\s\S]*?所要 3日/);

  const stage4LockedState = createDefaultState();
  stage4LockedState.gateStage = 4;
  const stage4LockedHtml = renderSalvageViewHtml(stage4LockedState);
  assert.match(stage4LockedHtml, /data-icon="lock-simple"[\s\S]*?深宙域[\s\S]*?所要 2日/);

  state.salvageExp = 193;
  const lv10NoF2Html = renderSalvageViewHtml(state);
  assert.match(lv10NoF2Html, /中宙域から1回帰還で解放（探索Lv 10 達成済）/);
  state.salvageExp = 0;

  // 未回収品が1つもない時は「おまかせ」＋「？？？」4個＋控えめ案内のみ、未回収アイテム名は非表示
  assert.match(initialHtml, /data-action="set-salvage-target" data-zone="f1" data-item-id=""/);
  assert.equal((initialHtml.match(/is-undiscovered[^>]*>？？？/g) ?? []).length, 4);
  assert.match(initialHtml, /一度持ち帰った素材を狙い撃ちできます/);
  assert.doesNotMatch(
    initialHtml,
    /漂流非常食缶|救命ポッドの救急箱|漂流ブイの通信機|破損した船外カッター/
  );

  // 1種発見後: 発見済みのみ表示し、残りは「？？？」
  state.salvageDiscovered.food_f1_base = 1;
  const partialHtml = renderSalvageViewHtml(state);
  assert.match(partialHtml, /data-item-id="food_f1_base"[^>]*>漂流非常食缶/);
  assert.equal((partialHtml.match(/is-undiscovered[^>]*>？？？/g) ?? []).length, 3);
  assert.doesNotMatch(partialHtml, /救命ポッドの救急箱/);

  // 4種発見後: 「？？？」マスク0個
  state.salvageDiscovered.med_f1_base = 1;
  state.salvageDiscovered.gad_f1_base = 1;
  state.salvageDiscovered.arm_f1_base = 1;
  const fullHtml = renderSalvageViewHtml(state);
  assert.equal((fullHtml.match(/is-undiscovered/g) ?? []).length, 0);
});

test('ネタバレ防止: 図鑑・リビルド詳細の未発見マスクと自動陳列ドローン・店主ヒントの非露出', () => {
  const state = createDefaultState();

  // formatMutationTargetsText の未発見マスク
  const noMut = getItem('food_g_mid')!;
  const oneMut = getItem('food_r1_mid')!;
  const twoMut = getItem('med_d1_mid')!;
  assert.equal(formatMutationTargetsText(state, noMut), '変異なし');
  assert.equal(formatMutationTargetsText(state, oneMut), '？？？');
  assert.equal(formatMutationTargetsText(state, twoMut), '？？？ / ？？？');

  state.disc.med_d1_mut_a = 1;
  assert.equal(formatMutationTargetsText(state, twoMut), '[利] 細胞再生エリクサー / ？？？');

  // 図鑑一覧: 未発見アイテムは「？？？」で詳細モーダルを開けない
  state.disc.food_r1_base = 1;
  const dexHtml = renderDexViewHtml(state, createUiState({ prepTab: 'dex', dexFilter: 'food' }));
  assert.match(dexHtml, /？？？/);
  assert.doesNotMatch(dexHtml, /data-action="open-dex-detail" data-id="food_r1_mid"/);

  const dialog = createMockDialog();
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'med_d1_mid', false);
  assert.equal(dialog.open, false);

  // リビルド詳細: 未発見の通常成果物・変異先を「？？？」でマスク（発見済みのみ現在売値を表示）
  state.disc.med_d1_mid = 1;
  state.inv.med_d1_mid = 3;
  const mutAPrice = formatNumber(getCurrentPrice(state, 'med_d1_mut_a'));
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_d1_mid', false);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /通常成果物/);
  assert.match(dialog.innerHTML, /<b>？？？ ×1<\/b>/);
  assert.ok(
    dialog.innerHTML.includes(`[利] 細胞再生エリクサー（売値 ${mutAPrice} CR） / ？？？`)
  );

  // 通常成果物発見後は現在売値（ニュース変動込み）を併記し、消費素材売値合計は出さない
  const medD1Target = getItem(getItem('med_d1_mid')!.rebuild!.to)!;
  state.disc[medD1Target.id] = 1;
  state.news = 'interstellar_virus';
  state.newsPhase = 'active';
  const expectedNormalPrice = formatNumber(getCurrentPrice(state, medD1Target.id));
  const expectedMutAPrice = formatNumber(getCurrentPrice(state, 'med_d1_mut_a'));
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_d1_mid', false);
  assert.ok(
    dialog.innerHTML.includes(`${medD1Target.name} ×1（売値 ${expectedNormalPrice} CR）`)
  );
  assert.ok(
    dialog.innerHTML.includes(`[利] 細胞再生エリクサー（売値 ${expectedMutAPrice} CR） / ？？？`)
  );
  assert.doesNotMatch(dialog.innerHTML, /消費素材売値|素材売値合計/);
  state.news = 'calm_port';
  state.newsPhase = 'calm';

  // tier: 'mut' の再リビルド詳細（通常成果物マスク＋変異なし）
  state.disc.med_p1_sp_mut = 1;
  state.sold.med_p1_sp_mut = 60;
  state.inv.med_p1_sp_mut = 3;
  openRebuildDialog(dialog as unknown as HTMLDialogElement, state, 'med_p1_sp_mut', false);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /<b>？？？ ×1<\/b>/);
  assert.match(dialog.innerHTML, /変異なし/);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'med_p1_sp_mut', false);
  assert.equal(dialog.open, true);
  assert.match(dialog.innerHTML, /解放済み/);
  assert.match(dialog.innerHTML, /変異なし/);

  // 自動陳列ドローン説明文: 陳列ルール方針のみ示し f3 アイテムIDを出さない
  const droneDescription = FACILITIES.find((facility) => facility.id === 'drone')?.description ?? '';
  assert.match(droneDescription, /陳列ルールは個別設定可/);
  assert.doesNotMatch(droneDescription, /(?:food|med|gad|arm)_f3_(?:base|mid|mut)/);

  // Lv0時はルール設定ダイアログを開かず、Lv1時も未所持アイテムをプレビューへ先出ししない
  const lv0DroneDialog = createMockDialog();
  const lv0State = createDefaultState();
  lv0State.debt = 0;
  lv0State.debtCleared = true;
  openDroneProtectDialog(lv0DroneDialog as unknown as HTMLDialogElement, lv0DroneDialog ? lv0State : lv0State);
  assert.equal(lv0DroneDialog.open, false);

  lv0State.lv.drone = 1;
  lv0State.inv = { food_r1_mid: 1, gad_r1_base: 2 };
  lv0State.sold.gad_r1_base = SUPPLY_CONFIG.rebuildUnlockSold; // 50個では加工元ネタバレしない
  openDroneProtectDialog(lv0DroneDialog as unknown as HTMLDialogElement, lv0State);
  assert.equal(lv0DroneDialog.open, true);
  assert.match(lv0DroneDialog.innerHTML, /港の焼きクラッカー/);
  assert.doesNotMatch(lv0DroneDialog.innerHTML, /再生パワーパック/); // 未所持の gad_r1_mid は出ない
  assert.doesNotMatch(lv0DroneDialog.innerHTML, /加工元/);
  assert.doesNotMatch(lv0DroneDialog.innerHTML, /gad_r1_base/); // 販売50個では自動保護されない

  lv0State.sold.gad_r1_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold; // 100個で共通リビルド保護
  openDroneProtectDialog(lv0DroneDialog as unknown as HTMLDialogElement, lv0State);
  assert.match(lv0DroneDialog.innerHTML, /data-id="gad_r1_base"[^>]*>陳列OKにする/);
  assert.match(lv0DroneDialog.innerHTML, /リビルド対象/);

  // 店主ヒントバナー: Stage 3（カテゴリ指定）では未解禁店舗名やアイテム名を先出ししない
  const hintState = createDefaultState();
  hintState.debt = 0;
  hintState.debtCleared = true;
  hintState.gateStage = 2;
  const stage3BannerHtml = renderShopStatusBannerHtml(hintState);
  assert.doesNotMatch(stage3BannerHtml, /軌道軍需払い下げデポ|バイオ・メディカル商会|深宇宙ブローカー/);
  assert.doesNotMatch(stage3BannerHtml, /試作ナノ培養液|簡易|艦載用サブリアクター/);

  // 特定パーツ指定（Stage 2）では未発見基礎素材の入手ルートのみ示し、未登録アイテム名は先出ししない
  hintState.gateStage = 1;
  const stage2BannerHtml = renderShopStatusBannerHtml(hintState);
  assert.match(stage2BannerHtml, /サルベージ（近宙域）/);
  assert.doesNotMatch(stage2BannerHtml, /漂流非常食缶|破損した船外カッター/);

  hintState.disc.food_f1_mid = 1;
  hintState.disc.arm_f1_mid = 1;
  const stage2DiscoveredBannerHtml = renderShopStatusBannerHtml(hintState);
  assert.doesNotMatch(stage2DiscoveredBannerHtml, /サルベージ（近宙域）/);

  // Stage 5/6（特定パーツ複数入手先）でも、一部未発見時は該当パーツ名と入手ルートのみ示す
  hintState.gateStage = 4;
  hintState.disc.food_f3_mut = 1;
  hintState.salvageExp = 193;
  hintState.salvageReturnedCounts.f2 = 1;
  const stage5PartialBannerHtml = renderShopStatusBannerHtml(hintState);
  assert.match(stage5PartialBannerHtml, /サルベージ（深宙域）/);
  assert.doesNotMatch(stage5PartialBannerHtml, /開拓一番船の黄金保存果の素材は/);
  assert.doesNotMatch(stage5PartialBannerHtml, /休眠果実種|星屑結晶|破損コア|イージス合金片/);

  hintState.gateStage = 5;
  hintState.disc.gad_f3_mut = 1;
  const stage6PartialBannerHtml = renderShopStatusBannerHtml(hintState);
  assert.match(stage6PartialBannerHtml, /サルベージ（深宙域）/);
  assert.doesNotMatch(stage6PartialBannerHtml, /古代星間ゲート主動力コアの素材は/);
  assert.doesNotMatch(stage6PartialBannerHtml, /破損コア|イージス合金片/);

  // 設備画面（Stage 5未満）で探査ドローン増設に「最大4機」などのネタバレ文言が出ないこと
  const preStage5FacState = createDefaultState();
  preStage5FacState.debt = 0;
  preStage5FacState.debtCleared = true;
  preStage5FacState.gateStage = 4;
  const preStage5FacHtml = renderFacilitiesLeftPaneHtml(preStage5FacState);
  assert.match(preStage5FacHtml, /設備強化で最大3機/);
  assert.doesNotMatch(preStage5FacHtml, /最大4機/);

  // おまけ目標『辺境の星間大宴会』: 解禁前は名称・必要アイテムがUIに出ないこと
  const preBanquetState = createDefaultState();
  preBanquetState.debt = 0;
  preBanquetState.debtCleared = true;
  preBanquetState.gateStage = 6;
  preBanquetState.end = true;
  const preBanquetGateHtml = renderGateContentHtml(preBanquetState, false);
  assert.doesNotMatch(preBanquetGateHtml, /辺境の星間大宴会/);
  for (const req of BONUS_BANQUET_CONFIG.requiredItems) {
    assert.doesNotMatch(preBanquetGateHtml, new RegExp(getItem(req.itemId)!.name));
  }

  // 解禁後・達成後の大宴会UIにも内部数値が露出しないこと
  const forbidden = /(基準来客数|1回購入上限|市場日次在庫枠)/;
  preBanquetState.seenStories.push(BONUS_BANQUET_CONFIG.unlockStoryId);
  assert.doesNotMatch(renderGateContentHtml(preBanquetState, false), forbidden);
  preBanquetState.bonusProgress = {
    banquet: {
      paid: BONUS_BANQUET_CONFIG.cost,
      delivered: { food_e1_mut: true, food_e2_mut: true, food_f2_vintage_final: true },
      cleared: true,
    },
  };
  assert.doesNotMatch(renderGateContentHtml(preBanquetState, false), forbidden);
});

// ===========================================================================
// 4. CSSタイポグラフィ・文字色トークン統一ガードレール
// ===========================================================================
test('CSSタイポグラフィ(font-size)と文字色(color)がtokens.cssのトークンで統一されていること', () => {
  const stylesDir = join(__dirname, '../src/styles');
  const tokensPath = join(stylesDir, 'tokens.css');

  const stripCssComments = (css: string): string =>
    css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));

  const collectCssFiles = (dir: string): string[] => {
    const entries = readdirSync(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...collectCssFiles(fullPath));
      } else if (entry.isFile() && entry.name.endsWith('.css') && fullPath !== tokensPath) {
        files.push(fullPath);
      }
    }
    return files.sort();
  };

  const tokensCss = stripCssComments(readFileSync(tokensPath, 'utf-8'));
  const definedTokens = new Set<string>();
  for (const match of tokensCss.matchAll(/(?:^|[;{\s])(--[a-z0-9-]+)\s*:/gm)) {
    definedTokens.add(match[1]);
  }

  const allowedFontSizePatterns = [
    /^var\(--text-[a-z0-9-]+\)$/,
    /^inherit$/,
    /^max\(\s*1rem\s*,\s*1em\s*\)$/,
    /^clamp\(\s*var\(--text-[a-z0-9-]+\)\s*,\s*[^,]+\s*,\s*var\(--text-[a-z0-9-]+\)\s*\)$/,
  ];
  const allowedColorPatterns = [/^var\(--[a-z0-9-]+\)$/, /^inherit$/];

  const cssFiles = collectCssFiles(stylesDir);
  assert.ok(cssFiles.length > 0, 'src/styles/ 配下に検査対象のCSSファイルが存在すること');

  const violations: string[] = [];
  const referencedVars = new Set<string>();

  for (const filePath of cssFiles) {
    const relPath = relative(join(__dirname, '..'), filePath);
    const cleaned = stripCssComments(readFileSync(filePath, 'utf-8'));
    const lineOfOffset = (offset: number): number =>
      cleaned.slice(0, offset).split('\n').length;

    for (const match of cleaned.matchAll(/(?:^|[;{\s])font-size\s*:\s*([^;{}]+?)\s*;/gm)) {
      const value = match[1].trim().replace(/\s+/g, ' ');
      const line = lineOfOffset(match.index ?? 0);
      if (!allowedFontSizePatterns.some((re) => re.test(value))) {
        violations.push(`${relPath}:${line} 非トークン font-size: ${value}`);
      }
      for (const varMatch of value.matchAll(/var\((--[a-z0-9-]+)\)/g)) {
        referencedVars.add(`${relPath}:${line}|${varMatch[1]}`);
      }
    }

    for (const match of cleaned.matchAll(/(?:^|[;{\s])color\s*:\s*([^;{}]+?)\s*;/gm)) {
      const value = match[1].trim().replace(/\s+/g, ' ');
      const line = lineOfOffset(match.index ?? 0);
      if (!allowedColorPatterns.some((re) => re.test(value))) {
        violations.push(`${relPath}:${line} 直書き color: ${value}`);
      }
      for (const varMatch of value.matchAll(/var\((--[a-z0-9-]+)\)/g)) {
        referencedVars.add(`${relPath}:${line}|${varMatch[1]}`);
      }
    }
  }

  for (const ref of referencedVars) {
    const [loc, tokenName] = ref.split('|');
    if (tokenName === '--c') continue;
    if (!definedTokens.has(tokenName)) {
      violations.push(`${loc} tokens.css に未定義のトークン参照: ${tokenName}`);
    }
  }

  assert.deepEqual(violations, []);
});

