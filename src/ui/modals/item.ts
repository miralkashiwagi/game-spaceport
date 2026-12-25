/**
 * 商品関連モーダル（リビルド詳細・陳列選択/入替・図鑑詳細・棚/倉庫メニュー・廃棄確認）。
 */
import { SUPPLY_CONFIG } from '../../config/balance.ts';
import { ITEMS, getItem } from '../../data/registry.ts';
import { getFailureByproductTier } from '../../engine/recycling.ts';
import {
  canReturnShelfSlotToStorage,
  getAutoShelfOverride,
  getAutoShelfProtectReasons,
  getBustle,
  getCurrentPrice,
  getDailyEnergyMax,
  getEffectiveAutoBuyPrice,
  getInventoryCount,
  getItemAnalysisProgress,
  getItemUseActions,
  getMutationProbability,
  getNextRebuildCostReductionBySold,
  getOverflowDockCount,
  getOwnedStockForRebuild,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessBreakdown,
  getSoldCount,
  getTotalOwnedCount,
  getWarehouseItemIds,
  hasBonusBanquetPriceBuff,
  hasStorageSlot,
  isBustleBoomActive,
  isDayMedBuffMaxed,
  isMarketPurchaseBlockedByDock,
  isOnShelf,
  isRebuildEnergyReduced,
  isRebuildUnlocked,
  isWholesaleUnlocked,
} from '../../engine/selectors.ts';
import type { GameState, ItemDef } from '../../types.ts';
import {
  formatAutoShelfProtectReasonLabel,
  formatMutationTargetsText,
  renderDetailSection,
  renderEmptyHint,
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderScannerSegmentToggle,
  renderSegmentGroup,
  renderSellPriceArrow,
  renderStatList,
  type StatRow,
} from '../components.ts';
import { escapeHtml, formatNumber } from '../format.ts';
import {
  formatRebuildSuccessRateText,
  getItemUseEffectDescriptions,
  getUseActionButtonMeta,
  renderRebuildActionBlockHtml,
} from '../itemActions.ts';
import { renderItemSource } from '../renderDex.ts';
import {
  clearDialogContext,
  openConfirmDialog,
  openModal,
  renderAutoSupplySectionHtml,
  renderReturnOrCloseFooterHtml,
} from './base.ts';

interface PickOptionRowParams {
  readonly action: 'pick-slot-item' | 'swap-shelf-slot';
  readonly slotIndex: number;
  readonly itemId: string;
  readonly mainHtml: string;
  readonly qty: number;
}

function renderPickOptionRowHtml(params: PickOptionRowParams): string {
  const qtyClass = params.qty > 0 ? 'qty-accent' : 'qty-zero';
  return `<button type="button" class="pick-opt" data-action="${params.action}" data-slot="${params.slotIndex}" data-id="${escapeHtml(params.itemId)}">
    <span class="pick-opt-main">
      ${params.mainHtml}
    </span>
    <span class="mono ${qtyClass} pick-opt-qty">在庫 ${params.qty}</span>
  </button>`;
}

function openPickListModal(
  dialogEl: HTMLDialogElement,
  params: {
    readonly titleClass?: string;
    readonly titleHtml: string;
    readonly hintText: string;
    readonly listHtml: string;
  }
): void {
  openModal(dialogEl, {
    titleId: 'pick-dialog-title',
    titleClass: params.titleClass,
    titleHtml: params.titleHtml,
    bodyHtml: `<small class="hint">${escapeHtml(params.hintText)}</small>
      <div class="pick-list">${params.listHtml}</div>`,
    closeLabel: 'キャンセル',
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
  const breakdown = getRebuildSuccessBreakdown(state, itemId);
  const { successRate, greatSuccessRate } = breakdown;
  const isEnReduced = isRebuildEnergyReduced(state);
  const nextReduction = getNextRebuildCostReductionBySold(state, itemId);

  const normal = ITEMS.find((candidate) => candidate.id === item.rebuild!.to);
  const normalKnown = Boolean(normal && state.disc[normal.id]);
  const normalValue =
    normalKnown && normal
      ? `${normal.name} ×1（売値 ${formatNumber(getCurrentPrice(state, normal.id))} CR）`
      : '？？？ ×1';

  const mutIds = item.rebuild.mutationIds ?? [];
  const hasMutation = mutIds.length > 0;
  const mutationRate = hasMutation ? (getMutationProbability(state, itemId) * 100).toFixed(1) : '0.0';
  const mutTargetsText = formatMutationTargetsText(state, item, { includeSellPrice: true });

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
      value: formatRebuildSuccessRateText(breakdown),
      mono: true,
      color: successRate >= 90 ? 'var(--accent)' : successRate < 50 ? 'var(--warn)' : undefined,
      wrap: greatSuccessRate > 0,
    }
  );
  if (state.dayMedBuff) {
    topStats.push({
      label: '当日薬品バフ',
      value: `成功率 +${state.dayMedBuff.successBonus}%${isDayMedBuffMaxed(state) ? '（MAX）' : ''}`,
      wrap: true,
    });
  }

  const previewRows: StatRow[] = [{ label: '通常成果物', value: normalValue }];
  if (greatSuccessRate > 0) {
    previewRows.push({
      label: '大成功ボーナス',
      value: `発生率 ${greatSuccessRate}%（通常成果物 +1個追加）`,
      mono: false,
      wrap: true,
    });
  }
  if (hasMutation) {
    previewRows.push(
      { label: '変異枠', value: mutTargetsText, wrap: true },
      { label: '変異発生率', value: `${mutationRate}%`, mono: true }
    );
  } else {
    previewRows.push({ label: '変異', value: '変異なし' });
  }

  const byproductTierLabel =
    getFailureByproductTier(item.rebuild.difficulty) === 'base'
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
    listHtml += renderEmptyHint('倉庫に陳列可能なアイテムがありません。', 'pick-empty-hint');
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
        return renderPickOptionRowHtml({
          action: 'pick-slot-item',
          slotIndex,
          itemId: item.id,
          mainHtml: `${renderItemLabel(item.id, { small: true })}
            <small class="pick-opt-meta">${renderGenreBadge(item.genre)}<span>売値 <span class="mono">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>${rebuildChipHtml}</small>`,
          qty,
        });
      })
      .join('');
  }

  openPickListModal(dialogEl, {
    titleHtml: `陳列アイテム選択（棚 #${slotIndex + 1}）`,
    hintText: '選択すると倉庫の全量が棚へ移動します（倉庫枠を解放）',
    listHtml,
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
          .map(({ slot, slotIndex, shelfItem }) =>
            renderPickOptionRowHtml({
              action: 'swap-shelf-slot',
              slotIndex,
              itemId,
              mainHtml: `<span class="pick-opt-shelf-row">
                <span class="slot-num mono">#${slotIndex + 1}</span>
                ${renderItemLabel(shelfItem.id, { small: true })}
              </span>`,
              qty: slot.q,
            })
          )
          .join('')
      : renderEmptyHint('入れ替え可能な棚がありません。', 'pick-empty-hint');

  openPickListModal(dialogEl, {
    titleClass: 'dialog-title--item',
    titleHtml: `${renderItemLabel(item.id, { small: true })} と入れ替える棚を選択`,
    hintText: '選んだ棚の商品は倉庫へ戻ります',
    listHtml,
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
  let wholesalePriceText = '—';
  if (item.wholesalePrice > 0) {
    if (item.buyPrice > 0 && item.wholesalePrice < item.buyPrice) {
      const offPct = Math.round((1 - item.wholesalePrice / item.buyPrice) * 100);
      wholesalePriceText =
        offPct > 0
          ? `${formatNumber(item.wholesalePrice)} CR（通常比 ${offPct}%OFF）`
          : `${formatNumber(item.wholesalePrice)} CR`;
    } else {
      const sellRatePct = Math.round(SUPPLY_CONFIG.wholesaleBuyPriceRate * 100);
      wholesalePriceText = `${formatNumber(item.wholesalePrice)} CR（売値の${sellRatePct}%）`;
    }
  }
  const effectiveAutoPrice = getEffectiveAutoBuyPrice(state, itemId);
  const autoBuyPriceText =
    item.buyPrice > 0
      ? effectiveAutoPrice < item.buyPrice
        ? `${formatNumber(effectiveAutoPrice)} CR（卸割引適用）`
        : `${formatNumber(effectiveAutoPrice)} CR`
      : '—';

  const analysis = getItemAnalysisProgress(state, itemId);
  const analysisMilestones = item.rebuild
    ? [
        SUPPLY_CONFIG.autoMorningUnlockSold,
        SUPPLY_CONFIG.rebuildUnlockSold,
        SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
        SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
      ]
    : [
        SUPPLY_CONFIG.autoMorningUnlockSold,
        SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
      ];
  const analysisSectionHtml = renderDetailSection(
    `解析進捗（${analysisMilestones.join(' / ')}）`,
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
          `<div class="dialog-lines dex-use-lines">${useDescs.map((d) => `<p>${escapeHtml(d)}</p>`).join('')}</div>`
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
      const breakdown = getRebuildSuccessBreakdown(state, itemId);
      rebuildRows.push(
        { label: '消費個数', value: `${formatNumber(getRebuildCost(state, itemId))} 個`, mono: true },
        {
          label: '現在成功率',
          value: formatRebuildSuccessRateText(breakdown),
          mono: true,
          wrap: breakdown.greatSuccessRate > 0,
        }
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
      ${dockLocked ? '<small class="hint is-warn-hint">※ 一時保管ドックの未回収品を先に片付けてください（陳列棚・倉庫にある商品は購入可）</small>' : ''}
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

  const hasBanquetBuff = hasBonusBanquetPriceBuff(state, itemId);
  const priceSectionHtml = renderDetailSection(
    '価格情報',
    renderStatList([
      {
        label: '売値',
        valueHtml: `${formatNumber(item.sellPrice)} CR${sellDiffHtml}`,
        mono: true,
      },
      ...(hasBanquetBuff
        ? [{ label: '大宴会ボーナス', value: '+10% 適用中', className: 'price-up' }]
        : []),
      { label: '市場仕入値', value: marketPriceText, mono: true },
      { label: '卸単価', value: wholesalePriceText, mono: true },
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

function renderUseMenuButtonsHtml(
  state: GameState,
  item: ItemDef,
  isRunning: boolean
): string {
  const actions = getItemUseActions(item.id);
  if (actions.length === 0) return '';

  const owned = getTotalOwnedCount(state, item.id);
  const buttons = actions
    .map((kind) => {
      const meta = getUseActionButtonMeta(state, item, kind, 'menu');
      const disabledReason = meta.disabledReason ?? (owned < 1 ? '在庫がありません' : null);
      const disabled = isRunning || disabledReason !== null;
      return `<button type="button" class="btn-full" data-action="use-item" data-id="${escapeHtml(item.id)}" data-use-kind="${kind}"${disabledReason ? ` title="${escapeHtml(disabledReason)}"` : ''}${disabled ? ' disabled' : ''}>${escapeHtml(meta.label)}</button>`;
    })
    .join('');

  let statusTextHtml = '';
  if (actions.includes('charge_en')) {
    statusTextHtml = `現在EN <span class="mono">${state.en} / ${getDailyEnergyMax(state)}</span>`;
  } else if (actions.includes('boost_buzz')) {
    const bustleText = isBustleBoomActive(state)
      ? '100%（ブーム中）'
      : `${Math.round(getBustle(state))}%`;
    statusTextHtml = `現在の賑わい <span class="mono">${bustleText}</span>`;
  }
  const statusHtml = statusTextHtml
    ? `<div class="use-menu-status">${statusTextHtml}</div>`
    : '';

  return renderDetailSection(
    '「使う」アクション',
    `${statusHtml}<div class="menu-modal-actions menu-modal-actions--compact">${buttons}</div>`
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

  const rebuildControlsHtml = renderRebuildActionBlockHtml(state, {
    item,
    qty,
    isRunning,
    action: isShelf ? 'shelf-rebuild' : 'warehouse-menu-rebuild',
    slotIndex: isShelf ? (slotIndex ?? 0) : undefined,
    showCurrentEn: true,
  });
  const rebuildSectionHtml = rebuildControlsHtml
    ? renderDetailSection(
        'リビルド',
        `<div class="shelf-rebuild-box">${rebuildControlsHtml}</div>
        <button type="button" class="btn-full shelf-rebuild-detail-btn" data-action="open-rebuild" data-id="${escapedId}" data-return-menu="${escapedReturnMenu}">リビルド詳細（成果物・確率）</button>`
      )
    : '';

  const autoPrefix = isShelf ? 'shelf-auto' : 'warehouse-auto';
  const autoHtml = renderAutoSupplySectionHtml(state, item, autoPrefix, '自動補充設定');
  let shelfLockHtml = '';
  if ((state.lv.drone || 0) > 0) {
    const override = getAutoShelfOverride(state, item.id);
    const reasons = getAutoShelfProtectReasons(state, item.id);
    const reasonsLabel = reasons.map(formatAutoShelfProtectReasonLabel).join('・');
    const shelfLockHint =
      override === 'lock'
        ? 'ルールに関わらずドローンで自動陳列しません'
        : override === 'allow'
          ? 'ルール対象でも例外としてドローンで自動陳列します'
          : reasons.length > 0
            ? `現在はルールにより自動陳列しません（${reasonsLabel}）`
            : 'ドローン陳列ルールに従います';
    const overrideGroupHtml = renderSegmentGroup({
      ariaLabel: 'ドローン自動陳列',
      className: 'warehouse-shelf-override-seg',
      options: [
        {
          label: 'ルール',
          active: override === null,
          attrs: { 'data-action': 'set-auto-shelf-override', 'data-id': item.id, 'data-mode': 'auto' },
        },
        {
          label: 'しない',
          active: override === 'lock',
          tone: 'lock',
          attrs: { 'data-action': 'set-auto-shelf-override', 'data-id': item.id, 'data-mode': 'lock' },
        },
        {
          label: 'OK',
          active: override === 'allow',
          tone: 'allow',
          attrs: { 'data-action': 'set-auto-shelf-override', 'data-id': item.id, 'data-mode': 'allow' },
        },
      ],
    });
    shelfLockHtml = `<div class="warehouse-shelf-lock-box">
        <div class="seg-toggle-row warehouse-shelf-lock-toggle">
          <span class="seg-toggle-label">ドローン自動陳列<small class="hint">${escapeHtml(shelfLockHint)}</small></span>
          ${overrideGroupHtml}
        </div>
      </div>`;
  }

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

export function openDiscardAllDockConfirmDialog(
  dialogEl: HTMLDialogElement,
  state: GameState
): void {
  const entries = Object.entries(state.overflowDock).filter(([, qty]) => qty > 0);
  if (entries.length === 0) return;
  const totalQty = getOverflowDockCount(state);

  openConfirmDialog(dialogEl, {
    title: '一時保管ドックをすべて破棄しますか？',
    lines: [
      `一時保管ドックの未回収品（${entries.length}種 / 計${formatNumber(totalQty)}個）をすべて破棄しますか？破棄したアイテムは元に戻せません。`,
    ],
    stats: [
      {
        label: '破棄対象',
        value: `${entries.length}種 / 計${formatNumber(totalQty)}個`,
        mono: true,
      },
    ],
    confirmLabel: 'すべて破棄する',
    confirmAction: 'confirm-discard-all-dock',
    variant: 'danger',
  });
}

export function openDiscardDockItemConfirmDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  itemId: string,
  qty?: number
): void {
  const item = getItem(itemId);
  const available = state.overflowDock[itemId] || 0;
  const amount = qty === undefined ? available : Math.floor(qty);
  if (!item || available <= 0 || !Number.isFinite(amount) || amount <= 0 || amount > available) {
    return;
  }

  openConfirmDialog(dialogEl, {
    title: '一時保管ドックのアイテムを破棄しますか？',
    lines: [
      `一時保管ドックの『${item.name} ×${formatNumber(amount)}』を破棄しますか？破棄したアイテムは元に戻せません。`,
    ],
    stats: [
      { label: '対象商品', valueHtml: renderItemLabel(item.id, { small: true }) },
      { label: '破棄する数量', value: `${formatNumber(amount)} 個`, mono: true },
    ],
    confirmLabel: '破棄する',
    confirmAction: 'confirm-discard-dock-item',
    confirmAttrs: { 'data-id': itemId, 'data-qty': amount },
    variant: 'danger',
  });
}
