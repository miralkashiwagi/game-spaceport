/**
 * アプリケーションのエントリポイント。
 * イベント委譲・タイマー制御・描画同期・ストレージ永続化を束ねる。
 */
import { BUSINESS_DAY_CONFIG, UI_CONFIG } from './config/balance.js';
import {
  buyItem,
  discardInventoryItem,
  promoteToRankA,
  purchaseInterstellarRoute,
  rebuildItem,
  removeShelfSlot,
  repayDebt,
  setShelfSlot,
  toggleAutoOrder,
  toggleFacilitySwitch,
  upgradeFacility,
} from './engine/actions.js';
import {
  createRuntimeState,
  skipBusinessDay,
  startBusinessDay,
  stepBusinessTick,
} from './engine/simulation.js';
import {
  clearState,
  createDefaultState,
  ensureInitialLogs,
  loadState,
  saveState,
} from './engine/state.js';
import { formatNumber } from './ui/format.js';
import { openInfoDialog, openPickDialog } from './ui/modals.js';
import { renderCenterPane } from './ui/renderCenter.js';
import { renderHeaderTop, renderNewsTicker } from './ui/renderHeader.js';
import { renderLeftPane } from './ui/renderLeft.js';
import {
  renderFacilityBox,
  renderLogBox,
  renderOpsBox,
  updateClockDisplay,
} from './ui/renderRight.js';

const dom = {
  headerTop: document.getElementById('header-top'),
  newsTicker: document.getElementById('news-ticker'),
  paneLeft: document.getElementById('pane-left'),
  paneCenter: document.getElementById('pane-center'),
  opsBox: document.getElementById('ops-box'),
  logBox: document.getElementById('log-box'),
  facilityBox: document.getElementById('facility-box'),
  infoDialog: document.getElementById('info-dialog'),
  pickDialog: document.getElementById('pick-dialog'),
  toast: document.getElementById('toast'),
};

let state = loadState();
const runtime = createRuntimeState();
const uiState = {
  tab: 'shelf',
  dexFilter: 'all',
  resetArmed: false,
  discardArmedId: null,
  displayCredits: state.cr,
  closedSections: {},
};

let tickTimer = null;
let toastTimer = null;
let discardTimer = null;
let resetTimer = null;

function showToast(message) {
  if (!message) return;
  dom.toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.textContent = '';
  }, UI_CONFIG.toastDurationMs);
}

function syncBodyClasses() {
  document.body.classList.toggle('is-running', runtime.running);
  document.body.classList.toggle('is-paused', runtime.paused);
}

function renderAll() {
  syncBodyClasses();
  renderHeaderTop(dom.headerTop, state, uiState);
  renderNewsTicker(dom.newsTicker, state);
  renderLeftPane(dom.paneLeft, state, uiState);
  renderCenterPane(dom.paneCenter, state, uiState);
  renderOpsBox(dom.opsBox, state, runtime);
  renderLogBox(dom.logBox, state);
  renderFacilityBox(dom.facilityBox, state, uiState);
}

function renderTickFrame() {
  updateClockDisplay(runtime);
  renderHeaderTop(dom.headerTop, state, uiState);
  renderCenterPane(dom.paneCenter, state, uiState);
  renderLogBox(dom.logBox, state);
}

function handleActionResult(result) {
  if (result?.toast) {
    showToast(result.toast);
  }
  if (result?.ok) {
    saveState(state);
    renderAll();
  }
  if (result?.modal) {
    openInfoDialog(dom.infoDialog, result.modal);
  }
}

function stopTickTimer() {
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function showDaySummary(summary) {
  if (!summary) return;
  openInfoDialog(dom.infoDialog, {
    title: `Day ${summary.finishedDay} 営業終了`,
    stats: [
      { label: '売上', value: `${formatNumber(summary.revenue)} CR` },
      { label: '仕入れ・発注支出', value: `${formatNumber(summary.expense)} CR` },
      {
        label: '純利益',
        value: `${summary.profit >= 0 ? '+' : ''}${formatNumber(summary.profit)} CR`,
        color: summary.profit >= 0 ? 'var(--accent)' : 'var(--err)',
      },
    ],
    lines: [`Day ${summary.nextDay} の準備に進めます。`],
  });
}

function startTickTimer() {
  stopTickTimer();
  const intervalMs = BUSINESS_DAY_CONFIG.tickMsBySpeed[runtime.speed] ?? 85;
  tickTimer = setInterval(() => {
    const stepResult = stepBusinessTick(state, runtime);
    if (stepResult.ended) {
      stopTickTimer();
      saveState(state);
      renderAll();
      showDaySummary(stepResult.summary);
    } else {
      renderTickFrame();
    }
  }, intervalMs);
}

function handleReset() {
  if (!uiState.resetArmed) {
    uiState.resetArmed = true;
    renderHeaderTop(dom.headerTop, state, uiState);
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      if (uiState.resetArmed) {
        uiState.resetArmed = false;
        renderHeaderTop(dom.headerTop, state, uiState);
      }
    }, UI_CONFIG.confirmArmTimeoutMs);
    return;
  }

  clearTimeout(resetTimer);
  stopTickTimer();
  clearState();
  runtime.running = false;
  runtime.paused = false;
  runtime.tick = 0;
  uiState.resetArmed = false;
  uiState.discardArmedId = null;
  state = createDefaultState();
  ensureInitialLogs(state);
  uiState.displayCredits = state.cr;
  saveState(state);
  renderAll();
  showToast('セーブデータを初期化しました');
}

function handleDiscard(itemId) {
  if (runtime.running) return;
  if (uiState.discardArmedId !== itemId) {
    uiState.discardArmedId = itemId;
    renderLeftPane(dom.paneLeft, state, uiState);
    clearTimeout(discardTimer);
    discardTimer = setTimeout(() => {
      if (uiState.discardArmedId === itemId) {
        uiState.discardArmedId = null;
        renderLeftPane(dom.paneLeft, state, uiState);
      }
    }, UI_CONFIG.confirmArmTimeoutMs);
    return;
  }

  clearTimeout(discardTimer);
  uiState.discardArmedId = null;
  handleActionResult(discardInventoryItem(state, itemId, runtime.running));
}

// イベント委譲：全アクションを data-action で集約
document.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn || btn.disabled) return;

  const { action } = btn.dataset;
  const canEditShelf = !runtime.running || runtime.paused;

  switch (action) {
    case 'buy':
      handleActionResult(buyItem(state, btn.dataset.id, Number(btn.dataset.qty), runtime.running));
      break;

    case 'rebuild': {
      const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
      handleActionResult(rebuildItem(state, btn.dataset.id, count, runtime.running));
      break;
    }

    case 'discard':
      handleDiscard(btn.dataset.id);
      break;

    case 'open-pick':
      if (canEditShelf) {
        openPickDialog(dom.pickDialog, state, Number(btn.dataset.slot));
      }
      break;

    case 'pick-slot-item': {
      const slotIndex = Number(btn.dataset.slot);
      const nextItemId = btn.dataset.id || null;
      const res = setShelfSlot(state, slotIndex, nextItemId, canEditShelf);
      dom.pickDialog.close();
      handleActionResult(res);
      break;
    }

    case 'remove-slot':
      handleActionResult(removeShelfSlot(state, Number(btn.dataset.slot), canEditShelf));
      break;

    case 'toggle-auto':
      handleActionResult(toggleAutoOrder(state, btn.dataset.id));
      break;

    case 'switch-tab':
      uiState.tab = btn.dataset.tab;
      renderCenterPane(dom.paneCenter, state, uiState);
      break;

    case 'set-dex-filter':
      uiState.dexFilter = btn.dataset.filter;
      renderCenterPane(dom.paneCenter, state, uiState);
      break;

    case 'upgrade-facility':
      handleActionResult(upgradeFacility(state, btn.dataset.id, runtime.running));
      break;

    case 'toggle-facility':
      handleActionResult(toggleFacilitySwitch(state, btn.dataset.id));
      break;

    case 'repay':
      handleActionResult(repayDebt(state, btn.dataset.all === '1', runtime.running));
      break;

    case 'promote':
      handleActionResult(promoteToRankA(state, runtime.running));
      break;

    case 'buy-route':
      handleActionResult(purchaseInterstellarRoute(state, runtime.running));
      break;

    case 'start-day':
      if (startBusinessDay(state, runtime)) {
        renderAll();
        startTickTimer();
      }
      break;

    case 'toggle-pause':
      if (!runtime.running) break;
      runtime.paused = !runtime.paused;
      syncBodyClasses();
      if (runtime.paused) {
        stopTickTimer();
      } else {
        startTickTimer();
      }
      renderOpsBox(dom.opsBox, state, runtime);
      break;

    case 'set-speed':
      runtime.speed = Number(btn.dataset.speed) === 2 ? 2 : 1;
      if (runtime.running && !runtime.paused) {
        startTickTimer();
      }
      renderOpsBox(dom.opsBox, state, runtime);
      break;

    case 'skip-day': {
      if (!runtime.running) break;
      stopTickTimer();
      const summary = skipBusinessDay(state, runtime);
      saveState(state);
      renderAll();
      showDaySummary(summary);
      break;
    }

    case 'reset':
      handleReset();
      break;

    default:
      break;
  }
});

// <details> の開閉状態を保持（toggleはバブリングしないためcaptureで取得）
document.addEventListener(
  'toggle',
  (event) => {
    const el = event.target;
    if (!(el instanceof HTMLDetailsElement)) return;
    const secKey = el.dataset.sec;
    if (!secKey) return;
    uiState.closedSections[secKey] = !el.open;
  },
  true
);

// クレジット数値の滑らかなカウントアップアニメーション
function animateCredits() {
  const el = document.getElementById('credits-val');
  if (el) {
    const diff = state.cr - uiState.displayCredits;
    if (Math.abs(diff) < 1) {
      uiState.displayCredits = state.cr;
    } else {
      uiState.displayCredits += diff * 0.2;
    }
    el.textContent = formatNumber(uiState.displayCredits);
  }
  requestAnimationFrame(animateCredits);
}

renderAll();
requestAnimationFrame(animateCredits);
