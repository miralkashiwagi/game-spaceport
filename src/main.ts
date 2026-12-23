/**
 * アプリケーションのエントリポイント。
 * 状態・DOM結線と各種イベントリスナーのブートストラップを担当する。
 */
import { createClickActionDispatcher } from './app/actionHandlers.ts';
import type { AppContext, AppDom } from './app/context.ts';
import { createFxController } from './app/fx.ts';
import { createGameLoopController } from './app/gameLoop.ts';
import { createModalController, getActiveInfoModal } from './app/modalController.ts';
import { createSaveController } from './app/saveController.ts';
import { createDebugSession } from './debug/debugMode.ts';
import { createDroneRuleHistory } from './engine/droneRuleHistory.ts';
import { createRuntimeState } from './engine/simulation.ts';
import { loadState, saveState } from './engine/state.ts';
import type { ActionResult, UiState } from './types.ts';
import { renderDrawer } from './ui/renderDrawer.ts';
import { renderHeaderTop, renderNewsTicker, renderPrepTabs } from './ui/renderHeader.ts';
import { renderMain, renderMainTickFrame } from './ui/renderMain.ts';
import { renderOpsBox, updateClockDisplay } from './ui/renderOps.ts';
import {
  isMuted,
  playFanfareSound,
  playGateEndingFanfareSound,
  playGateStageFanfareSound,
} from './ui/sound.ts';

function requireElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required DOM element "#${id}" not found`);
  }
  return el as T;
}

const dom: AppDom = {
  headerTop: requireElement<HTMLElement>('header-top'),
  newsTicker: requireElement<HTMLElement>('news-ticker'),
  prepTabs: requireElement<HTMLElement>('prep-tabs'),
  appMain: requireElement<HTMLElement>('app-main'),
  opsDock: requireElement<HTMLElement>('ops-dock'),
  opsBox: requireElement<HTMLElement>('ops-box'),
  navDrawer: requireElement<HTMLDialogElement>('nav-drawer'),
  infoDialog: requireElement<HTMLDialogElement>('info-dialog'),
  pickDialog: requireElement<HTMLDialogElement>('pick-dialog'),
  fxLayer: requireElement<HTMLElement>('fx-layer'),
  toast: requireElement<HTMLElement>('toast'),
  saveFile: requireElement<HTMLInputElement>('save-file'),
};

const debugSession = createDebugSession({ isDev: import.meta.env.DEV });
const initialState = loadState();
const runtime = createRuntimeState();
const uiState: UiState = {
  prepTab: 'shop',
  marketVenue: 'lobby',
  lastMarketVisitDay: null,
  salvageOpenZone: null,
  drawerOpen: false,
  dexFilter: 'all',
  sourceFilter: 'all',
  analysisFilter: 'all',
  resetArmed: false,
  displayCredits: initialState.cr,
  lastDaySummary: null,
  soldFlashUntil: {},
  muted: isMuted(),
  debugEnabled: debugSession.enabled,
  debugMemoryOnly: debugSession.memoryOnly,
};

let lastTickHeaderKey = '';

function getTickHeaderKey(): string {
  return `${ctx.state.cr}|${ctx.state.debt}|${ctx.state.day}|${ctx.state.gateStage}|${runtime.running ? 1 : 0}|${uiState.drawerOpen ? 1 : 0}|${uiState.debugMemoryOnly ? 1 : 0}`;
}

function scrollToTop(): void {
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

const ctx: AppContext = {
  dom,
  debugSession,
  state: initialState,
  runtime,
  uiState,
  droneRuleHistory: createDroneRuleHistory(),
  pendingImportState: null,
  persistState(): void {
    if (!debugSession.memoryOnly) {
      saveState(ctx.state);
    }
  },
  activateDebugMemoryMode(): void {
    debugSession.activateMemoryOnly();
    uiState.debugMemoryOnly = debugSession.memoryOnly;
  },
  syncBodyClasses(): void {
    const showOps = runtime.running || uiState.prepTab === 'shop';
    document.body.classList.toggle('is-running', runtime.running);
    document.body.classList.toggle('is-paused', runtime.paused);
    document.body.classList.toggle('has-ops-dock', showOps);
    document.body.classList.toggle('is-gate-cleared', ctx.state.end);
    document.body.dataset.gateStage = String(ctx.state.gateStage);
    dom.opsDock.hidden = !showOps;
  },
  renderAll(): void {
    ctx.syncBodyClasses();
    renderHeaderTop(dom.headerTop, ctx.state, uiState, runtime.running);
    lastTickHeaderKey = getTickHeaderKey();
    renderNewsTicker(dom.newsTicker, ctx.state);
    renderPrepTabs(dom.prepTabs, ctx.state, uiState, runtime.running);
    renderMain(dom.appMain, ctx.state, runtime, uiState);
    renderOpsBox(dom.opsBox, ctx.state, runtime, uiState);
    if (dom.navDrawer.open) {
      renderDrawer(dom.navDrawer, ctx.state, uiState);
    }
    fx.scheduleCreditsAnimation();
  },
  renderTickFrame(): void {
    updateClockDisplay(ctx.state, runtime);
    const headerKey = getTickHeaderKey();
    if (headerKey !== lastTickHeaderKey) {
      lastTickHeaderKey = headerKey;
      renderHeaderTop(dom.headerTop, ctx.state, uiState, runtime.running);
    }
    renderMainTickFrame(ctx.state, uiState);
    fx.scheduleCreditsAnimation();
  },
  syncHeaderOnDrawerChange(): void {
    renderHeaderTop(dom.headerTop, ctx.state, uiState, runtime.running);
    lastTickHeaderKey = getTickHeaderKey();
  },
  scrollToTop,
  handleActionResult(
    result: ActionResult | null | undefined,
    options?: {
      replaceModal?: boolean;
      toastTone?: 'default' | 'unlock' | 'mutation';
      deferModal?: boolean;
    }
  ): void {
    if (result && !result.ok) {
      fx.showToast(
        result.toast || '実行できません。必要条件・所持数・資金・倉庫の空きを確認してください'
      );
    } else if (result?.toast) {
      fx.showToast(result.toast, options?.toastTone ?? 'default');
    }
    if (result?.ok) {
      ctx.persistState();
      ctx.renderAll();
    }
    if (result?.modal) {
      if (result.modal.celebration === 'ending') {
        playGateEndingFanfareSound();
      } else if (result.modal.celebration === 'gate') {
        playGateStageFanfareSound();
      } else {
        playFanfareSound();
      }
      if (!options?.deferModal) {
        modals.showInfoDialog(result.modal, { replace: options?.replaceModal });
      }
    }
  },
};

const fx = createFxController(ctx);
const modals = createModalController(ctx, fx);
const gameLoop = createGameLoopController(ctx, fx, modals);
const save = createSaveController(ctx, fx, modals, gameLoop);
const dispatchClickAction = createClickActionDispatcher({
  ctx,
  fx,
  modals,
  gameLoop,
  save,
});

modals.bindDialogListeners();

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const btn = target.closest<HTMLButtonElement>('[data-action]');
  if (!btn || btn.disabled) return;
  dispatchClickAction(btn);
});

dom.saveFile.addEventListener('change', () => {
  void save.handleSaveFileSelected();
});

document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  ) {
    return;
  }
  if (
    dom.infoDialog.open &&
    getActiveInfoModal(dom.infoDialog)?.kind === 'droneProtect' &&
    !event.altKey &&
    (event.ctrlKey || event.metaKey)
  ) {
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      const btn = dom.infoDialog.querySelector<HTMLButtonElement>(
        '[data-action="undo-drone-rules"]'
      );
      if (btn && !btn.disabled) {
        event.preventDefault();
        btn.click();
      }
      return;
    }
    if ((key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey)) {
      const btn = dom.infoDialog.querySelector<HTMLButtonElement>(
        '[data-action="redo-drone-rules"]'
      );
      if (btn && !btn.disabled) {
        event.preventDefault();
        btn.click();
      }
      return;
    }
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (dom.navDrawer.open || dom.infoDialog.open || dom.pickDialog.open) return;

  if (event.code === 'Space') {
    event.preventDefault();
    gameLoop.handleSpaceKey();
    return;
  }

  if (!runtime.running && /^[1-5]$/.test(event.key)) {
    const shortcut = document.querySelector<HTMLButtonElement>(
      `[data-shortcut-tab="${event.key}"]`
    );
    if (shortcut && !shortcut.disabled) {
      event.preventDefault();
      shortcut.click();
    }
  }
});

function toggleNewsTicker(): void {
  const expanded = dom.newsTicker.classList.toggle('is-expanded');
  dom.newsTicker.setAttribute('aria-expanded', String(expanded));
  dom.newsTicker.setAttribute(
    'aria-label',
    expanded
      ? 'ニュース全文を表示中。閉じるにはクリックまたはEnterキー'
      : 'ニュース全文を表示'
  );
}

dom.newsTicker.addEventListener('click', toggleNewsTicker);
dom.newsTicker.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  toggleNewsTicker();
});

ctx.renderAll();
modals.maybeShowOpeningStory();
