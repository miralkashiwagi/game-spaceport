/**
 * 中央ペイン（陳列棚・市場飽和度・図鑑/卸タブ）描画。
 */
import { SUPPLY_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getGenre, getItem } from '../data/registry.ts';
import {
  canOrderItem,
  getCurrentPrice,
  getDiscoveredCount,
  getOrderUnitCost,
  getRebuildCost,
  getSoldCount,
  getTurnover,
  isAutoOrderUnlocked,
  isRebuildUnlocked,
  isWholesaleUnlocked,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, UiState } from '../types.ts';
import {
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderSection,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

function renderDexCard(state: GameState, item: ItemDef): string {
  const genre = getGenre(item.genre);
  const genreColor = genre?.color ?? '#8b9eb8';
  const discovered = Boolean(state.disc[item.id]);
  const sold = getSoldCount(state, item.id);
  const recipe = item.rebuild;

  let html = `<article class="dex-card" style="--c:${genreColor}">`;

  if (discovered) {
    html += `<div class="dex-card-head">
      ${renderItemLabel(item.id, { small: true })}
      ${renderGenreBadge(item.genre)}
    </div>
    <small>売値 <span class="mono">${formatNumber(item.sellPrice)} CR</span>${item.buyPrice ? ` / 仕入 <span class="mono">${formatNumber(item.buyPrice)}</span>` : ''}</small>`;
  } else {
    html += `<div class="dex-card-head">
      <b class="item-name">？？？</b>
      ${renderGenreBadge(item.genre)}
    </div>
    <small>未発見</small>`;
  }

  if (recipe) {
    html += renderGauge(
      sold,
      recipe.unlockSold,
      '#f5c542',
      isRebuildUnlocked(state, item.id)
        ? '解析完了'
        : `解析 ${sold} / ${recipe.unlockSold}`
    );
  }

  if (discovered && recipe) {
    const targetItem = getItem(recipe.to);
    const targetName = state.disc[recipe.to] && targetItem ? escapeHtml(targetItem.name) : '？？？';
    const costPrefix = isRebuildUnlocked(state, item.id)
      ? `消費${getRebuildCost(state, item.id)}個 `
      : '';
    let mutLine = '';
    if (recipe.mutation) {
      const mutItem = getItem(recipe.mutation.itemId);
      const mutDisc = Boolean(state.disc[recipe.mutation.itemId]);
      const mutText =
        mutDisc && mutItem
          ? `${escapeHtml(mutItem.name)} ${Math.round(recipe.mutation.baseRate * 100)}%`
          : '？？？';
      mutLine = `<br>変異: ${mutText}`;
    }
    html += `<small>${costPrefix}→ ${targetName}${mutLine}</small>`;
  }

  if (discovered && item.wholesaleEligible) {
    if (isWholesaleUnlocked(state, item.id)) {
      const unitCost = getOrderUnitCost(item.id);
      html += `<div class="lock-run dex-wholesale">
        <small style="margin:0">卸 <span class="mono">${formatNumber(unitCost)}</span> CR</small>
        <span class="row-actions">
          <button type="button" class="btn-sm" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="1">+1</button>
          <button type="button" class="btn-sm btn-pri" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="10">+10</button>
        </span>
      </div>`;
    } else {
      const prefix =
        state.phase < SUPPLY_CONFIG.wholesaleUnlockPhase ? '卸は借金完済後 ' : '卸契約 ';
      html += renderGauge(
        sold,
        SUPPLY_CONFIG.wholesaleUnlockSold,
        '#8fa8ff',
        `${prefix}${Math.min(SUPPLY_CONFIG.wholesaleUnlockSold, sold)} / ${SUPPLY_CONFIG.wholesaleUnlockSold}`
      );
    }
  }

  if (discovered && canOrderItem(state, item.id)) {
    if (isAutoOrderUnlocked(state, item.id)) {
      const on = Boolean(state.auto[item.id]);
      html += `<div style="margin-top:6px">
        <button type="button" class="btn-sm btn-full ${on ? 'btn-pri' : ''}" data-action="toggle-auto" data-id="${escapeHtml(item.id)}">
          自動仕入れ ${on ? 'ON' : 'OFF'}
        </button>
      </div>`;
    } else {
      html += renderGauge(
        sold,
        SUPPLY_CONFIG.autoOrderUnlockSold,
        '#c39bff',
        `自動仕入れ ${Math.min(SUPPLY_CONFIG.autoOrderUnlockSold, sold)} / ${SUPPLY_CONFIG.autoOrderUnlockSold}`
      );
    }
  }

  return `${html}</article>`;
}

export function renderCenterPane(container: HTMLElement, state: GameState, uiState: UiState): void {
  const filledSlots = state.shelf.filter((s) => s.id !== null).length;
  const discoveredCount = getDiscoveredCount(state);

  let html = `<div class="tabs" role="tablist">
    <button type="button" role="tab" aria-selected="${uiState.tab === 'shelf'}" class="${uiState.tab === 'shelf' ? 'is-active' : ''}" data-action="switch-tab" data-tab="shelf">
      陳列棚（${filledSlots}/${state.shelf.length}）
    </button>
    <button type="button" role="tab" aria-selected="${uiState.tab === 'dex'}" class="${uiState.tab === 'dex' ? 'is-active' : ''}" data-action="switch-tab" data-tab="dex">
      図鑑・卸（${discoveredCount}/${ITEMS.length}）
    </button>
  </div>`;

  if (uiState.tab === 'shelf') {
    const shelfBody = state.shelf
      .map((slot, index) => {
        const item = slot.id ? getItem(slot.id) : null;
        const currentPrice = item ? getCurrentPrice(state, item.id) : 0;
        const isPriceBoosted = Boolean(item && currentPrice !== item.sellPrice);

        return `<div class="slot-card ${item ? '' : 'is-empty'}">
          <span class="slot-num mono">#${index + 1}</span>
          <button type="button" class="lock-shelf slot-pick" data-action="open-pick" data-slot="${index}">
            <span>${item ? `${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}` : '<span style="color:var(--text-dim)">＋ 商品をセット</span>'}</span>
            <span style="font-size:11px;color:var(--accent)">変更 ▾</span>
          </button>
          ${
            item
              ? `<div class="slot-meta">
                  <div>
                    <span class="mono" style="font-weight:700">${formatNumber(currentPrice)} CR</span>${isPriceBoosted ? ' <span class="price-up">▲</span>' : ''}
                    <span style="color:var(--text-dim)"> / </span>
                    棚在庫 <span class="mono qty-accent">${slot.q}</span>
                  </div>
                  <div class="row-actions">
                    ${
                      isAutoOrderUnlocked(state, item.id)
                        ? `<button type="button" class="btn-sm ${state.auto[item.id] ? 'btn-pri' : ''}" data-action="toggle-auto" data-id="${escapeHtml(item.id)}">自動 ${state.auto[item.id] ? 'ON' : 'OFF'}</button>`
                        : ''
                    }
                    <button type="button" class="lock-shelf btn-sm" data-action="remove-slot" data-slot="${index}">外す</button>
                  </div>
                </div>`
              : ''
          }
        </div>`;
      })
      .join('');

    const satBody =
      GENRES.map((genre) => {
        const satVal = state.sat[genre.id] || 0;
        const turnover = getTurnover(state, genre.id);
        return renderGauge(
          satVal,
          100,
          genre.color,
          `${genre.name} 飽和 ${Math.round(satVal)}% 回転率 ×${turnover.toFixed(2)}`
        );
      }).join('') +
      '<small class="hint">同ジャンルを売り続けると回転率が低下。別ジャンル販売や日次経過で回復します。</small>';

    html +=
      renderSection('shelf', '陳列スロット', shelfBody, uiState.closedSections) +
      renderSection('sat', 'ジャンル別 市場飽和度', satBody, uiState.closedSections);
  } else {
    html += `<div class="filter-bar">
      <button type="button" class="btn-sm ${uiState.dexFilter === 'all' ? 'is-active' : ''}" data-action="set-dex-filter" data-filter="all">
        すべて（${ITEMS.length}）
      </button>
      ${GENRES.map(
        (genre) => `<button type="button" class="btn-sm ${uiState.dexFilter === genre.id ? 'is-active' : ''}" data-action="set-dex-filter" data-filter="${escapeHtml(genre.id)}">
          ${escapeHtml(genre.name)}
        </button>`
      ).join('')}
    </div>`;

    const filtered =
      uiState.dexFilter === 'all'
        ? ITEMS
        : ITEMS.filter((item) => item.genre === uiState.dexFilter);
    html += `<div class="dex-grid">${filtered.map((item) => renderDexCard(state, item)).join('')}</div>`;
  }

  container.innerHTML = html;
}
