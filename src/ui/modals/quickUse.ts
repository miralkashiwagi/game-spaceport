/**
 * クイック使用モーダル（工房EN回復 / リビルド成功率UP / 集客UP / 工房EXP）。
 */
import { getItem } from '../../data/registry.ts';
import {
  getDailyEnergyMax,
  getItemAnalyzeTp,
  getItemUseActions,
  getTotalOwnedCount,
  getWarehouseItemIds,
  hasStorageSlot,
  isBustleBoomActive,
  isDayFoodBuffMaxed,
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
  readonly boostBuzz: QuickUseEntry[];
  readonly analyzeTp: QuickUseEntry[];
}

export function isUsableItem(item: ItemDef): boolean {
  return getItemUseActions(item.id).length > 0;
}

export function formatQuickUseSummary(groups: QuickUseGroups): string {
  const parts: string[] = [];
  if (groups.chargeEn.length > 0) {
    parts.push(`EN回復 ${groups.chargeEn.length}種`);
  }
  if (groups.tuneSuccess.length > 0) {
    parts.push(`成功率UP ${groups.tuneSuccess.length}種`);
  }
  if (groups.boostBuzz.length > 0) {
    parts.push(`集客UP ${groups.boostBuzz.length}種`);
  }
  if (groups.analyzeTp.length > 0) {
    parts.push(`工房EXP ${groups.analyzeTp.length}種`);
  }
  return parts.join(' / ');
}

type ChargeEnEffect = Extract<NonNullable<ItemDef['useEffect']>, { kind: 'charge_en' }>;

function getChargeEnSortRank(effect: ChargeEnEffect): number {
  if (effect.fullEn && effect.nextDayMaxEnBonus) return 3;
  if (effect.fullEn) return 2;
  if (effect.nextDayMaxEnBonus) return 1;
  return 0;
}

export function getQuickUseGroups(state: GameState): QuickUseGroups {
  const tuneSuccess: QuickUseEntry[] = [];
  const chargeEn: QuickUseEntry[] = [];
  const boostBuzz: QuickUseEntry[] = [];
  const analyzeTp: QuickUseEntry[] = [];

  const ownedIds = new Set<string>();
  for (const id of getWarehouseItemIds(state)) {
    if (hasStorageSlot(state, id)) {
      ownedIds.add(id);
    }
  }
  for (const slot of state.shelf) {
    if (slot.id !== null) {
      ownedIds.add(slot.id);
    }
  }

  for (const id of ownedIds) {
    const qty = getTotalOwnedCount(state, id);
    if (qty <= 0) continue;
    const item = getItem(id);
    if (!item || !isUsableItem(item)) continue;
    for (const kind of getItemUseActions(item.id)) {
      if (kind === 'tune_success') {
        tuneSuccess.push({ item, qty });
      } else if (kind === 'charge_en') {
        chargeEn.push({ item, qty });
      } else if (kind === 'boost_buzz') {
        boostBuzz.push({ item, qty });
      } else if (kind === 'analyze_tp') {
        analyzeTp.push({ item, qty });
      }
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

  boostBuzz.sort((a, b) => {
    const ae = a.item.useEffect;
    const be = b.item.useEffect;
    if (ae?.kind === 'boost_buzz' && be?.kind === 'boost_buzz') {
      const custDiff = ae.customerBonus - be.customerBonus;
      if (custDiff !== 0) return custDiff;
      return ae.buyProbBonus - be.buyProbBonus;
    }
    return 0;
  });

  analyzeTp.sort((a, b) => getItemAnalyzeTp(a.item.id) - getItemAnalyzeTp(b.item.id));

  return { tuneSuccess, chargeEn, boostBuzz, analyzeTp };
}

function renderQuickUseListHtml(
  state: GameState,
  entries: readonly QuickUseEntry[],
  isRunning: boolean
): string {
  const rowsHtml = entries
    .map(({ item, qty }) => {
      const kind = getItemUseActions(item.id)[0] ?? item.useEffect?.kind;
      if (!kind) {
        return '';
      }
      const meta = getUseActionButtonMeta(state, item, kind, 'compact');
      const disabled = isRunning || meta.disabledReason !== null;
      const titleText = meta.disabledReason ?? `${item.name}: ${meta.label}`;
      const escapedId = escapeHtml(item.id);

      return `<button type="button" class="btn-full quick-use-item-btn lock-run" data-action="use-item" data-id="${escapedId}" data-use-kind="${kind}" title="${escapeHtml(titleText)}"${disabled ? ' disabled' : ''}>
        <span class="quick-use-item-head">
          <span class="quick-use-item-effect">${escapeHtml(meta.label)}</span>
          <span class="quick-use-item-qty">×${qty}</span>
        </span>
        <span class="quick-use-item-sub">${renderItemLabel(item.id, { small: true })}</span>
      </button>`;
    })
    .join('');

  return `<div class="quick-use-list">${rowsHtml}</div>`;
}

export function openQuickUseDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  isRunning: boolean
): void {
  const groups = getQuickUseGroups(state);
  const energyMax = getDailyEnergyMax(state);
  const buff = state.dayMedBuff;
  const buffChipHtml = buff
    ? `<span class="status-chip is-accent">🧪 成功率+${buff.successBonus}%${isDayMedBuffMaxed(state) ? ' MAX' : ''}</span>`
    : '<span class="status-chip">🧪 成功率バフ なし</span>';
  const foodBuff = state.dayFoodBuff;
  const foodBuffChipHtml =
    groups.boostBuzz.length > 0 || foodBuff
      ? foodBuff
        ? `<span class="status-chip is-accent">🍽 集客+${foodBuff.customerBonus}%${isDayFoodBuffMaxed(state) ? ' MAX' : ''}</span>`
        : '<span class="status-chip">🍽 集客バフ なし</span>'
      : '';
  const boomChipHtml = isBustleBoomActive(state)
    ? '<span class="status-chip is-accent">🔥 ブーム中 100%</span>'
    : '';
  const runningHintHtml = isRunning
    ? '<small class="hint">営業中はアイテムを使用できません。</small>'
    : '';
  const statusHtml = `<div class="quick-use-status">
    ${renderGauge(state.en, energyMax, '#4de2c5', `工房エネルギー ${state.en} / ${energyMax}`)}
    <div class="quick-use-status-chips">${buffChipHtml}${foodBuffChipHtml}${boomChipHtml}</div>
    ${runningHintHtml}
  </div>`;

  const sections: string[] = [];
  if (groups.chargeEn.length > 0) {
    sections.push(
      renderDetailSection(
        '⚡ 工房エネルギーを回復する',
        renderQuickUseListHtml(state, groups.chargeEn, isRunning)
      )
    );
  }
  if (groups.tuneSuccess.length > 0) {
    sections.push(
      renderDetailSection(
        '🧪 リビルド成功率を上げる',
        renderQuickUseListHtml(state, groups.tuneSuccess, isRunning)
      )
    );
  }
  if (groups.boostBuzz.length > 0) {
    sections.push(
      renderDetailSection(
        '🍽 本日の集客を上げる',
        renderQuickUseListHtml(state, groups.boostBuzz, isRunning)
      )
    );
  }
  if (groups.analyzeTp.length > 0) {
    sections.push(
      renderDetailSection(
        '🔬 工房EXPを獲得する',
        renderQuickUseListHtml(state, groups.analyzeTp, isRunning)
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
