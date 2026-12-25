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
  children: MockFxElement[];
  attrs: Map<string, string>;
  style: {
    pointerEvents?: string;
    setProperty?: (k: string, v: string) => void;
    [prop: string]: unknown;
  };
  classList: ReturnType<typeof createMockClassListTarget>['classList'];
  appendChild: (child: MockFxElement) => MockFxElement;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  addEventListener: (type: string, fn: EventListenerOrEventListenerObject, capture?: boolean) => void;
  removeEventListener: (type: string, fn: EventListenerOrEventListenerObject, capture?: boolean) => void;
  dispatchEvent: (event: Record<string, unknown>) => void;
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
  options: { reducedMotion: boolean; compactDevice?: boolean; initialNow?: number },
  run: (controls: {
    setNow: (ms: number) => void;
    registerFx: (fx: FxController) => void;
    dispatchDocumentEvent: (type: string, event: Record<string, unknown>) => void;
    body: ReturnType<typeof createMockClassListTarget>;
  }) => void
): void {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const perf = globalThis.performance;
  const hadOwnNow = Object.prototype.hasOwnProperty.call(perf, 'now');
  const prevNowDesc = Object.getOwnPropertyDescriptor(perf, 'now');

  let currentNow = options.initialNow ?? 1000;
  const registeredFx: FxController[] = [];
  const docListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  const mockBody = createMockClassListTarget();

  const mockWindow = {
    matchMedia(query: string) {
      if (query === '(prefers-reduced-motion: reduce)') {
        return { matches: options.reducedMotion };
      }
      if (query === '(width <= 720px), (pointer: coarse)') {
        return { matches: Boolean(options.compactDevice) };
      }
      return { matches: false };
    },
    innerWidth: options.compactDevice ? 390 : 1280,
    innerHeight: options.compactDevice ? 844 : 720,
  };

  const mockDocument = {
    body: mockBody,
    createElement(tagName: string): MockFxElement {
      const classTarget = createMockClassListTarget();
      let classNameValue = '';
      const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
      const styleObj: MockFxElement['style'] = {
        setProperty(k: string, v: string) {
          styleObj[k] = v;
        },
      };
      const el: MockFxElement = {
        tagName: tagName.toUpperCase(),
        get className() {
          return classNameValue;
        },
        set className(value: string) {
          classNameValue = value;
          classTarget.classes.clear();
          for (const token of value.split(/\s+/).filter(Boolean)) {
            classTarget.classes.add(token);
          }
        },
        children: [],
        attrs: classTarget.attrs,
        style: styleObj,
        classList: {
          toggle(name: string, force?: boolean) {
            const res = classTarget.classList.toggle(name, force);
            classNameValue = Array.from(classTarget.classes).join(' ');
            return res;
          },
          add(...names: string[]) {
            classTarget.classList.add(...names);
            classNameValue = Array.from(classTarget.classes).join(' ');
          },
          contains(name: string) {
            return classTarget.classList.contains(name);
          },
          remove(...names: string[]) {
            classTarget.classList.remove(...names);
            classNameValue = Array.from(classTarget.classes).join(' ');
          },
        },
        appendChild(child: MockFxElement) {
          el.children.push(child);
          return child;
        },
        setAttribute(k: string, v: string) {
          classTarget.setAttribute(k, v);
        },
        getAttribute(k: string) {
          return classTarget.attrs.get(k) ?? null;
        },
        addEventListener(type: string, fn: EventListenerOrEventListenerObject) {
          let set = listeners.get(type);
          if (!set) {
            set = new Set();
            listeners.set(type, set);
          }
          set.add(fn);
        },
        removeEventListener(type: string, fn: EventListenerOrEventListenerObject) {
          listeners.get(type)?.delete(fn);
        },
        dispatchEvent(event: Record<string, unknown>) {
          const type = String(event.type ?? '');
          const set = listeners.get(type);
          if (!set) return;
          for (const fn of Array.from(set)) {
            if (typeof fn === 'function') fn(event as unknown as Event);
            else fn.handleEvent(event as unknown as Event);
          }
        },
        remove() {},
      };
      return el;
    },
    addEventListener(type: string, fn: EventListenerOrEventListenerObject) {
      let set = docListeners.get(type);
      if (!set) {
        set = new Set();
        docListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: EventListenerOrEventListenerObject) {
      docListeners.get(type)?.delete(fn);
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
      dispatchDocumentEvent(type: string, event: Record<string, unknown>) {
        const set = docListeners.get(type);
        if (!set) return;
        for (const fn of Array.from(set)) {
          if (typeof fn === 'function') fn(event as unknown as Event);
          else fn.handleEvent(event as unknown as Event);
        }
      },
      body: mockBody,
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

// ===========================================================================
// 7. spawnGateCelebrationFx: 通常段階 (20〜80%) の超軽量構成（シェイクなし）
// ===========================================================================
test('spawnGateCelebrationFx(false): ステージ・フラッシュ・リング1本・星屑6個（計8要素）・シェイク無しで生成され clearFx で解除されること', () => {
  withMockFxGlobals({ reducedMotion: false, initialNow: 4000 }, ({ registerFx, body }) => {
    const { ctx, fxLayer } = createMockFxContext();
    const popoverCalls: string[] = [];

    const prevCreateElement = document.createElement.bind(document);
    (document as unknown as { createElement: (tag: string) => unknown }).createElement = (
      tag: string
    ) => {
      const el = prevCreateElement(tag) as unknown as MockFxElement & {
        showPopover?: () => void;
        hidePopover?: () => void;
      };
      el.showPopover = () => popoverCalls.push(`show:${el.className}`);
      el.hidePopover = () => popoverCalls.push(`hide:${el.className}`);
      return el;
    };

    const fx = createFxController(ctx);
    registerFx(fx);

    fx.spawnGateCelebrationFx(false);

    assert.equal(FX_TIMING_CONFIG.gateStageCleanupMs, 900);
    assert.equal(FX_TIMING_CONFIG.gateStageSparkCount, 6);
    assert.equal(fxLayer.children.length, 1);
    const stage = fxLayer.children[0];
    assert.equal(stage.className, 'fx-gate-stage');
    assert.equal(stage.getAttribute('popover'), 'manual');
    assert.equal(body.classList.contains('fx-screen-shake'), false);
    assert.equal(body.classList.contains('fx-screen-shake-ending'), false);
    assert.ok(popoverCalls.includes('show:fx-gate-stage'));

    const classes = stage.children.map((c) => c.className);
    assert.equal(stage.children.length, 8);
    assert.equal(classes.filter((c) => c === 'fx-gate-flash').length, 1);
    assert.equal(classes.filter((c) => c === 'fx-gate-ring ring-1').length, 1);
    assert.equal(classes.filter((c) => c.startsWith('fx-gate-ring ')).length, 1);
    assert.equal(classes.filter((c) => c === 'fx-gate-charge').length, 0);
    assert.equal(classes.filter((c) => c === 'fx-gate-core').length, 0);
    assert.equal(classes.filter((c) => c === 'fx-gate-sunburst').length, 0);

    const sparks = stage.children.filter((c) => c.className === 'fx-gate-spark');
    assert.equal(sparks.length, FX_TIMING_CONFIG.gateStageSparkCount);
    assert.equal(sparks[0].style['--fx-delay'], '0ms');
    assert.equal(sparks[1].style['--fx-delay'], '35ms');
    assert.equal(sparks[2].style['--fx-delay'], '0ms');
    for (const prop of ['--fx-angle', '--fx-dist', '--fx-delay', '--fx-size', '--fx-rot', '--fx-color']) {
      assert.ok(Boolean(sparks[0].style[prop]), `spark should define ${prop}`);
    }

    fx.clearFx();
    assert.equal(fxLayer.children.length, 0);
    assert.equal(body.classList.contains('fx-screen-shake'), false);
    assert.ok(popoverCalls.some((entry) => entry.startsWith('hide:fx-gate-stage')));
  });
});

// ===========================================================================
// 8. spawnGateCelebrationFx(true): 2フェーズ分離・即座片付け・スキップ・タイマー発火・clearFx抑止
// ===========================================================================
test('spawnGateCelebrationFx(true): Phase1はchargeのみ・reveal時に即片付け・Phase2はフラッシュ+リング2本+星屑8個・シェイク無しで動作すること', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });

  withMockFxGlobals(
    { reducedMotion: false, initialNow: 5000 },
    ({ registerFx, dispatchDocumentEvent, body }) => {
      const { ctx, fxLayer } = createMockFxContext();
      const events: string[] = [];
      let nextStageId = 1;
      const stageIds = new WeakMap<object, number>();
      const removedStages: number[] = [];

      const prevCreateElement = document.createElement.bind(document);
      (document as unknown as { createElement: (tag: string) => unknown }).createElement = (
        tag: string
      ) => {
        const el = prevCreateElement(tag) as unknown as MockFxElement & {
          matches?: (sel: string) => boolean;
          showPopover?: () => void;
          hidePopover?: () => void;
        };
        let popoverOpen = false;
        const origSetAttribute = el.setAttribute.bind(el);
        el.setAttribute = (k: string, v: string) => {
          origSetAttribute(k, v);
          if (k === 'popover' && !stageIds.has(el)) {
            stageIds.set(el, nextStageId++);
          }
        };
        el.matches = (sel: string) => sel === ':popover-open' && popoverOpen;
        el.showPopover = () => {
          popoverOpen = true;
          const id = stageIds.get(el) ?? 0;
          events.push(`show#${id}:${el.className}`);
        };
        el.hidePopover = () => {
          popoverOpen = false;
          const id = stageIds.get(el) ?? 0;
          events.push(`hide#${id}:${el.className}`);
        };
        el.remove = () => {
          const id = stageIds.get(el);
          if (id !== undefined) removedStages.push(id);
        };
        return el;
      };

      const fx = createFxController(ctx);
      registerFx(fx);

      assert.equal(FX_TIMING_CONFIG.gateEndingCleanupMs, 1400);
      assert.equal(FX_TIMING_CONFIG.gateEndingModalDelayMs, 420);
      assert.equal(FX_TIMING_CONFIG.gateEndingSparkCount, 8);

      // A) Phase 1 (chargeStage) 生成 -> クリックで即座に chargeStage 片付け & revealModal -> Phase 2 (burstStage) 生成
      let revealCount = 0;
      fx.spawnGateCelebrationFx(true, {
        onRevealModal: () => {
          revealCount += 1;
          events.push('reveal');
        },
      });

      assert.equal(fxLayer.children.length, 1);
      const chargeStage = fxLayer.children[0];
      const chargeId = stageIds.get(chargeStage);
      assert.equal(chargeStage.className, 'fx-gate-stage is-ending is-charging is-waiting-reveal');
      assert.equal(chargeStage.children.length, 1);
      assert.equal(chargeStage.children.filter((c) => c.className === 'fx-gate-charge').length, 1);
      assert.equal(chargeStage.children.filter((c) => c.className === 'fx-gate-core').length, 0);
      assert.equal(events.filter((e) => e.startsWith(`show#${chargeId}:`)).length, 1);
      assert.equal(events.filter((e) => e.startsWith(`hide#${chargeId}:`)).length, 0);

      chargeStage.dispatchEvent({
        type: 'click',
        preventDefault() {},
        stopPropagation() {},
      });
      assert.equal(revealCount, 1);
      assert.equal(chargeStage.classList.contains('is-waiting-reveal'), false);

      // revealModal() 時に chargeStage が即座に hidePopover & remove され、レイヤー重複がないこと
      assert.equal(events.filter((e) => e.startsWith(`show#${chargeId}:`)).length, 1);
      assert.equal(events.filter((e) => e.startsWith(`hide#${chargeId}:`)).length, 1);
      assert.ok(removedStages.includes(chargeId!));
      assert.ok(events.indexOf(`hide#${chargeId}:fx-gate-stage is-ending is-charging`) < events.indexOf('reveal'));

      // Phase 2 (burstStage) が生成され、1回だけ showPopover されていること
      assert.equal(fxLayer.children.length, 2);
      const burstStage = fxLayer.children[1];
      const burstId = stageIds.get(burstStage);
      assert.equal(burstStage.className, 'fx-gate-stage is-ending is-burst');
      assert.equal(burstStage.children.filter((c) => c.className === 'fx-gate-flash is-ending').length, 1);
      assert.equal(burstStage.children.filter((c) => c.className === 'fx-gate-sunburst').length, 0);
      assert.equal(burstStage.children.filter((c) => c.className === 'fx-gate-ring ring-1').length, 1);
      assert.equal(burstStage.children.filter((c) => c.className === 'fx-gate-ring ring-2').length, 1);
      assert.equal(burstStage.children.filter((c) => c.className.startsWith('fx-gate-ring ')).length, 2);
      const burstSparks = burstStage.children.filter((c) => c.className === 'fx-gate-spark');
      assert.equal(burstSparks.length, FX_TIMING_CONFIG.gateEndingSparkCount);
      assert.equal(burstSparks[0].style['--fx-delay'], '0ms');
      assert.equal(burstSparks[1].style['--fx-delay'], '40ms');
      assert.equal(burstSparks[2].style['--fx-delay'], '0ms');
      assert.equal(events.filter((e) => e.startsWith(`show#${burstId}:`)).length, 1);
      assert.ok(events.indexOf('reveal') < events.indexOf(`show#${burstId}:fx-gate-stage is-ending is-burst`));
      assert.equal(body.classList.contains('fx-screen-shake'), false);
      assert.equal(body.classList.contains('fx-screen-shake-ending'), false);

      // 二重スキップやタイマー経過で再実行されない
      dispatchDocumentEvent('keydown', {
        key: 'Enter',
        preventDefault() {},
        stopImmediatePropagation() {},
      });
      t.mock.timers.tick(FX_TIMING_CONFIG.gateEndingModalDelayMs);
      assert.equal(revealCount, 1);
      assert.equal(events.filter((e) => e.startsWith(`hide#${chargeId}:`)).length, 1);

      // B) タイマー満了 (420ms) で自動開示され、chargeStage 即時片付け・シェイク無し・clearFx で burstStage 片付け
      fx.clearFx();
      events.length = 0;
      removedStages.length = 0;
      let timerRevealCount = 0;
      fx.spawnGateCelebrationFx(true, {
        onRevealModal: () => {
          timerRevealCount += 1;
        },
      });
      t.mock.timers.tick(FX_TIMING_CONFIG.gateEndingModalDelayMs - 1);
      assert.equal(timerRevealCount, 0);
      t.mock.timers.tick(1);
      assert.equal(timerRevealCount, 1);
      assert.equal(fxLayer.children.length, 2);
      const timerChargeId = stageIds.get(fxLayer.children[0])!;
      const timerBurstId = stageIds.get(fxLayer.children[1])!;
      assert.ok(removedStages.includes(timerChargeId));
      assert.equal(events.filter((e) => e.startsWith(`hide#${timerChargeId}:`)).length, 1);
      assert.equal(body.classList.contains('fx-screen-shake-ending'), false);

      // clearFx() で burstStage も hidePopover & remove され、chargeStage は二重 hide されないこと
      fx.clearFx();
      assert.equal(fxLayer.children.length, 0);
      assert.equal(events.filter((e) => e.startsWith(`hide#${timerChargeId}:`)).length, 1);
      assert.ok(events.some((e) => e.startsWith(`hide#${timerBurstId}:`)));
      assert.ok(removedStages.includes(timerBurstId));

      // C) Spaceキーでスキップ可能、かつ clearFx 後はキー/タイマーで発火しない
      let spaceRevealCount = 0;
      fx.spawnGateCelebrationFx(true, {
        onRevealModal: () => {
          spaceRevealCount += 1;
        },
      });
      dispatchDocumentEvent('keydown', {
        key: ' ',
        code: 'Space',
        preventDefault() {},
        stopImmediatePropagation() {},
      });
      assert.equal(spaceRevealCount, 1);

      fx.clearFx();
      let cancelledRevealCount = 0;
      fx.spawnGateCelebrationFx(true, {
        onRevealModal: () => {
          cancelledRevealCount += 1;
        },
      });
      fx.clearFx();
      dispatchDocumentEvent('keydown', {
        key: 'Enter',
        preventDefault() {},
        stopImmediatePropagation() {},
      });
      t.mock.timers.tick(FX_TIMING_CONFIG.gateEndingCleanupMs);
      assert.equal(cancelledRevealCount, 0);
      assert.equal(body.classList.contains('fx-screen-shake-ending'), false);
    }
  );
});

// ===========================================================================
// 8b. spawnGateCelebrationFx: フォールバック及び PC/モバイル共通軽量構成
// ===========================================================================
test('spawnGateCelebrationFx: onRevealModal無しのフォールバック及びモバイル環境でも同一の超軽量構成・シェイク無しであること', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });

  withMockFxGlobals(
    { reducedMotion: false, compactDevice: true, initialNow: 5500 },
    ({ registerFx, body }) => {
      const { ctx, fxLayer } = createMockFxContext();
      const fx = createFxController(ctx);
      registerFx(fx);

      // 通常修復: 星屑6個、リング1本、シェイクなし
      fx.spawnGateCelebrationFx(false);
      assert.equal(fxLayer.children.length, 1);
      assert.equal(fxLayer.children[0].children.filter((c) => c.className === 'fx-gate-spark').length, 6);
      assert.equal(fxLayer.children[0].children.filter((c) => c.className.startsWith('fx-gate-ring ')).length, 1);
      assert.equal(body.classList.contains('fx-screen-shake'), false);

      fx.clearFx();

      // onRevealModal 無しフォールバック (isEnding: true): flash(1) + charge(1) + ring1..2(2) + spark(8)
      fx.spawnGateCelebrationFx(true);
      assert.equal(fxLayer.children.length, 1);
      const stage = fxLayer.children[0];
      assert.equal(stage.className, 'fx-gate-stage is-ending');
      assert.equal(stage.children.filter((c) => c.className === 'fx-gate-flash is-ending').length, 1);
      assert.equal(stage.children.filter((c) => c.className === 'fx-gate-charge').length, 1);
      assert.equal(stage.children.filter((c) => c.className === 'fx-gate-core').length, 0);
      assert.equal(stage.children.filter((c) => c.className === 'fx-gate-sunburst').length, 0);
      assert.equal(stage.children.filter((c) => c.className.startsWith('fx-gate-ring ')).length, 2);
      assert.equal(stage.children.filter((c) => c.className === 'fx-gate-spark').length, 8);
      assert.equal(body.classList.contains('fx-screen-shake-ending'), false);

      t.mock.timers.tick(FX_TIMING_CONFIG.gateEndingCleanupMs);
    }
  );
});

// ===========================================================================
// 9. spawnGateCelebrationFx: prefersReducedMotion: true 時の挙動
// ===========================================================================
test('spawnGateCelebrationFx: prefers-reduced-motion: reduce 時は演出をスキップし onRevealModal を即座に呼ぶこと', () => {
  withMockFxGlobals({ reducedMotion: true, initialNow: 6000 }, ({ registerFx, body }) => {
    const { ctx, fxLayer } = createMockFxContext();
    const fx = createFxController(ctx);
    registerFx(fx);

    let revealed = 0;
    fx.spawnGateCelebrationFx(true, {
      onRevealModal: () => {
        revealed += 1;
      },
    });
    assert.equal(revealed, 1);
    assert.equal(fxLayer.children.length, 0);
    assert.equal(body.classList.contains('fx-screen-shake'), false);
    assert.equal(body.classList.contains('fx-screen-shake-ending'), false);
  });
});

// ===========================================================================
// 10. CSS検証: modals.css と fx.css の超軽量祝賀・起動シークエンス定義
// ===========================================================================
test('CSS検証: modals.css と fx.css に超軽量祝賀モーダル・ゲート演出・reduced-motion対応ルールが含まれ、重い演出が除去されていること', () => {
  const modalsCss = readFileSync(join(__dirname, '../src/styles/components/modals.css'), 'utf8');
  const fxCss = readFileSync(join(__dirname, '../src/styles/components/fx.css'), 'utf8');

  assert.match(modalsCss, /dialog\.app-dialog\[data-celebration="gate"\]\s*\{[^}]*border-color:\s*rgba\(77,\s*226,\s*197,\s*0\.85\);[^}]*box-shadow:\s*0 0 14px rgba\(77,\s*226,\s*197,\s*0\.28\);/);
  assert.match(modalsCss, /dialog\.app-dialog\[data-celebration="ending"\]\s*\{[^}]*border-color:\s*rgba\(245,\s*197,\s*66,\s*0\.85\);[^}]*box-shadow:\s*0 0 16px rgba\(244,\s*114,\s*255,\s*0\.32\);/);
  assert.match(
    modalsCss,
    /dialog\.app-dialog\[data-celebration\]::backdrop\s*\{[^}]*backdrop-filter:\s*none;[^}]*background:\s*rgba\(2,\s*5,\s*10,\s*0\.86\);/
  );
  assert.match(
    modalsCss,
    /@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*?dialog\.app-dialog::backdrop\s*\{[^}]*backdrop-filter:\s*none;/
  );
  assert.doesNotMatch(modalsCss, /720px/);
  assert.match(modalsCss, /\.dialog-celebrate-banner\.is-gate/);
  assert.match(modalsCss, /\.dialog-celebrate-banner\.is-ending/);
  assert.match(modalsCss, /@keyframes dialog-celebrate-pop\s*\{[\s\S]*?translateY\(6px\)/);
  assert.doesNotMatch(modalsCss, /dialog-banner-shimmer/);
  assert.doesNotMatch(modalsCss, /\.dialog-celebrate-banner::after/);

  assert.match(fxCss, /\.fx-gate-stage\s*\{[^}]*contain:\s*layout style paint;/);
  assert.match(fxCss, /\.fx-gate-stage\.is-waiting-reveal\s*\{/);
  assert.match(fxCss, /\.fx-gate-flash\s*\{/);
  assert.match(fxCss, /\.fx-gate-flash\.is-ending\s*\{/);
  assert.match(fxCss, /\.fx-gate-charge\s*\{/);
  assert.match(fxCss, /\.fx-gate-ring\s*\{/);
  assert.match(fxCss, /\.fx-gate-spark\s*\{/);

  const flashMatch = fxCss.match(/\.fx-gate-flash\s*\{([^}]*)\}/);
  assert.ok(flashMatch);
  assert.doesNotMatch(flashMatch[1], /radial-gradient/);
  assert.doesNotMatch(flashMatch[1], /will-change/);

  const flashEndingClsMatch = fxCss.match(/\.fx-gate-flash\.is-ending\s*\{([^}]*)\}/);
  assert.ok(flashEndingClsMatch);
  assert.doesNotMatch(flashEndingClsMatch[1], /radial-gradient/);

  const chargeMatch = fxCss.match(/\.fx-gate-charge\s*\{([^}]*)\}/);
  assert.ok(chargeMatch);
  assert.doesNotMatch(chargeMatch[1], /box-shadow/);
  assert.doesNotMatch(chargeMatch[1], /will-change/);

  const ringMatch = fxCss.match(/\.fx-gate-ring\s*\{([^}]*)\}/);
  assert.ok(ringMatch);
  assert.doesNotMatch(ringMatch[1], /box-shadow/);
  assert.doesNotMatch(ringMatch[1], /will-change/);

  const sparkMatch = fxCss.match(/\.fx-gate-spark\s*\{([^}]*)\}/);
  assert.ok(sparkMatch);
  assert.doesNotMatch(sparkMatch[1], /clip-path/);
  assert.doesNotMatch(sparkMatch[1], /will-change/);
  assert.match(sparkMatch[1], /border-radius:\s*2px;/);

  assert.doesNotMatch(fxCss, /fx-gate-sunburst/);
  assert.doesNotMatch(fxCss, /fx-gate-core/);
  assert.doesNotMatch(fxCss, /fx-screen-shake/);
  assert.doesNotMatch(fxCss, /fx-gate-ring\.ring-3/);
  assert.doesNotMatch(fxCss, /mask-image/);
  assert.doesNotMatch(fxCss, /clip-path/);

  const flashPulseMatch = fxCss.match(/@keyframes fx-gate-flash-pulse\s*\{([\s\S]*?)\n  \}/);
  assert.ok(flashPulseMatch);
  assert.doesNotMatch(flashPulseMatch[1], /transform/);

  const flashEndingMatch = fxCss.match(/@keyframes fx-gate-flash-ending\s*\{([\s\S]*?)\n  \}/);
  assert.ok(flashEndingMatch);
  assert.doesNotMatch(flashEndingMatch[1], /transform/);

  assert.match(fxCss, /\.fx-gate-stage\.is-ending\.is-burst\s+\.fx-gate-flash\.is-ending\s*\{\s*animation-delay:\s*0ms;/);
  assert.match(fxCss, /\.fx-gate-stage\.is-ending\.is-burst\s+\.fx-gate-ring\.ring-1\s*\{\s*animation-delay:\s*0ms;/);
  assert.match(fxCss, /\.fx-gate-stage\.is-ending\.is-burst\s+\.fx-gate-ring\.ring-2\s*\{\s*animation-delay:\s*90ms;/);
  assert.match(fxCss, /\.fx-gate-stage\.is-ending\.is-burst\s+\.fx-gate-spark\s*\{\s*animation-delay:\s*var\(--fx-delay,\s*0ms\);/);

  assert.match(
    fxCss,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.fx-gate-stage\s*\{\s*display:\s*none;/
  );
});
