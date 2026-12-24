/**
 * 「使う」アクション・リビルド操作ブロックの共通描画・文言ヘルパー（v2）。
 */
import { REBUILD_CONFIG } from '../config/balance.ts';
import {
  getDailyEnergyMax,
  getItemAnalyzeTp,
  getNextRebuildCostReductionBySold,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessBreakdown,
  isBustleBoomActive,
  isDayMedBuffMaxed,
  isRebuildEnergyReduced,
  isRebuildUnlocked,
  type RebuildSuccessBreakdown,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, ItemUseKind } from '../types.ts';
import { escapeHtml, formatNumber } from './format.ts';

export type UseButtonVariant = 'compact' | 'menu';

export interface UseActionButtonMeta {
  readonly label: string;
  readonly disabledReason: string | null;
}

export function formatPercentValue(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatRebuildSuccessRateText(breakdown: RebuildSuccessBreakdown): string {
  const base = `${formatPercentValue(breakdown.successRate)}%`;
  return breakdown.greatSuccessRate > 0
    ? `${base}（大成功 ${breakdown.greatSuccessRate}%）`
    : base;
}

export function formatRebuildSuccessRateHtml(breakdown: RebuildSuccessBreakdown): string {
  const base = `<span class="mono">${formatPercentValue(breakdown.successRate)}%</span>`;
  return breakdown.greatSuccessRate > 0
    ? `${base}（大成功 <span class="mono">${breakdown.greatSuccessRate}%</span>）`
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
          label:
            variant === 'menu' ? '⚡ リアクター給電（すでにEN MAX）' : '⚡ EN MAX',
          disabledReason: 'すでにエネルギーがMAXです',
        };
      }
      if (variant === 'menu') {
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
        return {
          label: detail ? `⚡ リアクター給電に使う (${detail})` : '⚡ リアクター給電に使う',
          disabledReason: null,
        };
      }
      let detail = '給電';
      if (effect?.kind === 'charge_en') {
        if (effect.fullEn) {
          detail = effect.nextDayMaxEnBonus ? '給電(全回復+翌日上限UP)' : '給電(EN全回復)';
        } else {
          detail = `給電(+${effect.enAmount ?? 0}EN)`;
        }
      }
      return { label: `⚡ ${detail}`, disabledReason: null };
    }
    case 'boost_buzz': {
      if (isBustleBoomActive(state)) {
        return {
          label:
            variant === 'menu' ? '🍽 店頭振る舞い（すでにブーム中）' : '🔥 ブーム中',
          disabledReason: 'すでにブーム中です',
        };
      }
      if (variant === 'menu') {
        const detail =
          effect?.kind === 'boost_buzz'
            ? effect.maxBuzz
              ? '賑わいMAX'
              : `賑わい +${effect.buzzAmount ?? 0}%`
            : '';
        return {
          label: detail ? `🍽 店頭振る舞いに使う (${detail})` : '🍽 店頭振る舞いに使う',
          disabledReason: null,
        };
      }
      let detail = '振る舞い';
      if (effect?.kind === 'boost_buzz') {
        detail = effect.maxBuzz ? '振る舞い(賑わいMAX)' : `振る舞い(+${effect.buzzAmount ?? 0}%)`;
      }
      return { label: `🍽 ${detail}`, disabledReason: null };
    }
    case 'tune_success': {
      if (isDayMedBuffMaxed(state)) {
        return {
          label: variant === 'menu' ? '🧪 工房チューニング（すでにバフMAX）' : '🧪 バフMAX',
          disabledReason: 'すでにチューニング効果がMAXです',
        };
      }
      const bonus = effect?.kind === 'tune_success' ? effect.successBonus : 0;
      if (variant === 'menu') {
        return {
          label: `🧪 工房チューニングに使う (成功率 +${bonus}%)`,
          disabledReason: null,
        };
      }
      return { label: `🧪 調合(成功率+${bonus}%)`, disabledReason: null };
    }
    case 'analyze_tp': {
      const tp = getItemAnalyzeTp(item.id);
      return {
        label: variant === 'menu' ? `🔬 技術解析する (+${tp} 工房EXP)` : `🔬 解析(+${tp}EXP)`,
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
        const desc = effect.maxBuzz
          ? '当日の店の賑わいを100%（MAX）にする'
          : `当日の店の賑わいを +${effect.buzzAmount ?? 0}% 加算`;
        lines.push(`🍽 店頭振る舞い: ${desc}`);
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
}

/** リビルド操作ボタン群とメタ情報行を描画する（倉庫カード / 棚・倉庫メニュー共通）。 */
export function renderRebuildActionBlockHtml(
  state: GameState,
  options: RebuildActionBlockOptions
): string {
  const { item, qty, isRunning, action, slotIndex, showCurrentEn = false } = options;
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
  const unknownTagHtml = hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : '';

  const metaParts = [
    `消費 ${cost}個`,
    `<span class="mono${isEnReduced ? ' is-news-down' : ''}">${energy}EN</span>`,
  ];
  if (showCurrentEn) {
    metaParts.push(`残EN <span class="mono">${state.en}</span>`);
  }
  metaParts.push(`成功率 ${formatRebuildSuccessRateHtml(breakdown)}`);

  return `<div class="rebuild-controls">
    <span class="lock-run row-actions">
      <button type="button" class="btn-sm btn-pri" ${actionAttrs} data-count="1"${canRun ? '' : ' disabled'}>リビルド（${cost}→1）</button>
      <button type="button" class="btn-sm" ${actionAttrs} data-count="all"${canRun ? '' : ' disabled'}>全リビルド</button>
    </span>
    ${unknownTagHtml}
  </div>
  <small class="rebuild-meta">${metaParts.join(' / ')}${remainingText}</small>`;
}
