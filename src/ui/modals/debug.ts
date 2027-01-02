/**
 * デバッグツールモーダル。
 */
import { GATE_MAX_STAGE } from '../../config/balance.ts';
import { DEBUG_PRESETS } from '../../debug/presets.ts';
import {
  getBustle,
  getDailyEnergyMax,
  getNeedWorkshopTp,
  isBustleBoomActive,
} from '../../engine/selectors.ts';
import type { GameState } from '../../types.ts';
import { renderDetailSection, renderStatList } from '../components.ts';
import { escapeHtml, formatNumber } from '../format.ts';
import { openModal } from './base.ts';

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
      : state.gateStage >= GATE_MAX_STAGE
        ? `クリア後（GATE ${GATE_MAX_STAGE}/${GATE_MAX_STAGE}）`
        : `ゲート修復 ${state.gateStage}/${GATE_MAX_STAGE}`;

  const statusBannerHtml = `<div class="debug-save-status ${memoryOnly ? 'is-memory-only' : 'is-persistent'}">
    ${
      memoryOnly
        ? '保存OFF（メモリ専用動作中）：既存セーブデータを保護しています'
        : '通常保存中：いずれかのデバッグ操作を実行すると自動で保存OFFに切り替わります'
    }
  </div>`;

  const currentStatsHtml = renderStatList([
    { label: '進行状況', value: `Day ${formatNumber(state.day)} / ${phaseLabel}`, wrap: true },
    {
      label: '所持CR / 工房Lv',
      value: `${formatNumber(state.cr)} CR / Lv${state.workshopLevel} (${formatNumber(state.workshopExp)}/${formatNumber(getNeedWorkshopTp(state.workshopLevel))} EXP)`,
      wrap: true,
    },
    {
      label: 'EN / 賑わい',
      value: `${state.en}/${maxEn} EN / ${bustle}%${isBustleBoomActive(state) ? ` (ブーム残${state.boomDaysLeft}日)` : ''}${state.dayFoodBuff ? ` / 集客+${state.dayFoodBuff.customerBonus}%` : ''}`,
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
  } else if (state.gateStage < GATE_MAX_STAGE) {
    const nextStage = state.gateStage + 1;
    milestoneLabel = `次段階（Stage ${nextStage}/${GATE_MAX_STAGE}）のゲート修復パーツ＆資金を付与`;
  } else {
    milestoneLabel = `ゲート修復 ${GATE_MAX_STAGE}/${GATE_MAX_STAGE} 完了済み`;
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
        <button type="button" class="btn-sm" data-action="debug-add-tp" data-amount="100">+100 EXP</button>
        <button type="button" class="btn-sm" data-action="debug-add-tp" data-amount="1000">+1,000 EXP</button>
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
