/**
 * ネイティブ <dialog> を用いたモーダル管理。
 * showModal() + closedby="any" + <form method="dialog"> でアクセシビリティと背面スクロール防止を保証する。
 */
import { ITEMS } from '../data/registry.ts';
import { getCurrentPrice, getInventoryCount, isOnShelf } from '../engine/selectors.ts';
import type { GameState, InfoModalPayload } from '../types.ts';
import { renderGenreBadge, renderItemLabel } from './components.ts';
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
