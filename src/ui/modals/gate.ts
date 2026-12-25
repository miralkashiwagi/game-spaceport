/**
 * 借金返済・星間ゲート修復・工房ステータスモーダル。
 */
import {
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
  renderStatList,
} from '../components.ts';
import { escapeHtml, formatNumber } from '../format.ts';
import {
  getGatePanelTitle,
  renderGateContentHtml,
  type GateDialogFeedback,
} from '../gatePanel.ts';
import { openModal } from './base.ts';

export { renderGateContentHtml, type GateDialogFeedback };

export function openGateDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean,
  feedback?: GateDialogFeedback
): void {
  openModal(dialogEl, {
    titleHtml: escapeHtml(getGatePanelTitle(state)),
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
