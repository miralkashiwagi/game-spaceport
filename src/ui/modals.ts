/**
 * ネイティブ <dialog> を用いたモーダル管理。
 * showModal() + closedby="any" + <form method="dialog"> でアクセシビリティと背面スクロール防止を保証する。
 */
import { ITEMS } from '../data/registry.ts';
import {
  canBuyInterstellarRoute,
  canPromoteToNextRank,
  getCurrentPrice,
  getDiscoveredCount,
  getEffectivePhaseConfig,
  getInventoryCount,
  getNextPhaseConfig,
  isOnShelf,
} from '../engine/selectors.ts';
import type { GameState, InfoModalPayload } from '../types.ts';
import { renderGauge, renderGenreBadge, renderItemLabel } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function openInfoDialog(dialogEl: HTMLDialogElement, payload: InfoModalPayload): void {
  const statsHtml = payload.stats?.length
    ? `<div class="dialog-stats">
        ${payload.stats
          .map(
            (row) => `<div class="dialog-stat-row">
              <span>${escapeHtml(row.label)}</span>
              <b class="mono"${row.color ? ` style="color:${row.color}"` : ''}>${escapeHtml(row.value)}</b>
            </div>`
          )
          .join('')}
      </div>`
    : '';

  const linesHtml = payload.lines?.length
    ? `<div class="dialog-lines">${payload.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>`
    : '';

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">${escapeHtml(payload.title)}</h2>
    ${statsHtml}
    ${linesHtml}
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-pri btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}

export function openRankDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean
): void {
  const curr = getEffectivePhaseConfig(state);
  const next = getNextPhaseConfig(state);
  const disc = getDiscoveredCount(state);

  const fmtCaps = (caps: { r1: number; special: number; r2: number }) =>
    `基本 ${caps.r1} / 特殊 ${caps.special || '—'} / R2 ${caps.r2 || '—'}`;

  let conditionHtml = '';
  let actionHtml = '';

  if (curr.kind === 'debt') {
    const paid = curr.debtTotal - state.debt;
    conditionHtml = `
      <div class="rank-section">
        <div class="rank-section-title">昇格条件: ${escapeHtml(curr.title)}</div>
        ${renderGauge(paid, curr.debtTotal, '#4de2c5', `返済済 ${formatNumber(paid)} / ${formatNumber(curr.debtTotal)} CR`)}
        <small class="hint">残り借金: <span class="mono">${formatNumber(state.debt)} CR</span>（所持金: <span class="mono">${formatNumber(state.cr)} CR</span>）</small>
      </div>`;
    const canPartial = !isRunning && state.cr >= Math.min(curr.partialRepayStep, state.debt) && state.debt > 0;
    const canAll = !isRunning && state.cr >= state.debt && state.debt > 0;
    actionHtml = `<div class="rank-modal-actions">
      <button type="button" class="btn-pri" data-action="repay" data-all="0"${canPartial ? '' : ' disabled'}>返済 +${formatNumber(curr.partialRepayStep)} CR</button>
      <button type="button" class="btn-warn" data-action="repay" data-all="1"${canAll ? '' : ' disabled'}>全額返済 (${formatNumber(state.debt)} CR)</button>
    </div>`;
  } else if (curr.kind === 'exam') {
    const salesOk = state.total >= curr.requiredTotalSales;
    const discOk = disc >= curr.requiredDiscovered;
    const feeOk = state.cr >= curr.examFee;
    const ready = !isRunning && canPromoteToNextRank(state);
    conditionHtml = `
      <div class="rank-section">
        <div class="rank-section-title">${escapeHtml(curr.title)}</div>
        <div class="dialog-stats">
          <div class="dialog-stat-row">
            <span>累計売上</span>
            <b class="mono" style="color:${salesOk ? 'var(--accent)' : 'var(--text)'}">${formatNumber(state.total)} / ${formatNumber(curr.requiredTotalSales)} CR ${salesOk ? '✓' : ''}</b>
          </div>
          <div class="dialog-stat-row">
            <span>図鑑登録数</span>
            <b class="mono" style="color:${discOk ? 'var(--accent)' : 'var(--text)'}">${disc} / ${curr.requiredDiscovered} 種 ${discOk ? '✓' : ''}</b>
          </div>
          <div class="dialog-stat-row">
            <span>審査費（所持CR）</span>
            <b class="mono" style="color:${feeOk ? 'var(--accent)' : 'var(--text)'}">${formatNumber(state.cr)} / ${formatNumber(curr.examFee)} CR ${feeOk ? '✓' : ''}</b>
          </div>
        </div>
      </div>`;
    actionHtml = `<div class="rank-modal-actions">
      <button type="button" class="btn-warn btn-full" data-action="promote"${ready ? '' : ' disabled'}>
        ${escapeHtml(curr.nextRankLabel ?? '次ランク')} へ昇格（−${formatNumber(curr.examFee)} CR）
      </button>
    </div>`;
  } else if (curr.kind === 'buyout') {
    const ready = !isRunning && canBuyInterstellarRoute(state);
    conditionHtml = `
      <div class="rank-section">
        <div class="rank-section-title">最終目標: ${escapeHtml(curr.title)}</div>
        ${renderGauge(state.cr, curr.routePrice, '#ff5ccf', `${formatNumber(state.cr)} / ${formatNumber(curr.routePrice)} CR`)}
      </div>`;
    actionHtml = `<div class="rank-modal-actions">
      <button type="button" class="btn-warn btn-full" data-action="buy-route"${ready ? '' : ' disabled'}>
        星間交易ルートを買収（−${formatNumber(curr.routePrice)} CR）
      </button>
    </div>`;
  } else {
    conditionHtml = `
      <div class="rank-section">
        <div class="rank-section-title">エンドレス目標: 図鑑コンプリート</div>
        ${renderGauge(disc, ITEMS.length, '#f5c542', `図鑑達成 ${disc} / ${ITEMS.length} 種`)}
      </div>`;
  }

  const nextPreviewHtml = next
    ? `<div class="rank-section">
        <div class="rank-section-title">次ランク特典（${escapeHtml(next.rankLabel)}）</div>
        <div class="dialog-stats">
          <div class="dialog-stat-row">
            <span>基準来客数</span>
            <b class="mono">${curr.baseCustomers}人 → ${next.baseCustomers}人</b>
          </div>
          <div class="dialog-stat-row">
            <span>1回購入上限</span>
            <b class="mono">${curr.maxPurchaseQty}個 → ${next.maxPurchaseQty}個</b>
          </div>
          <div class="dialog-stat-row">
            <span>市場日次在庫枠</span>
            <b class="mono">${fmtCaps(next.marketCaps)}</b>
          </div>
        </div>
        <small class="hint">${escapeHtml(curr.rewardSummary)}</small>
      </div>`
    : '';

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">店舗ランク: ${escapeHtml(curr.rankLabel)}</h2>
    <div class="dialog-stats">
      <div class="dialog-stat-row">
        <span>現在の基準来客 / 購入上限</span>
        <b class="mono">${curr.baseCustomers}人 / 最大${curr.maxPurchaseQty}個</b>
      </div>
      <div class="dialog-stat-row">
        <span>現在の市場日次在庫枠</span>
        <b class="mono">${fmtCaps(curr.marketCaps)}</b>
      </div>
    </div>
    ${conditionHtml}
    ${nextPreviewHtml}
    ${isRunning ? '<small class="hint">※ 営業中は返済・昇格手続きを行えません</small>' : ''}
    ${actionHtml}
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}

export function openPickDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  slotIndex: number
): void {
  const slot = state.shelf[slotIndex];
  if (!slot) return;

  const candidates = ITEMS.filter(
    (item) => getInventoryCount(state, item.id) > 0 && !isOnShelf(state, item.id)
  );

  let listHtml = '';
  if (slot.id) {
    listHtml += `<button type="button" class="pick-opt btn-danger" data-action="pick-slot-item" data-slot="${slotIndex}" data-id="">
      <span>✕ 棚から外して倉庫へ戻す</span>
    </button>`;
  }

  if (candidates.length === 0) {
    listHtml += '<small class="hint" style="padding:10px 0">倉庫に陳列可能なアイテムがありません。</small>';
  } else {
    listHtml += candidates
      .map((item) => {
        const currentPrice = getCurrentPrice(state, item.id);
        const boosted = currentPrice !== item.sellPrice;
        return `<button type="button" class="pick-opt" data-action="pick-slot-item" data-slot="${slotIndex}" data-id="${escapeHtml(item.id)}">
          <span>
            ${renderItemLabel(item.id, { small: true })} ${renderGenreBadge(item.genre)}
            <small>売値 <span class="mono">${formatNumber(currentPrice)} CR</span>${boosted ? ' <span class="price-up">▲</span>' : ''}</small>
          </span>
          <span class="mono qty-accent">在庫 ${getInventoryCount(state, item.id)}</span>
        </button>`;
      })
      .join('');
  }

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="pick-dialog-title" class="dialog-title">陳列アイテム選択（棚 #${slotIndex + 1}）</h2>
    <small class="hint">選択すると倉庫の全量が棚へ移動します（倉庫枠を解放）</small>
    <div class="pick-list">${listHtml}</div>
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-full" autofocus>キャンセル</button>
    </form>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}

export function openStockToShelfDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  slotIndex: number
): void {
  const item = ITEMS.find((candidate) => candidate.id === itemId);
  const qty = getInventoryCount(state, itemId);
  const slot = state.shelf[slotIndex];
  if (!item || qty < 1 || !slot || slot.id) return;

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="stock-to-shelf-title" class="dialog-title">陳列棚へ移動</h2>
    <div class="dialog-lines">
      <p>${renderItemLabel(itemId)} を陳列棚の空き枠（棚 #${slotIndex + 1}）に配置しますか？</p>
      <p>倉庫の在庫 ${formatNumber(qty)} 個すべてが棚へ移動します。</p>
    </div>
    <div class="lock-run">
      <button type="button" class="btn-pri btn-full" data-action="stock-to-shelf-confirm" data-id="${escapeHtml(itemId)}" data-slot="${slotIndex}">陳列する</button>
      <form method="dialog" class="dialog-close-form">
        <button type="submit" class="btn-full">キャンセル</button>
      </form>
    </div>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}
