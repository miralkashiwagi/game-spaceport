/**
 * ゲーム全体で共有するドメイン型定義。
 * マスターデータ・エンジン・UI・テストで共通利用する。
 */

export type GenreId = 'food' | 'med' | 'arm' | 'gad';

export type ItemRoute = 'r1' | 'r2' | 'special' | 'shopMid';

export type ItemSource = 'shop' | 'rebuild' | 'trader' | 'salvage' | 'byproduct' | 'mutation';

export type ShopId = 'junk' | 'bio' | 'defense' | 'deepSpace';

export type TraderRoute = 'e1' | 'e2';

export type SalvageZoneId = 'nearbyDebris' | 'derelictResearch' | 'deepRuin';

export type PhaseNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type FacilityId = 'shelf' | 'store' | 'scan' | 'drone' | 'mkt' | 'reactor' | 'salvage' | 'massProd' | 'autoSupply';

export type ToggleStateKey = 'mutOff' | 'droneOff';

export type LogTone = '' | 'sys' | 'unl' | 'mut' | 'news';

export type GameSpeed = 1 | 2;

export type PrepTab = 'shop' | 'market' | 'salvage' | 'facility' | 'dex';

export type MarketVenue = 'lobby' | ShopId | 'trader';

export type DexFilter = 'all' | GenreId;

export type ItemSourceFilter = 'all' | ItemSource;

export type DexAnalysisFilter = 'all' | 'incomplete' | 'complete';

export type StorySpeakerId = 'owner' | 'inspector' | 'trader';

export type StoryBeatId =
  | 'opening'
  | 'first_day_end'
  | 'first_rebuild_unlock'
  | 'first_auto_supply'
  | 'rank_g'
  | 'first_trader'
  | 'rank_f'
  | 'rank_e'
  | 'rank_d'
  | 'rank_c'
  | 'rank_b'
  | 'rank_a'
  | 'clear';

export interface StorySpeakerDef {
  readonly id: StorySpeakerId;
  readonly name: string;
  readonly role: string;
  readonly tone: 'owner' | 'visitor';
}

export interface StoryBeatDef {
  readonly id: StoryBeatId;
  readonly title: string;
  readonly speaker: StorySpeakerId;
  readonly text: string;
  readonly hint: string;
}

export type RngFn = () => number;

export interface GenreDef {
  readonly id: GenreId;
  readonly name: string;
  readonly color: string;
}

export interface MutationDef {
  readonly itemId: string;
  readonly baseRate: number;
}

export interface RebuildDef {
  readonly to: string;
  readonly unlockSold: number;
  readonly mutation: MutationDef | null;
  readonly difficulty: number;
}

export interface ItemDef {
  readonly id: string;
  readonly genre: GenreId;
  readonly route: ItemRoute;
  readonly source: ItemSource;
  readonly shopId: ShopId | null;
  readonly name: string;
  readonly icon: string;
  readonly buyPrice: number;
  readonly wholesalePrice: number;
  readonly autoBuyPrice: number;
  readonly sellPrice: number;
  readonly turnoverRate: number;
  readonly unlockPhase: PhaseNumber;
  readonly isMutation: boolean;
  readonly rebuild: RebuildDef | null;
}

export interface FacilityToggleDef {
  readonly stateKey: ToggleStateKey;
  readonly label: string;
}

export interface FacilityDef {
  readonly id: FacilityId;
  readonly name: string;
  readonly costs: readonly number[];
  readonly description: string;
  readonly allowPhase1FirstLevel: boolean;
  readonly toggle: FacilityToggleDef | null;
}

export interface NewsEventDef {
  readonly id: string;
  readonly text: string;
  readonly minPhase?: PhaseNumber;
  readonly maxPhase?: PhaseNumber;
  readonly weight?: number;
  readonly durationDays?: readonly [number, number];
  readonly isRare?: boolean;
  readonly isCalm?: boolean;
  readonly priceMultipliers: Readonly<Partial<Record<GenreId, number>>>;
  readonly turnoverMultipliers: Readonly<Partial<Record<GenreId, number>>>;
  readonly mutationBonus: Readonly<Partial<Record<GenreId, number>>>;
  readonly buyPriceMultipliers?: Readonly<Partial<Record<GenreId, number>>>;
  readonly customerMultiplier?: number;
  readonly rebuildEnergyMultiplier?: number;
  readonly traderPriceMultiplier?: number;
  readonly salvageCostMultiplier?: number;
}

export interface ShelfSlot {
  id: string | null;
  q: number;
}

export interface TraderState {
  nextArrivalDay: number;
  arrivalCount: number;
  route: TraderRoute | null;
  stock: Record<string, number>;
  bargainIds: string[];
  prices: Record<string, number>;
  lastItemIds: string[];
}

export interface SalvageMission {
  readonly zoneId: SalvageZoneId;
  readonly launchedDay: number;
  readonly arrivalDay: number;
  rewardResolved: boolean;
  rewardItemId: string | null;
  rewardQty?: number;
}

export interface LogEntry {
  t: string;
  c: LogTone;
}

export interface GameState {
  version: number;
  day: number;
  cr: number;
  debt: number;
  phase: PhaseNumber;
  end: boolean;
  total: number;
  inv: Record<string, number>;
  disc: Record<string, 1>;
  sold: Record<string, number>;
  shelf: ShelfSlot[];
  lv: Record<FacilityId, number>;
  bustle: number;
  daySoldGenres: GenreId[];
  news: string;
  newsDaysLeft: number;
  newsHistory: string[];
  log: LogEntry[];
  marketStock: Record<string, number>;
  trader: TraderState;
  salvageMissions: SalvageMission[];
  salvageDock: Record<string, number>;
  autoMorning: Record<string, boolean>;
  autoRealtime: Record<string, boolean>;
  autoMorningQty: Record<string, number>;
  autoRealtimeQty: Record<string, number>;
  mutOff: boolean;
  droneOff: boolean;
  dayExp: number;
  dayRev: number;
  en: number;
  xp: number;
  bestDayRev: number;
  seenStories: StoryBeatId[];
}

export interface RuntimeState {
  running: boolean;
  paused: boolean;
  soldOutPaused: boolean;
  tick: number;
  speed: GameSpeed;
  dayFactor: number;
  dayItemRevenue: Record<string, number>;
  dayItemQty: Record<string, number>;
}

export interface ModalStatRow {
  readonly label: string;
  readonly value: string;
  readonly color?: string;
  readonly wrap?: boolean;
}

export interface InfoModalPayload {
  readonly title: string;
  readonly story?: StoryBeatDef;
  readonly dialogue?: { readonly speaker: StorySpeakerId; readonly text: string };
  readonly stats?: readonly ModalStatRow[];
  readonly lines?: readonly string[];
}

export interface ActionResult {
  readonly ok: boolean;
  readonly toast?: string;
  readonly modal?: InfoModalPayload;
}

export interface RebuildActionResult extends ActionResult {
  readonly normalCount?: number;
  readonly mutationCount?: number;
  readonly bonusCount?: number;
}

export type DayEndReason = 'time' | 'soldOut';

export interface MorningAutoOrderNotice {
  readonly itemName: string;
  readonly qty: number;
  readonly cost: number;
}

export interface MorningScavengeNotice {
  readonly itemId: string;
  readonly itemName: string;
  readonly qty: number;
  readonly placedOnShelf: boolean;
}

export interface DayTopItem {
  readonly itemId: string;
  readonly itemName: string;
  readonly qty: number;
  readonly revenue: number;
}

export interface DaySummary {
  readonly finishedDay: number;
  readonly revenue: number;
  readonly profit: number;
  readonly endReason: DayEndReason;
  readonly endTick: number;
  readonly isNewRecord?: boolean;
  readonly topItem?: DayTopItem | null;
  readonly unlocks?: readonly ItemUnlockNotice[];
  readonly morningAutoOrders?: readonly MorningAutoOrderNotice[];
  readonly morningScavenge?: MorningScavengeNotice;
  readonly traderArrivedRoute?: TraderRoute | null;
  readonly salvageArrivedCount?: number;
}

export interface ItemUnlockNotice {
  readonly itemName: string;
  readonly lines: readonly string[];
  readonly isMastered?: boolean;
}

export interface SaleEvent {
  readonly slotIndex: number;
  readonly itemId: string;
  readonly qty: number;
  readonly revenue: number;
}

export interface TickStepResult {
  readonly ended: boolean;
  readonly summary?: DaySummary;
  readonly unlocks?: readonly ItemUnlockNotice[];
  readonly sales?: readonly SaleEvent[];
  readonly pausedForSoldOut?: boolean;
}

export interface UiState {
  prepTab: PrepTab;
  marketVenue: MarketVenue;
  lastMarketVisitDay: number | null;
  drawerOpen: boolean;
  dexFilter: DexFilter;
  sourceFilter: ItemSourceFilter;
  analysisFilter: DexAnalysisFilter;
  resetArmed: boolean;
  displayCredits: number;
  closedSections: Record<string, boolean>;
  lastDaySummary: DaySummary | null;
  soldFlashUntil: Record<number, number>;
  muted: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
