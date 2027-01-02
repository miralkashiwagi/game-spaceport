/**
 * ゲーム全体で共有するドメイン型定義（v2）。
 * マスターデータ・エンジン・UI・テストで共通利用する。
 */

export type GenreId = 'food' | 'med' | 'arm' | 'gad';

export type ItemRoute = 'g' | 'r1' | 'f1' | 'd1' | 'e1' | 'd2' | 'f2' | 'r2' | 'e2' | 'f3' | 'p1' | 'p2';

export type ItemTier = 'base' | 'mid' | 'final' | 'mut' | 'mut_a' | 'mut_b';

export type MutationKind = 'profit' | 'use' | 'key';

export type ItemSource = 'shop' | 'rebuild' | 'trader' | 'salvage' | 'byproduct' | 'producer' | 'mutation';

export type ShopId = 'junk' | 'bio' | 'defense' | 'deepSpace';

export type TraderRoute = 'e1' | 'e2';

export type GateStage = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type FacilityId = 'shelf' | 'store' | 'reactor' | 'scan' | 'drone' | 'mkt' | 'probe' | 'stabilizer';

export type AutoProducerId = 'hydroponic' | 'solar' | 'scrap' | 'nano' | 'debris';

export type WorkshopGrowthKey = 'enEfficiency' | 'successRate' | 'mutationRate' | 'reputation';

export interface WorkshopGrowthResult {
  readonly tpGained: number;
  readonly prevLevel: number;
  readonly newLevel: number;
  readonly levelsGained: number;
  readonly gainedCounts: Readonly<Record<WorkshopGrowthKey, number>>;
  readonly unlockedMilestones: readonly number[];
}

export type ItemUseKind = 'charge_en' | 'boost_buzz' | 'tune_success' | 'analyze_tp';

export type NewsPhase = 'calm' | 'rumor' | 'active' | 'surprise';

export type SalvageZoneId = 'f1' | 'f2' | 'f3';

export type SalvagePolicy = 'normal' | 'deep';

export type ToggleStateKey = 'mutOff' | 'droneOff';

export type DroneRebuildProtectMode = 'off' | 'unlocked' | 'efficient';

export interface DroneProtectConfig {
  gateParts: boolean;
  rebuildable: DroneRebuildProtectMode;
}

export type AutoShelfOverride = 'lock' | 'allow';

export type LogTone = '' | 'sys' | 'unl' | 'mut' | 'news';

export type GameSpeed = 1 | 2;

export type PrepTab = 'shop' | 'market' | 'salvage' | 'facility' | 'dex';

export type MarketVenue = 'lobby' | ShopId | 'trader';

export type DexFilter = 'all' | GenreId;

export type ItemSourceFilter = 'all' | ItemSource;

export type DexAnalysisFilter = 'all' | 'incomplete' | 'complete';

export type WarehouseFilter = 'all' | 'rebuild' | 'usable';

export type StorySpeakerId = 'owner' | 'debtDrone' | 'inspector' | 'trader';

export type StoryBeatId =
  | 'opening'
  | 'first_auto_supply'
  | 'first_rebuild_unlock'
  | 'first_trader_visit'
  | 'first_mutation'
  | 'debt_cleared'
  | 'gate_stage_1'
  | 'gate_stage_2'
  | 'salvage_deep_unlock'
  | 'gate_stage_3'
  | 'gate_stage_4'
  | 'gate_stage_5'
  | 'gate_stage_6'
  | 'bonus_banquet_unlock'
  | 'bonus_banquet_clear';

export interface StorySpeakerDef {
  readonly id: StorySpeakerId;
  readonly name: string;
  readonly role: string;
  readonly tone: 'owner' | 'visitor';
}

export interface StoryDialogueLine {
  readonly speaker: StorySpeakerId;
  readonly text: string;
}

export interface StoryBeatDef {
  readonly id: StoryBeatId;
  readonly title: string;
  readonly speaker: StorySpeakerId;
  readonly text: string;
  readonly hint: string;
  readonly dialogueLines?: readonly StoryDialogueLine[];
}

export type RngFn = () => number;

export interface GenreDef {
  readonly id: GenreId;
  readonly name: string;
  readonly color: string;
}

export interface RebuildDef {
  readonly to: string;
  readonly difficulty: 1 | 2 | 3 | 4 | 5;
  readonly mutationIds?: readonly string[];
  readonly mutationBaseRate?: number;
}

export type ItemUseEffect =
  | {
      readonly kind: 'charge_en';
      readonly enAmount?: number;
      readonly fullEn?: boolean;
      readonly nextDayMaxEnBonus?: number;
    }
  | {
      readonly kind: 'boost_buzz';
      readonly customerBonus: number;
      readonly buyProbBonus: number;
    }
  | {
      readonly kind: 'tune_success';
      readonly successBonus: number;
    }
  | {
      readonly kind: 'analyze_tp';
      readonly tpMultiplier: number;
    };

export interface ItemDef {
  readonly id: string;
  readonly genre: GenreId;
  readonly route: ItemRoute;
  readonly tier: ItemTier;
  readonly source: ItemSource;
  readonly shopId: ShopId | null;
  readonly name: string;
  readonly icon: string;
  readonly buyPrice: number;
  readonly wholesalePrice: number;
  readonly sellPrice: number;
  readonly demand: number;
  readonly isHighlight: boolean;
  readonly isMutation: boolean;
  readonly mutationKind: MutationKind | null;
  readonly rebuild: RebuildDef | null;
  readonly useEffect: ItemUseEffect | null;
  readonly analyzeTpMultiplier?: number;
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
  readonly maxDescription?: string;
  readonly requiresDebtCleared?: boolean;
  readonly hideWhenLocked?: boolean;
  readonly toggle: FacilityToggleDef | null;
}

export interface AutoProducerDef {
  readonly id: AutoProducerId;
  readonly name: string;
  readonly description: string;
  readonly baseCost: number;
  readonly maxCount: number;
  readonly maxCountWhileInDebt?: number;
  readonly requiredGateStage: GateStage;
  readonly outputQtyRange: readonly [number, number];
  readonly outputItemIds: readonly string[];
}

export interface SpecificGatePartRequirement {
  readonly kind: 'specific';
  readonly label: string;
  readonly hintLabel?: string;
  readonly itemId: string;
  readonly qty: number;
}

export interface CategoryGatePartRequirement {
  readonly kind: 'category';
  readonly label: string;
  readonly hintLabel?: string;
  readonly minSellPrice: number;
  readonly genre?: GenreId;
  readonly excludeMutationKinds?: readonly MutationKind[];
  readonly qty: number;
}

export type GatePartRequirement = SpecificGatePartRequirement | CategoryGatePartRequirement;

export interface GateStageDef {
  readonly stage: Exclude<GateStage, 0>;
  readonly name: string;
  readonly cost: number;
  readonly parts: readonly GatePartRequirement[];
  readonly rewardSummary: string;
}

export interface NewsEventDef {
  readonly id: string;
  readonly phase: Exclude<NewsPhase, 'rumor'>;
  readonly text: string;
  readonly rumorText?: string;
  readonly activeText?: string;
  readonly minGateStage?: GateStage;
  readonly weight?: number;
  readonly durationDays?: readonly [number, number];
  readonly requiresTraderPresent?: boolean;
  readonly priceMultipliers: Readonly<Partial<Record<GenreId, number>>>;
  readonly demandMultipliers: Readonly<Partial<Record<GenreId, number>>>;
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
  activeRoutes: TraderRoute[];
  stock: Record<string, number>;
  bargainIds: string[];
  prices: Record<string, number>;
  lastItemIds: string[];
  greetingIndex: number;
}

export interface SalvageMission {
  readonly id: string;
  readonly zoneId: SalvageZoneId;
  readonly policy: SalvagePolicy;
  readonly targetItemId: string | null;
  readonly autoDispatch: boolean;
  readonly autoRequeued?: boolean;
  readonly launchedDay: number;
  readonly arrivalDay: number;
  readonly dispatchCost?: number;
  readonly departed?: boolean;
}

export interface DayMedBuff {
  readonly successBonus: number;
}

export interface DayFoodBuff {
  readonly customerBonus: number;
  readonly buyProbBonus: number;
}

export interface GateRepairDeposit {
  creditsPaid: number;
  partsDelivered: number[];
}

export interface LogEntry {
  t: string;
  c: LogTone;
}

export interface BonusBanquetProgress {
  paid: number;
  delivered: Record<string, boolean>;
  cleared: boolean;
}

export interface BonusProgressState {
  banquet?: BonusBanquetProgress;
}

export interface GameState {
  version: number;
  day: number;
  cr: number;
  debt: number;
  debtCleared: boolean;
  debtDueDay: number;
  debtRepaidOnDay: number | null;
  debtEarlyBonusClaimed: boolean;
  gateStage: GateStage;
  gateRepair: GateRepairDeposit;
  end: boolean;
  clearDay: number | null;
  total: number;
  totalRebuilds: number;
  inv: Record<string, number>;
  overflowDock: Record<string, number>;
  disc: Record<string, 1>;
  sold: Record<string, number>;
  shelf: ShelfSlot[];
  shelfStreak: Record<string, number>;
  unlockedShops: Record<ShopId, boolean>;
  marketStock: Record<string, number>;
  traderBeacon: boolean;
  lv: Record<FacilityId, number>;
  autoProducers: Record<AutoProducerId, number>;
  autoProducerEnabled: Record<AutoProducerId, boolean>;
  workshopLevel: number;
  workshopExp: number;
  dayWorkshopTp: number;
  rebuildTpRemainder: number;
  workshopGrowthCounts: Record<WorkshopGrowthKey, number>;
  workshopGrowthBag: WorkshopGrowthKey[];
  en: number;
  nextDayMaxEnBonus: number;
  dayMedBuff: DayMedBuff | null;
  dayFoodBuff: DayFoodBuff | null;
  bustle: number;
  boomDaysLeft: number;
  news: string;
  newsPhase: NewsPhase;
  newsDaysLeft: number;
  nextNewsId: string | null;
  newsHistory: string[];
  log: LogEntry[];
  trader: TraderState;
  salvageMissions: SalvageMission[];
  salvageExp: number;
  salvageCounts: Record<SalvageZoneId, number>;
  salvageReturnedCounts: Record<SalvageZoneId, number>;
  salvageDiscovered: Record<string, 1>;
  salvagePolicies: Record<SalvageZoneId, SalvagePolicy>;
  salvageTargets: Record<SalvageZoneId, string | null>;
  autoMorning: Record<string, boolean>;
  autoRealtime: Record<string, boolean>;
  autoMorningQty: Record<string, number>;
  autoRealtimeQty: Record<string, number>;
  autoShelfOverride: Record<string, AutoShelfOverride>;
  mutOff: boolean;
  droneOff: boolean;
  droneProtect: DroneProtectConfig;
  dayExp: number;
  dayRev: number;
  bestDayRev: number;
  seenStories: StoryBeatId[];
  bonusProgress?: BonusProgressState;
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
  dayDisplayedItemIds: Record<string, true>;
  boomStartedToday?: boolean;
}

export interface ModalStatRow {
  readonly label: string;
  readonly value: string;
  readonly color?: string;
  readonly wrap?: boolean;
}

export interface InfoModalPayload {
  readonly title: string;
  readonly celebration?: 'gate' | 'ending';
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
  readonly greatSuccessCount?: number;
  readonly failCount?: number;
  readonly mutationKinds?: readonly MutationKind[];
  readonly byproductCount?: number;
  readonly dockedCount?: number;
}

export interface DebtRepayActionResult extends ActionResult {
  readonly repaidAmount?: number;
  readonly remainingDebt?: number;
  readonly cleared?: boolean;
}

export interface GatePaymentActionResult extends ActionResult {
  readonly paidAmount?: number;
  readonly remainingCredits?: number;
  readonly completed?: boolean;
}

export interface GateDeliverActionResult extends ActionResult {
  readonly partIndex?: number;
  readonly partLabel?: string;
  readonly deliveredQty?: number;
  readonly deliveredTotal?: number;
  readonly requiredQty?: number;
  readonly completed?: boolean;
}

export interface BonusBanquetPayActionResult extends ActionResult {
  readonly paidAmount?: number;
  readonly remainingCredits?: number;
  readonly creditsCompleted?: boolean;
  readonly cleared?: boolean;
}

export interface BonusBanquetDeliverActionResult extends ActionResult {
  readonly itemId?: string;
  readonly itemName?: string;
  readonly cleared?: boolean;
}

export type DayEndReason = 'time' | 'soldOut';

export interface MorningAutoOrderNotice {
  readonly itemName: string;
  readonly qty: number;
  readonly cost: number;
}

export interface MorningAutoProducerNotice {
  readonly producerName: string;
  readonly itemName: string;
  readonly qty: number;
  readonly storedToOverflow: boolean;
  readonly isLucky?: boolean;
}

export interface MorningAutoScavengeNotice {
  readonly itemId: string;
  readonly itemName: string;
  readonly qty: number;
  readonly destination: 'storage' | 'shelf_new' | 'dock';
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
  readonly morningAutoProducers?: readonly MorningAutoProducerNotice[];
  readonly morningAutoScavenge?: MorningAutoScavengeNotice;
  readonly traderArrivedRoutes?: readonly TraderRoute[];
  readonly salvageArrivedCount?: number;
  readonly overdueDebtDeducted?: number;
  readonly overdueDebtInterest?: number;
  readonly overdueDebtRemaining?: number;
  readonly overdueDebtCleared?: boolean;
  readonly boomStarted?: boolean;
  readonly boomEnded?: boolean;
  readonly boomDaysRemaining?: number;
  readonly workshopGrowth?: WorkshopGrowthResult;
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
  readonly isBulk?: boolean;
  readonly isHighValue?: boolean;
}

export interface TickStepResult {
  readonly ended: boolean;
  readonly summary?: DaySummary;
  readonly unlocks?: readonly ItemUnlockNotice[];
  readonly sales?: readonly SaleEvent[];
  readonly pausedForSoldOut?: boolean;
  readonly boomStarted?: boolean;
}

export interface UiState {
  prepTab: PrepTab;
  marketVenue: MarketVenue;
  lastMarketVisitDay: number | null;
  salvageOpenZone: SalvageZoneId | null;
  drawerOpen: boolean;
  dexFilter: DexFilter;
  sourceFilter: ItemSourceFilter;
  analysisFilter: DexAnalysisFilter;
  warehouseFilter?: WarehouseFilter;
  resetArmed: boolean;
  displayCredits: number;
  lastDaySummary: DaySummary | null;
  soldFlashUntil: Record<number, number>;
  muted: boolean;
  debugEnabled?: boolean;
  debugMemoryOnly?: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
