/**
 * アプリケーション層の共有コンテキストと型定義。
 */
import type { DebugSession } from '../debug/debugMode.ts';
import type { DroneRuleHistoryState } from '../engine/droneRuleHistory.ts';
import type {
  ActionResult,
  GameState,
  RuntimeState,
  UiState,
} from '../types.ts';

export interface AppDom {
  readonly headerTop: HTMLElement;
  readonly newsTicker: HTMLElement;
  readonly prepTabs: HTMLElement;
  readonly appMain: HTMLElement;
  readonly opsDock: HTMLElement;
  readonly opsBox: HTMLElement;
  readonly navDrawer: HTMLDialogElement;
  readonly infoDialog: HTMLDialogElement;
  readonly pickDialog: HTMLDialogElement;
  readonly fxLayer: HTMLElement;
  readonly toast: HTMLElement;
  readonly saveFile: HTMLInputElement;
}

export interface AppContext {
  readonly dom: AppDom;
  readonly debugSession: DebugSession;
  state: GameState;
  readonly runtime: RuntimeState;
  readonly uiState: UiState;
  readonly droneRuleHistory: DroneRuleHistoryState;
  pendingImportState: GameState | null;
  persistState(): void;
  activateDebugMemoryMode(): void;
  syncBodyClasses(): void;
  renderAll(): void;
  renderTickFrame(): void;
  syncHeaderOnDrawerChange(): void;
  scrollToTop(): void;
  handleActionResult(
    result: ActionResult | null | undefined,
    options?: {
      replaceModal?: boolean;
      toastTone?: 'default' | 'unlock' | 'mutation';
      deferModal?: boolean;
    }
  ): void;
}
