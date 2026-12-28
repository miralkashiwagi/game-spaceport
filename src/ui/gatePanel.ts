/**
 * 借金返済・星間ゲート修復・おまけ目標（大宴会）パネルの共通描画ロジック。
 * 設備タブ右ペインとゲート修復モーダルの両方から参照される。
 */
import { BONUS_BANQUET_CONFIG, GATE_STAGES } from '../config/balance.ts';
import { ITEMS, getItem } from '../data/registry.ts';
import { getStoryBeat } from '../data/stories.ts';
import {
  buildGateCompleteStats,
  getBonusBanquetProgress,
  getDebtRepaySummary,
  getDiscoveredCount,
  getGatePartialPayStep,
  getGateRepairProgress,
  getTotalOwnedCount,
  type GatePartStatus,
} from '../engine/selectors.ts';
import type { GameState } from '../types.ts';
import {
  renderDetailSection,
  renderDialogueCardHtml,
  renderGauge,
  renderItemLabel,
  renderStatList,
  type StatRow,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export interface GateDialogFeedback {
  readonly kind: 'credits' | 'part' | 'debt' | 'banquetCredits' | 'banquetItem';
  readonly partIndex?: number;
  readonly itemId?: string;
  readonly badgeText: string;
  readonly completed: boolean;
  readonly stageReadyNow?: boolean;
}

let pendingGateFeedback: GateDialogFeedback | null = null;

export function setPendingGateFeedback(feedback: GateDialogFeedback): void {
  pendingGateFeedback = feedback;
}

export function consumePendingGateFeedback(): GateDialogFeedback | null {
  const current = pendingGateFeedback;
  pendingGateFeedback = null;
  return current;
}

export function clearPendingGateFeedback(): void {
  pendingGateFeedback = null;
}

export function getGatePanelTitle(state: GameState): string {
  const progress = getGateRepairProgress(state);
  if (progress.mode === 'debt') {
    return '借金返済 ― 正規ショップ認可';
  }
  if (progress.mode === 'complete') {
    return '星間ゲート再起動（100%）';
  }
  return `星間ゲート修復（${progress.pct}%）`;
}

interface CreditsRequirementRowParams {
  readonly title: string;
  readonly paidAmount: number;
  readonly requiredAmount: number;
  readonly remainingAmount: number;
  readonly partialAmount: number;
  readonly paid: boolean;
  readonly currentCredits: number;
  readonly action: 'pay-gate-credits' | 'pay-bonus-banquet';
  readonly isRunning: boolean;
  readonly isUpdated: boolean;
  readonly feedback?: GateDialogFeedback;
}

function renderCreditsRequirementRowHtml(params: CreditsRequirementRowParams): string {
  const {
    title,
    paidAmount,
    requiredAmount,
    remainingAmount,
    partialAmount,
    paid,
    currentCredits,
    action,
    isRunning,
    isUpdated,
    feedback,
  } = params;
  const pct = requiredAmount > 0 ? Math.min(100, (paidAmount / requiredAmount) * 100) : 100;
  const rowClasses = [
    'gate-req-row',
    'gate-req-row--credits',
    paid ? 'is-done' : '',
    isUpdated ? 'is-just-updated' : '',
    isUpdated && feedback?.completed ? 'is-just-completed' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const deltaHtml =
    isUpdated && feedback
      ? `<span class="gate-req-delta${feedback.completed ? ' is-complete' : ''}">${escapeHtml(feedback.badgeText)}</span>`
      : '';
  const metaHtml = paid
    ? `<span class="gate-req-done">${formatNumber(requiredAmount)} / ${formatNumber(requiredAmount)} CR ✓</span>`
    : `<span class="gate-req-progress">${formatNumber(paidAmount)} / ${formatNumber(requiredAmount)} CR</span><span class="gate-req-owned">所持 ${formatNumber(currentCredits)} CR</span>`;
  const actionHtml = paid
    ? '<div class="gate-req-done-bar">✓ 支払済</div>'
    : partialAmount < remainingAmount
      ? `<button type="button" class="btn-pri gate-req-btn" data-action="${action}" data-all="0"${!isRunning && currentCredits >= partialAmount ? '' : ' disabled'}>支払う +${formatNumber(partialAmount)} CR</button>
          <button type="button" class="btn-warn gate-req-btn" data-action="${action}" data-all="1"${!isRunning && currentCredits >= remainingAmount ? '' : ' disabled'}>残額全払</button>`
      : `<button type="button" class="btn-pri gate-req-btn gate-req-btn--full" data-action="${action}" data-all="1"${!isRunning && currentCredits >= remainingAmount ? '' : ' disabled'}>支払う (${formatNumber(remainingAmount)} CR)</button>`;

  return `<div class="${rowClasses}">
    <div class="gate-req-title-row"><div class="gate-req-title">${escapeHtml(title)}</div>${deltaHtml}</div>
    <div class="gate-req-meta gate-req-meta--credits">${metaHtml}</div>
    <div class="gate-req-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
    <div class="gate-req-actions">${actionHtml}</div>
  </div>`;
}

interface PartRequirementRowParams {
  readonly titleHtml: string;
  readonly titleExtraHtml?: string;
  readonly delivered: number;
  readonly required: number;
  readonly owned: number;
  readonly completed: boolean;
  readonly deliverableQty: number;
  readonly actionAttrsHtml: string;
  readonly isRunning: boolean;
  readonly isUpdated: boolean;
  readonly feedback?: GateDialogFeedback;
  readonly hidePendingAction?: boolean;
  readonly candidatesHtml?: string;
}

function renderPartRequirementRowHtml(params: PartRequirementRowParams): string {
  const {
    titleHtml,
    titleExtraHtml = '',
    delivered,
    required,
    owned,
    completed,
    deliverableQty,
    actionAttrsHtml,
    isRunning,
    isUpdated,
    feedback,
    hidePendingAction = false,
    candidatesHtml = '',
  } = params;
  const deltaHtml =
    isUpdated && feedback
      ? `<span class="gate-req-delta${feedback.completed ? ' is-complete' : ''}">${escapeHtml(feedback.badgeText)}</span>`
      : '';
  const metaHtml = completed
    ? `<span class="gate-req-done">${formatNumber(delivered)} / ${formatNumber(required)} ✓</span>${deltaHtml}`
    : `${formatNumber(delivered)} / ${formatNumber(required)}${owned > 0 ? `<span class="gate-req-owned">所持 ${formatNumber(owned)}</span>` : ''}${deltaHtml}`;
  const actionHtml = completed
    ? '<span class="gate-req-done-bar gate-req-done-bar--compact">✓ 納品済</span>'
    : hidePendingAction
      ? ''
      : `<button type="button" class="btn-pri gate-req-btn" ${actionAttrsHtml}${!isRunning && deliverableQty > 0 ? '' : ' disabled'}>${deliverableQty > 0 ? `納品 +${formatNumber(deliverableQty)}` : '納品'}</button>`;
  const pct = required > 0 ? Math.min(100, (delivered / required) * 100) : 100;
  const rowClasses = [
    'gate-req-row',
    'gate-req-row--part',
    completed ? 'is-done' : '',
    isUpdated ? 'is-just-updated' : '',
    isUpdated && feedback?.completed ? 'is-just-completed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `<div class="${rowClasses}">
    <div class="gate-req-head">
      <div class="gate-req-info">
        <div class="gate-req-title-row">
          ${titleHtml}
          ${titleExtraHtml}
        </div>
        <div class="gate-req-meta gate-req-meta--part">${metaHtml}</div>
      </div>
      <div class="gate-req-action-slot">${actionHtml}</div>
    </div>
    <div class="gate-req-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
    ${candidatesHtml}
  </div>`;
}

function renderCategoryPartCandidatesHtml(
  state: GameState,
  part: GatePartStatus,
  isRunning: boolean
): string {
  if (part.requirement.kind !== 'category' || part.deliveredComplete) {
    return '';
  }

  const candidateRows = part.matchingItemIds
    .flatMap((id) => {
      const owned = getTotalOwnedCount(state, id);
      if (owned <= 0) return [];
      const item = getItem(id);
      if (!item) return [];
      const maxQty = Math.min(owned, part.remaining);
      const disabledAttr = isRunning ? ' disabled' : '';
      const escapedId = escapeHtml(id);
      const buttonsHtml =
        maxQty > 1
          ? `<button type="button" class="btn-pri gate-req-candidate-btn" data-action="deliver-gate-part" data-part-index="${part.index}" data-item-id="${escapedId}" data-qty="1"${disabledAttr}>+1</button><button type="button" class="btn-pri gate-req-candidate-btn" data-action="deliver-gate-part" data-part-index="${part.index}" data-item-id="${escapedId}" data-qty="${maxQty}"${disabledAttr}>納品 +${formatNumber(maxQty)}</button>`
          : `<button type="button" class="btn-pri gate-req-candidate-btn" data-action="deliver-gate-part" data-part-index="${part.index}" data-item-id="${escapedId}" data-qty="1"${disabledAttr}>納品 +1</button>`;

      return [
        `<div class="gate-req-candidate">
          <div class="gate-req-candidate-info">
            ${renderItemLabel(id, { small: true })}
            <span class="gate-req-candidate-meta">所持 ${formatNumber(owned)} / 売値 ${formatNumber(item.sellPrice)} CR</span>
          </div>
          <div class="gate-req-candidate-actions">${buttonsHtml}</div>
        </div>`,
      ];
    })
    .join('');

  return `<div class="gate-req-candidates">${
    candidateRows ||
    '<div class="gate-req-candidates-empty">所持中の対象品なし（リビルド最終段階の完成品・変異品が対象）</div>'
  }</div>`;
}

export function renderGateContentHtml(
  state: GameState,
  isRunning: boolean,
  feedback?: GateDialogFeedback
): string {
  const progress = getGateRepairProgress(state);
  const disc = getDiscoveredCount(state);

  if (progress.mode === 'debt') {
    const debt = getDebtRepaySummary(state);
    const interestCap = formatNumber(debt.overdueInterestCap);
    const canPartial = !isRunning && debt.canPartial;
    const canAll = !isRunning && debt.canFull;
    const debtUpdated = feedback?.kind === 'debt';
    const debtDeltaHtml = debtUpdated
      ? ` <span class="gate-req-delta">${escapeHtml(feedback.badgeText)}</span>`
      : '';
    const deadlineRow: StatRow = debt.isOverdue
      ? {
          label: '返済期日',
          value: `期日超過中（売上${debt.overdueDeductionPct}%自動天引き＋日利${debt.overdueInterestPct}%・上限${interestCap}CRの延滞利息）`,
          color: 'var(--err)',
          wrap: true,
        }
      : {
          label: '返済期日',
          value: `Day ${debt.dueDay}（残り${debt.daysRemaining}日）`,
        };
    const hintText = debt.isOverdue
      ? `期日超過中：日次売上の${debt.overdueDeductionPct}%（1の位切り上げ）を自動天引きし、残債に毎日${debt.overdueInterestPct}%（上限${interestCap} CR）の延滞利息が加算されます。借金を完済すると正規ショップ認可が下り、「星間ゲート修復プロジェクト」が解禁されます。`
      : `返済期日：Day ${debt.dueDay}（残り${debt.daysRemaining}日）。本日完済すると早期完済ボーナス（+${debt.todayEarlyBonusTp} 工房EXP）を獲得できます（早く完済するほどボーナスが増えます／10日以上前で最大 +${debt.maxEarlyBonusTp} 工房EXP）。完済すると正規ショップ認可が下り、「星間ゲート修復プロジェクト」が解禁されます。`;

    return `${renderDetailSection(
      '借金返済 ― 正規ショップ認可',
      `<div class="gate-debt-gauge${debtUpdated ? ' is-just-updated' : ''}">
        ${renderGauge(debt.paid, debt.total, '#4de2c5', `返済済 ${formatNumber(debt.paid)} / ${formatNumber(debt.total)} CR`)}
      </div>
      ${renderStatList([
        { label: '残り借金', valueHtml: `${formatNumber(debt.debt)} CR${debtDeltaHtml}` },
        { label: '現在所持CR', value: `${formatNumber(state.cr)} CR` },
        deadlineRow,
      ])}
      <small class="hint">${escapeHtml(hintText)}</small>`,
      { tag: 'div' }
    )}
    ${isRunning ? '<small class="hint">※ 営業中は返済手続きを行えません</small>' : ''}
    <div class="dialog-actions">
      <button type="button" class="btn-pri" data-action="repay-debt" data-all="0"${canPartial ? '' : ' disabled'}>返済 +${formatNumber(debt.partialStep)} CR</button>
      <button type="button" class="btn-warn" data-action="repay-debt" data-all="1"${canAll ? '' : ' disabled'}>全額返済 (${formatNumber(debt.debt)} CR)</button>
    </div>`;
  }

  if (progress.mode === 'complete') {
    const stage5Beat = getStoryBeat('gate_stage_5');
    const dialogueHtml = (stage5Beat.dialogueLines ?? [])
      .map((line) => renderDialogueCardHtml(line))
      .join('');
    const banquet = getBonusBanquetProgress(state);

    const completeStats: StatRow[] = buildGateCompleteStats(state);

    let banquetSectionHtml = '';
    if (banquet.unlocked) {
      if (banquet.cleared) {
        banquetSectionHtml = renderDetailSection(
          `おまけ目標：${BONUS_BANQUET_CONFIG.title}`,
          `<div class="banquet-clear-card">
            <div class="banquet-clear-badge">🏅 ${escapeHtml(BONUS_BANQUET_CONFIG.badgeLabel)}</div>
            <div class="rank-reward-main">大宴会ボーナス：対象食品（定期行商・中宙域）の売値 +10% 適用中</div>
          </div>`,
          { tag: 'div' }
        );
      } else {
        const creditsRowHtml = renderCreditsRequirementRowHtml({
          title: '準備資金',
          paidAmount: banquet.creditsPaidAmount,
          requiredAmount: banquet.requiredCredits,
          remainingAmount: banquet.remainingCredits,
          partialAmount: banquet.partialPayAmount,
          paid: banquet.creditsPaid,
          currentCredits: state.cr,
          action: 'pay-bonus-banquet',
          isRunning,
          isUpdated: feedback?.kind === 'banquetCredits',
          feedback,
        });

        const itemRowsHtml = banquet.items
          .map((item) =>
            renderPartRequirementRowHtml({
              titleHtml: `<div class="gate-req-title banquet-item-title">${renderItemLabel(item.itemId, { small: true })}</div>`,
              titleExtraHtml: `<span class="status-chip banquet-source-chip">${escapeHtml(item.sourceLabel)}</span>`,
              delivered: item.delivered ? 1 : 0,
              required: 1,
              owned: item.owned,
              completed: item.delivered,
              deliverableQty: item.deliverable ? 1 : 0,
              actionAttrsHtml: `data-action="deliver-bonus-banquet-item" data-item-id="${escapeHtml(item.itemId)}"`,
              isRunning,
              isUpdated: feedback?.kind === 'banquetItem' && feedback.itemId === item.itemId,
              feedback,
            })
          )
          .join('');

        banquetSectionHtml = renderDetailSection(
          `おまけ目標：${BONUS_BANQUET_CONFIG.title}`,
          `<div class="gate-req-list">
            ${creditsRowHtml}
            ${itemRowsHtml}
          </div>
          <div class="rank-reward-main">達成特典: 記念バッジ「${escapeHtml(BONUS_BANQUET_CONFIG.badgeLabel)}」＆ 対象食品（定期行商・中宙域）の売値 +10%</div>
          <small class="hint gate-repair-note">※ 準備資金の分割支払いと珍味3種の納品は別々のタイミングで行えます。倉庫優先で消費されます。</small>
          ${isRunning ? '<small class="hint">※ 営業中は大宴会の手続きを行えません</small>' : ''}`,
          { tag: 'div' }
        );
      }
    }

    return `${renderDetailSection(
      '星間ゲート再起動（100%）― 達成記念カード',
      `${renderGauge(100, 100, '#f472ff', 'GATE 100% — 星間航路開通！')}
      ${renderStatList(completeStats)}`,
      { tag: 'div' }
    )}
    ${banquetSectionHtml}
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
      ? 'status-chip is-accent'
      : isCurrent
        ? 'status-chip is-warn'
        : 'status-chip';
    return `<div class="gate-stage-row${done || isCurrent ? '' : ' is-pending'}">
      <span><b>${stage.repairPercent}%</b> ${escapeHtml(stage.name)}</span>
      <span class="${cls}">${badge}</span>
    </div>`;
  }).join('');

  const partialAmount = Math.min(getGatePartialPayStep(nextStage.cost), progress.remainingCredits);
  const creditsRowHtml = renderCreditsRequirementRowHtml({
    title: '修復費用',
    paidAmount: progress.creditsPaidAmount,
    requiredAmount: nextStage.cost,
    remainingAmount: progress.remainingCredits,
    partialAmount,
    paid: progress.creditsPaid,
    currentCredits: state.cr,
    action: 'pay-gate-credits',
    isRunning,
    isUpdated: feedback?.kind === 'credits',
    feedback,
  });

  const partRowsHtml = progress.parts
    .map((part) =>
      renderPartRequirementRowHtml({
        titleHtml: `<div class="gate-req-title">${escapeHtml(part.label)}</div>`,
        delivered: part.delivered,
        required: part.required,
        owned: part.owned,
        completed: part.deliveredComplete,
        deliverableQty: part.deliverable,
        actionAttrsHtml: `data-action="deliver-gate-part" data-part-index="${part.index}"`,
        isRunning,
        isUpdated: feedback?.kind === 'part' && feedback.partIndex === part.index,
        feedback,
        hidePendingAction: part.requirement.kind === 'category',
        candidatesHtml: renderCategoryPartCandidatesHtml(state, part, isRunning),
      })
    )
    .join('');

  const canRepair = !isRunning && progress.ready;
  const costSuffix = progress.creditsPaid ? '' : `（−${formatNumber(progress.remainingCredits)} CR）`;
  const actionLabel =
    nextStage.stage === 5
      ? `🚀 星間ゲート再起動${costSuffix}`
      : `🔧 ${nextStage.name} を修復${costSuffix}`;
  const repairBtnClass = `${nextStage.stage === 5 ? 'btn-warn' : 'btn-pri'} btn-full${feedback?.stageReadyNow ? ' is-ready-pulse' : ''}`;

  return `${renderDetailSection(
    `ゲート修復進捗: ${progress.pct}% → ${nextStage.repairPercent}%`,
    `${renderGauge(progress.pct, 100, '#4de2c5', `GATE ${progress.pct}%`)}
    <div class="gate-stages-box">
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
    <div class="rank-reward-main">解放特典: ${escapeHtml(nextStage.rewardSummary)}</div>
    <small class="hint gate-repair-note">※ 費用の分割支払いとパーツの納品は別々のタイミングで行えます。パーツは1個から先に納品でき、倉庫優先で消費されます。</small>`,
    { tag: 'div' }
  )}
  ${isRunning ? '<small class="hint">※ 営業中はゲート修復手続きを行えません</small>' : ''}
  <div class="dialog-actions">
    <button type="button" class="${repairBtnClass}" data-action="repair-gate"${canRepair ? '' : ' disabled'}>${escapeHtml(actionLabel)}</button>
  </div>`;
}
