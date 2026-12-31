/**
 * 倉庫クイック使用モーダル（リビルド成功率UP / 工房EN回復）。
 */
import { getItem } from '../../data/registry.ts';
import {
  getDailyEnergyMax,
  getInventoryCount,
  getWarehouseItemIds,
  hasStorageSlot,
  isDayMedBuffMaxed,
} from '../../engine/selectors.ts';
import type { GameState, ItemDef } from '../../types.ts';
import {
  renderDetailSection,
  renderEmptyHint,
  renderGauge,
  renderItemLabel,
} from '../components.ts';
import { escapeHtml } from '../format.ts';
import { getUseActionButtonMeta } from '../itemActions.ts';
import { openModal } from './base.ts';

export interface QuickUseEntry {
  readonly item: ItemDef;
  readonly qty: number;
}

export interface QuickUseGroups {
  readonly tuneSuccess: QuickUseEntry[];
  readonly chargeEn: QuickUseEntry[];
}

type ChargeEnEffect = Extract<NonNullable<ItemDef['useEffect']>, { kind: 'charge_en' }>;

function getChargeEnSortRank(effect: ChargeEnEffect): number {
  if (effect.fullEn && effect.nextDayMaxEnBonus) return 3;
  if (effect.fullEn) return 2;
  if (effect.nextDayMaxEnBonus) return 1;
  return 0;
}

export function formatChargeEnShortEffect(effect: ChargeEnEffect): string {
  if (effect.fullEn && effect.nextDayMaxEnBonus) {
    return `全回復+翌${effect.nextDayMaxEnBonus}`;
  }
  if (effect.fullEn) {
    return '全回復';
  }
  if (effect.nextDayMaxEnBonus) {
    return `+${effect.enAmount ?? 0}+翌${effect.nextDayMaxEnBonus}`;
  }
  return `+${effect.enAmount ?? 0}`;
}

export function getQuickUseGroups(state: GameState): QuickUseGroups {
  const tuneSuccess: QuickUseEntry[] = [];
  const chargeEn: QuickUseEntry[] = [];

  for (const id of getWarehouseItemIds(state)) {
    if (!hasStorageSlot(state, id)) continue;
    const qty = getInventoryCount(state, id);
    if (qty <= 0) continue;
    const item = getItem(id);
    const effect = item?.useEffect;
    if (!item || !effect) continue;
    if (effect.kind === 'tune_success') {
      tuneSuccess.push({ item, qty });
    } else if (effect.kind === 'charge_en') {
      chargeEn.push({ item, qty });
    }
  }

  tuneSuccess.sort((a, b) => {
    const ae = a.item.useEffect;
    const be = b.item.useEffect;
    if (ae?.kind === 'tune_success' && be?.kind === 'tune_success') {
      return ae.successBonus - be.successBonus;
    }
    return 0;
  });

  chargeEn.sort((a, b) => {
    const ae = a.item.useEffect;
    const be = b.item.useEffect;
    if (ae?.kind === 'charge_en' && be?.kind === 'charge_en') {
      const rankDiff = getChargeEnSortRank(ae) - getChargeEnSortRank(be);
      if (rankDiff !== 0) return rankDiff;
      const amountDiff = (ae.enAmount ?? 0) - (be.enAmount ?? 0);
      if (amountDiff !== 0) return amountDiff;
      return (ae.nextDayMaxEnBonus ?? 0) - (be.nextDayMaxEnBonus ?? 0);
    }
    return 0;
  });

  return { tuneSuccess, chargeEn };
}

function renderQuickUseListHtml(
  state: GameState,
  entries: readonly QuickUseEntry[],
  isRunning: boolean
): string {
  const rowsHtml = entries
    .map(({ item, qty }) => {
      const effect = item.useEffect;
      if (!effect || (effect.kind !== 'tune_success' && effect.kind !== 'charge_en')) {
        return '';
      }
      const kind = effect.kind;
      const meta = getUseActionButtonMeta(state, item, kind, 'compact');
      const disabled = isRunning || meta.disabledReason !== null;
      const titleText = meta.disabledReason ?? `${item.name}: ${meta.label}`;
      const escapedId = escapeHtml(item.id);
      const effectText =
        effect.kind === 'tune_success'
          ? `+${effect.successBonus}%`
          : formatChargeEnShortEffect(effect);

      return `<div class="quick-use-row">
        <div class="quick-use-main">
          ${renderItemLabel(item.id, { small: true })}
          <div class="quick-use-meta">
            <span class="status-chip is-accent">${escapeHtml(effectText)}</span>
            <span class="status-chip">在庫 ${qty}</span>
          </div>
        </div>
        <button type="button" class="btn-sm btn-pri quick-use-action lock-run" data-action="use-item" data-id="${escapedId}" data-use-kind="${kind}" title="${escapeHtml(titleText)}"${disabled ? ' disabled' : ''}>使う</button>
      </div>`;
    })
    .join('');

  return `<div class="quick-use-list">${rowsHtml}</div>`;
}

export function openQuickUseDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean
): void {
  const energyMax = getDailyEnergyMax(state);
  const buff = state.dayMedBuff;
  const buffChipHtml = buff
    ? `<span class="status-chip is-accent">🧪 成功率+${buff.successBonus}%${isDayMedBuffMaxed(state) ? ' MAX' : ''}</span>`
    : '<span class="status-chip">🧪 成功率バフ なし</span>';
  const runningHintHtml = isRunning
    ? '<small class="hint">営業中はアイテムを使用できません。</small>'
    : '';
  const statusHtml = `<div class="quick-use-status">
    ${renderGauge(state.en, energyMax, '#4de2c5', `工房エネルギー ${state.en} / ${energyMax}`)}
    <div class="quick-use-status-chips">${buffChipHtml}</div>
    ${runningHintHtml}
  </div>`;

  const groups = getQuickUseGroups(state);
  const sections: string[] = [];
  if (groups.tuneSuccess.length > 0) {
    sections.push(
      renderDetailSection(
        '🧪 リビルド成功率を上げる',
        renderQuickUseListHtml(state, groups.tuneSuccess, isRunning)
      )
    );
  }
  if (groups.chargeEn.length > 0) {
    sections.push(
      renderDetailSection(
        '⚡ 工房エネルギーを回復する',
        renderQuickUseListHtml(state, groups.chargeEn, isRunning)
      )
    );
  }
  const sectionsHtml =
    sections.length > 0
      ? sections.join('')
      : renderEmptyHint('現在、クイック使用できるアイテムはありません。');

  openModal(dialogEl, {
    titleHtml: '⚡ クイック使用',
    bodyHtml: `${statusHtml}${sectionsHtml}`,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.quickUseModal = '1';
      }
    },
  });
}
