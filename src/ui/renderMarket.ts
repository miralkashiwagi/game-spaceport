/**
 * 市場タブ（商業区ロビー・入店型店舗・定期行商・サルベージ導線）描画。
 */
import { SALVAGE_CONFIG, TRADER_CONFIG } from '../config/balance.ts';
import { ITEMS } from '../data/registry.ts';
import {
  canBuyFromMarket,
  getCurrentBuyPrice,
  getCurrentTraderPrice,
  getMarketStock,
  getPhaseConfig,
  getShopItems,
  getTraderRouteLabel,
  getTraderStock,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, MarketVenue, PhaseNumber, ShopId, UiState } from '../types.ts';
import { renderGenreBadge, renderItemLabel } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';
import { renderSalvageContent } from './renderSalvage.ts';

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
    unlockPhase: 3,
    lockSuffix: '開店',
  },
  {
    id: 'defense',
    name: '軌道軍需払い下げデポ',
    shortName: '軍需デポ',
    flavor: '武装・ガジェット系の軍需払い下げ品',
    unlockPhase: 4,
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
  {
    id: 'salvage',
    name: 'サルベージ管制卓',
    shortName: 'サルベージ',
    flavor: '宙域へ調査機を派遣し希少品を回収',
    unlockPhase: 4,
    lockSuffix: '解禁',
  },
];

interface VenueStatus {
  readonly unlocked: boolean;
  readonly badge: string;
  readonly tone: 'default' | 'available' | 'soldout' | 'highlight' | 'locked';
}

export function getUnlockedMarketVenues(state: GameState): readonly ActiveMarketVenue[] {
  return MARKET_VENUES.filter((venue) => state.phase >= venue.unlockPhase).map((venue) => venue.id);
}

export function resolveInitialMarketVenue(state: GameState): MarketVenue {
  const unlocked = getUnlockedMarketVenues(state);
  return unlocked.length === 1 ? unlocked[0] : 'lobby';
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

  if (venue.id === 'salvage') {
    const dockKinds = Object.values(state.salvageDock).filter((qty) => qty > 0).length;
    if (dockKinds > 0) {
      return {
        unlocked: true,
        badge: `📦 受取待ち ${dockKinds}種`,
        tone: 'highlight',
      };
    }
    if (state.lv.salvage < 1) {
      return {
        unlocked: true,
        badge: '管制卓 未導入',
        tone: 'default',
      };
    }
    const maxSlots = Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage);
    if (state.salvageMissions.length > 0) {
      return {
        unlocked: true,
        badge: `派遣中 ${state.salvageMissions.length}/${maxSlots}`,
        tone: 'available',
      };
    }
    return {
      unlocked: true,
      badge: `待機 ${maxSlots}枠`,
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

function renderPermanentMarketRow(state: GameState, item: ItemDef): string {
  const stock = getMarketStock(state, item);
  const soldOut = stock <= 0;
  const buyPrice = getCurrentBuyPrice(state, item.id);
  const maxQty = Math.min(stock, Math.floor(state.cr / buyPrice));
  const priceDiffClass =
    buyPrice < item.buyPrice ? ' is-news-down' : buyPrice > item.buyPrice ? ' is-news-up' : '';
  const priceArrow = buyPrice < item.buyPrice ? ' ▼' : buyPrice > item.buyPrice ? ' ▲' : '';

  return `<div class="row market-row ${soldOut ? 'is-soldout' : ''}">
    <div class="market-title-line">
      ${renderItemLabel(item.id)}
      ${renderGenreBadge(item.genre)}
    </div>
    <div class="row-main">
      <small class="market-price-line mono${priceDiffClass}">${formatNumber(buyPrice)} CR${priceArrow}</small>
      <div class="stock-meter">
        <span class="stock-label mono ${soldOut ? 'is-empty' : ''}">${soldOut ? 'SOLD OUT' : `在庫 ${stock}`}</span>
      </div>
    </div>
    <span class="lock-run row-actions">
      <button type="button" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="1"${soldOut || state.cr < buyPrice ? ' disabled' : ''}>+1</button>
      <button type="button" class="btn-pri" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="10"${stock < 10 || state.cr < buyPrice * 10 ? ' disabled' : ''}>+10</button>
      <button type="button" class="btn-sm" data-action="buy" data-id="${escapeHtml(item.id)}" data-qty="${maxQty}" title="最大 ${maxQty}個購入"${maxQty < 1 ? ' disabled' : ''}>MAX</button>
    </span>
  </div>`;
}

function renderTraderMarketRow(state: GameState, item: ItemDef): string {
  const route = item.id.split('_')[1] === 'e2' ? 'e2' : 'e1';
  const stock = getTraderStock(state, item);
  const cap = TRADER_CONFIG.stockByRoute[route].max;
  const bulkQty = Math.min(5, cap);
  const soldOut = stock <= 0;
  const traderPrice = getCurrentTraderPrice(state, item.id);
  const maxQty = Math.min(stock, Math.floor(state.cr / traderPrice));
  const priceDiffClass =
    traderPrice < item.buyPrice
      ? ' is-news-down'
      : traderPrice > item.buyPrice
        ? ' is-news-up'
        : '';
  const priceArrow = traderPrice < item.buyPrice ? ' ▼' : traderPrice > item.buyPrice ? ' ▲' : '';
  return `<div class="row market-row ${soldOut ? 'is-soldout' : ''}">
    <div class="row-main">
      <div class="market-title-line">
        ${renderItemLabel(item.id)}
        ${renderGenreBadge(item.genre)}
      </div>
      <small class="market-price-line mono${priceDiffClass}">${formatNumber(traderPrice)} CR${priceArrow}</small>
      <div class="stock-meter">
        <span class="stock-label mono ${soldOut ? 'is-empty' : ''}">${soldOut ? 'SOLD OUT' : `在庫 ${stock}`}</span>
      </div>
    </div>
    <span class="lock-run row-actions">
      <button type="button" data-action="buy-trader" data-id="${escapeHtml(item.id)}" data-qty="1"${soldOut || state.cr < traderPrice ? ' disabled' : ''}>+1</button>
      <button type="button" class="btn-pri" data-action="buy-trader" data-id="${escapeHtml(item.id)}" data-qty="${bulkQty}"${stock < bulkQty || state.cr < traderPrice * bulkQty ? ' disabled' : ''}>+${bulkQty}</button>
      <button type="button" class="btn-sm" data-action="buy-trader" data-id="${escapeHtml(item.id)}" data-qty="${maxQty}" title="最大 ${maxQty}個購入"${maxQty < 1 ? ' disabled' : ''}>MAX</button>
    </span>
  </div>`;
}

function renderVenueDetailBody(state: GameState, venueId: ActiveMarketVenue): string {
  if (venueId === 'salvage') {
    return renderSalvageContent(state);
  }

  if (venueId === 'trader') {
    if (!state.trader.route) {
      const days = Math.max(0, state.trader.nextArrivalDay - state.day);
      return `<small class="hint">次回入港まであと${days}日です。（${TRADER_CONFIG.cycleDays}日周期で寄港）</small>`;
    }
    const traderItems = ITEMS.filter(
      (item) =>
        item.source === 'trader' &&
        item.id.split('_')[1] === state.trader.route &&
        item.unlockPhase <= state.phase
    );
    if (traderItems.length === 0) {
      return '<small class="hint">この路線の取扱商品はまだありません。</small>';
    }
    return traderItems.map((item) => renderTraderMarketRow(state, item)).join('');
  }

  const shopId = venueId as ShopId;
  const shopItems = ITEMS.filter(
    (item) => canBuyFromMarket(state, item) && item.shopId === shopId
  );
  let html = shopItems.length
    ? shopItems.map((item) => renderPermanentMarketRow(state, item)).join('')
    : '<small class="hint">この仕入先で現在購入できる商品はありません。</small>';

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
        <small class="hint">仕入先・施設を選択してください</small>
      </div>
      <div class="venue-grid">${lobbyCardsHtml}</div>
    </section>

    <section class="pane market-detail-col" aria-label="${escapeHtml(detailMeta.name)}">
      <div class="venue-nav-bar">
        <button type="button" class="btn-sm" data-action="enter-venue" data-venue="lobby">← 商業区</button>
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
