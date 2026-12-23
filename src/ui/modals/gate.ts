/**
 * 借金返済・星間ゲート修復・工房ステータスモーダル。
 */
import { BONUS_BANQUET_CONFIG, GATE_STAGES } from '../../config/balance.ts';
import { ITEMS, getItem } from '../../data/registry.ts';
import { getStoryBeat } from '../../data/stories.ts';
import {
  getBonusBanquetProgress,
  getDebtRepaySummary,
  getDiscoveredCount,
  getGatePartialPayStep,
  getGateRepairProgress,
  getNeedWorkshopTp,
  getWorkshopEnReductionPercent,
  getWorkshopMaterialDiscount,
  getWorkshopMutationBonus,
  getWorkshopSuccessBonus,
} from '../../engine/selectors.ts';
import type { GameState } from '../../types.ts';
import {
  renderDetailSection,
  renderGauge,
  renderItemLabel,
  renderStatList,
  type StatRow,
} from '../components.ts';
import { escapeHtml, formatNumber } from '../format.ts';
import { openModal } from './base.ts';
import { renderDialogueCardHtml } from './story.ts';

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

export interface GateDialogFeedback {
  readonly kind: 'credits' | 'part' | 'debt' | 'banquetCredits' | 'banquetItem';
  readonly partIndex?: number;
  readonly itemId?: string;
  readonly badgeText: string;
  readonly completed: boolean;
  readonly stageReadyNow?: boolean;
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
          mono: true,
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
        { label: '残り借金', valueHtml: `${formatNumber(debt.debt)} CR${debtDeltaHtml}`, mono: true },
        { label: '現在所持CR', value: `${formatNumber(state.cr)} CR`, mono: true },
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

    const completeStats: StatRow[] = [
      { label: '修復完了までの日数', value: `${formatNumber(state.clearDay ?? state.day)} 日`, mono: true },
      { label: '累計リビルド回数', value: `${formatNumber(state.totalRebuilds)} 回`, mono: true },
      { label: '一番売った看板商品', value: getTopSoldItemSummary(state), wrap: true },
      { label: '総売上', value: `${formatNumber(state.total)} CR`, mono: true },
      { label: '図鑑コンプリート', value: `${disc} / ${ITEMS.length} 種`, mono: true },
    ];
    if (banquet.cleared) {
      completeStats.push({
        label: '記念バッジ',
        value: `🏅 ${BONUS_BANQUET_CONFIG.badgeLabel}`,
        wrap: true,
      });
    }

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
        const creditsPct =
          banquet.requiredCredits > 0
            ? Math.min(100, (banquet.creditsPaidAmount / banquet.requiredCredits) * 100)
            : 100;
        const creditsUpdated = feedback?.kind === 'banquetCredits';
        const creditsRowClasses = [
          'gate-req-row',
          'gate-req-row--credits',
          banquet.creditsPaid ? 'is-done' : '',
          creditsUpdated ? 'is-just-updated' : '',
          creditsUpdated && feedback.completed ? 'is-just-completed' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const creditsDeltaHtml = creditsUpdated
          ? `<span class="gate-req-delta${feedback.completed ? ' is-complete' : ''}">${escapeHtml(feedback.badgeText)}</span>`
          : '';
        const creditsMetaHtml = banquet.creditsPaid
          ? `<span class="mono gate-req-done">${formatNumber(banquet.requiredCredits)} / ${formatNumber(banquet.requiredCredits)} CR ✓</span>`
          : `<span class="mono gate-req-progress">${formatNumber(banquet.creditsPaidAmount)} / ${formatNumber(banquet.requiredCredits)} CR</span><span class="gate-req-owned">所持 <span class="mono">${formatNumber(state.cr)} CR</span></span>`;
        const creditsActionHtml = banquet.creditsPaid
          ? '<div class="gate-req-done-bar">✓ 支払済</div>'
          : banquet.partialPayAmount < banquet.remainingCredits
            ? `<button type="button" class="btn-pri gate-req-btn" data-action="pay-bonus-banquet" data-all="0"${!isRunning && state.cr >= banquet.partialPayAmount ? '' : ' disabled'}>支払う +${formatNumber(banquet.partialPayAmount)} CR</button>
                <button type="button" class="btn-warn gate-req-btn" data-action="pay-bonus-banquet" data-all="1"${!isRunning && state.cr >= banquet.remainingCredits ? '' : ' disabled'}>残額全払</button>`
            : `<button type="button" class="btn-pri gate-req-btn gate-req-btn--full" data-action="pay-bonus-banquet" data-all="1"${!isRunning && state.cr >= banquet.remainingCredits ? '' : ' disabled'}>支払う (${formatNumber(banquet.remainingCredits)} CR)</button>`;
        const creditsRowHtml = `<div class="${creditsRowClasses}">
          <div class="gate-req-title-row"><div class="gate-req-title">準備資金</div>${creditsDeltaHtml}</div>
          <div class="gate-req-meta gate-req-meta--credits">${creditsMetaHtml}</div>
          <div class="gate-req-bar" aria-hidden="true"><i style="width:${creditsPct}%"></i></div>
          <div class="gate-req-actions">${creditsActionHtml}</div>
        </div>`;

        const itemRowsHtml = banquet.items
          .map((item) => {
            const itemUpdated = feedback?.kind === 'banquetItem' && feedback.itemId === item.itemId;
            const itemDeltaHtml = itemUpdated
              ? `<span class="gate-req-delta${feedback.completed ? ' is-complete' : ''}">${escapeHtml(feedback.badgeText)}</span>`
              : '';
            const itemMetaHtml = item.delivered
              ? `<span class="mono gate-req-done">1 / 1 ✓</span>${itemDeltaHtml}`
              : `<span class="mono">0 / 1</span>${item.owned > 0 ? `<span class="gate-req-owned">所持 <span class="mono">${formatNumber(item.owned)}</span></span>` : ''}${itemDeltaHtml}`;
            const itemActionHtml = item.delivered
              ? '<span class="gate-req-done-bar gate-req-done-bar--compact">✓ 納品済</span>'
              : `<button type="button" class="btn-pri gate-req-btn" data-action="deliver-bonus-banquet-item" data-item-id="${escapeHtml(item.itemId)}"${!isRunning && item.deliverable ? '' : ' disabled'}>${item.deliverable ? '納品 +1' : '納品'}</button>`;
            const itemPct = item.delivered ? 100 : 0;
            const itemRowClasses = [
              'gate-req-row',
              'gate-req-row--part',
              item.delivered ? 'is-done' : '',
              itemUpdated ? 'is-just-updated' : '',
              itemUpdated && feedback.completed ? 'is-just-completed' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return `<div class="${itemRowClasses}">
              <div class="gate-req-head">
                <div class="gate-req-info">
                  <div class="gate-req-title-row">
                    <div class="gate-req-title banquet-item-title">${renderItemLabel(item.itemId, { small: true })}</div>
                    <span class="status-chip banquet-source-chip">${escapeHtml(item.sourceLabel)}</span>
                  </div>
                  <div class="gate-req-meta gate-req-meta--part">${itemMetaHtml}</div>
                </div>
                <div class="gate-req-action-slot">${itemActionHtml}</div>
              </div>
              <div class="gate-req-bar" aria-hidden="true"><i style="width:${itemPct}%"></i></div>
            </div>`;
          })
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
  const creditsUpdated = feedback?.kind === 'credits';
  const creditsDeltaHtml = creditsUpdated
    ? `<span class="gate-req-delta${feedback.completed ? ' is-complete' : ''}">${escapeHtml(feedback.badgeText)}</span>`
    : '';
  const creditsMetaHtml = progress.creditsPaid
    ? `<span class="mono gate-req-done">${formatNumber(nextStage.cost)} / ${formatNumber(nextStage.cost)} CR ✓</span>`
    : `<span class="mono gate-req-progress">${formatNumber(progress.creditsPaidAmount)} / ${formatNumber(nextStage.cost)} CR</span><span class="gate-req-owned">所持 <span class="mono">${formatNumber(state.cr)} CR</span></span>`;
  const creditsActionHtml = progress.creditsPaid
    ? '<div class="gate-req-done-bar">✓ 支払済</div>'
    : partialAmount < progress.remainingCredits
      ? `<button type="button" class="btn-pri gate-req-btn" data-action="pay-gate-credits" data-all="0"${!isRunning && state.cr >= partialAmount ? '' : ' disabled'}>支払う +${formatNumber(partialAmount)} CR</button>
          <button type="button" class="btn-warn gate-req-btn" data-action="pay-gate-credits" data-all="1"${!isRunning && state.cr >= progress.remainingCredits ? '' : ' disabled'}>残額全払</button>`
      : `<button type="button" class="btn-pri gate-req-btn gate-req-btn--full" data-action="pay-gate-credits" data-all="1"${!isRunning && state.cr >= progress.remainingCredits ? '' : ' disabled'}>支払う (${formatNumber(progress.remainingCredits)} CR)</button>`;
  const creditsPct =
    nextStage.cost > 0 ? Math.min(100, (progress.creditsPaidAmount / nextStage.cost) * 100) : 100;
  const creditsRowClasses = [
    'gate-req-row',
    'gate-req-row--credits',
    progress.creditsPaid ? 'is-done' : '',
    creditsUpdated ? 'is-just-updated' : '',
    creditsUpdated && feedback.completed ? 'is-just-completed' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const creditsRowHtml = `<div class="${creditsRowClasses}">
    <div class="gate-req-title-row"><div class="gate-req-title">修復費用</div>${creditsDeltaHtml}</div>
    <div class="gate-req-meta gate-req-meta--credits">${creditsMetaHtml}</div>
    <div class="gate-req-bar" aria-hidden="true"><i style="width:${creditsPct}%"></i></div>
    <div class="gate-req-actions">${creditsActionHtml}</div>
  </div>`;

  const partRowsHtml = progress.parts
    .map((part) => {
      const partUpdated = feedback?.kind === 'part' && feedback.partIndex === part.index;
      const partDeltaHtml = partUpdated
        ? `<span class="gate-req-delta${feedback.completed ? ' is-complete' : ''}">${escapeHtml(feedback.badgeText)}</span>`
        : '';
      const partMetaHtml = part.deliveredComplete
        ? `<span class="mono gate-req-done">${formatNumber(part.delivered)} / ${formatNumber(part.required)} ✓</span>${partDeltaHtml}`
        : `<span class="mono">${formatNumber(part.delivered)} / ${formatNumber(part.required)}</span>${part.owned > 0 ? `<span class="gate-req-owned">所持 <span class="mono">${formatNumber(part.owned)}</span></span>` : ''}${partDeltaHtml}`;
      const partActionHtml = part.deliveredComplete
        ? '<span class="gate-req-done-bar gate-req-done-bar--compact">✓ 納品済</span>'
        : `<button type="button" class="btn-pri gate-req-btn" data-action="deliver-gate-part" data-part-index="${part.index}"${!isRunning && part.deliverable > 0 ? '' : ' disabled'}>${part.deliverable > 0 ? `納品 +${formatNumber(part.deliverable)}` : '納品'}</button>`;
      const partPct =
        part.required > 0 ? Math.min(100, (part.delivered / part.required) * 100) : 100;
      const partRowClasses = [
        'gate-req-row',
        'gate-req-row--part',
        part.deliveredComplete ? 'is-done' : '',
        partUpdated ? 'is-just-updated' : '',
        partUpdated && feedback.completed ? 'is-just-completed' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<div class="${partRowClasses}">
        <div class="gate-req-head">
          <div class="gate-req-info">
            <div class="gate-req-title-row"><div class="gate-req-title">${escapeHtml(part.label)}</div></div>
            <div class="gate-req-meta gate-req-meta--part">${partMetaHtml}</div>
          </div>
          <div class="gate-req-action-slot">${partActionHtml}</div>
        </div>
        <div class="gate-req-bar" aria-hidden="true"><i style="width:${partPct}%"></i></div>
      </div>`;
    })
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

export function openGateDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean,
  feedback?: GateDialogFeedback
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
    bodyHtml: renderGateContentHtml(state, isRunning, feedback),
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.gateModal = '1';
      }
    },
  });
}

export function openWorkshopStatusDialog(
  dialogEl: HTMLDialogElement,
  state: GameState
): void {
  const needTp = getNeedWorkshopTp(state.workshopLevel);
  const counts = state.workshopGrowthCounts;
  const discount = getWorkshopMaterialDiscount(state);
  const discountText =
    discount === 0
      ? '未解放（Lv10で -1個 / Lv20で -2個）'
      : discount === 1
        ? '-1個（Lv20で -2個）'
        : '-2個（解放済）';

  const topStatsHtml = renderStatList([
    {
      label: '現在の工房レベル',
      value: `Lv${state.workshopLevel}`,
      mono: true,
      className: 'qty-accent',
    },
    {
      label: '本日獲得予定（営業終了時に集計）',
      value: `+${formatNumber(state.dayWorkshopTp)} EXP`,
      mono: true,
    },
  ]);

  const bonusStatsHtml = renderStatList([
    {
      label: '消費EN効率',
      value: `-${getWorkshopEnReductionPercent(state).toFixed(1)}%（${counts.enEfficiency}回）`,
      mono: true,
    },
    {
      label: '基礎成功率',
      value: `+${getWorkshopSuccessBonus(state).toFixed(1)}%（${counts.successRate}回）`,
      mono: true,
    },
    {
      label: '基礎変異率',
      value: `+${getWorkshopMutationBonus(state).toFixed(1)}%（${counts.mutationRate}回）`,
      mono: true,
    },
    {
      label: '工房の評判',
      value: `Lv${counts.reputation}（来客数アップ）`,
      wrap: true,
    },
    {
      label: '必要素材軽減',
      value: discountText,
      wrap: true,
    },
  ]);

  openModal(dialogEl, {
    titleHtml: `工房ステータス（Lv${state.workshopLevel}）`,
    bodyHtml: `${renderGauge(state.workshopExp, needTp, '#4de2c5', `次の工房Lvまで ${formatNumber(state.workshopExp)} / ${formatNumber(needTp)} EXP`)}
    ${topStatsHtml}
    ${renderDetailSection('現在の自動成長ボーナス', bonusStatsHtml)}
    <small class="hint workshop-status-hint">武具の完成品や解析系の変異品を「解析」するか、リビルド5回ごと・借金早期完済で工房EXPを獲得できます。獲得分は営業終了時に集計され、レベルアップごとに4項目が偏りなく自動成長します。</small>`,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.workshopModal = '1';
      }
    },
  });
}
