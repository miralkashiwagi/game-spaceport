/**
 * モーダル共通フレーム・フォーカス/スクロール維持・確認ダイアログ・自動補充セクション。
 */
import {
  getEffectiveAutoBuyPrice,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
} from '../../engine/selectors.ts';
import type { GameState, ItemDef } from '../../types.ts';
import {
  renderDetailSection,
  renderStatList,
  type StatRow,
} from '../components.ts';
import { escapeHtml, formatNumber } from '../format.ts';
import { renderIcon } from '../icons.ts';
import { renderAutoSupplyControlsHtml } from '../supplyControls.ts';

export const MODAL_IDENTITY_DATASET_KEYS = [
  'gateModal',
  'workshopModal',
  'droneProtectModal',
  'quickUseModal',
  'debugModal',
  'rebuildItemId',
  'dexItemId',
  'shelfMenuSlot',
  'warehouseMenuItemId',
] as const;

export const MODAL_EXTRA_DATASET_KEYS = ['returnMenu', 'celebration'] as const;

export type ModalIdentityDatasetKey = (typeof MODAL_IDENTITY_DATASET_KEYS)[number];

export function clearDialogContext(dialogEl: HTMLDialogElement): void {
  const ds = dialogEl.dataset;
  if (!ds) return;
  for (const key of MODAL_IDENTITY_DATASET_KEYS) {
    delete ds[key];
  }
  for (const key of MODAL_EXTRA_DATASET_KEYS) {
    delete ds[key];
  }
}

export function renderReturnOrCloseFooterHtml(
  returnMenu?: string,
  closeAutofocus = true
): string | undefined {
  if (!returnMenu) return undefined;
  const autofocusAttr = closeAutofocus ? ' autofocus' : '';
  return `<div class="dialog-confirm-actions">
    <button type="button" class="btn-full" data-action="return-to-menu" data-return-menu="${escapeHtml(returnMenu)}">${renderIcon('arrow-left')} メニューに戻る</button>
    <form method="dialog" class="dialog-confirm-form">
      <button type="submit" class="btn-full"${autofocusAttr}>閉じる</button>
    </form>
  </div>`;
}

function showAndFocusDialog(dialogEl: HTMLDialogElement, focusOnReplace = false): void {
  const wasOpen = dialogEl.open;
  if (!wasOpen) {
    dialogEl.showModal();
  }
  if (!wasOpen || focusOnReplace) {
    dialogEl.querySelector?.<HTMLElement>('[autofocus]')?.focus({ preventScroll: true });
  }
}

export interface ModalFrameOptions {
  readonly titleId?: string;
  readonly titleClass?: string;
  readonly titleHtml: string;
  readonly bodyHtml: string;
  readonly footerHtml?: string;
  readonly closeLabel?: string;
  readonly closeClass?: string;
  readonly closeAutofocus?: boolean;
}

function renderModalFrame(options: ModalFrameOptions): string {
  const titleId = options.titleId ?? 'info-dialog-title';
  const titleClass = options.titleClass
    ? `dialog-title ${options.titleClass}`
    : 'dialog-title';
  const footerHtml =
    options.footerHtml ??
    `<form method="dialog" class="dialog-close-form">
      <button type="submit" class="${options.closeClass ?? 'btn-full'}"${options.closeAutofocus === false ? '' : ' autofocus'}>${escapeHtml(options.closeLabel ?? '閉じる')}</button>
    </form>`;

  return `<div class="dialog-inner">
    <header class="dialog-head">
      <h2 id="${escapeHtml(titleId)}" class="${escapeHtml(titleClass)}">${options.titleHtml}</h2>
      <form method="dialog" class="dialog-head-close-form">
        <button type="submit" class="btn-sm dialog-close-btn" aria-label="閉じる">${renderIcon('x')}</button>
      </form>
    </header>
    <div class="dialog-body">
      ${options.bodyHtml}
    </div>
    <footer class="dialog-footer">
      ${footerHtml}
    </footer>
  </div>`;
}

export interface OpenModalOptions extends ModalFrameOptions {
  readonly focusOnReplace?: boolean;
  readonly onBeforeShow?: () => void;
}

function getModalIdentityKey(dialogEl: HTMLDialogElement): string | null {
  const ds = dialogEl.dataset;
  if (!ds) return null;
  const parts = MODAL_IDENTITY_DATASET_KEYS.map((key) => ds[key] ?? '');
  if (parts.every((part) => part === '')) return null;
  return parts.join('|');
}

export function openModal(dialogEl: HTMLDialogElement, options: OpenModalOptions): void {
  const wasOpen = dialogEl.open;
  const prevKey = wasOpen ? getModalIdentityKey(dialogEl) : null;
  const prevScrollTop = wasOpen
    ? (dialogEl.querySelector?.<HTMLElement>('.dialog-body')?.scrollTop ?? 0)
    : 0;

  clearDialogContext(dialogEl);
  options.onBeforeShow?.();
  const nextKey = getModalIdentityKey(dialogEl);
  const preserveScroll = Boolean(wasOpen && prevKey !== null && prevKey === nextKey);

  dialogEl.innerHTML = renderModalFrame(options);
  showAndFocusDialog(dialogEl, options.focusOnReplace ?? false);
  const body = dialogEl.querySelector?.<HTMLElement>('.dialog-body');
  if (body) {
    body.scrollTop = preserveScroll ? prevScrollTop : 0;
  }
}

export interface ConfirmDialogOptions {
  readonly title: string;
  readonly lines: readonly string[];
  readonly stats?: readonly StatRow[];
  readonly confirmLabel: string;
  readonly confirmAction: string;
  readonly confirmAttrs?: Readonly<Record<string, string | number>>;
  readonly variant?: 'danger' | 'warn' | 'pri';
  readonly returnMenu?: string;
}

export function openConfirmDialog(
  dialogEl: HTMLDialogElement,
  options: ConfirmDialogOptions
): void {
  const linesHtml = options.lines.length
    ? `<div class="dialog-lines">${options.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>`
    : '';
  const statsHtml = options.stats?.length ? renderStatList(options.stats) : '';
  const variant = options.variant ?? 'danger';
  const extraAttrsHtml = Object.entries(options.confirmAttrs ?? {})
    .map(([attr, val]) => ` ${attr}="${escapeHtml(String(val))}"`)
    .join('');
  const cancelControlHtml = options.returnMenu
    ? `<button type="button" class="btn-full" data-action="return-to-menu" data-return-menu="${escapeHtml(options.returnMenu)}" autofocus>キャンセル</button>`
    : `<form method="dialog" class="dialog-confirm-form">
        <button type="submit" class="btn-full" autofocus>キャンセル</button>
      </form>`;

  openModal(dialogEl, {
    titleHtml: escapeHtml(options.title),
    bodyHtml: `${linesHtml}${statsHtml}`,
    footerHtml: `<div class="dialog-confirm-actions">
      ${cancelControlHtml}
      <button type="button" class="btn-${variant} btn-full" data-action="${escapeHtml(options.confirmAction)}"${extraAttrsHtml}>${escapeHtml(options.confirmLabel)}</button>
    </div>`,
    onBeforeShow: () => {
      if (dialogEl.dataset && options.returnMenu) {
        dialogEl.dataset.returnMenu = options.returnMenu;
      }
    },
  });
}

export function renderAutoSupplySectionHtml(
  state: GameState,
  item: ItemDef,
  idPrefix: string,
  title: string
): string {
  if (!isMorningAutoUnlocked(state, item.id) && !isRealtimeAutoUnlocked(state, item.id)) {
    return '';
  }
  const effectivePrice = getEffectiveAutoBuyPrice(state, item.id);
  let discountMetaHtml = '';
  if (effectivePrice < item.buyPrice && item.buyPrice > 0) {
    const offPct = Math.round((1 - effectivePrice / item.buyPrice) * 100);
    discountMetaHtml =
      offPct > 0
        ? ` <span class="detail-section-meta-sub">(${offPct}%OFF)</span>`
        : ' <span class="detail-section-meta-sub">(卸価格)</span>';
  }
  const headerMetaHtml = `<span class="detail-section-meta-val">${formatNumber(effectivePrice)} CR/個</span>${discountMetaHtml}`;
  return renderDetailSection(
    title,
    renderAutoSupplyControlsHtml(state, item.id, idPrefix),
    { headerMetaHtml }
  );
}
