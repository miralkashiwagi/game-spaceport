/**
 * ネイティブ <dialog> を用いたモーダル管理。
 * showModal() + closedby="any" + <form method="dialog"> でアクセシビリティと背面スクロール防止を保証する。
 */
import { ITEMS, getItem } from '../data/registry.ts';
import { STORY_BEATS, getStorySpeaker } from '../data/stories.ts';
import {
  canBuyInterstellarRoute,
  canPromoteToNextRank,
  canReturnShelfSlotToStorage,
  getCurrentNews,
  getCurrentPrice,
  getDiscoveredCount,
  getEffectiveAutoBuyPrice,
  getEffectivePhaseConfig,
  getInventoryCount,
  getItemAnalysisProgress,
  getMassProdBonusChance,
  getNextPhaseConfig,
  getMutationProbability,
  getOwnedStockForRebuild,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildRemainingToImprove,
  getSoldCount,
  getSoldItemCount,
  hasStorageSlot,
  isMorningAutoUnlocked,
  isOnShelf,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
  isWholesaleUnlocked,
  type StartDayShelfWarnings,
} from '../engine/selectors.ts';
import { hasSeenStory } from '../engine/stories.ts';
import type {
  DaySummary,
  GameState,
  InfoModalPayload,
  ItemDef,
  ModalStatRow,
  StoryBeatDef,
  StorySpeakerId,
} from '../types.ts';
import {
  renderDetailSection,
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderScannerSegmentToggle,
  renderSellPriceArrow,
  renderStatList,
  type StatRow,
} from './components.ts';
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
  delete dialogEl.dataset.rebuildItemId;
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

interface ModalFrameOptions {
  readonly titleId?: string;
  readonly titleClass?: string;
  readonly titleHtml: string;
  readonly bodyHtml: string;
  readonly footerHtml?: string;
  readonly closeLabel?: string;
  readonly closeClass?: string;
  readonly closeAutofocus?: boolean;
}

function renderModalFrame(options: ModalFrameOptions): string {
  const titleId = options.titleId ?? 'info-dialog-title';
  const titleClass = options.titleClass
    ? `dialog-title ${options.titleClass}`
    : 'dialog-title';
  const footerHtml =
    options.footerHtml ??
    `<form method="dialog" class="dialog-close-form">
      <button type="submit" class="${options.closeClass ?? 'btn-full'}"${options.closeAutofocus === false ? '' : ' autofocus'}>${escapeHtml(options.closeLabel ?? '閉じる')}</button>
    </form>`;

  return `<div class="dialog-inner">
    <h2 id="${escapeHtml(titleId)}" class="${escapeHtml(titleClass)}">${options.titleHtml}</h2>
    ${options.bodyHtml}
    ${footerHtml}
  </div>`;
}

interface OpenModalOptions extends ModalFrameOptions {
  readonly focusOnReplace?: boolean;
  readonly onBeforeShow?: () => void;
}

function openModal(dialogEl: HTMLDialogElement, options: OpenModalOptions): void {
  clearDialogContext(dialogEl);
  options.onBeforeShow?.();
  dialogEl.innerHTML = renderModalFrame(options);
  showAndFocusDialog(dialogEl, options.focusOnReplace ?? false);
}

function renderAutoSupplySectionHtml(
  state: GameState,
  item: ItemDef,
  idPrefix: string,
  title: string
): string {
  if (!isMorningAutoUnlocked(state, item.id) && !isRealtimeAutoUnlocked(state, item.id)) {
    return '';
  }
  const effectivePrice = getEffectiveAutoBuyPrice(state, item.id);
  const discountHint =
    effectivePrice < item.autoBuyPrice
      ? `（基本 ${formatNumber(item.autoBuyPrice)} CRから割引中）`
      : '';
  return renderDetailSection(
    title,
    `<small class="hint">自動補充単価: <span class="mono">${formatNumber(effectivePrice)} CR/個</span>${discountHint}</small>
    ${renderAutoSupplyControlsHtml(state, item.id, idPrefix)}`
  );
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

export function renderDialogueCardHtml(dialogue: {
  readonly speaker: StorySpeakerId;
  readonly text: string;
}): string {
  const speaker = getStorySpeaker(dialogue.speaker);
  const toneClass = speaker.tone === 'owner' ? 'is-owner' : 'is-visitor';
  return `<div class="story-card is-compact ${toneClass}">
    <div class="story-card-main">
      <div class="story-portrait">${renderSpeakerPortraitSvg(dialogue.speaker)}</div>
      <div class="story-body">
        <div class="story-speaker">${escapeHtml(speaker.name)}<span class="story-role">${escapeHtml(speaker.role)}</span></div>
        <p class="story-text">${escapeHtml(dialogue.text)}</p>
      </div>
    </div>
  </div>`;
}

export function openInfoDialog(dialogEl: HTMLDialogElement, payload: InfoModalPayload): void {
  const storyHtml = payload.story ? renderStoryCardHtml(payload.story) : '';
  const statsHtml = payload.stats?.length
    ? renderStatList(
        payload.stats.map((row) => ({
          label: row.label,
          value: row.value,
          mono: true,
          color: row.color,
          wrap: row.wrap,
        }))
      )
    : '';

  const linesHtml = payload.lines?.length
    ? `<div class="dialog-lines">${payload.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>`
    : '';

  const dialogueHtml = payload.dialogue ? renderDialogueCardHtml(payload.dialogue) : '';

  openModal(dialogEl, {
    titleHtml: escapeHtml(payload.title),
    bodyHtml: `${storyHtml}${statsHtml}${linesHtml}${dialogueHtml}`,
    closeClass: 'btn-pri btn-full',
    focusOnReplace: true,
  });
}

export function createDayResultModalPayload(
  summary: DaySummary,
  state: GameState
): InfoModalPayload {
  const stats: ModalStatRow[] = [
    {
      label: '売上',
      value: `${formatNumber(summary.revenue)} CR`,
      ...(summary.isNewRecord ? { color: 'var(--warn)' } : {}),
    },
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
  if (summary.topItem) {
    stats.push({
      label: '本日の売れ筋No.1',
      value: `${summary.topItem.itemName} ×${formatNumber(summary.topItem.qty)} (${formatNumber(summary.topItem.revenue)} CR)`,
      wrap: true,
    });
  }

  const lines: string[] = [];
  if (summary.isNewRecord) {
    lines.push('★ 最高売上更新！（NEW RECORD!）');
  }
  for (const order of summary.morningAutoOrders ?? []) {
    lines.push(
      `朝補充: ${order.itemName} ×${formatNumber(order.qty)}（−${formatNumber(order.cost)} CR）`
    );
  }
  if (summary.morningScavenge) {
    lines.push(
      `ゴミ回収: ${summary.morningScavenge.itemName} ×${formatNumber(summary.morningScavenge.qty)}${summary.morningScavenge.placedOnShelf ? '（陳列棚へ配置）' : ''}`
    );
  }

  const route = summary.traderArrivedRoute ?? state.trader.route;
  const dialogue = summary.morningScavenge
    ? {
        speaker: 'owner' as const,
        text: '資金が尽きちまった。その辺で拾えるもんでどうにかするか',
      }
    : route !== null && hasSeenStory(state, 'first_trader')
      ? {
          speaker: 'owner' as const,
          text: '明日は定期行商が来る日だな。珍しい品があるか覗いてみるか。',
        }
      : undefined;

  if (summary.salvageArrivedCount && summary.salvageArrivedCount > 0) {
    lines.push(`サルベージ回収: 探査機 ${summary.salvageArrivedCount}件が帰還しました`);
  }

  return {
    title: `Day ${summary.finishedDay} 営業終了`,
    stats,
    ...(lines.length > 0 ? { lines } : {}),
    ...(dialogue ? { dialogue } : {}),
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
    conditionHtml = renderDetailSection(
      `昇格条件: ${curr.title}`,
      `${renderGauge(paid, curr.debtTotal, '#4de2c5', `返済済 ${formatNumber(paid)} / ${formatNumber(curr.debtTotal)} CR`)}
      <small class="hint">残り借金: <span class="mono">${formatNumber(state.debt)} CR</span>（所持金: <span class="mono">${formatNumber(state.cr)} CR</span>）</small>`,
      { tag: 'div' }
    );
    const canPartial = !isRunning && state.cr >= Math.min(curr.partialRepayStep, state.debt) && state.debt > 0;
    const canAll = !isRunning && state.cr >= state.debt && state.debt > 0;
    actionHtml = `<div class="dialog-actions">
      <button type="button" class="btn-pri" data-action="repay" data-all="0"${canPartial ? '' : ' disabled'}>返済 +${formatNumber(curr.partialRepayStep)} CR</button>
      <button type="button" class="btn-warn" data-action="repay" data-all="1"${canAll ? '' : ' disabled'}>全額返済 (${formatNumber(state.debt)} CR)</button>
    </div>`;
  } else if (curr.kind === 'exam') {
    const soldItems = getSoldItemCount(state);
    const salesOk = state.total >= curr.requiredTotalSales;
    const soldItemsOk = soldItems >= curr.requiredDiscovered;
    const feeOk = state.cr >= curr.examFee;
    const ready = !isRunning && canPromoteToNextRank(state);
    conditionHtml = renderDetailSection(
      curr.title,
      renderStatList([
        {
          label: '累計売上',
          value: `${formatNumber(state.total)} / ${formatNumber(curr.requiredTotalSales)} CR ${salesOk ? '✓' : ''}`,
          mono: true,
          color: salesOk ? 'var(--accent)' : 'var(--text)',
        },
        {
          label: '販売済み品目',
          value: `${soldItems} / ${curr.requiredDiscovered} 種 ${soldItemsOk ? '✓' : ''}`,
          mono: true,
          color: soldItemsOk ? 'var(--accent)' : 'var(--text)',
        },
        {
          label: '審査費（所持CR）',
          value: `${formatNumber(state.cr)} / ${formatNumber(curr.examFee)} CR ${feeOk ? '✓' : ''}`,
          mono: true,
          color: feeOk ? 'var(--accent)' : 'var(--text)',
        },
      ]),
      { tag: 'div' }
    );
    actionHtml = `<div class="dialog-actions">
      <button type="button" class="btn-warn btn-full" data-action="promote"${ready ? '' : ' disabled'}>
        ${escapeHtml(curr.nextRankLabel ?? '次ランク')} へ昇格（−${formatNumber(curr.examFee)} CR）
      </button>
    </div>`;
  } else if (curr.kind === 'buyout') {
    const ready = !isRunning && canBuyInterstellarRoute(state);
    conditionHtml = renderDetailSection(
      `最終目標: ${curr.title}`,
      renderGauge(state.cr, curr.routePrice, '#ff5ccf', `${formatNumber(state.cr)} / ${formatNumber(curr.routePrice)} CR`),
      { tag: 'div' }
    );
    actionHtml = `<div class="dialog-actions">
      <button type="button" class="btn-warn btn-full" data-action="buy-route"${ready ? '' : ' disabled'}>
        星間交易ルートを買収（−${formatNumber(curr.routePrice)} CR）
      </button>
    </div>`;
  } else {
    conditionHtml = renderDetailSection(
      'エンドレス目標: 図鑑コンプリート',
      renderGauge(disc, ITEMS.length, '#f5c542', `図鑑達成 ${disc} / ${ITEMS.length} 種`),
      { tag: 'div' }
    );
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
      next.marketCaps.shopMid > curr.marketCaps.shopMid ||
      next.marketCaps.r2 > curr.marketCaps.r2
    ) {
      perks.push('市場の在庫数アップ');
    }
    const perksHtml = perks.length
      ? `<div class="rank-reward-perks">${perks.map((perk) => `<span class="rank-perk-chip">${escapeHtml(perk)}</span>`).join('')}</div>`
      : '';
    nextPreviewHtml = renderDetailSection(
      `次ランク特典（${next.rankLabel}）`,
      `<div class="rank-reward-main">${escapeHtml(rewardMain)}</div>${perksHtml}`,
      { tag: 'div' }
    );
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
  const curr = getEffectivePhaseConfig(state);
  openModal(dialogEl, {
    titleHtml: `店舗ランク: ${escapeHtml(curr.rankLabel)}`,
    bodyHtml: renderRankContentHtml(state, isRunning),
  });
}

export function openLogDialog(dialogEl: HTMLDialogElement, state: GameState): void {
  openModal(dialogEl, {
    titleHtml: '営業ログ',
    bodyHtml: `<div class="log-box log-box-modal" aria-live="off">${renderLogEntriesHtml(state)}</div>`,
  });
}

export function openStoryLogDialog(dialogEl: HTMLDialogElement, state: GameState): void {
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

  openModal(dialogEl, {
    titleHtml: '店舗日誌',
    bodyHtml,
  });
}

export function openRebuildDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  isRunning: boolean
): void {
  const item = ITEMS.find((candidate) => candidate.id === itemId);
  if (!item?.rebuild) {
    clearDialogContext(dialogEl);
    return;
  }
  const count = getOwnedStockForRebuild(state, itemId);
  const cost = getRebuildCost(state, itemId);
  const energy = getRebuildEnergyCost(state, itemId);
  const isEnReduced = (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
  const remaining = getRebuildRemainingToImprove(state, itemId);
  const normal = ITEMS.find((candidate) => candidate.id === item.rebuild!.to);
  const normalKnown = Boolean(normal && state.disc[normal.id]);
  const normalText = normalKnown && normal ? normal.name : '？？？';

  const mutationId = item.rebuild.mutation?.itemId;
  const mutation = mutationId ? ITEMS.find((candidate) => candidate.id === mutationId) : null;
  const mutationKnown = Boolean(mutation && state.disc[mutation.id]);
  const mutationRate = item.rebuild.mutation ? (getMutationProbability(state, itemId) * 100).toFixed(1) : '0.0';

  const topStats: StatRow[] = [
    { label: '現在所持数', value: `${formatNumber(count)} 個`, mono: true },
    { label: '1回あたり消費', value: `${cost} 個`, mono: true },
  ];
  if (remaining > 0) {
    topStats.push({ label: '消費-1まで', value: `あと ${remaining} 個販売`, mono: true });
  }
  topStats.push(
    {
      label: '消費EN / 回',
      value: `${energy} EN`,
      mono: true,
      className: isEnReduced ? 'is-news-down' : undefined,
    },
    { label: '現在の残EN', value: `${state.en} EN`, mono: true }
  );

  const previewRows: StatRow[] = [{ label: '通常成果物', value: `${normalText} ×1` }];
  if (item.rebuild.mutation) {
    if (mutationKnown && mutation) {
      previewRows.push(
        { label: '変異先', value: mutation.name },
        { label: '変異発生率', value: `${mutationRate}%`, mono: true }
      );
    } else {
      previewRows.push({ label: '変異', value: '変異発生の可能性あり' });
    }
  } else {
    previewRows.push({ label: '変異', value: 'なし' });
  }
  previewRows.push({
    label: '副産物発生率',
    value: `${(getByproductChance(state) * 100).toFixed(1)}%`,
    mono: true,
  });
  const massProdChance = getMassProdBonusChance(state);
  if (massProdChance > 0) {
    previewRows.push({
      label: '量産ボーナス(+1個)',
      value: `${Math.round(massProdChance * 100)}%`,
      mono: true,
    });
  }

  const canRun = !isRunning && count >= cost && state.en >= energy;
  const scannerToggleHtml = renderScannerSegmentToggle(state, 'rebuild-scanner-toggle');

  openModal(dialogEl, {
    titleHtml: `${escapeHtml(item.name)} — リビルド詳細`,
    bodyHtml: `${renderStatList(topStats)}
      ${renderDetailSection('成果物プレビュー', `${scannerToggleHtml}${renderStatList(previewRows)}`)}
      <div class="dialog-actions">
        <button type="button" class="btn-pri" data-action="rebuild-dialog-run" data-id="${escapeHtml(itemId)}" data-count="1"${canRun ? '' : ' disabled'}>リビルド（${cost}→1）</button>
        <button type="button" data-action="rebuild-dialog-run" data-id="${escapeHtml(itemId)}" data-count="all"${canRun ? '' : ' disabled'}>全リビルド</button>
      </div>`,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.rebuildItemId = itemId;
      }
    },
  });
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
    const isZeroStock = slot.q <= 0;
    const canReturn = canReturnShelfSlotToStorage(state, slotIndex);
    const removeLabel = isZeroStock
      ? '✕ 棚から撤去'
      : canReturn
        ? '✕ 棚から外して倉庫へ戻す'
        : '✕ 棚から外して廃棄（倉庫満杯）';
    listHtml += `<button type="button" class="pick-opt btn-danger" data-action="pick-slot-item" data-slot="${slotIndex}" data-id="">
      <span>${removeLabel}</span>
    </button>`;
  }

  if (candidates.length === 0) {
    listHtml += '<small class="hint" style="padding:10px 0">倉庫に陳列可能なアイテムがありません。</small>';
  } else {
    listHtml += candidates
      .map((item) => {
        const qty = getInventoryCount(state, item.id);
        const currentPrice = getCurrentPrice(state, item.id);
        const priceArrow = renderSellPriceArrow(currentPrice, item.sellPrice);
        let rebuildChipHtml = '';
        if (item.rebuild) {
          const remain = item.rebuild.unlockSold - getSoldCount(state, item.id);
          rebuildChipHtml =
            remain > 0
              ? `<span class="status-chip is-rebuild-locked">リビルド解放まで${remain}個</span>`
              : '<span class="status-chip is-rebuild-ready">リビルド可</span>';
        }
        return `<button type="button" class="pick-opt" data-action="pick-slot-item" data-slot="${slotIndex}" data-id="${escapeHtml(item.id)}">
          <span class="pick-opt-main">
            ${renderItemLabel(item.id, { small: true })}
            <small class="pick-opt-meta">${renderGenreBadge(item.genre)}<span>売値 <span class="mono">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>${rebuildChipHtml}</small>
          </span>
          <span class="mono ${qty > 0 ? 'qty-accent' : 'qty-zero'} pick-opt-qty">在庫 ${qty}</span>
        </button>`;
      })
      .join('');
  }

  openModal(dialogEl, {
    titleId: 'pick-dialog-title',
    titleHtml: `陳列アイテム選択（棚 #${slotIndex + 1}）`,
    bodyHtml: `<small class="hint">選択すると倉庫の全量が棚へ移動します（倉庫枠を解放）</small>
      <div class="pick-list">${listHtml}</div>`,
    closeLabel: 'キャンセル',
  });
}

export function openSwapShelfDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string
): void {
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return;

  const occupiedSlots = state.shelf
    .map((slot, slotIndex) => ({
      slot,
      slotIndex,
      shelfItem: slot.id ? getItem(slot.id) : null,
    }))
    .filter(
      (entry): entry is { slot: (typeof state.shelf)[number]; slotIndex: number; shelfItem: ItemDef } =>
        Boolean(entry.slot.id && entry.shelfItem)
    );

  const listHtml =
    occupiedSlots.length > 0
      ? occupiedSlots
          .map(({ slot, slotIndex, shelfItem }) => {
            const qtyClass = slot.q > 0 ? 'qty-accent' : 'qty-zero';
            return `<button type="button" class="pick-opt" data-action="swap-shelf-slot" data-slot="${slotIndex}" data-id="${escapeHtml(itemId)}">
              <span class="pick-opt-main">
                <span class="pick-opt-shelf-row">
                  <span class="slot-num mono">#${slotIndex + 1}</span>
                  ${renderItemLabel(shelfItem.id, { small: true })}
                </span>
              </span>
              <span class="mono ${qtyClass} pick-opt-qty">在庫 ${slot.q}</span>
            </button>`;
          })
          .join('')
      : '<small class="hint" style="padding:10px 0">入れ替え可能な棚がありません。</small>';

  openModal(dialogEl, {
    titleId: 'pick-dialog-title',
    titleClass: 'dialog-title--item',
    titleHtml: `${renderItemLabel(item.id, { small: true })} と入れ替える棚を選択`,
    bodyHtml: `<small class="hint">選んだ棚の商品は倉庫へ戻ります</small>
      <div class="pick-list">${listHtml}</div>`,
    closeLabel: 'キャンセル',
  });
}

export function openDexDetailDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  isRunning: boolean
): void {
  const item = getItem(itemId);
  if (!item || !state.disc[itemId]) return;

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
  const effectiveAutoPrice = getEffectiveAutoBuyPrice(state, itemId);
  const autoBuyPriceText =
    item.autoBuyPrice > 0
      ? effectiveAutoPrice < item.autoBuyPrice
        ? `${formatNumber(effectiveAutoPrice)} CR（基本 ${formatNumber(item.autoBuyPrice)} CRから割引）`
        : `${formatNumber(effectiveAutoPrice)} CR`
      : '—';
  const analysis = getItemAnalysisProgress(state, itemId);
  const analysisSectionHtml = renderDetailSection(
    '解析進捗',
    `${renderGauge(
      analysis.current,
      analysis.target,
      '#f5c542',
      analysis.completed
        ? '★ 解析完了'
        : `解析 ${formatNumber(analysis.current)} / ${formatNumber(analysis.target)}`
    )}
    ${renderStatList([{ label: '次の解放目標', value: analysis.nextGoal }])}`
  );

  let rebuildSectionHtml = '';
  if (item.rebuild) {
    const rebuildUnlocked = isRebuildUnlocked(state, itemId);
    const rebuildStatusText = rebuildUnlocked
      ? '解放済み'
      : `あと ${formatNumber(Math.max(0, item.rebuild.unlockSold - sold))} 個販売で解放`;
    const normalTarget = getItem(item.rebuild.to);
    const normalKnown = Boolean(normalTarget && state.disc[normalTarget.id]);
    const normalName = normalKnown && normalTarget ? normalTarget.name : '？？？';

    const rebuildRows: StatRow[] = [
      { label: 'リビルド解放', value: rebuildStatusText, mono: true },
    ];
    if (rebuildUnlocked) {
      rebuildRows.push({
        label: '消費個数',
        value: `${formatNumber(getRebuildCost(state, itemId))} 個`,
        mono: true,
      });
    }
    rebuildRows.push({ label: '通常成果物', value: normalName });

    if (item.rebuild.mutation) {
      const mutTarget = getItem(item.rebuild.mutation.itemId);
      const mutKnown = Boolean(mutTarget && state.disc[mutTarget.id]);
      const mutText =
        mutKnown && mutTarget
          ? `${mutTarget.name}（基礎発生率 ${Math.round(item.rebuild.mutation.baseRate * 100)}%）`
          : '？？？';
      rebuildRows.push({ label: '変異先', value: mutText });
    }

    rebuildSectionHtml = renderDetailSection('リビルド情報', renderStatList(rebuildRows));
  }

  const autoSectionHtml = renderAutoSupplySectionHtml(state, item, 'dex-auto', '自動補充');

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

    wholesaleSectionHtml = renderDetailSection(
      '卸発注',
      `<div class="dex-wholesale-meta">
        <small class="hint">卸単価: <span class="mono">${formatNumber(item.wholesalePrice)} CR/個</span></small>
        <small class="hint">所持CR: <span class="mono">${formatNumber(state.cr)} CR</span></small>
      </div>
      <div class="dex-wholesale-actions">${buttonsHtml}</div>
      ${isRunning ? '<small class="hint">※ 営業中は卸発注を行えません</small>' : ''}`
    );
  }

  const topStatsHtml = renderStatList([
    { label: '入手元', value: renderItemSource(item) },
    {
      label: '累計販売数',
      value: sold > 0 ? `${formatNumber(sold)} 個` : '0 個（未販売）',
      mono: true,
    },
    { label: '現在在庫', value: `倉庫 ${formatNumber(invQty)}個 / 棚 ${formatNumber(shelfQty)}個`, mono: true },
    { label: '現在所持CR', value: `${formatNumber(state.cr)} CR`, mono: true },
  ]);

  const priceSectionHtml = renderDetailSection(
    '価格情報',
    renderStatList([
      {
        label: '売値',
        valueHtml: `${formatNumber(item.sellPrice)} CR${sellDiffHtml}`,
        mono: true,
      },
      { label: '市場価格', value: marketPriceText, mono: true },
      { label: '卸単価', value: wholesalePriceText, mono: true },
      { label: '自動補充単価', value: autoBuyPriceText, mono: true },
    ])
  );

  openModal(dialogEl, {
    titleClass: 'dialog-title--item',
    titleHtml: `${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}`,
    bodyHtml: `${topStatsHtml}
      ${priceSectionHtml}
      ${analysisSectionHtml}
      ${rebuildSectionHtml}
      ${autoSectionHtml}
      ${wholesaleSectionHtml}`,
    closeAutofocus: false,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.dexItemId = itemId;
      }
    },
  });
}

export function openStartDayConfirmDialog(
  dialogEl: HTMLDialogElement,
  warnings: StartDayShelfWarnings
): void {
  const stats: StatRow[] = [];
  if (warnings.emptySlots.length > 0) {
    const emptyLabels = warnings.emptySlots.map((idx) => `#${idx + 1}`).join(', ');
    stats.push({
      label: '未セットの棚:',
      value: `${emptyLabels}（${warnings.emptySlots.length}枠）`,
      mono: true,
      wrap: true,
    });
  }
  if (warnings.zeroStockSlots.length > 0) {
    const zeroLabels = warnings.zeroStockSlots
      .map((slot) => `#${slot.slotIndex + 1} ${slot.itemName}`)
      .join('、');
    stats.push({
      label: '在庫0の棚:',
      value: zeroLabels,
      wrap: true,
    });
  }

  openConfirmDialog(dialogEl, {
    title: 'このまま営業を開始しますか？',
    lines: ['販売できる在庫が用意されていない棚があります。'],
    stats,
    confirmLabel: 'このまま営業開始',
    confirmAction: 'confirm-start-day',
    variant: 'warn',
  });
}

interface ConfirmDialogOptions {
  title: string;
  lines: readonly string[];
  stats?: readonly StatRow[];
  confirmLabel: string;
  confirmAction: string;
  confirmAttrs?: Readonly<Record<string, string | number>>;
  variant?: 'danger' | 'warn' | 'pri';
}

function openConfirmDialog(
  dialogEl: HTMLDialogElement,
  options: ConfirmDialogOptions
): void {
  const linesHtml = options.lines.length
    ? `<div class="dialog-lines">${options.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>`
    : '';
  const statsHtml = options.stats?.length ? renderStatList(options.stats) : '';
  const variant = options.variant ?? 'danger';
  const extraAttrsHtml = Object.entries(options.confirmAttrs ?? {})
    .map(([attr, val]) => ` ${attr}="${escapeHtml(String(val))}"`)
    .join('');

  openModal(dialogEl, {
    titleHtml: escapeHtml(options.title),
    bodyHtml: `${linesHtml}${statsHtml}`,
    footerHtml: `<div class="dialog-confirm-actions">
      <form method="dialog" class="dialog-confirm-form">
        <button type="submit" class="btn-full" autofocus>キャンセル</button>
      </form>
      <button type="button" class="btn-${variant} btn-full" data-action="${escapeHtml(options.confirmAction)}"${extraAttrsHtml}>${escapeHtml(options.confirmLabel)}</button>
    </div>`,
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

  const canEditShelf = !isRunning || isPaused;
  const canReturn = canReturnShelfSlotToStorage(state, slotIndex);
  const currentPrice = getCurrentPrice(state, item.id);
  const escapedId = escapeHtml(item.id);
  const hasRebuild = Boolean(item.rebuild && isRebuildUnlocked(state, item.id));
  let rebuildSectionHtml = '';
  if (hasRebuild && item.rebuild) {
    const cost = getRebuildCost(state, item.id);
    const energy = getRebuildEnergyCost(state, item.id);
    const isEnReduced = (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
    const remaining = getRebuildRemainingToImprove(state, item.id);
    const hasUnknown =
      !state.disc[item.rebuild.to] ||
      (item.rebuild.mutation && !state.disc[item.rebuild.mutation.itemId]);
    const canRun = !isRunning && slot.q >= cost && state.en >= energy;
    const unknownTagHtml = hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : '';
    const remainingText = remaining > 0 ? ` ・ あと${remaining}個販売で消費-1個` : '';
    rebuildSectionHtml = renderDetailSection(
      'リビルド',
      `<div class="shelf-rebuild-box">
        <div class="rebuild-controls">
          <span class="lock-run row-actions">
            <button type="button" class="btn-sm btn-pri" data-action="shelf-rebuild" data-id="${escapedId}" data-slot="${slotIndex}" data-count="1"${canRun ? '' : ' disabled'}>リビルド（${cost}→1）</button>
            <button type="button" class="btn-sm" data-action="shelf-rebuild" data-id="${escapedId}" data-slot="${slotIndex}" data-count="all"${canRun ? '' : ' disabled'}>全リビルド</button>
          </span>
          ${unknownTagHtml}
        </div>
        <small class="rebuild-meta">消費 ${cost}個 / <span class="mono${isEnReduced ? ' is-news-down' : ''}">${energy}EN</span> / 残EN <span class="mono">${state.en}</span>${remainingText}</small>
      </div>`
    );
  }
  const rebuildDetailBtnHtml = hasRebuild
    ? `<button type="button" class="btn-pri btn-full" data-action="open-rebuild" data-id="${escapedId}">リビルド詳細</button>`
    : '';
  const autoHtml = renderAutoSupplySectionHtml(state, item, 'shelf-auto', '自動補充設定');

  openModal(dialogEl, {
    titleClass: 'dialog-title--item',
    titleHtml: `<span class="slot-num mono">#${slotIndex + 1}</span>
      ${renderItemLabel(item.id)}
      ${renderGenreBadge(item.genre)}`,
    bodyHtml: `${renderStatList([
      { label: '売値', value: `${formatNumber(currentPrice)} CR`, mono: true },
      { label: '棚在庫', value: `${formatNumber(slot.q)} 個`, mono: true, className: slot.q > 0 ? 'qty-accent' : 'qty-zero' },
      { label: '累計販売数', value: `${formatNumber(getSoldCount(state, item.id))} 個`, mono: true },
    ])}
    ${rebuildSectionHtml}
    ${autoHtml}
    <div class="menu-modal-actions">
      ${rebuildDetailBtnHtml}
      <button type="button" class="btn-full" data-action="open-dex-detail" data-id="${escapedId}"${state.disc[item.id] ? '' : ' disabled'}>図鑑詳細を見る</button>
      <button type="button" class="btn-danger btn-full" data-action="remove-slot" data-slot="${slotIndex}"${canEditShelf ? '' : ' disabled'}>${slot.q <= 0 ? '撤去' : canReturn ? '棚から外す' : '棚から外して廃棄（倉庫満杯）'}</button>
    </div>`,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.shelfMenuSlot = String(slotIndex);
      }
    },
  });
}

export function openWarehouseMenuDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  isRunning: boolean
): void {
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return;

  const qty = getInventoryCount(state, itemId);
  const rebuildBtnHtml =
    item.rebuild && isRebuildUnlocked(state, itemId)
      ? `<button type="button" class="btn-pri btn-full" data-action="open-rebuild" data-id="${escapeHtml(itemId)}">リビルド詳細</button>`
      : '';

  openModal(dialogEl, {
    titleClass: 'dialog-title--item',
    titleHtml: `${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}`,
    bodyHtml: `${renderStatList([
      {
        label: '倉庫在庫',
        value: `${formatNumber(qty)} 個`,
        mono: true,
        className: qty > 0 ? 'qty-accent' : 'qty-zero',
      },
      { label: '累計販売数', value: `${formatNumber(getSoldCount(state, itemId))} 個`, mono: true },
    ])}
    <div class="menu-modal-actions">
      ${rebuildBtnHtml}
      <button type="button" class="btn-full" data-action="open-dex-detail" data-id="${escapeHtml(itemId)}"${state.disc[itemId] ? '' : ' disabled'}>図鑑詳細を見る</button>
      <button type="button" class="btn-danger btn-full" data-action="confirm-discard-dialog" data-id="${escapeHtml(itemId)}"${isRunning ? ' disabled' : ''}>${qty <= 0 ? '撤去' : '廃棄'}</button>
    </div>`,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.warehouseMenuItemId = itemId;
      }
    },
  });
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

export function openDiscardShelfConfirmDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  slotIndex: number
): void {
  const slot = state.shelf[slotIndex];
  const item = slot?.id ? getItem(slot.id) : null;
  if (!slot || !item) return;

  openConfirmDialog(dialogEl, {
    title: '棚から外して廃棄しますか？',
    lines: ['倉庫がいっぱいのため戻せません。棚からこの商品を廃棄します。'],
    stats: [
      {
        label: '対象商品',
        valueHtml: renderItemLabel(item.id, { small: true }),
      },
      {
        label: '廃棄される在庫',
        value: `${formatNumber(slot.q)} 個`,
        mono: true,
      },
    ],
    confirmLabel: '廃棄する',
    confirmAction: 'confirm-discard-shelf-slot',
    confirmAttrs: { 'data-slot': slotIndex },
    variant: 'danger',
  });
}
