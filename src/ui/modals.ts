/**
 * ネイティブ <dialog> を用いたモーダル管理。
 * showModal() + closedby="any" + <form method="dialog"> でアクセシビリティと背面スクロール防止を保証する。
 */
import { ITEMS, getItem } from '../data/registry.ts';
import { STORY_BEATS, getStorySpeaker } from '../data/stories.ts';
import {
  canBuyInterstellarRoute,
  canPromoteToNextRank,
  getCurrentNews,
  getCurrentPrice,
  getDiscoveredCount,
  getEffectivePhaseConfig,
  getInventoryCount,
  getItemAnalysisProgress,
  getNextPhaseConfig,
  getMutationProbability,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildRemainingToImprove,
  getSoldCount,
  getTraderRouteLabel,
  hasStorageSlot,
  isMorningAutoUnlocked,
  isOnShelf,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
  isWholesaleUnlocked,
  type StartDayShelfWarnings,
} from '../engine/selectors.ts';
import { hasSeenStory } from '../engine/stories.ts';
import type { DaySummary, GameState, InfoModalPayload, StoryBeatDef } from '../types.ts';
import { renderGauge, renderGenreBadge, renderItemLabel } from './components.ts';
import { escapeHtml, formatClock, formatNumber } from './format.ts';
import { renderSpeakerPortraitSvg } from './portraits.ts';
import { getByproductChance } from '../engine/recycling.ts';
import { renderAutoSupplyControlsHtml, renderItemSource } from './renderDex.ts';
import { renderLogEntriesHtml } from './renderOps.ts';

function clearDialogContext(dialogEl: HTMLDialogElement): void {
  if (!dialogEl.dataset) return;
  delete dialogEl.dataset.dexItemId;
  delete dialogEl.dataset.shelfMenuSlot;
  delete dialogEl.dataset.warehouseMenuItemId;
}

function showAndFocusDialog(dialogEl: HTMLDialogElement, focusOnReplace = false): void {
  const wasOpen = dialogEl.open;
  if (!wasOpen) {
    dialogEl.showModal();
  }
  if (!wasOpen || focusOnReplace) {
    dialogEl.querySelector?.<HTMLElement>('[autofocus]')?.focus();
  }
}

export function renderStoryCardHtml(beat: StoryBeatDef): string {
  const speaker = getStorySpeaker(beat.speaker);
  const toneClass = speaker.tone === 'owner' ? 'is-owner' : 'is-visitor';
  return `<div class="story-card ${toneClass}">
    <div class="story-card-main">
      <div class="story-portrait">${renderSpeakerPortraitSvg(beat.speaker)}</div>
      <div class="story-body">
        <div class="story-speaker">${escapeHtml(speaker.name)}<span class="story-role">${escapeHtml(speaker.role)}</span></div>
        <p class="story-text">${escapeHtml(beat.text)}</p>
      </div>
    </div>
    <div class="story-hint">次の目安: ${escapeHtml(beat.hint)}</div>
  </div>`;
}

export function openInfoDialog(dialogEl: HTMLDialogElement, payload: InfoModalPayload): void {
  clearDialogContext(dialogEl);
  const storyHtml = payload.story ? renderStoryCardHtml(payload.story) : '';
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
    ${storyHtml}
    ${statsHtml}
    ${linesHtml}
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-pri btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  showAndFocusDialog(dialogEl, true);
}

export function createDayResultModalPayload(
  summary: DaySummary,
  state: GameState
): InfoModalPayload {
  const stats = [
    { label: '売上', value: `${formatNumber(summary.revenue)} CR` },
    {
      label: '純利益',
      value: `${summary.profit >= 0 ? '+' : ''}${formatNumber(summary.profit)} CR`,
      color: summary.profit >= 0 ? 'var(--accent)' : 'var(--err)',
    },
  ];
  if (summary.endReason === 'soldOut') {
    stats.push({
      label: '終了時刻',
      value: `${formatClock(summary.endTick)}（完売終了）`,
      color: 'var(--warn)',
    });
  }

  const lines: string[] = [];
  for (const order of summary.morningAutoOrders ?? []) {
    lines.push(
      `朝補充: ${order.itemName} ×${formatNumber(order.qty)}（−${formatNumber(order.cost)} CR）`
    );
  }

  const route = summary.traderArrivedRoute ?? state.trader.route;
  if (route !== null && hasSeenStory(state, 'first_trader')) {
    lines.push(
      `「今日は定期行商（${getTraderRouteLabel(route)}）が来る日だな。珍しい品があるか覗いてみるか」`
    );
  }

  if (summary.salvageArrivedCount && summary.salvageArrivedCount > 0) {
    lines.push(`サルベージ回収: 調査機 ${summary.salvageArrivedCount}件が帰還しました`);
  }

  return {
    title: `Day ${summary.finishedDay} 営業終了`,
    stats,
    ...(lines.length > 0 ? { lines } : {}),
  };
}

export function renderRankContentHtml(state: GameState, isRunning: boolean): string {
  const curr = getEffectivePhaseConfig(state);
  const next = getNextPhaseConfig(state);
  const disc = getDiscoveredCount(state);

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

  let nextPreviewHtml = '';
  if (next) {
    const rewardMain = curr.rewardSummary.replace(/^報酬:\s*/, '');
    const perks: string[] = [];
    if (next.baseCustomers > curr.baseCustomers) {
      perks.push('来客数アップ');
    }
    if (next.maxPurchaseQty > curr.maxPurchaseQty) {
      perks.push('まとめ買い増');
    }
    if (
      next.marketCaps.r1 > curr.marketCaps.r1 ||
      next.marketCaps.special > curr.marketCaps.special ||
      next.marketCaps.r2 > curr.marketCaps.r2
    ) {
      perks.push('市場の在庫数アップ');
    }
    const perksHtml = perks.length
      ? `<div class="rank-reward-perks">${perks.map((perk) => `<span class="rank-perk-chip">${escapeHtml(perk)}</span>`).join('')}</div>`
      : '';
    nextPreviewHtml = `<div class="rank-section">
        <div class="rank-section-title">次ランク特典（${escapeHtml(next.rankLabel)}）</div>
        <div class="rank-reward-main">${escapeHtml(rewardMain)}</div>
        ${perksHtml}
      </div>`;
  }

  return `
    ${conditionHtml}
    ${nextPreviewHtml}
    ${isRunning ? '<small class="hint">※ 営業中は返済・昇格手続きを行えません</small>' : ''}
    ${actionHtml}`;
}

export function openRankDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean
): void {
  clearDialogContext(dialogEl);
  const curr = getEffectivePhaseConfig(state);
  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">店舗ランク: ${escapeHtml(curr.rankLabel)}</h2>
    ${renderRankContentHtml(state, isRunning)}
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  showAndFocusDialog(dialogEl);
}

export function openLogDialog(dialogEl: HTMLDialogElement, state: GameState): void {
  clearDialogContext(dialogEl);
  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">営業ログ</h2>
    <div class="log-box log-box-modal" aria-live="off">${renderLogEntriesHtml(state)}</div>
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  showAndFocusDialog(dialogEl);
}

export function openStoryLogDialog(dialogEl: HTMLDialogElement, state: GameState): void {
  clearDialogContext(dialogEl);
  const seenBeats = STORY_BEATS.filter((beat) => state.seenStories.includes(beat.id));
  const bodyHtml =
    seenBeats.length > 0
      ? `<div class="story-log-list">${seenBeats
          .map(
            (beat) => `<article class="story-log-entry">
              <h3 class="story-log-entry-title">${escapeHtml(beat.title)}</h3>
              ${renderStoryCardHtml(beat)}
            </article>`
          )
          .join('')}</div>`
      : '<p class="hint story-log-empty">まだ記録がありません。</p>';

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">店舗日誌</h2>
    ${bodyHtml}
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}

export function openRebuildDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  isRunning: boolean
): void {
  clearDialogContext(dialogEl);
  const item = ITEMS.find((candidate) => candidate.id === itemId);
  if (!item?.rebuild) return;
  const count = getInventoryCount(state, itemId);
  const cost = getRebuildCost(state, itemId);
  const energy = getRebuildEnergyCost(state, itemId);
  const isEnReduced = (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
  const remaining = getRebuildRemainingToImprove(state, itemId);
  const normal = ITEMS.find((candidate) => candidate.id === item.rebuild!.to);
  const normalKnown = Boolean(normal && state.disc[normal.id]);
  const normalText = normalKnown && normal ? escapeHtml(normal.name) : '？？？';

  const mutationId = item.rebuild.mutation?.itemId;
  const mutation = mutationId ? ITEMS.find((candidate) => candidate.id === mutationId) : null;
  const mutationKnown = Boolean(mutation && state.disc[mutation.id]);
  const mutationRate = item.rebuild.mutation ? (getMutationProbability(state, itemId) * 100).toFixed(1) : '0.0';
  let mutationPreviewHtml = '';
  if (item.rebuild.mutation) {
    if (mutationKnown && mutation) {
      mutationPreviewHtml = `
      <div class="dialog-stat-row"><span>変異先</span><b>${escapeHtml(mutation.name)}</b></div>
      <div class="dialog-stat-row"><span>変異発生率</span><b class="mono">${mutationRate}%</b></div>`;
    } else {
      mutationPreviewHtml = `
      <div class="dialog-stat-row"><span>変異</span><b>変異発生の可能性あり</b></div>`;
    }
  } else {
    mutationPreviewHtml = `
      <div class="dialog-stat-row"><span>変異</span><b>なし</b></div>`;
  }

  const canRun = !isRunning && count >= cost && state.en >= energy;
  const remainingRowHtml =
    remaining > 0
      ? `<div class="dialog-stat-row"><span>消費-1まで</span><b class="mono">あと ${remaining} 個販売</b></div>`
      : '';
  const allBtnHtml =
    state.lv.print > 0
      ? `<button type="button" data-action="rebuild-dialog-run" data-id="${escapeHtml(itemId)}" data-count="all"${canRun ? '' : ' disabled'}>全加工</button>`
      : '';
  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">${escapeHtml(item.name)} — リビルド詳細</h2>
    <div class="dialog-stats">
      <div class="dialog-stat-row"><span>現在所持数</span><b class="mono">${formatNumber(count)} 個</b></div>
      <div class="dialog-stat-row"><span>1回あたり消費</span><b class="mono">${cost} 個</b></div>
      ${remainingRowHtml}
      <div class="dialog-stat-row"><span>消費EN / 回</span><b class="mono${isEnReduced ? ' is-news-down' : ''}">${energy} EN</b></div>
      <div class="dialog-stat-row"><span>現在の残EN</span><b class="mono">${state.en} EN</b></div>
    </div>
    <section class="rank-section">
      <div class="rank-section-title">成果物プレビュー</div>
      <div class="dialog-stat-row"><span>通常成果物</span><b>${normalText} ×1</b></div>${mutationPreviewHtml}
      <div class="dialog-stat-row"><span>副産物発生率</span><b class="mono">${(getByproductChance(state) * 100).toFixed(1)}%</b></div>
    </section>
    <div class="rank-modal-actions">
      <button type="button" class="btn-pri" data-action="rebuild-dialog-run" data-id="${escapeHtml(itemId)}" data-count="1"${canRun ? '' : ' disabled'}>リビルド（1個）</button>
      ${allBtnHtml}
    </div>
    <form method="dialog" class="dialog-close-form"><button type="submit" class="btn-full" autofocus>閉じる</button></form>
  </div>`;
  showAndFocusDialog(dialogEl);
}

export function openPickDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  slotIndex: number
): void {
  const slot = state.shelf[slotIndex];
  if (!slot) return;

  const candidates = ITEMS.filter(
    (item) => hasStorageSlot(state, item.id) && !isOnShelf(state, item.id)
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
        const qty = getInventoryCount(state, item.id);
        const currentPrice = getCurrentPrice(state, item.id);
        const priceArrow =
          currentPrice > item.sellPrice
            ? ' <span class="price-up">▲</span>'
            : currentPrice < item.sellPrice
              ? ' <span class="price-down">▼</span>'
              : '';
        return `<button type="button" class="pick-opt" data-action="pick-slot-item" data-slot="${slotIndex}" data-id="${escapeHtml(item.id)}">
          <span>
            ${renderItemLabel(item.id, { small: true })} ${renderGenreBadge(item.genre)}
            <small>売値 <span class="mono">${formatNumber(currentPrice)} CR</span>${priceArrow}</small>
          </span>
          <span class="mono ${qty > 0 ? 'qty-accent' : 'qty-zero'}">在庫 ${qty}</span>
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

export function openDexDetailDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  isRunning: boolean
): void {
  const item = getItem(itemId);
  if (!item || !state.disc[itemId]) return;

  clearDialogContext(dialogEl);
  if (dialogEl.dataset) {
    dialogEl.dataset.dexItemId = itemId;
  }

  const sold = getSoldCount(state, itemId);
  const invQty = getInventoryCount(state, itemId);
  const shelfQty = state.shelf.reduce((sum, slot) => (slot.id === itemId ? sum + slot.q : sum), 0);
  const currentPrice = getCurrentPrice(state, itemId);
  const sellDiffHtml =
    currentPrice > item.sellPrice
      ? ` <span class="price-up">（現在 ${formatNumber(currentPrice)} CR）</span>`
      : currentPrice < item.sellPrice
        ? ` <span class="price-down">（現在 ${formatNumber(currentPrice)} CR）</span>`
        : '';

  const marketPriceText = item.buyPrice > 0 ? `${formatNumber(item.buyPrice)} CR` : '—';
  const wholesalePriceText =
    item.wholesalePrice > 0
      ? `${formatNumber(item.wholesalePrice)} CR`
      : '—';
  const autoBuyPriceText = item.autoBuyPrice > 0 ? `${formatNumber(item.autoBuyPrice)} CR` : '—';
  const analysis = getItemAnalysisProgress(state, itemId);
  const analysisSectionHtml = `<section class="rank-section">
    <div class="rank-section-title">解析進捗</div>
    ${renderGauge(
      analysis.current,
      analysis.target,
      '#f5c542',
      analysis.completed
        ? '★ 解析完了'
        : `解析 ${formatNumber(analysis.current)} / ${formatNumber(analysis.target)}`
    )}
    <div class="dialog-stats">
      <div class="dialog-stat-row"><span>次の解放目標</span><b>${escapeHtml(analysis.nextGoal)}</b></div>
    </div>
  </section>`;

  let rebuildSectionHtml = '';
  if (item.rebuild) {
    const rebuildUnlocked = isRebuildUnlocked(state, itemId);
    const rebuildStatusText = rebuildUnlocked
      ? '解放済み'
      : `あと ${formatNumber(Math.max(0, item.rebuild.unlockSold - sold))} 個販売で解放`;
    const costRow = rebuildUnlocked
      ? `<div class="dialog-stat-row"><span>消費個数</span><b class="mono">${formatNumber(getRebuildCost(state, itemId))} 個</b></div>`
      : '';
    const normalTarget = getItem(item.rebuild.to);
    const normalKnown = Boolean(normalTarget && state.disc[normalTarget.id]);
    const normalName = normalKnown && normalTarget ? escapeHtml(normalTarget.name) : '？？？';

    let mutationRow = '';
    if (item.rebuild.mutation) {
      const mutTarget = getItem(item.rebuild.mutation.itemId);
      const mutKnown = Boolean(mutTarget && state.disc[mutTarget.id]);
      const mutText =
        mutKnown && mutTarget
          ? `${escapeHtml(mutTarget.name)}（基礎発生率 ${Math.round(item.rebuild.mutation.baseRate * 100)}%）`
          : '？？？';
      mutationRow = `<div class="dialog-stat-row"><span>変異先</span><b>${mutText}</b></div>`;
    }

    rebuildSectionHtml = `<section class="rank-section">
      <div class="rank-section-title">リビルド情報</div>
      <div class="dialog-stats">
        <div class="dialog-stat-row"><span>リビルド解放</span><b class="mono">${rebuildStatusText}</b></div>
        ${costRow}
        <div class="dialog-stat-row"><span>通常成果物</span><b>${normalName}</b></div>
        ${mutationRow}
      </div>
    </section>`;
  }

  let autoSectionHtml = '';
  if (isMorningAutoUnlocked(state, itemId) || isRealtimeAutoUnlocked(state, itemId)) {
    autoSectionHtml = `<section class="rank-section">
      <div class="rank-section-title">自動補充</div>
      <small class="hint">自動補充単価: <span class="mono">${formatNumber(item.autoBuyPrice)} CR/個</span></small>
      ${renderAutoSupplyControlsHtml(state, itemId, 'dex-auto')}
    </section>`;
  }

  let wholesaleSectionHtml = '';
  if (isWholesaleUnlocked(state, itemId)) {
    const quantities = [50, 100] as const;
    const buttonsHtml = quantities
      .map((qty) => {
        const totalCost = item.wholesalePrice * qty;
        const disabled = isRunning || state.cr < totalCost;
        return `<button type="button" class="dex-wholesale-btn${qty === 100 ? ' btn-pri' : ''}" data-action="buy-wholesale" data-id="${escapeHtml(itemId)}" data-qty="${qty}"${disabled ? ' disabled' : ''}>
          <span class="dex-wholesale-qty mono">+${qty}</span>
          <span class="dex-wholesale-cost mono">${formatNumber(totalCost)} CR</span>
        </button>`;
      })
      .join('');

    wholesaleSectionHtml = `<section class="rank-section">
      <div class="rank-section-title">卸発注</div>
      <div class="dex-wholesale-meta">
        <small class="hint">卸単価: <span class="mono">${formatNumber(item.wholesalePrice)} CR/個</span></small>
        <small class="hint">所持CR: <span class="mono">${formatNumber(state.cr)} CR</span></small>
      </div>
      <div class="dex-wholesale-actions">${buttonsHtml}</div>
      ${isRunning ? '<small class="hint">※ 営業中は卸発注を行えません</small>' : ''}
    </section>`;
  }

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title dex-detail-title">${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}</h2>
    <div class="dialog-stats">
      <div class="dialog-stat-row"><span>入手元</span><b>${escapeHtml(renderItemSource(item))}</b></div>
      <div class="dialog-stat-row"><span>累計販売数</span><b class="mono">${formatNumber(sold)} 個</b></div>
      <div class="dialog-stat-row"><span>現在在庫</span><b class="mono">倉庫 ${formatNumber(invQty)}個 / 棚 ${formatNumber(shelfQty)}個</b></div>
      <div class="dialog-stat-row"><span>現在所持CR</span><b class="mono">${formatNumber(state.cr)} CR</b></div>
    </div>
    <section class="rank-section">
      <div class="rank-section-title">価格情報</div>
      <div class="dialog-stats">
        <div class="dialog-stat-row"><span>売値</span><b class="mono">${formatNumber(item.sellPrice)} CR${sellDiffHtml}</b></div>
        <div class="dialog-stat-row"><span>市場価格</span><b class="mono">${marketPriceText}</b></div>
        <div class="dialog-stat-row"><span>卸単価</span><b class="mono">${wholesalePriceText}</b></div>
        <div class="dialog-stat-row"><span>自動補充単価</span><b class="mono">${autoBuyPriceText}</b></div>
      </div>
    </section>
    ${analysisSectionHtml}
    ${rebuildSectionHtml}
    ${autoSectionHtml}
    ${wholesaleSectionHtml}
    <form method="dialog" class="dialog-close-form"><button type="submit" class="btn-full">閉じる</button></form>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}

export function openStartDayConfirmDialog(
  dialogEl: HTMLDialogElement,
  warnings: StartDayShelfWarnings
): void {
  clearDialogContext(dialogEl);

  const rowsHtml: string[] = [];
  if (warnings.emptySlots.length > 0) {
    const emptyLabels = warnings.emptySlots.map((idx) => `#${idx + 1}`).join(', ');
    rowsHtml.push(
      `<div class="dialog-warning-row"><span>未セットの棚: </span><b class="mono">${escapeHtml(emptyLabels)}（${warnings.emptySlots.length}枠）</b></div>`
    );
  }
  if (warnings.zeroStockSlots.length > 0) {
    const zeroLabels = warnings.zeroStockSlots
      .map((slot) => `#${slot.slotIndex + 1} ${slot.itemName}`)
      .join('、');
    rowsHtml.push(
      `<div class="dialog-warning-row"><span>在庫0の棚: </span><b>${escapeHtml(zeroLabels)}</b></div>`
    );
  }

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">このまま営業を開始しますか？</h2>
    <div class="dialog-lines">
      <p>販売できる在庫が用意されていない棚があります。</p>
    </div>
    <div class="dialog-stats">${rowsHtml.join('')}</div>
    <div class="dialog-confirm-actions">
      <form method="dialog" class="dialog-confirm-form">
        <button type="submit" class="btn-full" autofocus>キャンセル</button>
      </form>
      <button type="button" class="btn-warn btn-full" data-action="confirm-start-day">このまま営業開始</button>
    </div>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}

interface ConfirmDialogStatRow {
  label: string;
  value?: string;
  valueHtml?: string;
  mono?: boolean;
  wrap?: boolean;
}

interface ConfirmDialogOptions {
  title: string;
  lines: readonly string[];
  stats?: readonly ConfirmDialogStatRow[];
  confirmLabel: string;
  confirmAction: string;
  confirmAttrs?: Readonly<Record<string, string | number>>;
  variant?: 'danger' | 'warn' | 'pri';
}

function openConfirmDialog(
  dialogEl: HTMLDialogElement,
  options: ConfirmDialogOptions
): void {
  clearDialogContext(dialogEl);

  const linesHtml = options.lines.length
    ? `<div class="dialog-lines">${options.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>`
    : '';

  const statsHtml = options.stats?.length
    ? `<div class="dialog-stats">
        ${options.stats
          .map((row) => {
            const classes = [row.mono ? 'mono' : '', row.wrap ? 'dialog-stat-value-wrap' : '']
              .filter(Boolean)
              .join(' ');
            const classAttr = classes ? ` class="${classes}"` : '';
            const valueHtml = row.valueHtml ?? escapeHtml(row.value ?? '');
            return `<div class="dialog-stat-row">
              <span>${escapeHtml(row.label)}</span>
              <b${classAttr}>${valueHtml}</b>
            </div>`;
          })
          .join('')}
      </div>`
    : '';

  const variant = options.variant ?? 'danger';
  const extraAttrsHtml = Object.entries(options.confirmAttrs ?? {})
    .map(([attr, val]) => ` ${attr}="${escapeHtml(String(val))}"`)
    .join('');

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title">${escapeHtml(options.title)}</h2>
    ${linesHtml}
    ${statsHtml}
    <div class="dialog-confirm-actions">
      <form method="dialog" class="dialog-confirm-form">
        <button type="submit" class="btn-full" autofocus>キャンセル</button>
      </form>
      <button type="button" class="btn-${variant} btn-full" data-action="${escapeHtml(options.confirmAction)}"${extraAttrsHtml}>${escapeHtml(options.confirmLabel)}</button>
    </div>
  </div>`;

  if (!dialogEl.open) {
    dialogEl.showModal();
  }
}

export function openRemoveShelfDiscardDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  slotIndex: number
): void {
  const slot = state.shelf[slotIndex];
  if (!slot || !slot.id) return;
  const item = getItem(slot.id);

  openConfirmDialog(dialogEl, {
    title: '商品を廃棄しますか？',
    lines: ['倉庫に空きがないため、棚から外すと在庫が廃棄されます。'],
    stats: [
      {
        label: '対象商品',
        valueHtml: item ? renderItemLabel(item.id, { small: true }) : escapeHtml(slot.id),
      },
      {
        label: '廃棄される在庫',
        value: `${formatNumber(slot.q)} 個`,
        mono: true,
      },
    ],
    confirmLabel: '廃棄する',
    confirmAction: 'confirm-remove-slot-discard',
    confirmAttrs: { 'data-slot': slotIndex },
    variant: 'danger',
  });
}

export function openImportSaveConfirmDialog(
  dialogEl: HTMLDialogElement,
  fileName: string,
  importedState: GameState
): void {
  openConfirmDialog(dialogEl, {
    title: 'セーブデータを読み込みますか？',
    lines: ['現在のセーブデータは読み込んだ内容で上書きされます。'],
    stats: [
      {
        label: 'ファイル名',
        value: fileName,
        wrap: true,
      },
      {
        label: '進行日数',
        value: `${formatNumber(importedState.day)} 日目`,
        mono: true,
      },
      {
        label: '所持金',
        value: `${formatNumber(importedState.cr)} CR`,
        mono: true,
      },
    ],
    confirmLabel: '置き換える',
    confirmAction: 'confirm-import-save',
    variant: 'danger',
  });
}

export function openShelfMenuDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  slotIndex: number,
  isRunning: boolean,
  isPaused: boolean
): void {
  const slot = state.shelf[slotIndex];
  const item = slot?.id ? getItem(slot.id) : null;
  if (!slot || !item) return;

  clearDialogContext(dialogEl);
  if (dialogEl.dataset) {
    dialogEl.dataset.shelfMenuSlot = String(slotIndex);
  }

  const canEditShelf = !isRunning || isPaused;
  const currentPrice = getCurrentPrice(state, item.id);
  const autoHtml =
    isMorningAutoUnlocked(state, item.id) || isRealtimeAutoUnlocked(state, item.id)
      ? `<section class="rank-section">
          <div class="rank-section-title">自動補充設定</div>
          <small class="hint">自動補充単価: <span class="mono">${formatNumber(item.autoBuyPrice)} CR/個</span></small>
          ${renderAutoSupplyControlsHtml(state, item.id, 'shelf-auto')}
        </section>`
      : '';

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title dex-detail-title">
      <span class="slot-num mono">#${slotIndex + 1}</span>
      ${renderItemLabel(item.id)}
      ${renderGenreBadge(item.genre)}
    </h2>
    <div class="dialog-stats">
      <div class="dialog-stat-row"><span>売値</span><b class="mono">${formatNumber(currentPrice)} CR</b></div>
      <div class="dialog-stat-row"><span>棚在庫</span><b class="mono qty-accent">${formatNumber(slot.q)} 個</b></div>
      <div class="dialog-stat-row"><span>累計販売数</span><b class="mono">${formatNumber(getSoldCount(state, item.id))} 個</b></div>
    </div>
    ${autoHtml}
    <div class="menu-modal-actions">
      <button type="button" class="btn-full" data-action="open-dex-detail" data-id="${escapeHtml(item.id)}"${state.disc[item.id] ? '' : ' disabled'}>図鑑詳細を見る</button>
      <button type="button" class="btn-danger btn-full" data-action="remove-slot" data-slot="${slotIndex}"${canEditShelf ? '' : ' disabled'}>棚から外す</button>
    </div>
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  showAndFocusDialog(dialogEl);
}

export function openWarehouseMenuDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  isRunning: boolean
): void {
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return;

  clearDialogContext(dialogEl);
  if (dialogEl.dataset) {
    dialogEl.dataset.warehouseMenuItemId = itemId;
  }

  const qty = getInventoryCount(state, itemId);
  const rebuildBtnHtml =
    item.rebuild && isRebuildUnlocked(state, itemId)
      ? `<button type="button" class="btn-pri btn-full" data-action="open-rebuild" data-id="${escapeHtml(itemId)}">リビルド詳細</button>`
      : '';

  dialogEl.innerHTML = `<div class="dialog-inner">
    <h2 id="info-dialog-title" class="dialog-title dex-detail-title">
      ${renderItemLabel(item.id)}
      ${renderGenreBadge(item.genre)}
    </h2>
    <div class="dialog-stats">
      <div class="dialog-stat-row"><span>倉庫在庫</span><b class="mono ${qty > 0 ? 'qty-accent' : 'qty-zero'}">${formatNumber(qty)} 個</b></div>
      <div class="dialog-stat-row"><span>累計販売数</span><b class="mono">${formatNumber(getSoldCount(state, itemId))} 個</b></div>
    </div>
    <div class="menu-modal-actions">
      ${rebuildBtnHtml}
      <button type="button" class="btn-full" data-action="open-dex-detail" data-id="${escapeHtml(itemId)}"${state.disc[itemId] ? '' : ' disabled'}>図鑑詳細を見る</button>
      <button type="button" class="btn-danger btn-full" data-action="confirm-discard-dialog" data-id="${escapeHtml(itemId)}"${isRunning ? ' disabled' : ''}>廃棄</button>
    </div>
    <form method="dialog" class="dialog-close-form">
      <button type="submit" class="btn-full" autofocus>閉じる</button>
    </form>
  </div>`;

  showAndFocusDialog(dialogEl);
}

export function openDiscardInventoryConfirmDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string
): void {
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return;
  const qty = getInventoryCount(state, itemId);

  openConfirmDialog(dialogEl, {
    title: '商品を廃棄しますか？',
    lines: ['倉庫からこの商品の枠と在庫を削除します。'],
    stats: [
      {
        label: '対象商品',
        valueHtml: renderItemLabel(item.id, { small: true }),
      },
      {
        label: '廃棄される在庫',
        value: `${formatNumber(qty)} 個`,
        mono: true,
      },
    ],
    confirmLabel: '廃棄する',
    confirmAction: 'confirm-discard-item',
    confirmAttrs: { 'data-id': itemId },
    variant: 'danger',
  });
}
