/**
 * 自動陳列ドローン陳列ルール設定ダイアログ。
 */
import { SUPPLY_CONFIG } from '../../config/balance.ts';
import { ITEMS } from '../../data/registry.ts';
import type { DroneRuleHistoryCounts } from '../../engine/droneRuleHistory.ts';
import {
  getAutoShelfOverride,
  getAutoShelfProtectReasons,
  getInventoryCount,
  getWarehouseItemIds,
  hasStorageSlot,
  isAutoProtectedFromAutoShelf,
} from '../../engine/selectors.ts';
import type { DroneRebuildProtectMode, GameState } from '../../types.ts';
import {
  formatAutoShelfProtectReasonLabel,
  renderDetailSection,
  renderEmptyHint,
  renderItemLabel,
  renderSegmentGroup,
} from '../components.ts';
import { escapeHtml } from '../format.ts';
import { renderIcon } from '../icons.ts';
import { openModal } from './base.ts';

function renderRebuildModeSegment(
  action: 'set-drone-protect-rebuildable',
  ariaLabel: string,
  currentMode: DroneRebuildProtectMode
): string {
  return renderSegmentGroup({
    ariaLabel,
    className: 'drone-protect-seg',
    options: [
      {
        label: 'OFF',
        active: currentMode === 'off',
        tone: 'off',
        attrs: { 'data-action': action, 'data-value': 'off' },
      },
      {
        label: '解放済',
        active: currentMode === 'unlocked',
        attrs: { 'data-action': action, 'data-value': 'unlocked' },
      },
      {
        label: '効率化済',
        active: currentMode === 'efficient',
        attrs: { 'data-action': action, 'data-value': 'efficient' },
      },
    ],
  });
}

export function openDroneProtectDialog(
  dialogEl: HTMLDialogElement,
  state: GameState,
  historyCounts?: DroneRuleHistoryCounts
): void {
  if ((state.lv.drone || 0) <= 0) return;

  const counts: DroneRuleHistoryCounts = historyCounts ?? {
    undoCount: 0,
    redoCount: 0,
    nextUndoLabel: null,
    nextRedoLabel: null,
  };
  const undoDisabledAttr = counts.undoCount <= 0 ? ' disabled' : '';
  const redoDisabledAttr = counts.redoCount <= 0 ? ' disabled' : '';
  const undoTitle = counts.nextUndoLabel
    ? `元に戻す: ${counts.nextUndoLabel} (Ctrl+Z)`
    : '元に戻す (Ctrl+Z)';
  const redoTitle = counts.nextRedoLabel
    ? `やり直す: ${counts.nextRedoLabel} (Ctrl+Y)`
    : 'やり直す (Ctrl+Y)';
  const undoCountHtml = counts.undoCount > 0 ? ` (${counts.undoCount})` : '';
  const redoCountHtml = counts.redoCount > 0 ? ` (${counts.redoCount})` : '';
  const historyBarHtml = `<div class="drone-history-bar" role="group" aria-label="陳列ルール履歴操作">
    <button type="button" class="btn-sm drone-history-btn" data-action="undo-drone-rules" title="${escapeHtml(undoTitle)}"${undoDisabledAttr}>↶ 元に戻す${undoCountHtml}</button>
    <button type="button" class="btn-sm drone-history-btn" data-action="redo-drone-rules" title="${escapeHtml(redoTitle)}"${redoDisabledAttr}>↷ やり直す${redoCountHtml}</button>
  </div>`;

  const protect = state.droneProtect ?? {
    gateParts: true,
    rebuildable: 'efficient' as const,
  };

  const gatePartsSegHtml = renderSegmentGroup({
    ariaLabel: '未納品のゲート改修パーツ',
    className: 'drone-protect-seg',
    options: [
      {
        label: 'OFF',
        active: !protect.gateParts,
        tone: 'off',
        attrs: { 'data-action': 'set-drone-protect-gate-parts', 'data-value': 'off' },
      },
      {
        label: 'ON',
        active: protect.gateParts,
        attrs: { 'data-action': 'set-drone-protect-gate-parts', 'data-value': 'on' },
      },
    ],
  });

  const rebuildableSegHtml = renderRebuildModeSegment(
    'set-drone-protect-rebuildable',
    'リビルド可能なアイテム全般',
    protect.rebuildable
  );

  const unlockSold = SUPPLY_CONFIG.rebuildUnlockSold;
  const efficientSold = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;

  const rulesHtml = `<div class="drone-rule-list">
    <div class="drone-rule-row">
      <div class="drone-rule-head">
        <div class="drone-rule-title">未納品のゲート改修パーツ</div>
        ${gatePartsSegHtml}
      </div>
      <small class="hint drone-rule-desc">現在フェーズでまだ納品完了していないゲートパーツを自動陳列しません</small>
    </div>
    <div class="drone-rule-row">
      <div class="drone-rule-head">
        <div class="drone-rule-title">リビルド可能なアイテム全般</div>
        ${rebuildableSegHtml}
      </div>
      <small class="hint drone-rule-desc">リビルド先があるアイテム全般を自動陳列しません（解放済: 販売${unlockSold}個〜 / 効率化済: 販売${efficientSold}個〜）</small>
    </div>
  </div>`;

  const protectedIds = getWarehouseItemIds(state).filter(
    (id) =>
      hasStorageSlot(state, id) &&
      getInventoryCount(state, id) > 0 &&
      getAutoShelfOverride(state, id) === null &&
      isAutoProtectedFromAutoShelf(state, id)
  );

  const previewBodyHtml =
    protectedIds.length > 0
      ? `<div class="drone-item-list">
          ${protectedIds
            .map((id) => {
              const reasons = getAutoShelfProtectReasons(state, id);
              const reasonsHtml = reasons
                .map(
                  (reason) =>
                    `<span class="status-chip is-auto-protect">${escapeHtml(formatAutoShelfProtectReasonLabel(reason))}</span>`
                )
                .join('');
              return `<div class="drone-item-row">
                <div class="drone-item-main">
                  ${renderItemLabel(id, { small: true })}
                  <div class="drone-item-chips">${reasonsHtml}</div>
                </div>
                <button type="button" class="btn-sm drone-item-action" data-action="set-auto-shelf-override" data-id="${escapeHtml(id)}" data-mode="allow">陳列OKにする</button>
              </div>`;
            })
            .join('')}
        </div>`
      : renderEmptyHint('現在、倉庫でルールにより自動陳列しない在庫はありません。');

  const overrideItems = ITEMS.filter((item) => getAutoShelfOverride(state, item.id) !== null);
  const overrideBodyHtml =
    overrideItems.length > 0
      ? `<div class="drone-item-list">
          ${overrideItems
            .map((item) => {
              const ov = getAutoShelfOverride(state, item.id);
              const chipHtml =
                ov === 'lock'
                  ? `<span class="status-chip is-shelf-lock">${renderIcon('lock-simple-fill')} 自動陳列しない（個別）</span>`
                  : `<span class="status-chip is-shelf-allow">${renderIcon('lock-simple-open-fill')} 自動陳列OK</span>`;
              return `<div class="drone-item-row">
                <div class="drone-item-main">
                  ${renderItemLabel(item.id, { small: true })}
                  <div class="drone-item-chips">${chipHtml}</div>
                </div>
                <button type="button" class="btn-sm drone-item-action" data-action="set-auto-shelf-override" data-id="${escapeHtml(item.id)}" data-mode="auto">ルールに戻す</button>
              </div>`;
            })
            .join('')}
        </div>`
      : renderEmptyHint('個別に設定しているアイテムはありません。');

  openModal(dialogEl, {
    titleHtml: `${renderIcon('gear-six')} ドローン陳列ルール設定`,
    bodyHtml: `
      ${historyBarHtml}
      ${renderDetailSection('自動陳列しないルール', rulesHtml)}
      ${renderDetailSection(`現在ルールで自動陳列しない在庫（${protectedIds.length}種）`, previewBodyHtml)}
      ${renderDetailSection(`個別設定中のアイテム（${overrideItems.length}種）`, overrideBodyHtml)}
    `,
    onBeforeShow: () => {
      if (dialogEl.dataset) {
        dialogEl.dataset.droneProtectModal = '1';
      }
    },
  });
}
