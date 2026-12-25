/**
 * 自動補充（朝補充・随時補充）コントロールの共通描画ヘルパー。
 */
import { SUPPLY_CONFIG } from '../config/balance.ts';
import {
  getMorningAutoTargetQty,
  getRealtimeAutoTargetQty,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
} from '../engine/selectors.ts';
import type { GameState } from '../types.ts';
import { renderSegmentToggle } from './components.ts';
import { escapeHtml } from './format.ts';

interface AutoSupplyBlockOptions {
  readonly itemId: string;
  readonly idPrefix: string;
  readonly kind: 'morning' | 'realtime';
  readonly enabled: boolean;
  readonly targetQty: number;
  readonly toggleAction: 'toggle-auto-morning' | 'toggle-auto-realtime';
  readonly toggleLabel: string;
  readonly qtyAction: 'set-auto-morning-qty' | 'set-auto-realtime-qty';
  readonly hintHtml?: string;
}

function renderAutoSupplyBlock(options: AutoSupplyBlockOptions): string {
  const escapedId = escapeHtml(options.itemId);
  const inputId = `${escapeHtml(options.idPrefix)}-${options.kind}-qty`;
  const presetsHtml = SUPPLY_CONFIG.targetQtyPresets
    .map(
      (preset) =>
        `<button type="button" class="btn-sm ${options.targetQty === preset ? 'btn-pri' : ''}" data-action="${options.qtyAction}" data-id="${escapedId}" data-qty="${preset}">${preset}</button>`
    )
    .join('');

  return `<div class="auto-supply-block">
    <div class="auto-supply-head">
      ${renderSegmentToggle({
        labelHtml: escapeHtml(options.toggleLabel),
        ariaLabel: options.toggleLabel,
        action: options.toggleAction,
        enabled: options.enabled,
        attrs: { 'data-id': options.itemId },
      })}
    </div>
    <div class="auto-qty-row">
      <label class="auto-qty-label" for="${inputId}">目標在庫</label>
      <div class="auto-qty-controls">
        ${presetsHtml}
        <input type="number" id="${inputId}" class="auto-qty-input mono" min="${SUPPLY_CONFIG.minTargetQty}" max="${SUPPLY_CONFIG.maxTargetQty}" step="1" inputmode="numeric" value="${options.targetQty}" data-auto-qty-input="${options.kind}" data-id="${escapedId}">
      </div>
    </div>
    ${options.hintHtml ?? ''}
  </div>`;
}

export function renderAutoSupplyControlsHtml(
  state: GameState,
  itemId: string,
  idPrefix = 'auto'
): string {
  const morningUnlocked = isMorningAutoUnlocked(state, itemId);
  const realtimeUnlocked = isRealtimeAutoUnlocked(state, itemId);
  if (!morningUnlocked && !realtimeUnlocked) return '';

  const blocks: string[] = [];

  if (morningUnlocked) {
    blocks.push(
      renderAutoSupplyBlock({
        itemId,
        idPrefix,
        kind: 'morning',
        enabled: Boolean(state.autoMorning[itemId]),
        targetQty: getMorningAutoTargetQty(state, itemId),
        toggleAction: 'toggle-auto-morning',
        toggleLabel: '朝補充',
        qtyAction: 'set-auto-morning-qty',
      })
    );
  }

  if (realtimeUnlocked) {
    const rQty = getRealtimeAutoTargetQty(state, itemId);
    const trigger = Math.max(1, Math.floor(rQty / 2));
    blocks.push(
      renderAutoSupplyBlock({
        itemId,
        idPrefix,
        kind: 'realtime',
        enabled: Boolean(state.autoRealtime[itemId]),
        targetQty: rQty,
        toggleAction: 'toggle-auto-realtime',
        toggleLabel: '随時補充',
        qtyAction: 'set-auto-realtime-qty',
        hintHtml: `<small class="hint">在庫 ${trigger}個未満で目標数まで自動補充</small>`,
      })
    );
  }

  return `<div class="auto-supply-list">${blocks.join('')}</div>`;
}
