/**
 * ネイティブ <dialog> を用いたモーダル公開バレル（v2）。
 * 各機能の実装は `./modals/*` に分割し、既存の公開エクスポート互換を100%維持する。
 */
export {
  createDayResultModalPayload,
  openImportSaveConfirmDialog,
  openInfoDialog,
  openLogDialog,
  openStartDayConfirmDialog,
  openStoryLogDialog,
  renderDialogueCardHtml,
  renderStoryCardHtml,
} from './modals/story.ts';
export {
  openGateDialog,
  openWorkshopStatusDialog,
  renderGateContentHtml,
  type GateDialogFeedback,
} from './modals/gate.ts';
export {
  openDexDetailDialog,
  openDiscardAllDockConfirmDialog,
  openDiscardDockItemConfirmDialog,
  openDiscardInventoryConfirmDialog,
  openDiscardShelfConfirmDialog,
  openPickDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openSwapShelfDialog,
  openWarehouseMenuDialog,
} from './modals/item.ts';
export { openDroneProtectDialog } from './modals/drone.ts';
export { openDebugDialog } from './modals/debug.ts';
