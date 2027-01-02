/**
 * 「使う」アクション・リビルド操作ブロックの共通描画・文言ヘルパー（v2）。
 */
import { BUSTLE_CONFIG, REBUILD_CONFIG } from '../config/balance.ts';
import {
  getDailyEnergyMax,
  getItemAnalyzeTp,
  getNextRebuildCostReductionBySold,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessBreakdown,
  isDayFoodBuffMaxed,
  isDayMedBuffMaxed,
  isRebuildEnergyReduced,
  isRebuildUnlocked,
  type RebuildSuccessBreakdown,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, ItemUseKind } from '../types.ts';
import { escapeHtml, formatNumber, formatPercentValue } from './format.ts';

export type UseButtonVariant = 'compact' | 'menu';

export interface UseActionButtonMeta {
  readonly label: string;
  readonly disabledReason: string | null;
}

export function formatRebuildSuccessRateText(breakdown: RebuildSuccessBreakdown): string {
  const base = `${formatPercentValue(breakdown.successRate)}%`;
  return breakdown.greatSuccessRate > 0
    ? `${base}（大成功 ${breakdown.greatSuccessRate}%）`
    : base;
}

export function formatRebuildSuccessRateHtml(breakdown: RebuildSuccessBreakdown): string {
  const base = `${formatPercentValue(breakdown.successRate)}%`;
  return breakdown.greatSuccessRate > 0
    ? `${base}（大成功 ${breakdown.greatSuccessRate}%）`
    : base;
}

/** アイテムの「使う」ボタンラベルと無効化理由を返す（倉庫カード/メニューモーダル共通）。 */
export function getUseActionButtonMeta(
  state: GameState,
  item: ItemDef,
  kind: ItemUseKind,
  variant: UseButtonVariant = 'compact'
): UseActionButtonMeta {
  const effect = item.useEffect;
  switch (kind) {
    case 'charge_en': {
      if (state.en >= getDailyEnergyMax(state)) {
        return {
          label: variant === 'menu' ? '⚡ すでにEN満タン' : '⚡ EN満タン',
          disabledReason: 'すでにエネルギーがMAXです',
        };
      }
      if (effect?.kind !== 'charge_en') {
        return { label: '⚡ EN回復', disabledReason: null };
      }
      if (effect.fullEn) {
        if (effect.nextDayMaxEnBonus) {
          return {
            label:
              variant === 'menu'
                ? `⚡ EN全回復・翌日EN上限 +${effect.nextDayMaxEnBonus}`
                : `⚡ EN全回復・翌日上限+${effect.nextDayMaxEnBonus}`,
            disabledReason: null,
          };
        }
        return { label: '⚡ EN全回復', disabledReason: null };
      }
      if (effect.nextDayMaxEnBonus) {
        return {
          label:
            variant === 'menu'
              ? `⚡ EN回復 +${effect.enAmount ?? 0}・翌日EN上限 +${effect.nextDayMaxEnBonus}`
              : `⚡ EN回復 +${effect.enAmount ?? 0}・翌日上限+${effect.nextDayMaxEnBonus}`,
          disabledReason: null,
        };
      }
      return {
        label: `⚡ EN回復 +${effect.enAmount ?? 0}`,
        disabledReason: null,
      };
    }
    case 'boost_buzz': {
      if (isDayFoodBuffMaxed(state)) {
        return {
          label: variant === 'menu' ? '🍽 店頭集客（本日上限）' : '🍽 集客上限',
          disabledReason: 'すでに本日の集客効果がMAXです',
        };
      }
      if (effect?.kind !== 'boost_buzz') {
        return { label: '🍽 集客UP', disabledReason: null };
      }
      if (effect.customerBonus >= BUSTLE_CONFIG.maxDayFoodCustomerBonus) {
        return {
          label:
            variant === 'menu'
              ? `🍽 当日集客UP +${effect.customerBonus}%（MAX）`
              : '🍽 集客MAX',
          disabledReason: null,
        };
      }
      return {
        label:
          variant === 'menu'
            ? `🍽 当日集客UP +${effect.customerBonus}%`
            : `🍽 集客UP +${effect.customerBonus}%`,
        disabledReason: null,
      };
    }
    case 'tune_success': {
      if (isDayMedBuffMaxed(state)) {
        return {
          label: variant === 'menu' ? '🧪 リビルド成功率（本日上限）' : '🧪 成功率上限',
          disabledReason: 'すでにチューニング効果がMAXです',
        };
      }
      const bonus = effect?.kind === 'tune_success' ? effect.successBonus : 0;
      return {
        label:
          variant === 'menu'
            ? `🧪 リビルド成功率UP +${bonus}%`
            : `🧪 成功率UP +${bonus}%`,
        disabledReason: null,
      };
    }
    case 'analyze_tp': {
      const tp = getItemAnalyzeTp(item.id);
      return {
        label: variant === 'menu' ? `🔬 工房EXP獲得 +${tp}` : `🔬 工房EXP +${tp}`,
        disabledReason: null,
      };
    }
  }
}

/** 図鑑詳細モーダル向けの「使う」効果説明文リストを返す。 */
export function getItemUseEffectDescriptions(item: ItemDef): string[] {
  const lines: string[] = [];
  const effect = item.useEffect;

  if (effect) {
    switch (effect.kind) {
      case 'charge_en': {
        const parts: string[] = [];
        if (effect.fullEn) {
          parts.push('加工ENを全回復');
        } else if (effect.enAmount) {
          parts.push(`加工ENを +${effect.enAmount} 回復`);
        }
        if (effect.nextDayMaxEnBonus) {
          parts.push(`翌日最大EN +${effect.nextDayMaxEnBonus}`);
        }
        lines.push(`⚡ リアクター給電: ${parts.join('・')}`);
        break;
      }
      case 'boost_buzz': {
        lines.push(
          `🍽 店頭振る舞い: 当日の集客 +${effect.customerBonus}%・購入意欲アップ（当日加算、上限 +${BUSTLE_CONFIG.maxDayFoodCustomerBonus}%）`
        );
        break;
      }
      case 'tune_success': {
        lines.push(
          `🧪 工房チューニング: 当日のリビルド成功率 +${effect.successBonus}%（100%超過分は大成功確率に変換・当日加算、上限 +${REBUILD_CONFIG.maxDayMedBuffBonus}%）`
        );
        break;
      }
      case 'analyze_tp': {
        lines.push(
          `🔬 技術解析: 工房EXP +${getItemAnalyzeTp(item.id)} を獲得（営業終了時に集計）`
        );
        break;
      }
    }
  }

  return lines;
}

export interface RebuildActionBlockOptions {
  readonly item: ItemDef;
  readonly qty: number;
  readonly isRunning: boolean;
  readonly action: 'rebuild' | 'shelf-rebuild' | 'warehouse-menu-rebuild';
  readonly slotIndex?: number;
  readonly showCurrentEn?: boolean;
  readonly showUnknownTag?: boolean;
  readonly detailButtonHtml?: string;
}

/** リビルド操作ボタン群とメタ情報行を描画する（倉庫カード / 棚・倉庫メニュー共通）。 */
export function renderRebuildActionBlockHtml(
  state: GameState,
  options: RebuildActionBlockOptions
): string {
  const {
    item,
    qty,
    isRunning,
    action,
    slotIndex,
    showCurrentEn = false,
    showUnknownTag = true,
    detailButtonHtml = '',
  } = options;
  if (!item.rebuild || !isRebuildUnlocked(state, item.id)) {
    return '';
  }

  const escapedId = escapeHtml(item.id);
  const mutIds = item.rebuild.mutationIds ?? [];
  const hasUnknown =
    !state.disc[item.rebuild.to] || mutIds.some((mutId) => !state.disc[mutId]);
  const cost = getRebuildCost(state, item.id);
  const energy = getRebuildEnergyCost(state, item.id);
  const breakdown = getRebuildSuccessBreakdown(state, item.id);
  const isEnReduced = isRebuildEnergyReduced(state);
  const nextReduction = getNextRebuildCostReductionBySold(state, item.id);
  const remainingText = nextReduction
    ? ` ・ あと${formatNumber(nextReduction.remainingSold)}個販売で消費${nextReduction.nextCost}個化`
    : '';
  const canRun = !isRunning && qty >= cost && state.en >= energy;
  const slotAttr = slotIndex !== undefined ? ` data-slot="${slotIndex}"` : '';
  const actionAttrs = `data-action="${action}" data-id="${escapedId}"${slotAttr}`;
  const unknownTagHtml =
    showUnknownTag && hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : '';

  const metaParts = [
    `消費 ${cost}個`,
    isEnReduced ? `<span class="is-news-down">${energy}EN</span>` : `${energy}EN`,
  ];
  if (showCurrentEn) {
    metaParts.push(`残EN ${state.en}`);
  }
  metaParts.push(`成功率 ${formatRebuildSuccessRateHtml(breakdown)}`);

  return `<div class="rebuild-controls">
    <span class="lock-run row-actions">
      <button type="button" class="btn-sm btn-pri" ${actionAttrs} data-count="1"${canRun ? '' : ' disabled'}>リビルド（${cost}→1）</button>
      <button type="button" class="btn-sm" ${actionAttrs} data-count="all"${canRun ? '' : ' disabled'}>全リビルド</button>
    </span>
    ${unknownTagHtml}
    ${detailButtonHtml}
  </div>
  <small class="rebuild-meta">${metaParts.join(' / ')}${remainingText}</small>`;
}
