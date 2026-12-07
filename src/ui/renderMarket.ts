/**
 * 市場タブ（定期行商バナー・オープン開拓型常設店舗・商業区マスターディテール）描画（v2）。
 */
import { SHOP_CONFIG, TRADER_CONFIG } from '../config/balance.ts';
import { ITEMS } from '../data/registry.ts';
import { TRADER_GREETING_LINES } from '../data/stories.ts';
import {
  canBuyFromMarket,
  getCurrentPrice,
  getCurrentTraderPrice,
  getEffectiveBuyPrice,
  getInventoryCount,
  getMarketStock,
  getShopItems,
  getTraderCycleDays,
  getTraderRouteLabel,
  getTraderStock,
  hasOverflowDockItems,
  isMarketPurchaseBlockedByDock,
  isShopUnlocked,
  isWholesaleUnlocked,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, MarketVenue, ShopId, UiState } from '../types.ts';
import {
  getCostDiffMeta,
  renderGenreBadge,
  renderItemLabel,
  renderMutationKindBadge,
  renderSellPriceArrow,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';
import { renderSpeakerPortraitSvg } from './portraits.ts';

type ActiveMarketVenue = Exclude<MarketVenue, 'lobby'>;

interface VenueMeta {
  readonly id: ActiveMarketVenue;
  readonly name: string;
  readonly shortName: string;
  readonly flavor: string;
  readonly unlockCost: number;
}

const MARKET_VENUES: readonly VenueMeta[] = [
  ...SHOP_CONFIG.map((shop) => ({
    id: shop.id as ActiveMarketVenue,
    name: shop.name,
    shortName:
      shop.id === 'junk'
        ? 'ジャンク屋'
        : shop.id === 'bio'
          ? 'バイオ商会'
          : shop.id === 'defense'
            ? '軍需デポ'
            : '深宇宙ブローカー',
    flavor: shop.description,
    unlockCost: shop.unlockCost,
  })),
  {
    id: 'trader',
    name: '定期行商ドック',
    shortName: '定期行商',
    flavor: '希少ルート品と掘り出し物を積んで来航する宇宙商船',
    unlockCost: TRADER_CONFIG.beaconCost,
  },
];

function isVenueUnlocked(state: GameState, venueId: ActiveMarketVenue): boolean {
  if (venueId === 'trader') {
    return state.traderBeacon;
  }
  return isShopUnlocked(state, venueId);
}

function isTraderArrived(state: GameState): boolean {
  return state.traderBeacon && (state.trader.route !== null || state.trader.activeRoutes.length > 0);
}

export function getUnlockedMarketVenues(state: GameState): readonly ActiveMarketVenue[] {
  return MARKET_VENUES.filter((venue) => isVenueUnlocked(state, venue.id)).map((venue) => venue.id);
}

export function resolveInitialMarketVenue(state: GameState): MarketVenue {
  const unlockedShops = SHOP_CONFIG.filter((shop) => isShopUnlocked(state, shop.id));
  if (unlockedShops.length === 1 && !isTraderArrived(state)) {
    return unlockedShops[0].id;
  }
  return 'lobby';
}

export function enterMarketTab(state: GameState, uiState: UiState): void {
  if (uiState.lastMarketVisitDay !== state.day) {
    uiState.marketVenue = resolveInitialMarketVenue(state);
    uiState.lastMarketVisitDay = state.day;
  } else if (uiState.marketVenue !== 'lobby' && !isVenueUnlocked(state, uiState.marketVenue)) {
    uiState.marketVenue = 'lobby';
  }
}

function renderTraderBannerHtml(state: GameState): string {
  if (!state.traderBeacon) {
    const canInstall = state.cr >= TRADER_CONFIG.beaconCost;
    return `<div class="card-item" style="margin-bottom:10px;border-color:rgba(245,197,66,0.45);background:rgba(18,26,42,0.88)">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div style="flex:1;min-width:180px">
          <div style="font-weight:700;color:var(--warn);font-size:13px">📡 定期行商ビーコン（未設置）</div>
          <small class="hint" style="display:block;margin:2px 0 0">誘導ビーコンを設置すると定期行商が宇宙港へ寄港するようになります（初回は翌朝入港）。</small>
        </div>
        <button type="button" class="btn-pri lock-run" data-action="install-trader-beacon"${canInstall ? '' : ' disabled'}>ビーコン設置（${formatNumber(TRADER_CONFIG.beaconCost)} CR）</button>
      </div>
    </div>`;
  }

  const cycleDays = getTraderCycleDays(state);
  if (isTraderArrived(state)) {
    const routes =
      state.trader.activeRoutes.length > 0
        ? state.trader.activeRoutes
        : state.trader.route
          ? [state.trader.route]
          : [];
    const routeLabel = routes.map((r) => getTraderRouteLabel(r)).join('・');
    const lineIdx = Math.max(0, state.trader.greetingIndex || 0) % TRADER_GREETING_LINES.length;
    const greeting = TRADER_GREETING_LINES[lineIdx] ?? TRADER_GREETING_LINES[0];

    return `<div class="card-item" style="margin-bottom:10px;border-color:var(--warn);background:rgba(40,30,12,0.72)">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:200px">
          <span style="width:36px;height:36px;flex:0 0 36px;display:inline-block">${renderSpeakerPortraitSvg('trader')}</span>
          <div style="min-width:0">
            <div style="font-weight:700;color:var(--warn);font-size:12.5px">🚀 定期行商 入港中【${escapeHtml(routeLabel)}】</div>
            <div style="font-size:12px;color:var(--text);margin-top:2px">「${escapeHtml(greeting)}」</div>
          </div>
        </div>
        <button type="button" class="btn-warn" data-action="enter-venue" data-venue="trader">行商を見る ▸</button>
      </div>
    </div>`;
  }

  const days = Math.max(1, state.trader.nextArrivalDay - state.day);
  return `<div class="card-item" style="margin-bottom:10px;border-color:var(--line-strong)">
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
      <div>
        <span style="font-weight:700;font-size:12.5px;color:var(--accent)">📡 定期行商ビーコン稼働中</span>
        <small class="hint" style="display:block;margin:2px 0 0">次回入港まであと <b class="mono">${days}</b>日（${cycleDays}日周期）</small>
      </div>
      <span class="venue-badge mono">次回あと${days}日</span>
    </div>
  </div>`;
}

function renderOverflowLockBannerHtml(state: GameState): string {
  if (!hasOverflowDockItems(state)) return '';
  return `<div class="card-item" style="margin-bottom:10px;border-color:var(--err);background:rgba(48,16,24,0.8)">
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
      <div style="flex:1;min-width:180px">
        <div style="font-weight:700;color:#ff9aa4;font-size:12.5px">⚠ 一時保管ドックに未回収品があります</div>
        <small class="hint" style="display:block;margin:2px 0 0;color:#ffd4d9">ドックの未回収品を回収・処分するまで、新規商品の仕入れはロックされます（陳列棚・倉庫にある商品は購入可）。</small>
      </div>
      <button type="button" class="btn-sm btn-warn" data-action="switch-prep-tab" data-tab="shop">店頭へ移動</button>
    </div>
  </div>`;
}

interface MarketItemRowOptions {
  readonly item: ItemDef;
  readonly stock: number;
  readonly price: number;
  readonly basePrice: number;
  readonly action: 'buy' | 'buy-trader';
  readonly bulkQty: number;
  readonly isBargain?: boolean;
  readonly isWholesale?: boolean;
  readonly dockLocked: boolean;
}

function renderMarketItemRow(state: GameState, options: MarketItemRowOptions): string {
  const {
    item,
    stock,
    price,
    basePrice,
    action,
    bulkQty,
    isBargain = false,
    isWholesale = false,
    dockLocked,
  } = options;
  const soldOut = stock <= 0;
  const affordableMax = price > 0 ? Math.floor(state.cr / price) : 0;
  const maxQty = Math.min(stock, affordableMax);
  const { diffClass, arrow } = getCostDiffMeta(price, basePrice);
  const escapedId = escapeHtml(item.id);
  const ownedQty =
    getInventoryCount(state, item.id) +
    state.shelf.reduce((sum, slot) => (slot.id === item.id ? sum + slot.q : sum), 0);
  const sellPrice = getCurrentPrice(state, item.id);
  const sellArrow = renderSellPriceArrow(sellPrice, item.sellPrice);

  const bargainBadgeHtml = isBargain
    ? '<span class="market-bargain-badge">掘り出し物</span>'
    : '';
  const wholesaleBadgeHtml = isWholesale
    ? '<span class="status-chip is-wholesale">卸価格</span>'
    : '';
  const rowClasses = ['row', 'market-row', soldOut ? 'is-soldout' : '', isBargain ? 'is-bargain' : '']
    .filter(Boolean)
    .join(' ');

  const canBuy1 = !dockLocked && !soldOut && state.cr >= price;
  const canBuyBulk = !dockLocked && stock >= bulkQty && state.cr >= price * bulkQty;
  const canBuyMax = !dockLocked && maxQty >= 1;

  return `<div class="${rowClasses}">
    <div class="market-title-line">
      ${renderItemLabel(item.id)}
      <span class="market-title-badges">
        ${bargainBadgeHtml}
        ${wholesaleBadgeHtml}
        ${renderMutationKindBadge(item.mutationKind)}
        ${renderGenreBadge(item.genre)}
      </span>
    </div>
    <div class="row-main">
      <div class="market-meta-line">
        <span class="market-price-wrap">
          <span class="market-price-label">仕入</span>
          <small class="market-price-line mono${diffClass}">${formatNumber(price)} CR${arrow}</small>
        </span>
        <small class="market-sell-line">売値 <span class="mono">${formatNumber(sellPrice)} CR</span>${sellArrow}</small>
      </div>
      <div class="stock-meter">
        <span class="stock-label mono ${soldOut ? 'is-empty' : ''}">${soldOut ? 'SOLD OUT' : `在庫 ${stock}`}</span>
        <span class="owned-label mono ${ownedQty > 0 ? 'qty-accent' : ''}">所持 ${formatNumber(ownedQty)}</span>
      </div>
    </div>
    <span class="lock-run row-actions">
      <button type="button" data-action="${action}" data-id="${escapedId}" data-qty="1"${canBuy1 ? '' : ' disabled'}>+1</button>
      <button type="button" class="btn-pri" data-action="${action}" data-id="${escapedId}" data-qty="${bulkQty}"${canBuyBulk ? '' : ' disabled'}>+${bulkQty}</button>
      <button type="button" class="btn-sm" data-action="${action}" data-id="${escapedId}" data-qty="${maxQty}" title="最大 ${maxQty}個購入"${canBuyMax ? '' : ' disabled'}>MAX</button>
    </span>
  </div>`;
}

function renderVenueDetailBody(state: GameState, venueId: ActiveMarketVenue): string {
  if (venueId === 'trader') {
    if (!state.traderBeacon) {
      return '<small class="hint">定期行商ビーコンを設置すると、行商船が定期的に入港します。</small>';
    }
    if (!isTraderArrived(state)) {
      const days = Math.max(1, state.trader.nextArrivalDay - state.day);
      const cycleDays = getTraderCycleDays(state);
      return `<small class="hint">次回入港まであと${days}日です。（現在 ${cycleDays}日周期で寄港）</small>`;
    }

    const bargainSet = new Set(state.trader.bargainIds ?? []);
    const traderItems = ITEMS.filter((item) =>
      Object.prototype.hasOwnProperty.call(state.trader.stock, item.id)
    ).sort((a, b) => Number(bargainSet.has(b.id)) - Number(bargainSet.has(a.id)));

    if (traderItems.length === 0) {
      return '<small class="hint">今回の入港商品はすべて完売しました。</small>';
    }

    const rowsHtml = traderItems
      .map((item) => {
        const isBargain = bargainSet.has(item.id);
        const price = getCurrentTraderPrice(state, item.id);
        const basePrice =
          item.buyPrice > 0 ? item.buyPrice : (state.trader.prices?.[item.id] ?? price);
        return renderMarketItemRow(state, {
          item,
          stock: getTraderStock(state, item),
          price,
          basePrice,
          action: 'buy-trader',
          bulkQty: 5,
          isBargain,
          dockLocked: isMarketPurchaseBlockedByDock(state, item.id),
        });
      })
      .join('');

    const hasBargain = traderItems.some((item) => bargainSet.has(item.id));
    const introHtml = hasBargain
      ? '<small class="hint market-trader-note">通常ルート品に加え、数量限定の掘り出し物が入荷しています。</small>'
      : '';
    return `${introHtml}${rowsHtml}`;
  }

  const shopId = venueId as ShopId;
  if (!isShopUnlocked(state, shopId)) {
    const shopCfg = SHOP_CONFIG.find((s) => s.id === shopId);
    const cost = shopCfg?.unlockCost ?? 0;
    const canUnlock = state.cr >= cost;
    return `<div class="card-item">
      <p style="margin:0 0 8px;font-size:13px">${escapeHtml(shopCfg?.description ?? '')}</p>
      <small class="hint" style="display:block;margin-bottom:8px">取引契約を結ぶと、この店舗の全ラインナップが毎日入荷し購入できるようになります。</small>
      <button type="button" class="btn-pri btn-full lock-run" data-action="unlock-shop" data-shop-id="${escapeHtml(shopId)}"${canUnlock ? '' : ' disabled'}>取引契約を結ぶ（${formatNumber(cost)} CR）</button>
    </div>`;
  }

  const shopItems = getShopItems(state, shopId).filter((item) => canBuyFromMarket(state, item));
  if (shopItems.length === 0) {
    return '<small class="hint">この仕入先で現在購入できる商品はありません。</small>';
  }

  return shopItems
    .map((item) =>
      renderMarketItemRow(state, {
        item,
        stock: getMarketStock(state, item),
        price: getEffectiveBuyPrice(state, item.id),
        basePrice: isWholesaleUnlocked(state, item.id) ? item.wholesalePrice : item.buyPrice,
        action: 'buy',
        bulkQty: 10,
        isWholesale: isWholesaleUnlocked(state, item.id),
        dockLocked: isMarketPurchaseBlockedByDock(state, item.id),
      })
    )
    .join('');
}

export function renderMarketViewHtml(state: GameState, uiState: UiState): string {
  const requestedVenue = uiState.marketVenue;
  const activeVenue: ActiveMarketVenue | null =
    requestedVenue !== 'lobby' && isVenueUnlocked(state, requestedVenue) ? requestedVenue : null;
  const isLobbyMode = activeVenue === null;

  const detailVenueId: ActiveMarketVenue = activeVenue ?? 'junk';
  const detailMeta = MARKET_VENUES.find((v) => v.id === detailVenueId) ?? MARKET_VENUES[0];

  const shopCardsHtml = SHOP_CONFIG.map((shop) => {
    const unlocked = isShopUnlocked(state, shop.id);
    if (!unlocked) {
      const canUnlock = state.cr >= shop.unlockCost;
      return `<div class="venue-card is-locked" style="opacity:0.92">
        <div class="venue-card-top">
          <span class="venue-name">${escapeHtml(shop.name)}</span>
          <span class="venue-badge mono">未契約</span>
        </div>
        <span class="venue-flavor">${escapeHtml(shop.description)}</span>
        <div style="margin-top:6px">
          <button type="button" class="btn-sm btn-pri lock-run" data-action="unlock-shop" data-shop-id="${escapeHtml(shop.id)}"${canUnlock ? '' : ' disabled'}>契約金 ${formatNumber(shop.unlockCost)} CR で取引開始</button>
        </div>
      </div>`;
    }

    const isActive = detailVenueId === shop.id && !isLobbyMode;
    const isDefaultDesktopActive = detailVenueId === shop.id && isLobbyMode;
    const cls = [
      'venue-card',
      isActive ? 'is-active' : '',
      isDefaultDesktopActive ? 'is-desktop-active' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return `<button type="button" class="${cls}" data-action="enter-venue" data-venue="${escapeHtml(shop.id)}">
      <span class="venue-card-top">
        <span class="venue-name">${escapeHtml(shop.name)}</span>
        <span class="venue-badge is-available">契約済</span>
      </span>
      <span class="venue-flavor">${escapeHtml(shop.description)}</span>
    </button>`;
  }).join('');

  const traderCardHtml = (() => {
    if (!state.traderBeacon) return '';
    const arrived = isTraderArrived(state);
    const isActive = detailVenueId === 'trader' && !isLobbyMode;
    const cls = [
      'venue-card',
      isActive ? 'is-active' : '',
      arrived ? 'is-highlight' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const badgeText = arrived
      ? '★ 入港中'
      : `次回あと${Math.max(1, state.trader.nextArrivalDay - state.day)}日`;
    const badgeClass = arrived ? 'venue-badge is-highlight mono' : 'venue-badge mono';
    return `<button type="button" class="${cls}" data-action="enter-venue" data-venue="trader">
      <span class="venue-card-top">
        <span class="venue-name">定期行商ドック</span>
        <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
      </span>
      <span class="venue-flavor">希少ルート品・掘り出し物を積んで来航する宇宙商船</span>
    </button>`;
  })();

  const unlockedVenues = MARKET_VENUES.filter((v) => isVenueUnlocked(state, v.id));
  const quickChipsHtml = unlockedVenues
    .map((venue) => {
      const active = detailMeta.id === venue.id;
      const suffix = venue.id === 'trader' && isTraderArrived(state) ? ' ★' : '';
      return `<button type="button" class="btn-sm${active ? ' is-active' : ''}" data-action="enter-venue" data-venue="${venue.id}">
        ${escapeHtml(venue.shortName)}${suffix}
      </button>`;
    })
    .join('');

  const modeClass = isLobbyMode ? 'is-lobby' : 'is-venue';

  return `<div class="market-top-banners">
    ${renderOverflowLockBannerHtml(state)}
    ${renderTraderBannerHtml(state)}
  </div>
  <div class="view-grid-2col market-master-detail ${modeClass}">
    <section class="pane market-lobby-col" aria-label="商業区ロビー">
      <div class="pane-head">
        <h2 class="pane-title">宇宙港 商業区</h2>
        <small class="hint">常設店舗（毎日入荷）と定期行商</small>
      </div>
      <div class="venue-grid">${shopCardsHtml}${traderCardHtml}</div>
    </section>

    <section class="pane market-detail-col" aria-label="${escapeHtml(detailMeta.name)}">
      <div class="venue-nav-bar">
        <button type="button" class="btn-sm venue-back-btn" data-action="enter-venue" data-venue="lobby">← 商業区</button>
        <div class="supplier-chips" role="group" aria-label="他店舗へ切替">${quickChipsHtml}</div>
      </div>
      <div class="venue-header">
        <div class="venue-header-top">
          <h2 class="pane-title">${escapeHtml(detailMeta.name)}</h2>
          ${
            detailMeta.id === 'trader'
              ? isTraderArrived(state)
                ? '<span class="venue-badge is-highlight mono">★ 入港中</span>'
                : '<span class="venue-badge mono">入港待ち</span>'
              : '<span class="venue-badge is-available">毎日入荷</span>'
          }
        </div>
        <small class="hint">${escapeHtml(detailMeta.flavor)}</small>
      </div>
      <div class="venue-body">
        ${renderVenueDetailBody(state, detailMeta.id)}
      </div>
    </section>
  </div>`;
}
