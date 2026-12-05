/**
 * 市場タブ（商業区ロビー・入店型店舗・定期行商）描画。
 */
import { TRADER_CONFIG } from '../config/balance.ts';
import { ITEMS } from '../data/registry.ts';
import {
  canBuyFromMarket,
  getCurrentBuyPrice,
  getCurrentPrice,
  getCurrentTraderPrice,
  getInventoryCount,
  getMarketStock,
  getPhaseConfig,
  getShopItems,
  getTraderRouteLabel,
  getTraderStock,
  isMarketItemAvailableToday,
  isMarketItemAvailableTomorrow,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, MarketVenue, PhaseNumber, ShopId, UiState } from '../types.ts';
import {
  getCostDiffMeta,
  renderGenreBadge,
  renderItemLabel,
  renderSellPriceArrow,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

type ActiveMarketVenue = Exclude<MarketVenue, 'lobby'>;

interface VenueMeta {
  readonly id: ActiveMarketVenue;
  readonly name: string;
  readonly shortName: string;
  readonly flavor: string;
  readonly unlockPhase: PhaseNumber;
  readonly lockSuffix: '開店' | '解禁';
}

const MARKET_VENUES: readonly VenueMeta[] = [
  {
    id: 'junk',
    name: '辺境ジャンク屋',
    shortName: 'ジャンク屋',
    flavor: '安価な基本ジャンクと特殊規格素材',
    unlockPhase: 1,
    lockSuffix: '開店',
  },
  {
    id: 'bio',
    name: '星間バイオ・メディカル商会',
    shortName: 'バイオ商会',
    flavor: '食料・医療系の中位素材を専門取扱い',
    unlockPhase: 4,
    lockSuffix: '開店',
  },
  {
    id: 'defense',
    name: '軌道軍需払い下げデポ',
    shortName: '軍需デポ',
    flavor: '武装・ガジェット系の軍需払い下げ品',
    unlockPhase: 5,
    lockSuffix: '開店',
  },
  {
    id: 'deepSpace',
    name: '古代遺物・深宇宙ブローカー',
    shortName: '深宇宙ブローカー',
    flavor: 'ランク2の高純度素材・深宇宙パーツ',
    unlockPhase: 6,
    lockSuffix: '開店',
  },
  {
    id: 'trader',
    name: '定期行商ドック',
    shortName: '定期行商',
    flavor: '4日周期で寄港する希少ルート商船',
    unlockPhase: TRADER_CONFIG.e1UnlockPhase,
    lockSuffix: '解禁',
  },
];

interface VenueStatus {
  readonly unlocked: boolean;
  readonly badge: string;
  readonly tone: 'default' | 'available' | 'soldout' | 'highlight' | 'locked';
}

function isVenueAvailableToday(state: GameState, venue: VenueMeta): boolean {
  if (state.phase < venue.unlockPhase) return false;
  if (venue.id === 'trader') {
    return state.trader.route !== null;
  }
  return true;
}

export function getUnlockedMarketVenues(state: GameState): readonly ActiveMarketVenue[] {
  return MARKET_VENUES.filter((venue) => state.phase >= venue.unlockPhase).map((venue) => venue.id);
}

export function resolveInitialMarketVenue(state: GameState): MarketVenue {
  const available = MARKET_VENUES.filter((venue) => isVenueAvailableToday(state, venue));
  return available.length === 1 ? available[0].id : 'lobby';
}

export function enterMarketTab(state: GameState, uiState: UiState): void {
  if (uiState.lastMarketVisitDay !== state.day) {
    uiState.marketVenue = resolveInitialMarketVenue(state);
    uiState.lastMarketVisitDay = state.day;
  }
}

function getVenueStatus(state: GameState, venue: VenueMeta): VenueStatus {
  if (state.phase < venue.unlockPhase) {
    const rankLabel = getPhaseConfig(venue.unlockPhase).rankLabel;
    return {
      unlocked: false,
      badge: `🔒 ${rankLabel}で${venue.lockSuffix}`,
      tone: 'locked',
    };
  }

  if (venue.id === 'trader') {
    if (state.trader.route) {
      return {
        unlocked: true,
        badge: `★ ${getTraderRouteLabel(state.trader.route)} 入港中`,
        tone: 'highlight',
      };
    }
    const days = Math.max(0, state.trader.nextArrivalDay - state.day);
    return {
      unlocked: true,
      badge: `次回あと${days}日`,
      tone: 'default',
    };
  }

  const items = getShopItems(state, venue.id as ShopId);
  if (items.length === 0) {
    return { unlocked: true, badge: '準備中', tone: 'default' };
  }
  let totalStock = 0;
  for (const item of items) {
    totalStock += getMarketStock(state, item);
  }
  if (totalStock <= 0) {
    return { unlocked: true, badge: '在庫切れ', tone: 'soldout' };
  }
  return {
    unlocked: true,
    badge: '',
    tone: 'available',
  };
}

interface MarketItemRowOptions {
  readonly item: ItemDef;
  readonly stock: number;
  readonly price: number;
  readonly basePrice: number;
  readonly action: 'buy' | 'buy-trader';
  readonly bulkQty: number;
  readonly todayOnly?: boolean;
  readonly isBargain?: boolean;
}

function renderMarketItemRow(state: GameState, options: MarketItemRowOptions): string {
  const {
    item,
    stock,
    price,
    basePrice,
    action,
    bulkQty,
    todayOnly = false,
    isBargain = false,
  } = options;
  const soldOut = stock <= 0;
  const maxQty = Math.min(stock, Math.floor(state.cr / price));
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
  const scheduleBadgeHtml = todayOnly
    ? '<span class="market-schedule-badge is-today-only">明日入荷なし</span>'
    : '';
  const rowClasses = ['row', 'market-row', soldOut ? 'is-soldout' : '', isBargain ? 'is-bargain' : '']
    .filter(Boolean)
    .join(' ');

  return `<div class="${rowClasses}">
    <div class="market-title-line">
      ${renderItemLabel(item.id)}
      <span class="market-title-badges">
        ${bargainBadgeHtml}
        ${scheduleBadgeHtml}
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
      <button type="button" data-action="${action}" data-id="${escapedId}" data-qty="1"${soldOut || state.cr < price ? ' disabled' : ''}>+1</button>
      <button type="button" class="btn-pri" data-action="${action}" data-id="${escapedId}" data-qty="${bulkQty}"${stock < bulkQty || state.cr < price * bulkQty ? ' disabled' : ''}>+${bulkQty}</button>
      <button type="button" class="btn-sm" data-action="${action}" data-id="${escapedId}" data-qty="${maxQty}" title="最大 ${maxQty}個購入"${maxQty < 1 ? ' disabled' : ''}>MAX</button>
    </span>
  </div>`;
}

function renderOffdayMarketItemRow(state: GameState, item: ItemDef): string {
  const price = getCurrentBuyPrice(state, item.id);
  const { diffClass, arrow } = getCostDiffMeta(price, item.buyPrice);
  const ownedQty =
    getInventoryCount(state, item.id) +
    state.shelf.reduce((sum, slot) => (slot.id === item.id ? sum + slot.q : sum), 0);

  return `<div class="row market-row is-offday">
    <div class="market-title-line">
      ${renderItemLabel(item.id)}
      <span class="market-title-badges">
        <span class="market-schedule-badge is-offday">明日入荷</span>
        ${renderGenreBadge(item.genre)}
      </span>
    </div>
    <div class="market-offday-meta">
      <span class="market-price-wrap">
        <span class="market-price-label">仕入</span>
        <small class="market-price-line mono${diffClass}">${formatNumber(price)} CR${arrow}</small>
      </span>
      ${
        ownedQty > 0
          ? `<span class="owned-label mono qty-accent">所持 ${formatNumber(ownedQty)}</span>`
          : ''
      }
    </div>
  </div>`;
}

function renderVenueDetailBody(state: GameState, venueId: ActiveMarketVenue): string {
  if (venueId === 'trader') {
    if (!state.trader.route) {
      const days = Math.max(0, state.trader.nextArrivalDay - state.day);
      return `<small class="hint">次回入港まであと${days}日です。（${TRADER_CONFIG.cycleDays}日周期で寄港）</small>`;
    }
    const bargainSet = new Set(state.trader.bargainIds ?? []);
    const traderItems = ITEMS.filter((item) =>
      Object.prototype.hasOwnProperty.call(state.trader.stock, item.id)
    ).sort((a, b) => Number(bargainSet.has(b.id)) - Number(bargainSet.has(a.id)));
    if (traderItems.length === 0) {
      return '<small class="hint">今回の入港で入荷した商品はありません。</small>';
    }
    const cap = TRADER_CONFIG.stockByRoute[state.trader.route].max;
    const rowsHtml = traderItems
      .map((item) => {
        const isBargain = bargainSet.has(item.id);
        const price = getCurrentTraderPrice(state, item.id);
        const basePrice =
          item.buyPrice > 0
            ? item.buyPrice
            : (state.trader.prices?.[item.id] ?? price);
        return renderMarketItemRow(state, {
          item,
          stock: getTraderStock(state, item),
          price,
          basePrice,
          action: 'buy-trader',
          bulkQty: Math.min(5, cap),
          isBargain,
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
  const shopItems = ITEMS.filter(
    (item) => canBuyFromMarket(state, item) && item.shopId === shopId
  );
  const todayItems = shopItems.filter((item) => isMarketItemAvailableToday(state, item));
  const offdayItems = shopItems.filter((item) => !isMarketItemAvailableToday(state, item));

  let html = '';
  if (todayItems.length > 0) {
    html += todayItems
      .map((item) =>
        renderMarketItemRow(state, {
          item,
          stock: getMarketStock(state, item),
          price: getCurrentBuyPrice(state, item.id),
          basePrice: item.buyPrice,
          action: 'buy',
          bulkQty: 10,
          todayOnly: !isMarketItemAvailableTomorrow(state, item),
        })
      )
      .join('');
  } else if (offdayItems.length === 0) {
    html += '<small class="hint">この仕入先で現在購入できる商品はありません。</small>';
  }

  if (offdayItems.length > 0) {
    html += `<div class="market-offday-section"><small class="hint market-offday-heading">明日入荷予定</small>${offdayItems
      .map((item) => renderOffdayMarketItemRow(state, item))
      .join('')}</div>`;
  }

  if (shopId === 'junk') {
    if (state.phase + 1 === 2) {
      html += '<small class="hint">ランクGで新たな素材の取扱いが解禁されます</small>';
    }
    if (state.phase + 1 === 6) {
      html += '<small class="hint">ランクCで上位素材の取扱いが解禁されます</small>';
    }
  }
  return html;
}

export function renderMarketViewHtml(state: GameState, uiState: UiState): string {
  const venueStatusMap = new Map<ActiveMarketVenue, VenueStatus>();
  for (const venue of MARKET_VENUES) {
    venueStatusMap.set(venue.id, getVenueStatus(state, venue));
  }

  const requestedVenue = uiState.marketVenue;
  const activeVenue: ActiveMarketVenue | null =
    requestedVenue !== 'lobby' && venueStatusMap.get(requestedVenue)?.unlocked
      ? requestedVenue
      : null;
  const isLobbyMode = activeVenue === null;

  // PCマスターディテール時、lobby状態なら最初の解禁済み店舗（junk）を右ペインに表示する
  const detailVenueId: ActiveMarketVenue =
    activeVenue ??
    (MARKET_VENUES.find((v) => venueStatusMap.get(v.id)?.unlocked)?.id ?? 'junk');
  const detailMeta = MARKET_VENUES.find((v) => v.id === detailVenueId) ?? MARKET_VENUES[0];
  const detailStatus = venueStatusMap.get(detailMeta.id)!;

  const visibleVenues = MARKET_VENUES.filter(
    (venue) => state.phase >= venue.unlockPhase || venue.unlockPhase === state.phase + 1
  );

  const lobbyCardsHtml = visibleVenues.map((venue) => {
    const status = venueStatusMap.get(venue.id)!;
    const isActive = detailVenueId === venue.id && !isLobbyMode;
    const isDefaultDesktopActive = detailVenueId === venue.id && isLobbyMode;
    const cls = [
      'venue-card',
      isActive ? 'is-active' : '',
      isDefaultDesktopActive ? 'is-desktop-active' : '',
      !status.unlocked ? 'is-locked' : '',
      status.tone === 'highlight' ? 'is-highlight' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const badgeCls = `venue-badge is-${status.tone}`;
    const displayName = status.unlocked
      ? venue.name
      : venue.lockSuffix === '開店'
        ? '未開発区画'
        : '未開放施設';
    const displayFlavor = status.unlocked
      ? venue.flavor
      : venue.lockSuffix === '開店'
        ? '宇宙港が発展すると新たな店舗が開店します'
        : 'ランクが上がると新たな施設が利用可能になります';
    const badgeHtml = status.badge
      ? `<span class="${badgeCls} mono">${escapeHtml(status.badge)}</span>`
      : '';
    return `<button type="button" class="${cls}" data-action="enter-venue" data-venue="${venue.id}"${status.unlocked ? '' : ' disabled'}>
      <span class="venue-card-top">
        <span class="venue-name">${escapeHtml(displayName)}</span>
        ${badgeHtml}
      </span>
      <span class="venue-flavor">${escapeHtml(displayFlavor)}</span>
    </button>`;
  }).join('');

  const unlockedVenues = MARKET_VENUES.filter((v) => venueStatusMap.get(v.id)?.unlocked);
  const quickChipsHtml = unlockedVenues
    .map((venue) => {
      const active = detailMeta.id === venue.id;
      const status = venueStatusMap.get(venue.id)!;
      const suffix = status.tone === 'highlight' ? ' ★' : '';
      return `<button type="button" class="btn-sm${active ? ' is-active' : ''}" data-action="enter-venue" data-venue="${venue.id}">
        ${escapeHtml(venue.shortName)}${suffix}
      </button>`;
    })
    .join('');

  const modeClass = isLobbyMode ? 'is-lobby' : 'is-venue';

  return `<div class="view-grid-2col market-master-detail ${modeClass}">
    <section class="pane market-lobby-col" aria-label="商業区ロビー">
      <div class="pane-head">
        <h2 class="pane-title">宇宙港 商業区</h2>
        <small class="hint">仕入先を選択してください</small>
      </div>
      <div class="venue-grid">${lobbyCardsHtml}</div>
    </section>

    <section class="pane market-detail-col" aria-label="${escapeHtml(detailMeta.name)}">
      <div class="venue-nav-bar">
        <button type="button" class="btn-sm venue-back-btn" data-action="enter-venue" data-venue="lobby">← 商業区</button>
        <div class="supplier-chips" role="group" aria-label="他店舗へ切替">${quickChipsHtml}</div>
      </div>
      <div class="venue-header">
        <div class="venue-header-top">
          <h2 class="pane-title">${escapeHtml(detailMeta.name)}</h2>
          ${detailStatus.badge ? `<span class="venue-badge is-${detailStatus.tone} mono">${escapeHtml(detailStatus.badge)}</span>` : ''}
        </div>
        <small class="hint">${escapeHtml(detailMeta.flavor)}</small>
      </div>
      <div class="venue-body">
        ${renderVenueDetailBody(state, detailMeta.id)}
      </div>
    </section>
  </div>`;
}
