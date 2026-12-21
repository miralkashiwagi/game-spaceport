import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FX_TIMING_CONFIG,
  createFxController,
  type FxController,
} from '../src/app/fx.ts';
import type { AppContext } from '../src/app/context.ts';
import { createDefaultState } from '../src/engine/state.ts';
import { createRuntimeState } from '../src/engine/simulation.ts';
import { syncShelfSlotsDom } from '../src/ui/renderShop.ts';
import {
  createMockClassListTarget,
  createMockDialog,
  createUiState,
} from './helpers.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

interface MockFxElement {
  tagName: string;
  className: string;
  style: Record<string, string>;
  addEventListener: () => void;
  remove: () => void;
}

function createMockFxLayer() {
  const children: MockFxElement[] = [];
  let html = '';
  return {
    children,
    get innerHTML() {
      return html;
    },
    set innerHTML(value: string) {
      html = value;
      if (value === '') {
        children.length = 0;
      }
    },
    appendChild(el: MockFxElement) {
      children.push(el);
      return el;
    },
  };
}

function createMockFxContext(uiOverrides: Parameters<typeof createUiState>[0] = {}) {
  const fxLayer = createMockFxLayer();
  const toast = {
    ...createMockClassListTarget(),
    textContent: '',
  };
  const infoDialog = createMockDialog();
  const uiState = createUiState(uiOverrides);
  const state = createDefaultState();
  const runtime = createRuntimeState();

  const ctx = {
    dom: {
      headerTop: createMockClassListTarget(),
      newsTicker: createMockClassListTarget(),
      prepTabs: createMockClassListTarget(),
      appMain: createMockClassListTarget(),
      opsDock: createMockClassListTarget(),
      opsBox: createMockClassListTarget(),
      navDrawer: createMockDialog(),
      infoDialog,
      pickDialog: createMockDialog(),
      fxLayer,
      toast,
      saveFile: {},
    },
    debugSession: {},
    state,
    runtime,
    uiState,
    pendingImportState: null,
    persistState() {},
    activateDebugMemoryMode() {},
    syncBodyClasses() {},
    renderAll() {},
    renderTickFrame() {},
    syncHeaderOnDrawerChange() {},
    scrollToTop() {},
    handleActionResult() {},
  } as unknown as AppContext;

  return { ctx, fxLayer, uiState };
}

function withMockFxGlobals(
  options: { reducedMotion: boolean; initialNow?: number },
  run: (controls: {
    setNow: (ms: number) => void;
    registerFx: (fx: FxController) => void;
  }) => void
): void {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const perf = globalThis.performance;
  const hadOwnNow = Object.prototype.hasOwnProperty.call(perf, 'now');
  const prevNowDesc = Object.getOwnPropertyDescriptor(perf, 'now');

  let currentNow = options.initialNow ?? 1000;
  const registeredFx: FxController[] = [];

  const mockWindow = {
    matchMedia(query: string) {
      return {
        matches:
          query === '(prefers-reduced-motion: reduce)' ? options.reducedMotion : false,
      };
    },
    innerWidth: 1280,
    innerHeight: 720,
  };

  const mockDocument = {
    createElement(tagName: string): MockFxElement {
      const el: MockFxElement = {
        tagName: tagName.toUpperCase(),
        className: '',
        style: {},
        addEventListener() {},
        remove() {},
      };
      return el;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };

  (globalThis as Record<string, unknown>).window = mockWindow;
  (globalThis as Record<string, unknown>).document = mockDocument;
  Object.defineProperty(perf, 'now', {
    configurable: true,
    writable: true,
    value: () => currentNow,
  });

  try {
    run({
      setNow(ms: number) {
        currentNow = ms;
      },
      registerFx(fx: FxController) {
        registeredFx.push(fx);
      },
    });
  } finally {
    for (const fx of registeredFx) {
      fx.clearFx();
    }
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
    if (prevDocument === undefined) {
      delete (globalThis as Record<string, unknown>).document;
    } else {
      (globalThis as Record<string, unknown>).document = prevDocument;
    }
    if (hadOwnNow && prevNowDesc) {
      Object.defineProperty(perf, 'now', prevNowDesc);
    } else {
      delete (perf as unknown as Record<string, unknown>).now;
    }
  }
}

function createMockSlotCard(slotIndex: number) {
  const target = createMockClassListTarget();
  target.classList.toggle('slot-card', true);
  target.setAttribute('data-slot-index', String(slotIndex));
  return {
    ...target,
    getAttribute(name: string) {
      return target.attrs.get(name) ?? null;
    },
  };
}

// ===========================================================================
// 1. markSaleFlash: prefers-reduced-motion: reduce 時は soldFlashUntil を設定しない
// ===========================================================================
test('markSaleFlash: prefers-reduced-motion: reduce 時は soldFlashUntil が設定されないこと', () => {
  withMockFxGlobals({ reducedMotion: true, initialNow: 1000 }, ({ registerFx }) => {
    const { ctx, uiState } = createMockFxContext();
    const fx = createFxController(ctx);
    registerFx(fx);

    fx.markSaleFlash([{ slotIndex: 0, itemId: 'food_r1_base', qty: 1, revenue: 100 }]);
    assert.deepEqual(uiState.soldFlashUntil, {});
  });
});

// ===========================================================================
// 2. markSaleFlash: 通常時の点灯・クールダウン中の抑制・クールダウン経過後の再点灯
// ===========================================================================
test('markSaleFlash: 通常時は saleFlashDurationMs 分設定され、クールダウン中は抑制され、経過後は再点灯できること', () => {
  withMockFxGlobals({ reducedMotion: false, initialNow: 1000 }, ({ setNow, registerFx }) => {
    const { ctx, uiState } = createMockFxContext();
    const fx = createFxController(ctx);
    registerFx(fx);

    const sale = { slotIndex: 0, itemId: 'food_r1_base', qty: 1, revenue: 100 };

    // 1回目点灯
    fx.markSaleFlash([sale]);
    const firstUntil = 1000 + FX_TIMING_CONFIG.saleFlashDurationMs;
    assert.equal(uiState.soldFlashUntil[0], firstUntil);

    // 点灯期間中の連続売却はスキップされる
    setNow(1200);
    fx.markSaleFlash([sale]);
    assert.equal(uiState.soldFlashUntil[0], firstUntil);

    // 点灯期限経過後でもクールダウン期間中はスキップされる
    setNow(firstUntil + 50);
    fx.markSaleFlash([sale]);
    assert.equal(uiState.soldFlashUntil[0], firstUntil);

    // クールダウン経過後は再点灯できる
    const cooldownDoneAt =
      1000 + FX_TIMING_CONFIG.saleFlashDurationMs + FX_TIMING_CONFIG.saleFlashCooldownMs;
    setNow(cooldownDoneAt);
    fx.markSaleFlash([sale]);
    assert.equal(
      uiState.soldFlashUntil[0],
      cooldownDoneAt + FX_TIMING_CONFIG.saleFlashDurationMs
    );
  });
});

// ===========================================================================
// 3. triggerMutationFlash: reduce 時の非生成、クールダウン抑制、clearFx 後の再生成
// ===========================================================================
test('triggerMutationFlash: reduce 時はバーストを生成せず、通常時はクールダウン制御され clearFx 後は再生成できること', () => {
  withMockFxGlobals({ reducedMotion: true, initialNow: 2000 }, ({ registerFx }) => {
    const { ctx, fxLayer } = createMockFxContext();
    const fx = createFxController(ctx);
    registerFx(fx);

    fx.triggerMutationFlash('profit', 'food_r1_mid', 0);
    assert.equal(fxLayer.children.length, 0);
  });

  withMockFxGlobals({ reducedMotion: false, initialNow: 2000 }, ({ setNow, registerFx }) => {
    const { ctx, fxLayer } = createMockFxContext();
    const fx = createFxController(ctx);
    registerFx(fx);

    // 1回目で1件生成
    fx.triggerMutationFlash('profit', 'food_r1_mid', 0);
    assert.equal(fxLayer.children.length, 1);
    assert.equal(fxLayer.children[0].className, 'fx-mutation-burst is-profit');

    // mutationBurstCooldownMs 未満の連続呼び出しでは追加生成しない
    setNow(2000 + FX_TIMING_CONFIG.mutationBurstCooldownMs - 1);
    fx.triggerMutationFlash('key', 'food_r1_mut', 0);
    assert.equal(fxLayer.children.length, 1);

    // clearFx() 呼び出し後はクールダウンもリセットされ再び生成できる
    fx.clearFx();
    assert.equal(fxLayer.children.length, 0);
    fx.triggerMutationFlash('use', 'med_r1_final', 0);
    assert.equal(fxLayer.children.length, 1);
    assert.equal(fxLayer.children[0].className, 'fx-mutation-burst is-use');
  });
});

// ===========================================================================
// 4. syncShelfSlotsDom: 要素再利用・クラストグル・HTML更新
// ===========================================================================
test('syncShelfSlotsDom: 既存 .slot-card 要素を再利用しつつクラスと中身HTMLを更新すること', () => {
  withMockFxGlobals({ reducedMotion: false, initialNow: 5000 }, () => {
    const state = createDefaultState();
    state.shelf[0] = { id: 'food_r1_base', q: 3 };
    const uiState = createUiState({ soldFlashUntil: { 0: 5300 } });

    const cards = state.shelf.map((_, idx) => createMockSlotCard(idx));
    const shelfBody = { children: cards } as unknown as HTMLElement;

    const reused1 = syncShelfSlotsDom(shelfBody, state, uiState, false);
    assert.equal(reused1, true);
    assert.equal(cards[0].classList.contains('is-sold-flash'), true);
    assert.equal(cards[0].classList.contains('is-zero-stock'), false);
    assert.equal(cards[0].classList.contains('is-empty'), false);
    assert.equal(cards[1].classList.contains('is-empty'), true);
    assert.match(cards[0].innerHTML, /棚在庫[\s\S]*?>3</);

    // 在庫0 & フラッシュ終了: 同一カードインスタンスを保持したままクラス・中身を更新
    const card0Ref = cards[0];
    state.shelf[0] = { id: 'food_r1_base', q: 0 };
    delete uiState.soldFlashUntil[0];

    const reused2 = syncShelfSlotsDom(shelfBody, state, uiState, false);
    assert.equal(reused2, true);
    assert.equal(shelfBody.children[0], card0Ref);
    assert.equal(cards[0].classList.contains('is-sold-flash'), false);
    assert.equal(cards[0].classList.contains('is-zero-stock'), true);
    assert.match(cards[0].innerHTML, /在庫切れ/);

    // カード数不一致の場合は false
    const emptyShelfBody = { children: [] } as unknown as HTMLElement;
    assert.equal(syncShelfSlotsDom(emptyShelfBody, state, uiState, false), false);
  });
});

// ===========================================================================
// 5. CSS検証: shop.css と fx.css の光過敏症対策ルール
// ===========================================================================
test('CSS検証: shop.css と fx.css に光過敏症対策の緩和設定が含まれること', () => {
  const shopCss = readFileSync(join(__dirname, '../src/styles/components/shop.css'), 'utf8');
  const fxCss = readFileSync(join(__dirname, '../src/styles/components/fx.css'), 'utf8');

  assert.match(
    shopCss,
    /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{\s*\.slot-card\.is-sold-flash\s*\{/
  );
  assert.match(
    shopCss,
    /\.slot-card\s*\{[\s\S]*?transition:\s*border-color 0\.28s ease-out,\s*box-shadow 0\.28s ease-out,\s*background-color 0\.28s ease-out;/
  );

  assert.match(
    fxCss,
    /\.fx-mutation-burst\.is-profit\s*\{[^}]*rgba\(245,\s*197,\s*66,\s*0\.14\)/
  );
  assert.match(
    fxCss,
    /\.fx-mutation-burst\.is-use\s*\{[^}]*rgba\(34,\s*211,\s*238,\s*0\.14\)/
  );
  assert.match(
    fxCss,
    /\.fx-mutation-burst\.is-key\s*\{[^}]*rgba\(244,\s*114,\s*255,\s*0\.18\)/
  );
  assert.match(fxCss, /\.fx-mutation-burst\s*\{\s*animation:\s*fx-burst-fade 900ms ease-in-out forwards;/);
  assert.match(fxCss, /@keyframes fx-burst-fade\s*\{[\s\S]*?38%\s*\{\s*opacity:\s*1;/);
});

// ===========================================================================
// 6. Top Layer (popover="manual") & 開いているダイアログ本体への変異フラッシュ
// ===========================================================================
test('Top Layer対応: infoDialog.open時は本体フラッシュ＋popoverバースト＋mutationトースト前面化とclearFx解除が行われること', () => {
  withMockFxGlobals({ reducedMotion: false, initialNow: 3000 }, ({ registerFx }) => {
    const { ctx, fxLayer } = createMockFxContext();
    const popoverEvents: string[] = [];

    // toast へ Popover API モックを付与
    let toastPopoverOpen = false;
    const toastMock = ctx.dom.toast as unknown as {
      classList: ReturnType<typeof createMockClassListTarget>['classList'];
      textContent: string;
      matches: (sel: string) => boolean;
      showPopover: () => void;
      hidePopover: () => void;
    };
    toastMock.matches = (sel: string) => sel === ':popover-open' && toastPopoverOpen;
    toastMock.showPopover = () => {
      toastPopoverOpen = true;
      popoverEvents.push('toast:show');
    };
    toastMock.hidePopover = () => {
      toastPopoverOpen = false;
      popoverEvents.push('toast:hide');
    };

    // infoDialog へ classList と open=true を付与
    const dialogClasses = createMockClassListTarget();
    Object.assign(ctx.dom.infoDialog, {
      open: true,
      classList: dialogClasses.classList,
    });

    // document.createElement の返却要素へ setAttribute / Popover API モックを付与
    const prevCreateElement = document.createElement.bind(document);
    let burstPopoverOpen = false;
    const burstAttrs = new Map<string, string>();
    (document as unknown as { createElement: (tag: string) => unknown }).createElement = (
      tag: string
    ) => {
      const el = prevCreateElement(tag) as unknown as Record<string, unknown>;
      el.setAttribute = (k: string, v: string) => {
        burstAttrs.set(k, v);
      };
      el.matches = (sel: string) => sel === ':popover-open' && burstPopoverOpen;
      el.showPopover = () => {
        burstPopoverOpen = true;
        popoverEvents.push('burst:show');
      };
      el.hidePopover = () => {
        burstPopoverOpen = false;
        popoverEvents.push('burst:hide');
      };
      return el;
    };

    const fx = createFxController(ctx);
    registerFx(fx);

    // 1) mutation トースト表示: is-mutation 付与 + showPopover
    fx.showToast('変異発生！', 'mutation');
    assert.equal(toastMock.classList.contains('is-mutation'), true);
    assert.equal(toastPopoverOpen, true);
    assert.deepEqual(popoverEvents, ['toast:show']);

    // 2) infoDialog.open = true で triggerMutationFlash:
    //    infoDialog 本体に fx-flash-key が付与され、burst に popover="manual" と showPopover()、
    //    さらに表示中トーストを前面に戻すため toast.hidePopover() -> toast.showPopover() が呼ばれる
    fx.triggerMutationFlash('key', 'food_f3_base');
    assert.equal(dialogClasses.classList.contains('fx-flash-key'), true);
    assert.equal(fxLayer.children.length, 1);
    assert.equal(burstAttrs.get('popover'), 'manual');
    assert.equal(burstPopoverOpen, true);
    assert.deepEqual(popoverEvents, [
      'toast:show',
      'burst:show',
      'toast:hide',
      'toast:show',
    ]);

    // 3) clearFx() で is-mutation 除去 + hidePopover + infoDialog の fx-flash-* 除去
    fx.clearFx();
    assert.equal(toastMock.classList.contains('is-mutation'), false);
    assert.equal(toastPopoverOpen, false);
    assert.equal(dialogClasses.classList.contains('fx-flash-key'), false);
    assert.equal(popoverEvents.at(-1), 'toast:hide');
  });
});

