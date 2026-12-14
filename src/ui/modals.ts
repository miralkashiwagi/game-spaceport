/**
 * ネイティブ <dialog> を用いたモーダル管理（v2）。
 * showModal() + closedby="any" + <form method="dialog"> でアクセシビリティと背面スクロール防止を保証する。
 */
import {
  BUSTLE_CONFIG,
  DEBT_CONFIG,
  GATE_STAGES,
  REBUILD_CONFIG,
  SUPPLY_CONFIG,
  TP_UPGRADES,
} from '../config/balance.ts';
import { ITEMS, getItem } from '../data/registry.ts';
import {
  DEBT_DRONE_OVERDUE_LINES,
  OWNER_SCAVENGE_LINES,
  STORY_BEATS,
  getStoryBeat,
  getStorySpeaker,
} from '../data/stories.ts';
import { DEBUG_PRESETS } from '../debug/presets.ts';
import {
  canReturnShelfSlotToStorage,
  getBustle,
  getCurrentPrice,
  getDailyEnergyMax,
  getDebtDeadlineStatus,
  getDiscoveredCount,
  getEarlyRepayBonusTp,
  getEffectiveAutoBuyPrice,
  getGatePartialPayStep,
  getGateRepairProgress,
  getInventoryCount,
  getItemAnalysisProgress,
  getItemAnalyzeTp,
  getItemUseActions,
  getMutationProbability,
  getNextRebuildCostReductionBySold,
  getOwnedStockForRebuild,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessRate,
  getSoldCount,
  getTotalOwnedCount,
  getTpUpgradeCost,
  getTraderRouteLabel,
  getWarehouseItemIds,
  hasStorageSlot,
  isBustleBoomActive,
  isMarketPurchaseBlockedByDock,
  isMorningAutoUnlocked,
  isOnShelf,
  isRealtimeAutoUnlocked,
  isRebuildEnergyReduced,
  isRebuildUnlocked,
  isWholesaleUnlocked,
  type StartDayShelfWarnings,
} from '../engine/selectors.ts';
import type {
  DaySummary,
  GameState,
  InfoModalPayload,
  ItemDef,
  ItemUseKind,
  ModalStatRow,
  StoryBeatDef,
  StorySpeakerId,
} from '../types.ts';
import {
  formatMutationTargetsText,
  renderDetailSection,
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderScannerSegmentToggle,
  renderSegmentToggle,
  renderSellPriceArrow,
  renderStatList,
  type StatRow,
} from './components.ts';
import { escapeHtml, formatClock, formatNumber } from './format.ts';
import { renderSpeakerPortraitSvg } from './portraits.ts';
import {
  getItemUseEffectDescriptions,
  renderAutoSupplyControlsHtml,
  renderItemSource,
} from './renderDex.ts';
import { renderLogEntriesHtml } from './renderOps.ts';

function clearDialogContext(dialogEl: HTMLDialogElement): void {
  if (!dialogEl.dataset) return;
  delete dialogEl.dataset.dexItemId;
  delete dialogEl.dataset.shelfMenuSlot;
  delete dialogEl.dataset.warehouseMenuItemId;
  delete dialogEl.dataset.rebuildItemId;
  delete dialogEl.dataset.returnMenu;
  delete dialogEl.dataset.gateModal;
  delete dialogEl.dataset.tpModal;
  delete dialogEl.dataset.debugModal;
}

function renderReturnOrCloseFooterHtml(
  returnMenu?: string,
  closeAutofocus = true
): string | undefined {
  if (!returnMenu) return undefined;
  const autofocusAttr = closeAutofocus ? ' autofocus' : '';
  return `<div class="dialog-confirm-actions">
    <button type="button" class="btn-full" data-action="return-to-menu" data-return-menu="${escapeHtml(returnMenu)}">← メニューに戻る</button>
    <form method="dialog" class="dialog-confirm-form">
      <button type="submit" class="btn-full"${autofocusAttr}>閉じる</button>
    </form>
  </div>`;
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

function getModalIdentityKey(dialogEl: HTMLDialogElement): string | null {
  const ds = dialogEl.dataset;
  if (!ds) return null;
  const parts = [
    ds.warehouseMenuItemId ?? '',
    ds.shelfMenuSlot ?? '',
    ds.dexItemId ?? '',
    ds.rebuildItemId ?? '',
    ds.gateModal ?? '',
    ds.tpModal ?? '',
    ds.debugModal ?? '',
  ];
  if (parts.every((part) => part === '')) return null;
  return parts.join('|');
}

function openModal(dialogEl: HTMLDialogElement, options: OpenModalOptions): void {
  const wasOpen = dialogEl.open;
  const prevKey = wasOpen ? getModalIdentityKey(dialogEl) : null;
  const prevScrollTop = wasOpen
    ? (dialogEl.querySelector?.<HTMLElement>('.dialog-inner')?.scrollTop ?? 0)
    : 0;

  clearDialogContext(dialogEl);
  options.onBeforeShow?.();
  const nextKey = getModalIdentityKey(dialogEl);
  const preserveScroll = Boolean(wasOpen && prevKey !== null && prevKey === nextKey);

  dialogEl.innerHTML = renderModalFrame(options);
  showAndFocusDialog(dialogEl, options.focusOnReplace ?? false);
  if (preserveScroll) {
    const inner = dialogEl.querySelector?.<HTMLElement>('.dialog-inner');
    if (inner) {
      inner.scrollTop = prevScrollTop;
    }
  }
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
    effectivePrice < item.buyPrice
      ? `（卸割引 55%適用中 / 通常 ${formatNumber(item.buyPrice)} CR）`
      : '';
  return renderDetailSection(
    title,
    `<small class="hint">自動補充単価: <span class="mono">${formatNumber(effectivePrice)} CR/個</span>${discountHint}</small>
    ${renderAutoSupplyControlsHtml(state, item.id, idPrefix)}`
  );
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

export function renderStoryCardHtml(beat: StoryBeatDef): string {
  if (beat.dialogueLines && beat.dialogueLines.length > 0) {
    const cardsHtml = beat.dialogueLines.map((line) => renderDialogueCardHtml(line)).join('');
    return `<div class="story-dialogue-sequence">
      ${cardsHtml}
      <div class="story-hint" style="margin-top:8px">次の目安: ${escapeHtml(beat.hint)}</div>
    </div>`;
  }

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
  const hasOverdueDeducted = Boolean(summary.overdueDebtDeducted && summary.overdueDebtDeducted > 0);
  const hasOverdueInterest = Boolean(summary.overdueDebtInterest && summary.overdueDebtInterest > 0);
  const finalOverdueRemaining = summary.overdueDebtRemaining ?? state.debt;
  if (hasOverdueDeducted) {
    lines.push(
      hasOverdueInterest
        ? `延滞自動返済：-${formatNumber(summary.overdueDebtDeducted!)} CR`
        : `延滞自動返済：-${formatNumber(summary.overdueDebtDeducted!)} CR（残債 ${formatNumber(finalOverdueRemaining)} CR）`
    );
    if (summary.overdueDebtCleared) {
      lines.push('借金完済！正規ショップ認可＆星間ゲート修復プロジェクトが解禁されました。');
    }
  }
  if (hasOverdueInterest) {
    lines.push(
      `延滞利息：+${formatNumber(summary.overdueDebtInterest!)} CR（残債 ${formatNumber(finalOverdueRemaining)} CR）`
    );
  }
  for (const prod of summary.morningAutoProducers ?? []) {
    const luckyTag = prod.isLucky ? '（好調！）' : '';
    const dockTag = prod.storedToOverflow ? '（一時保管ドックへ）' : '';
    lines.push(
      `自動生産（${prod.producerName}）: ${prod.itemName} ×${formatNumber(prod.qty)}${luckyTag}${dockTag}`
    );
  }
  if (summary.salvageArrivedCount && summary.salvageArrivedCount > 0) {
    lines.push(`サルベージ帰還: 探査機 ${summary.salvageArrivedCount}件が帰還しました`);
  }
  const arrivedRoutes = summary.traderArrivedRoutes ?? [];
  if (arrivedRoutes.length > 0) {
    const routeText = arrivedRoutes.map((r) => getTraderRouteLabel(r)).join('・');
    lines.push(`定期行商入港: ${routeText} が商業区へ到着しました`);
  }
  for (const order of summary.morningAutoOrders ?? []) {
    lines.push(
      `朝補充: ${order.itemName} ×${formatNumber(order.qty)}（−${formatNumber(order.cost)} CR）`
    );
  }
  if (summary.morningAutoScavenge) {
    const scavenge = summary.morningAutoScavenge;
    const destTag =
      scavenge.destination === 'dock'
        ? '（一時保管ドックへ）'
        : scavenge.destination === 'shelf_new'
          ? '（陳列棚へ配置）'
          : '';
    lines.push(
      `ゴミ回収: ${scavenge.itemName} ×${formatNumber(scavenge.qty)}${destTag}`
    );
  }
  if (summary.boomEnded) {
    lines.push(`ブームが去りました（店の賑わい ${BUSTLE_CONFIG.bustlePostBoomValue}% から再スタート）`);
  } else if (summary.boomDaysRemaining && summary.boomDaysRemaining > 0) {
    lines.push(`🔥 ブーム継続中！（あと${summary.boomDaysRemaining}日・賑わい100%維持）`);
  }

  const hasOverduePenaltyWithDebt =
    (hasOverdueDeducted || hasOverdueInterest) &&
    !state.debtCleared &&
    state.debt > 0;
  const scavengeDialogue = summary.morningAutoScavenge
    ? {
        speaker: 'owner' as const,
        text: OWNER_SCAVENGE_LINES[Math.max(0, state.day - 1) % OWNER_SCAVENGE_LINES.length],
      }
    : undefined;
  const dialogue =
    scavengeDialogue ??
    (arrivedRoutes.length > 0
      ? {
          speaker: 'trader' as const,
          text: '港に着いたぞ！掘り出し物を揃えてあるから、市場タブを覗いていきな。',
        }
      : hasOverduePenaltyWithDebt
        ? {
            speaker: 'debtDrone' as const,
            text: DEBT_DRONE_OVERDUE_LINES[0],
          }
        : !state.debtCleared && state.debt > 0 && state.day === 2
          ? {
              speaker: 'debtDrone' as const,
              text: 'ピピッ。営業お疲れさまです。借金は1,000 CR単位でいつでも返済可能ですよ。',
            }
          : undefined);

  return {
    title: `Day ${summary.finishedDay} 営業終了`,
    stats,
    ...(lines.length > 0 ? { lines } : {}),
    ...(dialogue ? { dialogue } : {}),
  };
}

function getTopSoldItemSummary(state: GameState): string {
  let bestName = 'なし';
  let bestQty = 0;
  for (const [itemId, qty] of Object.entries(state.sold)) {
    if (qty > bestQty) {
      bestQty = qty;
      bestName = getItem(itemId)?.name ?? itemId;
    }
  }
  return bestQty > 0 ? `${bestName}（${formatNumber(bestQty)}個）` : 'なし';
}

export function renderGateContentHtml(state: GameState, isRunning: boolean): string {
  const progress = getGateRepairProgress(state);
  const disc = getDiscoveredCount(state);

  if (progress.mode === 'debt') {
    const paid = Math.max(0, DEBT_CONFIG.total - state.debt);
    const { dueDay, isOverdue, daysRemaining } = getDebtDeadlineStatus(state);
    const overduePct = Math.round(DEBT_CONFIG.overdueDeductionRate * 100);
    const interestPct = Math.round(DEBT_CONFIG.overdueInterestRate * 100);
    const interestCap = formatNumber(DEBT_CONFIG.overdueInterestDailyCap);
    const canPartial =
      !isRunning &&
      state.cr >= Math.min(DEBT_CONFIG.partialRepayStep, state.debt) &&
      state.debt > 0;
    const canAll = !isRunning && state.cr >= state.debt && state.debt > 0;
    const deadlineRow: StatRow = isOverdue
      ? {
          label: '返済期日',
          value: `期日超過中（売上${overduePct}%自動天引き＋日利${interestPct}%・上限${interestCap}CRの延滞利息）`,
          color: 'var(--err)',
          wrap: true,
        }
      : {
          label: '返済期日',
          value: `Day ${dueDay}（残り${daysRemaining}日）`,
          mono: true,
        };
    const todayBonusTp = getEarlyRepayBonusTp(state.day, dueDay);
    const maxBonusTp = DEBT_CONFIG.earlyRepayBonusTiers[0].bonusTp;
    const hintText = isOverdue
      ? `期日超過中：日次売上の${overduePct}%（1の位切り上げ）を自動天引きし、残債に毎日${interestPct}%（上限${interestCap} CR）の延滞利息が加算されます。借金を完済すると正規ショップ認可が下り、「星間ゲート修復プロジェクト」が解禁されます。`
      : `返済期日：Day ${dueDay}（残り${daysRemaining}日）。本日完済すると早期完済ボーナス（+${todayBonusTp} TP）を獲得できます（早く完済するほどボーナスが増えます／10日以上前で最大 +${maxBonusTp} TP）。完済すると正規ショップ認可が下り、「星間ゲート修復プロジェクト」が解禁されます。`;

    return `${renderDetailSection(
      '借金返済 ― 正規ショップ認可',
      `${renderGauge(paid, DEBT_CONFIG.total, '#4de2c5', `返済済 ${formatNumber(paid)} / ${formatNumber(DEBT_CONFIG.total)} CR`)}
      ${renderStatList([
        { label: '残り借金', value: `${formatNumber(state.debt)} CR`, mono: true },
        { label: '現在所持CR', value: `${formatNumber(state.cr)} CR`, mono: true },
        deadlineRow,
      ])}
      <small class="hint">${escapeHtml(hintText)}</small>`,
      { tag: 'div' }
    )}
    ${isRunning ? '<small class="hint">※ 営業中は返済手続きを行えません</small>' : ''}
    <div class="dialog-actions">
      <button type="button" class="btn-pri" data-action="repay-debt" data-all="0"${canPartial ? '' : ' disabled'}>返済 +${formatNumber(Math.min(DEBT_CONFIG.partialRepayStep, state.debt))} CR</button>
      <button type="button" class="btn-warn" data-action="repay-debt" data-all="1"${canAll ? '' : ' disabled'}>全額返済 (${formatNumber(state.debt)} CR)</button>
    </div>`;
  }

  if (progress.mode === 'complete') {
    const stage5Beat = getStoryBeat('gate_stage_5');
    const dialogueHtml = (stage5Beat.dialogueLines ?? [])
      .map((line) => renderDialogueCardHtml(line))
      .join('');

    return `${renderDetailSection(
      '星間ゲート再起動（100%）― 達成記念カード',
      `${renderGauge(100, 100, '#f472ff', 'GATE 100% — 星間航路開通！')}
      ${renderStatList([
        { label: '修復完了までの日数', value: `${formatNumber(state.clearDay ?? state.day)} 日`, mono: true },
        { label: '累計リビルド回数', value: `${formatNumber(state.totalRebuilds)} 回`, mono: true },
        { label: '一番売った看板商品', value: getTopSoldItemSummary(state), wrap: true },
        { label: '総売上', value: `${formatNumber(state.total)} CR`, mono: true },
        { label: '図鑑コンプリート', value: `${disc} / ${ITEMS.length} 種`, mono: true },
      ])}`,
      { tag: 'div' }
    )}
    ${renderDetailSection('祝賀の掛け合い', dialogueHtml, { tag: 'div' })}
    ${renderDetailSection(
      'エンドレス目標: 図鑑コンプリート',
      renderGauge(disc, ITEMS.length, '#f5c542', `図鑑達成 ${disc} / ${ITEMS.length} 種`),
      { tag: 'div' }
    )}`;
  }

  const nextStage = progress.nextStage!;
  const stagesTimelineHtml = GATE_STAGES.map((stage) => {
    const done = state.gateStage >= stage.stage;
    const isCurrent = nextStage.stage === stage.stage;
    const badge = done ? '✓ 完了' : isCurrent ? '修復目標' : '未着手';
    const cls = done
      ? 'status-chip is-auto'
      : isCurrent
        ? 'status-chip is-wholesale'
        : 'status-chip';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3px 0;font-size:11.5px;opacity:${done || isCurrent ? 1 : 0.6}">
      <span><b>${stage.repairPercent}%</b> ${escapeHtml(stage.name)}</span>
      <span class="${cls}">${badge}</span>
    </div>`;
  }).join('');

  const partialAmount = Math.min(getGatePartialPayStep(nextStage.cost), progress.remainingCredits);
  const creditsMetaHtml = progress.creditsPaid
    ? `<span class="mono" style="color:var(--accent)">${formatNumber(nextStage.cost)} CR 支払済 ✓</span>`
    : `支払済 <span class="mono">${formatNumber(progress.creditsPaidAmount)} / ${formatNumber(nextStage.cost)} CR</span>（残り <span class="mono">${formatNumber(progress.remainingCredits)} CR</span> / 所持 <span class="mono">${formatNumber(state.cr)} CR</span>）`;
  const creditsActionHtml = progress.creditsPaid
    ? '<span class="status-chip is-auto">✓ 支払済</span>'
    : partialAmount < progress.remainingCredits
      ? `<div class="gate-req-actions">
          <button type="button" class="btn-pri gate-req-btn" data-action="pay-gate-credits" data-all="0"${!isRunning && state.cr >= partialAmount ? '' : ' disabled'}>支払う +${formatNumber(partialAmount)} CR</button>
          <button type="button" class="btn-warn gate-req-btn" data-action="pay-gate-credits" data-all="1"${!isRunning && state.cr >= progress.remainingCredits ? '' : ' disabled'}>残額全払</button>
        </div>`
      : `<div class="gate-req-actions">
          <button type="button" class="btn-pri gate-req-btn" data-action="pay-gate-credits" data-all="1"${!isRunning && state.cr >= progress.remainingCredits ? '' : ' disabled'}>支払う (${formatNumber(progress.remainingCredits)} CR)</button>
        </div>`;
  const creditsRowHtml = `<div class="gate-req-row${progress.creditsPaid ? ' is-done' : ''}">
    <div class="gate-req-info">
      <div class="gate-req-title">修復費用</div>
      <div class="gate-req-meta">${creditsMetaHtml}</div>
    </div>
    ${creditsActionHtml}
  </div>`;

  const partRowsHtml = progress.parts
    .map((part) => {
      const partMetaHtml = part.deliveredComplete
        ? `<span class="mono" style="color:var(--accent)">納品済 ${formatNumber(part.delivered)} / ${formatNumber(part.required)} ✓</span>`
        : `納品 <span class="mono">${formatNumber(part.delivered)} / ${formatNumber(part.required)}</span>${part.owned > 0 ? `（所持 <span class="mono">${formatNumber(part.owned)}</span>）` : ''}`;
      const partActionHtml = part.deliveredComplete
        ? '<span class="status-chip is-auto">✓ 納品済</span>'
        : `<button type="button" class="btn-pri gate-req-btn" data-action="deliver-gate-part" data-part-index="${part.index}"${!isRunning && part.deliverable > 0 ? '' : ' disabled'}>${part.deliverable > 0 ? `納品 +${formatNumber(part.deliverable)}` : '納品'}</button>`;
      return `<div class="gate-req-row${part.deliveredComplete ? ' is-done' : ''}">
        <div class="gate-req-info">
          <div class="gate-req-title">${escapeHtml(part.label)}</div>
          <div class="gate-req-meta">${partMetaHtml}</div>
        </div>
        ${partActionHtml}
      </div>`;
    })
    .join('');

  const canRepair = !isRunning && progress.ready;
  const costSuffix = progress.creditsPaid ? '' : `（−${formatNumber(progress.remainingCredits)} CR）`;
  const actionLabel =
    nextStage.stage === 5
      ? `🚀 星間ゲート再起動${costSuffix}`
      : `🔧 ${nextStage.name} を修復${costSuffix}`;

  return `${renderDetailSection(
    `ゲート修復進捗: ${progress.pct}% → ${nextStage.repairPercent}%`,
    `${renderGauge(progress.pct, 100, '#4de2c5', `GATE ${progress.pct}%`)}
    <div style="margin-top:6px;padding:6px 8px;border:1px solid var(--line);border-radius:var(--radius-sm);background:rgba(7,13,23,0.65)">
      ${stagesTimelineHtml}
    </div>`,
    { tag: 'div' }
  )}
  ${renderDetailSection(
    `次の修復: ${nextStage.name}（${nextStage.repairPercent}%）`,
    `<div class="gate-req-list">
      ${creditsRowHtml}
      ${partRowsHtml}
    </div>
    <div class="rank-reward-main" style="margin-top:6px">解放特典: ${escapeHtml(nextStage.rewardSummary)}</div>
    <small class="hint" style="display:block;margin-top:4px">※ 費用の分割支払いとパーツの納品は別々のタイミングで行えます。パーツは1個から先に納品でき、倉庫優先で消費されます。</small>`,
    { tag: 'div' }
  )}
  ${isRunning ? '<small class="hint">※ 営業中はゲート修復手続きを行えません</small>' : ''}
  <div class="dialog-actions">
    <button type="button" class="${nextStage.stage === 5 ? 'btn-warn' : 'btn-pri'} btn-full" data-action="repair-gate"${canRepair ? '' : ' disabled'}>${escapeHtml(actionLabel)}</button>
  </div>`;
}

export function openGateDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean
): void {
  const progress = getGateRepairProgress(state);
  const title =
    progress.mode === 'debt'
      ? '借金返済 ― 正規ショップ認可'
      : progress.mode === 'complete'
        ? '星間ゲート再起動（100%）'
        : `星間ゲート修復（${progress.pct}%）`;

  openModal(dialogEl, {
    titleHtml: escapeHtml(title),
    bodyHtml: renderGateContentHtml(state, isRunning),
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.gateModal = '1';
      }
    },
  });
}

export function openTpUpgradeDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean
): void {
  const rowsHtml = TP_UPGRADES.map((upgrade) => {
    const lv = state.tpLv[upgrade.id] || 0;
    const isMax = lv >= upgrade.maxLevel;
    const cost = getTpUpgradeCost(upgrade.id, lv);
    const canUpgrade = !isRunning && !isMax && state.tp >= cost;
    const currentBonusVal =
      upgrade.id === 'techMutation'
        ? Math.round(lv * upgrade.effectPerLevel * 100)
        : lv * upgrade.effectPerLevel;
    const buttonLabel = isMax ? 'MAX' : `強化 ${formatNumber(cost)} TP`;

    return `<div class="row${canUpgrade ? ' is-affordable' : ''}">
      <div class="row-main">
        <b>${escapeHtml(upgrade.name)}</b>
        <span class="mono qty-accent">Lv${lv}/${upgrade.maxLevel}</span>
        <small style="display:block">${escapeHtml(upgrade.description)}（現在 +${currentBonusVal}${escapeHtml(upgrade.effectUnit)}）</small>
      </div>
      <span class="lock-run">
        <button type="button" class="btn-pri" data-action="upgrade-tp" data-id="${escapeHtml(upgrade.id)}"${canUpgrade ? '' : ' disabled'}>${buttonLabel}</button>
      </span>
    </div>`;
  }).join('');

  openModal(dialogEl, {
    titleHtml: 'TP恒久強化（技術ポイント）',
    bodyHtml: `<div class="dialog-stats" style="margin-top:0">
      <div class="dialog-stat-row">
        <span>現在の所持TP</span>
        <b class="mono qty-accent">${formatNumber(state.tp)} TP</b>
      </div>
    </div>
    <small class="hint" style="display:block;margin-bottom:8px">武具・機器・変異品を倉庫で「解析」するとTPを獲得できます。</small>
    <div class="tp-upgrade-list">${rowsHtml}</div>
    ${isRunning ? '<small class="hint" style="display:block;margin-top:6px">※ 営業中は強化を行えません</small>' : ''}`,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.tpModal = '1';
      }
    },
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
  isRunning: boolean,
  returnMenu?: string
): void {
  const item = ITEMS.find((candidate) => candidate.id === itemId);
  if (!item?.rebuild) {
    clearDialogContext(dialogEl);
    return;
  }
  const count = getOwnedStockForRebuild(state, itemId);
  const cost = getRebuildCost(state, itemId);
  const energy = getRebuildEnergyCost(state, itemId);
  const successRate = getRebuildSuccessRate(state, itemId);
  const isEnReduced = isRebuildEnergyReduced(state);
  const nextReduction = getNextRebuildCostReductionBySold(state, itemId);

  const normal = ITEMS.find((candidate) => candidate.id === item.rebuild!.to);
  const normalKnown = Boolean(normal && state.disc[normal.id]);
  const normalText = normalKnown && normal ? normal.name : '？？？';

  const mutIds = item.rebuild.mutationIds ?? [];
  const hasMutation = mutIds.length > 0;
  const mutationRate = hasMutation ? (getMutationProbability(state, itemId) * 100).toFixed(1) : '0.0';
  const mutTargetsText = formatMutationTargetsText(state, item);

  const topStats: StatRow[] = [
    { label: '現在所持数', value: `${formatNumber(count)} 個`, mono: true },
    { label: '1回あたり消費', value: `${cost} 個`, mono: true },
  ];
  if (nextReduction) {
    topStats.push({
      label: `消費${nextReduction.nextCost}個化まで`,
      value: `あと ${formatNumber(nextReduction.remainingSold)} 個販売`,
      mono: true,
    });
  }
  topStats.push(
    {
      label: '消費EN / 回',
      value: `${energy} EN`,
      mono: true,
      className: isEnReduced ? 'is-news-down' : undefined,
    },
    { label: '現在の残EN', value: `${state.en} EN`, mono: true },
    {
      label: 'リビルド成功率',
      value: `${successRate}%`,
      mono: true,
      color: successRate >= 90 ? 'var(--accent)' : successRate < 50 ? 'var(--warn)' : undefined,
    }
  );
  if (state.dayMedBuff) {
    topStats.push({ label: '当日薬品バフ', value: state.dayMedBuff.itemName, wrap: true });
  }

  const previewRows: StatRow[] = [{ label: '通常成果物', value: `${normalText} ×1` }];
  if (hasMutation) {
    previewRows.push(
      { label: '変異枠', value: mutTargetsText, wrap: true },
      { label: '変異発生率', value: `${mutationRate}%`, mono: true }
    );
  } else {
    previewRows.push({ label: '変異', value: '変異なし' });
  }

  const byproductTierLabel =
    item.rebuild.difficulty <= REBUILD_CONFIG.failByproductLowDifficultyMax
      ? '同ジャンル G系基礎品 ×1'
      : '同ジャンル G系中位品 ×1';
  previewRows.push({ label: '失敗時生成（G系副産物）', value: byproductTierLabel });

  const canRun = !isRunning && count >= cost && state.en >= energy;
  const scannerToggleHtml = renderScannerSegmentToggle(state, 'rebuild-scanner-toggle');

  openModal(dialogEl, {
    titleHtml: `${escapeHtml(item.name)} — リビルド詳細`,
    bodyHtml: `${renderStatList(topStats)}
      ${renderDetailSection(
        '成果物プレビュー',
        `${scannerToggleHtml}${renderStatList(previewRows)}
        <small class="hint">※ 失敗しても素材とENを消費し、G系副産物が生成されます（倉庫満杯時は一時保管ドックへ）。</small>`
      )}
      <div class="dialog-actions">
        <button type="button" class="btn-pri" data-action="rebuild-dialog-run" data-id="${escapeHtml(itemId)}" data-count="1"${canRun ? '' : ' disabled'}>リビルド（${cost}→1）</button>
        <button type="button" data-action="rebuild-dialog-run" data-id="${escapeHtml(itemId)}" data-count="all"${canRun ? '' : ' disabled'}>全リビルド</button>
      </div>`,
    footerHtml: renderReturnOrCloseFooterHtml(returnMenu, true),
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.rebuildItemId = itemId;
        if (returnMenu) {
          dialogEl.dataset.returnMenu = returnMenu;
        }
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

  const candidates = getWarehouseItemIds(state)
    .filter((id) => !isOnShelf(state, id))
    .map((id) => getItem(id))
    .filter((item): item is ItemDef => Boolean(item));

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
          const remain = SUPPLY_CONFIG.rebuildUnlockSold - getSoldCount(state, item.id);
          rebuildChipHtml =
            remain > 0
              ? `<span class="status-chip is-rebuild-locked">リビルドあと${remain}個</span>`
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
  isRunning: boolean,
  returnMenu?: string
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

  const marketPriceText =
    item.source === 'shop' && item.buyPrice > 0 ? `${formatNumber(item.buyPrice)} CR` : '—';
  const wholesalePriceText =
    item.wholesalePrice > 0 ? `${formatNumber(item.wholesalePrice)} CR` : '—';
  const effectiveAutoPrice = getEffectiveAutoBuyPrice(state, itemId);
  const autoBuyPriceText =
    item.buyPrice > 0
      ? effectiveAutoPrice < item.buyPrice
        ? `${formatNumber(effectiveAutoPrice)} CR（卸割引適用）`
        : `${formatNumber(effectiveAutoPrice)} CR`
      : '—';

  const analysis = getItemAnalysisProgress(state, itemId);
  const analysisSectionHtml = renderDetailSection(
    '解析進捗（30 / 60 / 150 / 300）',
    `${renderGauge(
      analysis.current,
      analysis.target,
      '#f5c542',
      analysis.completed
        ? '★ 解析完了（卸解放）'
        : `解析 ${formatNumber(analysis.current)} / ${formatNumber(analysis.target)}`
    )}
    ${renderStatList([{ label: '次の解放目標', value: analysis.nextGoal }])}`
  );

  const useDescs = getItemUseEffectDescriptions(item);
  const useSectionHtml =
    useDescs.length > 0
      ? renderDetailSection(
          '「使う」効果',
          `<div class="dialog-lines">${useDescs.map((d) => `<p style="margin:3px 0;font-size:12.5px">${escapeHtml(d)}</p>`).join('')}</div>`
        )
      : '';

  let rebuildSectionHtml = '';
  if (item.rebuild) {
    const rebuildUnlocked = isRebuildUnlocked(state, itemId);
    const rebuildStatusText = rebuildUnlocked
      ? '解放済み'
      : `あと ${formatNumber(Math.max(0, SUPPLY_CONFIG.rebuildUnlockSold - sold))} 個販売で解放`;
    const normalTarget = getItem(item.rebuild.to);
    const normalKnown = Boolean(normalTarget && state.disc[normalTarget.id]);
    const normalName = normalKnown && normalTarget ? normalTarget.name : '？？？';
    const mutTargetsText = formatMutationTargetsText(state, item);

    const rebuildRows: StatRow[] = [
      { label: 'リビルド解放', value: rebuildStatusText, mono: true },
      { label: '加工難度', value: `Lv.${item.rebuild.difficulty}`, mono: true },
    ];
    if (rebuildUnlocked) {
      rebuildRows.push(
        { label: '消費個数', value: `${formatNumber(getRebuildCost(state, itemId))} 個`, mono: true },
        { label: '現在成功率', value: `${getRebuildSuccessRate(state, itemId)}%`, mono: true }
      );
    }
    rebuildRows.push(
      { label: '通常成果物', value: normalName },
      { label: '変異枠', value: mutTargetsText, wrap: true }
    );

    rebuildSectionHtml = renderDetailSection('リビルド情報', renderStatList(rebuildRows));
  }

  const autoSectionHtml = renderAutoSupplySectionHtml(state, item, 'dex-auto', '自動補充');

  let wholesaleSectionHtml = '';
  if (isWholesaleUnlocked(state, itemId)) {
    const dockLocked = isMarketPurchaseBlockedByDock(state, itemId);
    const quantities = [50, 100] as const;
    const buttonsHtml = quantities
      .map((qty) => {
        const totalCost = item.wholesalePrice * qty;
        const disabled = isRunning || dockLocked || state.cr < totalCost;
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
      ${dockLocked ? '<small class="hint" style="color:var(--warn)">※ 一時保管ドックの未回収品を先に片付けてください（陳列棚・倉庫にある商品は購入可）</small>' : ''}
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
      { label: '市場仕入値', value: marketPriceText, mono: true },
      { label: '卸単価（55%）', value: wholesalePriceText, mono: true },
      { label: '自動補充単価', value: autoBuyPriceText, mono: true },
    ])
  );

  openModal(dialogEl, {
    titleClass: 'dialog-title--item',
    titleHtml: `${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}`,
    bodyHtml: `${topStatsHtml}
      ${priceSectionHtml}
      ${useSectionHtml}
      ${analysisSectionHtml}
      ${rebuildSectionHtml}
      ${autoSectionHtml}
      ${wholesaleSectionHtml}`,
    footerHtml: renderReturnOrCloseFooterHtml(returnMenu, false),
    closeAutofocus: false,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.dexItemId = itemId;
        if (returnMenu) {
          dialogEl.dataset.returnMenu = returnMenu;
        }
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
  returnMenu?: string;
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
  const cancelControlHtml = options.returnMenu
    ? `<button type="button" class="btn-full" data-action="return-to-menu" data-return-menu="${escapeHtml(options.returnMenu)}" autofocus>キャンセル</button>`
    : `<form method="dialog" class="dialog-confirm-form">
        <button type="submit" class="btn-full" autofocus>キャンセル</button>
      </form>`;

  openModal(dialogEl, {
    titleHtml: escapeHtml(options.title),
    bodyHtml: `${linesHtml}${statsHtml}`,
    footerHtml: `<div class="dialog-confirm-actions">
      ${cancelControlHtml}
      <button type="button" class="btn-${variant} btn-full" data-action="${escapeHtml(options.confirmAction)}"${extraAttrsHtml}>${escapeHtml(options.confirmLabel)}</button>
    </div>`,
    onBeforeShow: () => {
      if (dialogEl.dataset && options.returnMenu) {
        dialogEl.dataset.returnMenu = options.returnMenu;
      }
    },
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
      { label: 'ファイル名', value: fileName, wrap: true },
      { label: '進行日数', value: `${formatNumber(importedState.day)} 日目`, mono: true },
      { label: '所持金', value: `${formatNumber(importedState.cr)} CR`, mono: true },
    ],
    confirmLabel: '置き換える',
    confirmAction: 'confirm-import-save',
    variant: 'danger',
  });
}

function renderUseMenuButtonsHtml(
  state: GameState,
  item: ItemDef,
  isRunning: boolean
): string {
  if (getTotalOwnedCount(state, item.id) < 1) return '';
  const actions = getItemUseActions(state, item.id);
  if (actions.length === 0) return '';

  const buttons = actions
    .map((kind: ItemUseKind) => {
      let label = '';
      let disabled = isRunning;
      switch (kind) {
        case 'charge_en': {
          if (state.en >= getDailyEnergyMax(state)) {
            label = '⚡ リアクター給電（すでにEN MAX）';
            disabled = true;
          } else {
            const effect = item.useEffect;
            let detail = '';
            if (effect?.kind === 'charge_en') {
              if (effect.fullEn) {
                detail = effect.nextDayMaxEnBonus
                  ? `EN全回復 + 翌日上限+${effect.nextDayMaxEnBonus}`
                  : 'EN全回復';
              } else {
                detail = effect.nextDayMaxEnBonus
                  ? `+${effect.enAmount ?? 0} EN + 翌日上限+${effect.nextDayMaxEnBonus}`
                  : `+${effect.enAmount ?? 0} EN`;
              }
            }
            label = detail ? `⚡ リアクター給電に使う (${detail})` : '⚡ リアクター給電に使う';
          }
          break;
        }
        case 'boost_buzz':
          if (isBustleBoomActive(state)) {
            label = '🍽 店頭振る舞い（すでにブーム中）';
            disabled = true;
          } else {
            const effect = item.useEffect;
            const detail =
              effect?.kind === 'boost_buzz'
                ? effect.maxBuzz
                  ? '賑わいMAX'
                  : `賑わい +${effect.buzzAmount ?? 0}%`
                : '';
            label = detail ? `🍽 店頭振る舞いに使う (${detail})` : '🍽 店頭振る舞いに使う';
          }
          break;
        case 'tune_success': {
          const effect = item.useEffect;
          let detail = '';
          if (effect?.kind === 'tune_success') {
            if (effect.guaranteeSuccess) {
              detail = '当日成功率100%';
            } else if (effect.enCostMultiplier !== undefined && effect.enCostMultiplier < 1) {
              detail = `消費EN ${Math.round(effect.enCostMultiplier * 100)}%`;
            } else {
              detail = `成功率 +${effect.successBonus ?? 0}%`;
            }
          }
          label = detail ? `🧪 工房チューニングに使う (${detail})` : '🧪 工房チューニングに使う';
          break;
        }
        case 'analyze_tp':
          label = `🔬 技術解析する (+${getItemAnalyzeTp(item.id)} TP)`;
          break;
      }
      return `<button type="button" class="btn-full" data-action="use-item" data-id="${escapeHtml(item.id)}" data-use-kind="${kind}"${disabled ? ' disabled' : ''}>${escapeHtml(label)}</button>`;
    })
    .join('');

  const statusParts: string[] = [];
  if (actions.includes('charge_en')) {
    statusParts.push(`現在EN <span class="mono">${state.en} / ${getDailyEnergyMax(state)}</span>`);
  }
  if (actions.includes('boost_buzz')) {
    const bustleText = isBustleBoomActive(state)
      ? '100%（ブーム中）'
      : `${Math.round(getBustle(state))}%`;
    statusParts.push(`現在の賑わい <span class="mono">${bustleText}</span>`);
  }
  const statusHtml =
    statusParts.length > 0
      ? `<div class="use-menu-status">${statusParts.join('<span class="use-menu-status-sep" aria-hidden="true"> / </span>')}</div>`
      : '';

  return renderDetailSection(
    '「使う」アクション',
    `${statusHtml}<div class="menu-modal-actions" style="margin-top:4px">${buttons}</div>`
  );
}

interface ItemMenuDialogParams {
  readonly source: 'shelf' | 'warehouse';
  readonly slotIndex?: number;
  readonly item: ItemDef;
  readonly qty: number;
  readonly isRunning: boolean;
  readonly isPaused: boolean;
}

function openItemMenuDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  params: ItemMenuDialogParams
): void {
  const { source, slotIndex, item, qty, isRunning, isPaused } = params;
  const isShelf = source === 'shelf';
  const canEditShelf = !isRunning || isPaused;
  const currentPrice = getCurrentPrice(state, item.id);
  const priceArrow = renderSellPriceArrow(currentPrice, item.sellPrice);
  const escapedId = escapeHtml(item.id);
  const sold = getSoldCount(state, item.id);
  const analysis = getItemAnalysisProgress(state, item.id);
  const returnMenu = isShelf ? `shelf:${slotIndex ?? 0}` : `warehouse:${item.id}`;
  const escapedReturnMenu = escapeHtml(returnMenu);

  const titlePrefix = isShelf
    ? `<span class="slot-num mono">#${(slotIndex ?? 0) + 1}</span> `
    : '';
  const titleHtml = `${titlePrefix}${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}`;

  const statsHtml = renderStatList([
    {
      label: '売値',
      valueHtml: `${formatNumber(currentPrice)} CR${priceArrow}`,
      mono: true,
    },
    {
      label: isShelf ? '棚在庫' : '倉庫在庫',
      value: `${formatNumber(qty)} 個`,
      mono: true,
      className: qty > 0 ? 'qty-accent' : 'qty-zero',
    },
    { label: '累計販売数', value: `${formatNumber(sold)} 個`, mono: true },
    { label: '次の販売解放目安', value: analysis.nextGoal, wrap: true },
  ]);

  const useSectionHtml = renderUseMenuButtonsHtml(state, item, isRunning);

  let rebuildSectionHtml = '';
  if (item.rebuild && isRebuildUnlocked(state, item.id)) {
    const cost = getRebuildCost(state, item.id);
    const energy = getRebuildEnergyCost(state, item.id);
    const successRate = getRebuildSuccessRate(state, item.id);
    const isEnReduced = isRebuildEnergyReduced(state);
    const nextReduction = getNextRebuildCostReductionBySold(state, item.id);
    const mutIds = item.rebuild.mutationIds ?? [];
    const hasUnknown =
      !state.disc[item.rebuild.to] || mutIds.some((mutId) => !state.disc[mutId]);
    const canRun = !isRunning && qty >= cost && state.en >= energy;
    const unknownTagHtml = hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : '';
    const remainingText = nextReduction
      ? ` ・ あと${formatNumber(nextReduction.remainingSold)}個販売で消費${nextReduction.nextCost}個化`
      : '';
    const rebuildAttrs = isShelf
      ? `data-action="shelf-rebuild" data-id="${escapedId}" data-slot="${slotIndex ?? 0}"`
      : `data-action="warehouse-menu-rebuild" data-id="${escapedId}"`;

    rebuildSectionHtml = renderDetailSection(
      'リビルド',
      `<div class="shelf-rebuild-box">
        <div class="rebuild-controls">
          <span class="lock-run row-actions">
            <button type="button" class="btn-sm btn-pri" ${rebuildAttrs} data-count="1"${canRun ? '' : ' disabled'}>リビルド（${cost}→1）</button>
            <button type="button" class="btn-sm" ${rebuildAttrs} data-count="all"${canRun ? '' : ' disabled'}>全リビルド</button>
          </span>
          ${unknownTagHtml}
        </div>
        <small class="rebuild-meta">消費 ${cost}個 / <span class="mono${isEnReduced ? ' is-news-down' : ''}">${energy}EN</span> / 残EN <span class="mono">${state.en}</span> / 成功率 <span class="mono">${successRate}%</span>${remainingText}</small>
      </div>
      <button type="button" class="btn-full shelf-rebuild-detail-btn" data-action="open-rebuild" data-id="${escapedId}" data-return-menu="${escapedReturnMenu}">リビルド詳細（成果物・確率）</button>`
    );
  }

  const autoPrefix = isShelf ? 'shelf-auto' : 'warehouse-auto';
  const autoHtml = renderAutoSupplySectionHtml(state, item, autoPrefix, '自動補充設定');
  const shelfLockHtml = !isShelf
    ? `<div class="warehouse-shelf-lock-box">
        ${renderSegmentToggle({
          labelHtml:
            '自動棚出ししない<small class="hint">ONでドローンの自動編成・補充から除外</small>',
          ariaLabel: '自動棚出ししない',
          action: 'toggle-auto-shelf-lock',
          enabled: Boolean(state.autoShelfLock?.[item.id]),
          attrs: { 'data-id': item.id },
          className: 'warehouse-shelf-lock-toggle',
        })}
      </div>`
    : '';

  const placementBtnHtml = isShelf
    ? `<button type="button" class="btn-full" data-action="shelf-menu-pick" data-slot="${slotIndex ?? 0}"${canEditShelf ? '' : ' disabled'}>商品を変更</button>`
    : `<button type="button" class="btn-full" data-action="warehouse-menu-stock" data-id="${escapedId}"${canEditShelf ? '' : ' disabled'}>${state.shelf.some((slot) => !slot.id) ? '棚に陳列' : '棚と入れ替え'}</button>`;

  let dangerBtnHtml = '';
  if (isShelf) {
    const resolvedSlot = slotIndex ?? 0;
    const canReturn = canReturnShelfSlotToStorage(state, resolvedSlot);
    const removeLabel =
      qty <= 0 ? '撤去' : canReturn ? '棚から外す' : '棚から外して廃棄（倉庫満杯）';
    dangerBtnHtml = `<button type="button" class="btn-danger btn-full" data-action="remove-slot" data-slot="${resolvedSlot}" data-return-menu="${escapedReturnMenu}"${canEditShelf ? '' : ' disabled'}>${removeLabel}</button>`;
  } else {
    dangerBtnHtml = `<button type="button" class="btn-danger btn-full" data-action="confirm-discard-dialog" data-id="${escapedId}" data-return-menu="${escapedReturnMenu}"${isRunning ? ' disabled' : ''}>${qty <= 0 ? '撤去' : '廃棄'}</button>`;
  }

  openModal(dialogEl, {
    titleClass: 'dialog-title--item',
    titleHtml,
    bodyHtml: `${statsHtml}
    ${useSectionHtml}
    ${rebuildSectionHtml}
    ${autoHtml}
    ${shelfLockHtml}
    <div class="menu-modal-actions">
      <button type="button" class="btn-full" data-action="open-dex-detail" data-id="${escapedId}" data-return-menu="${escapedReturnMenu}"${state.disc[item.id] ? '' : ' disabled'}>図鑑詳細を見る</button>
      ${placementBtnHtml}
      ${dangerBtnHtml}
    </div>`,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        if (isShelf) {
          dialogEl.dataset.shelfMenuSlot = String(slotIndex ?? 0);
        } else {
          dialogEl.dataset.warehouseMenuItemId = item.id;
        }
      }
    },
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

  openItemMenuDialog(dialogEl, state, {
    source: 'shelf',
    slotIndex,
    item,
    qty: slot.q,
    isRunning,
    isPaused,
  });
}

export function openWarehouseMenuDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  isRunning: boolean,
  isPaused = false
): void {
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return;

  openItemMenuDialog(dialogEl, state, {
    source: 'warehouse',
    item,
    qty: getInventoryCount(state, itemId),
    isRunning,
    isPaused,
  });
}

export function openDiscardInventoryConfirmDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  returnMenu?: string
): void {
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return;
  const qty = getInventoryCount(state, itemId);

  openConfirmDialog(dialogEl, {
    title: '商品を廃棄しますか？',
    lines: ['倉庫からこの商品の枠と在庫を削除します。'],
    stats: [
      { label: '対象商品', valueHtml: renderItemLabel(item.id, { small: true }) },
      { label: '廃棄される在庫', value: `${formatNumber(qty)} 個`, mono: true },
    ],
    confirmLabel: '廃棄する',
    confirmAction: 'confirm-discard-item',
    confirmAttrs: { 'data-id': itemId },
    variant: 'danger',
    returnMenu,
  });
}

export function openDiscardShelfConfirmDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  slotIndex: number,
  returnMenu?: string
): void {
  const slot = state.shelf[slotIndex];
  const item = slot?.id ? getItem(slot.id) : null;
  if (!slot || !item) return;

  openConfirmDialog(dialogEl, {
    title: '棚から外して廃棄しますか？',
    lines: ['倉庫がいっぱいのため戻せません。棚からこの商品を廃棄します。'],
    stats: [
      { label: '対象商品', valueHtml: renderItemLabel(item.id, { small: true }) },
      { label: '廃棄される在庫', value: `${formatNumber(slot.q)} 個`, mono: true },
    ],
    confirmLabel: '廃棄する',
    confirmAction: 'confirm-discard-shelf-slot',
    confirmAttrs: { 'data-slot': slotIndex },
    variant: 'danger',
    returnMenu,
  });
}

export function openDebugDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  memoryOnly: boolean
): void {
  const maxEn = getDailyEnergyMax(state);
  const bustle = Math.round(getBustle(state));
  const phaseLabel =
    !state.debtCleared && state.debt > 0
      ? `借金返済中（残 ${formatNumber(state.debt)} CR）`
      : state.gateStage >= 5
        ? 'クリア後（GATE 100%）'
        : `ゲート修復 ${state.gateStage * 20}%（Stage ${state.gateStage}/5）`;

  const statusBannerHtml = `<div class="debug-save-status ${memoryOnly ? 'is-memory-only' : 'is-persistent'}">
    ${
      memoryOnly
        ? '保存OFF（メモリ専用動作中）：既存セーブデータを保護しています'
        : '通常保存中：いずれかのデバッグ操作を実行すると自動で保存OFFに切り替わります'
    }
  </div>`;

  const currentStatsHtml = renderStatList([
    { label: '進行状況', value: `Day ${formatNumber(state.day)} / ${phaseLabel}`, wrap: true },
    { label: '所持CR / TP', value: `${formatNumber(state.cr)} CR / ${formatNumber(state.tp)} TP`, mono: true },
    {
      label: 'EN / 賑わい',
      value: `${state.en}/${maxEn} EN / ${bustle}%${isBustleBoomActive(state) ? ` (ブーム残${state.boomDaysLeft}日)` : ''}`,
      mono: true,
    },
  ]);

  const presetsHtml = DEBUG_PRESETS.map(
    (preset) => `<button type="button" class="debug-preset-btn" data-action="debug-apply-preset" data-preset="${escapeHtml(preset.id)}">
      <span class="debug-preset-title">${escapeHtml(preset.label)}</span>
      <small class="debug-preset-desc">${escapeHtml(preset.summary)}</small>
    </button>`
  ).join('');

  let milestoneLabel = '';
  let milestoneDisabled = false;
  if (!state.debtCleared && state.debt > 0) {
    milestoneLabel = `借金完済用の資金を付与（残 ${formatNumber(state.debt)} CR）`;
  } else if (state.gateStage < 5) {
    const nextStage = state.gateStage + 1;
    milestoneLabel = `次段階（Stage ${nextStage} / ${nextStage * 20}%）のゲート修復パーツ＆資金を付与`;
  } else {
    milestoneLabel = 'ゲート修復 100% 完了済み';
    milestoneDisabled = true;
  }

  const bodyHtml = `${statusBannerHtml}
    ${currentStatsHtml}
    ${renderDetailSection(
      'フェーズプリセット',
      `<div class="debug-preset-grid">${presetsHtml}</div>`,
      { tag: 'div' }
    )}
    ${renderDetailSection(
      '進行ショートカット',
      `<button type="button" class="btn-pri btn-full" data-action="debug-prepare-milestone"${milestoneDisabled ? ' disabled' : ''}>${escapeHtml(milestoneLabel)}</button>
      <small class="hint">※ 実行後は「借金返済」または「ゲート修復」ボタンが即座に実行可能になります</small>`,
      { tag: 'div' }
    )}
    ${renderDetailSection(
      'リソース操作',
      `<div class="debug-action-grid">
        <button type="button" class="btn-sm" data-action="debug-add-cr" data-amount="10000">+10,000 CR</button>
        <button type="button" class="btn-sm" data-action="debug-add-cr" data-amount="100000">+100,000 CR</button>
        <button type="button" class="btn-sm" data-action="debug-add-cr" data-amount="1000000">+1,000,000 CR</button>
        <button type="button" class="btn-sm" data-action="debug-add-tp" data-amount="100">+100 TP</button>
        <button type="button" class="btn-sm" data-action="debug-add-tp" data-amount="1000">+1,000 TP</button>
        <button type="button" class="btn-sm" data-action="debug-restore-en">EN全回復</button>
        <button type="button" class="btn-sm btn-warn" data-action="debug-max-bustle">賑わいMAX</button>
      </div>`,
      { tag: 'div' }
    )}`;

  openModal(dialogEl, {
    titleHtml: '🛠 デバッグツール',
    bodyHtml,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.debugModal = '1';
      }
    },
  });
}
