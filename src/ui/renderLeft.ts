/**
 * 左ペイン（仕入れ市場・保有倉庫＆リビルド）描画。
 */
import { REBUILD_CONFIG, SHOP_CONFIG, TRADER_CONFIG } from '../config/balance.ts';
import { ITEMS, getItem } from '../data/registry.ts';
import {
  canBuyFromMarket,
  getInventoryCount,
  getMarketDailyCap,
  getMarketStock,
  getMutationProbability,
  getRebuildCost,
  getRebuildEfficiency,
  getRebuildEnergyCost,
  getRebuildRemainingToImprove,
  getSoldCount,
  getStorageCapacity,
  getStorageUsed,
  getTraderStock,
  isRebuildUnlocked,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, ShopFilter, UiState } from '../types.ts';
import {
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderSection,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';
import { renderSalvagePanel } from './renderSalvage.ts';

function buildRebuildInfoText(state: GameState, item: ItemDef): string {
  const k = getRebuildCost(state, item.id);
  const eff = getRebuildEfficiency(state, item.id);
  const en = getRebuildEnergyCost(state, item.id);
  const remaining = getRebuildRemainingToImprove(state, item.id);
  const effPart =
    k > 1
      ? ` あと${remaining}個販売で${k - 1}個消費に`
      : ' 最大効率';

  let mutPart = '';
  if (item.rebuild?.mutation) {
    const pct = (getMutationProbability(state, item.id) * 100).toFixed(1);
    const status = state.mutOff ? '（OFF）' : state.lv.scan > 0 ? '' : '（スキャナ未導入）';
    mutPart = ` ／ 変異率${pct}%${status}`;
  }

  return `消費${k}個→1個（売値換算 ×${eff.toFixed(2)}）／難度${item.rebuild?.difficulty ?? 1}・EN ${en}／回${effPart}${mutPart}`;
}

function renderShopChipLabel(shopId: string): string {
  if (shopId === 'junk') return 'ジャンク屋';
  if (shopId === 'bio') return 'バイオ商会';
  if (shopId === 'defense') return '軍需デポ';
  return '深宇宙ブローカー';
}

function renderPermanentMarketRow(state: GameState, item: ItemDef): string {
  const cap = getMarketDailyCap(state, item);
  const stock = getMarketStock(state, item);
  const soldOut = stock <= 0;
  const stockPct = cap > 0 ? Math.round((stock / cap) * 100) : 0;

  return `<div class="row market-row ${soldOut ? 'is-soldout' : ''}">
    <div class="market-title-line">
        ${renderItemLabel(item.id)}
        ${renderGenreBadge(item.genre)}
    </div>
    <div class="row-main">
      <small class="market-price-line">仕入 <span class="mono">${formatNumber(item.buyPrice)} CR</span> ／ 売値 <span class="mono">${formatNumber(item.sellPrice)} CR</span> ／ 粗利 <span class="mono">${formatNumber(item.sellPrice - item.buyPrice)} CR</span></small>
      <div class="stock-meter">
        <span class="stock-label mono ${soldOut ? 'is-empty' : ''}">${soldOut ? 'SOLD OUT' : `在庫 ${stock}/${cap}`}</span>
        <span class="stock-bar"><span class="stock-fill" style="width:${stockPct}%"></span></span>
      </div>
    </div>
    <span class="lock-run row-actions">
      <button type="button" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="1"${soldOut ? ' disabled' : ''}>+1</button>
      <button type="button" class="btn-pri" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="10"${stock < 10 ? ' disabled' : ''}>+10</button>
    </span>
  </div>`;
}

function renderTraderMarketRow(state: GameState, item: ItemDef): string {
  const route = item.id.split('_')[1] === 'e2' ? 'e2' : 'e1';
  const stock = getTraderStock(state, item);
  const cap = TRADER_CONFIG.stockByRoute[route].max;
  const soldOut = stock <= 0;
  const stockPct = cap > 0 ? Math.round((stock / cap) * 100) : 0;
  return `<div class="row market-row ${soldOut ? 'is-soldout' : ''}">
    <div class="row-main">
      <div class="market-title-line">
        ${renderItemLabel(item.id)}
        ${renderGenreBadge(item.genre)}
        <span class="item-tag tag-high">行商 ${route.toUpperCase()}</span>
      </div>
      <small class="market-price-line">仕入 <span class="mono">${formatNumber(item.buyPrice)} CR</span> ／ 売値 <span class="mono">${formatNumber(item.sellPrice)} CR</span> ／ 粗利 <span class="mono">${formatNumber(item.sellPrice - item.buyPrice)} CR</span></small>
      <div class="stock-meter">
        <span class="stock-label mono ${soldOut ? 'is-empty' : ''}">${soldOut ? 'SOLD OUT' : `在庫 ${stock}/${cap}`}</span>
        <span class="stock-bar"><span class="stock-fill" style="width:${stockPct}%"></span></span>
      </div>
    </div>
    <span class="lock-run row-actions">
      <button type="button" data-action="buy-trader" data-id="${escapeHtml(item.id)}" data-qty="1"${soldOut ? ' disabled' : ''}>+1</button>
      <button type="button" class="btn-pri" data-action="buy-trader" data-id="${escapeHtml(item.id)}" data-qty="${Math.min(5, cap)}"${stock < Math.min(5, cap) ? ' disabled' : ''}>+${Math.min(5, cap)}</button>
    </span>
  </div>`;
}

export function renderLeftPane(container: HTMLElement, state: GameState, uiState: UiState): void {
  const activeShopFilter = SHOP_CONFIG.some(
    (shop) => shop.id === uiState.shopFilter && state.phase < shop.unlockPhase
  )
    ? 'all'
    : uiState.shopFilter;
  const shopChips: { id: ShopFilter; label: string; locked: boolean }[] = [
    ...SHOP_CONFIG.filter((shop) => state.phase >= shop.unlockPhase).map((shop) => ({
      id: shop.id as ShopFilter,
      label: renderShopChipLabel(shop.id),
      locked: false,
    })),
    ...(state.phase >= TRADER_CONFIG.e1UnlockPhase ? [{
      id: 'trader' as ShopFilter,
      label:
        state.trader.route
          ? `行商 ${state.trader.route.toUpperCase()} 入港中`
          : `行商（あと${Math.max(0, state.trader.nextArrivalDay - state.day)}日）`,
      locked: false,
    }] : []),
  ];
  if (shopChips.length > 1) {
    shopChips.unshift({ id: 'all', label: 'すべて', locked: false });
  }
  let marketBody = `<div class="supplier-chips" role="group" aria-label="仕入先">
    ${shopChips
      .map(
        (chip) => `<button type="button" class="btn-sm ${activeShopFilter === chip.id ? 'is-active' : ''}" data-action="set-shop-filter" data-shop="${chip.id}"${chip.locked ? ' disabled' : ''}>${escapeHtml(chip.label)}</button>`
      )
      .join('')}
  </div>`;

  const permanentItems = ITEMS.filter(
    (item) =>
      canBuyFromMarket(state, item) &&
      activeShopFilter !== 'trader' &&
      (activeShopFilter === 'all' || item.shopId === activeShopFilter)
  );
  const traderItems =
    (activeShopFilter === 'all' || activeShopFilter === 'trader') && state.trader.route
      ? ITEMS.filter(
          (item) =>
            item.source === 'trader' &&
            item.id.split('_')[1] === state.trader.route &&
            item.unlockPhase <= state.phase
        )
      : [];
  marketBody += permanentItems.map((item) => renderPermanentMarketRow(state, item)).join('');
  marketBody += traderItems.map((item) => renderTraderMarketRow(state, item)).join('');

  if (permanentItems.length === 0 && traderItems.length === 0) {
    const hint =
      activeShopFilter === 'trader'
        ? state.phase < TRADER_CONFIG.e1UnlockPhase
          ? '定期行商はランクGで解禁されます。'
          : `次回入港まであと${Math.max(0, state.trader.nextArrivalDay - state.day)}日です。`
        : 'この仕入先で現在購入できる商品はありません。';
    marketBody += `<small class="hint">${escapeHtml(hint)}</small>`;
  }
  if (uiState.shopFilter === 'all' || uiState.shopFilter === 'junk') {
    if (state.phase < 2) marketBody += '<small class="hint">特殊規格ジャンクはランクGで解禁</small>';
    if (state.phase < 6) marketBody += '<small class="hint">ランク2素材はランクCで解禁</small>';
  }

  const used = getStorageUsed(state);
  const cap = getStorageCapacity(state);

  let invBody =
    renderGauge(
      used,
      cap,
      used > cap ? '#ff5c6c' : '#4de2c5',
      `倉庫枠 ${used} / ${cap} 種類`
    ) +
    '<small class="hint" style="margin-bottom:8px">1枠1種類（個数上限なし）。棚に出した商品は枠を使いません。</small>';

  let hasInventory = false;
  for (const item of ITEMS) {
    const qty = getInventoryCount(state, item.id);
    if (qty < 1) continue;
    hasInventory = true;

    let rebuildHtml = '';
    if (item.rebuild) {
      if (!isRebuildUnlocked(state, item.id)) {
        const sold = getSoldCount(state, item.id);
        rebuildHtml = renderGauge(
          sold,
          item.rebuild.unlockSold,
          '#f5c542',
          `解析中: ${sold} / ${item.rebuild.unlockSold}個販売で解放`
        );
      } else {
        const hasUnknown =
          !state.disc[item.rebuild.to] ||
          (item.rebuild.mutation && !state.disc[item.rebuild.mutation.itemId]);
        const k = getRebuildCost(state, item.id);
        const outputItem = item.rebuild ? getItem(item.rebuild.to) : null;
        const mutationItem = item.rebuild?.mutation ? getItem(item.rebuild.mutation.itemId) : null;
        const mutationPct = item.rebuild?.mutation ? (getMutationProbability(state, item.id) * 100).toFixed(1) : null;
        const rebuildPreview = outputItem
          ? `<small class="hint rebuild-preview">成果物: ${escapeHtml(outputItem.name)} ×1${mutationItem ? ` ／ 変異候補: ${escapeHtml(mutationItem.name)}（${mutationPct}%）` : ''}</small>`
          : '';
        const bulkBtns =
          state.lv.print > 0
            ? `<button type="button" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="${REBUILD_CONFIG.bulkBatchSize}">×${REBUILD_CONFIG.bulkBatchSize}</button>
               <button type="button" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="all">全</button>`
            : '';

        rebuildHtml = `<div class="rebuild-controls">
          <span class="lock-run row-actions">
            <button type="button" class="btn-pri" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="1">リビルド（${k}→1）</button>
            ${bulkBtns}
          </span>
          ${hasUnknown ? '<span class="tag-unknown">未知の変換あり</span>' : ''}
        </div>
        <small class="hint">${escapeHtml(buildRebuildInfoText(state, item))}</small>
        ${rebuildPreview}`;
      }
    }

    const armed = uiState.discardArmedId === item.id;
    invBody += `<div class="card-item">
      <div class="card-top">
        <button type="button" class="card-title-group stock-to-shelf" data-action="stock-to-shelf" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}を陳列" ${state.shelf.some((slot) => !slot.id) ? '' : 'disabled'}>
          ${renderItemLabel(item.id)}
          <span class="mono qty-accent">×${qty}</span>
          ${renderGenreBadge(item.genre)}
        </button>
        <span class="lock-run row-actions">
          <button type="button" class="btn-danger ${armed ? 'is-armed' : ''}" data-action="discard" data-id="${escapeHtml(item.id)}">
            ${armed ? '本当に廃棄？' : '廃棄'}
          </button>
        </span>
      </div>
      ${rebuildHtml}
    </div>`;
  }

  if (!hasInventory) {
    invBody += '<small class="hint">倉庫は空です。仕入れ市場から調達しましょう。</small>';
  }

  container.innerHTML =
    renderSection('mkt', '仕入れ市場', marketBody, uiState.closedSections) +
    renderSection('inv', `保有倉庫＆リビルド（${used}/${cap}）`, invBody, uiState.closedSections) +
    renderSalvagePanel(state, uiState.closedSections);
}
