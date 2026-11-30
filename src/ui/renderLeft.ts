/**
 * 左ペイン（仕入れ市場・保有倉庫＆リビルド）描画。
 */
import { REBUILD_CONFIG } from '../config/balance.ts';
import { ITEMS } from '../data/registry.ts';
import {
  canBuyFromMarket,
  getInventoryCount,
  getItemProfitInfo,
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
  isRebuildUnlocked,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, UiState } from '../types.ts';
import {
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderSection,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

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

export function renderLeftPane(container: HTMLElement, state: GameState, uiState: UiState): void {
  const buyableItems = ITEMS.filter((item) => canBuyFromMarket(state, item));
  let marketBody = buyableItems
    .map((item) => {
      const cap = getMarketDailyCap(state, item);
      const stock = getMarketStock(state, item);
      const soldOut = stock <= 0;
      const stockPct = cap > 0 ? Math.round((stock / cap) * 100) : 0;
      const profit = getItemProfitInfo(state, item.id);
      const tagsHtml = profit.tags
        .map((tag) => `<span class="item-tag tag-${tag.tone}">${escapeHtml(tag.label)}</span>`)
        .join('');

      return `<div class="row market-row ${soldOut ? 'is-soldout' : ''}">
        <div class="row-main">
          <div class="market-title-line">
            ${renderItemLabel(item.id)}
            ${renderGenreBadge(item.genre)}
            ${tagsHtml}
          </div>
          <small class="market-price-line">
            仕入 <span class="mono">${formatNumber(item.buyPrice)} CR</span>
            <span class="muted">／</span>
            粗利 <span class="mono">+${formatNumber(profit.grossProfit)} CR (${profit.marginPct}%)</span>
          </small>
          <div class="stock-meter">
            <span class="stock-label mono ${soldOut ? 'is-empty' : ''}">
              ${soldOut ? 'SOLD OUT' : `在庫 ${stock}/${cap}`}
            </span>
            <span class="stock-bar">
              <span class="stock-fill" style="width:${stockPct}%"></span>
            </span>
          </div>
        </div>
        <span class="lock-run row-actions">
          <button type="button" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="1"${soldOut ? ' disabled' : ''}>+1</button>
          <button type="button" class="btn-pri" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="10"${stock < 10 ? ' disabled' : ''}>+10</button>
        </span>
      </div>`;
    })
    .join('');

  if (state.phase < 2) {
    marketBody += '<small class="hint">特殊規格ジャンクは借金完済（ランクG）で解禁</small>';
  }
  if (state.phase < 6) {
    marketBody += '<small class="hint">ランク2素材はランクC昇格で解禁</small>';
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
        <small class="hint">${escapeHtml(buildRebuildInfoText(state, item))}</small>`;
      }
    }

    const armed = uiState.discardArmedId === item.id;
    invBody += `<div class="card-item">
      <div class="card-top">
        <div class="card-title-group">
          ${renderItemLabel(item.id)}
          <span class="mono qty-accent">×${qty}</span>
          ${renderGenreBadge(item.genre)}
        </div>
        <span class="lock-run row-actions">
          <button type="button" data-action="stock-to-shelf" data-id="${escapeHtml(item.id)}" ${state.shelf.some((slot) => !slot.id) ? '' : 'disabled'}>陳列</button>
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
    renderSection('inv', `保有倉庫＆リビルド（${used}/${cap}）`, invBody, uiState.closedSections);
}
