/**
 * 節目ストーリー・キャラクターセリフのマスターデータ（v2）。
 */
import type { StoryBeatDef, StoryBeatId, StorySpeakerDef, StorySpeakerId } from '../types.ts';

export const STORY_SPEAKERS: Readonly<Record<StorySpeakerId, StorySpeakerDef>> = Object.freeze({
  owner: Object.freeze({
    id: 'owner',
    name: '店主',
    role: '辺境宇宙港 リビルドショップ',
    tone: 'owner',
  }),
  debtDrone: Object.freeze({
    id: 'debtDrone',
    name: '借金取り立てドローン',
    role: '港湾債権回収ユニット',
    tone: 'visitor',
  }),
  inspector: Object.freeze({
    id: 'inspector',
    name: '港湾管理局員',
    role: '辺境宇宙港 商業認可課',
    tone: 'visitor',
  }),
  trader: Object.freeze({
    id: 'trader',
    name: '定期行商の船長',
    role: '外縁航路 輸送船',
    tone: 'visitor',
  }),
});

export const STORY_BEATS: readonly StoryBeatDef[] = Object.freeze([
  Object.freeze({
    id: 'opening',
    title: '開店初日',
    speaker: 'owner',
    text: 'ゲートが死んでから、この港も寂れたもんだ。ボロい店だが工具は生きてる。まずはジャンクを仕入れて棚を埋めるか。',
    hint: '市場タブで商品を仕入れ、棚に並べて営業を開始する',
  }),
  Object.freeze({
    id: 'first_day_end',
    title: 'はじめての売上',
    speaker: 'owner',
    text: '初日の営業はこんなもんか。扱っているうちに部品のクセも掴めてくるはずだ。',
    hint: '商品を売りつつ、借金返済や棚・倉庫の拡張、探査機の派遣を進める',
  }),
  Object.freeze({
    id: 'first_auto_supply',
    title: '自動仕入れ解禁',
    speaker: 'owner',
    text: '売れ筋のデータが揃ったな。これからは毎朝自動で仕入れられる。',
    hint: '累計30個売った商品は毎朝の自動仕入れが可能になる。累計60個でリビルドも解禁',
  }),
  Object.freeze({
    id: 'first_rebuild_unlock',
    title: '初リビルド解禁',
    speaker: 'owner',
    text: '構造が完全に見えた。組み直せば、ジャンクでも化けるぞ。',
    hint: '倉庫の「リビルド」から素材を組み直して上位品や変異品を作る',
  }),
  Object.freeze({
    id: 'debt_cleared',
    title: '正規ショップ認可',
    speaker: 'inspector',
    text: '借金の完済を確認しました。本日より正規ショップとして認可します。……ただ、港の奥にある壊れたゲートには関わらないでくださいね。予算も純正パーツもない、ただの鉄屑ですから。',
    hint: '「星間ゲート修復プロジェクト」が解禁。資金と代替リビルド品を集めて段階修復に挑む',
  }),
  Object.freeze({
    id: 'gate_stage_1',
    title: '外縁ビーコン＆補給処復旧（20%）',
    speaker: 'trader',
    text: 'おい、さび付いてた誘導ビーコンが光ってるぞ。あんたが直したのか？ これで航路の寄り道がしやすくなるな。',
    hint: '定期行商の来航周期が短縮され、来客数も増加した。次の「大型旅客ドック再生」を目指す',
  }),
  Object.freeze({
    id: 'gate_stage_2',
    title: '大型旅客ドック再生（40%）',
    speaker: 'inspector',
    text: '最近、この港に寄る船が急に増えています。上層部の廃港リストから、ひとまず外れたようですよ。',
    hint: '定期行商の深域便が解禁。さらなる資本と技術を集めて「主動力コンデンサ置換」へ',
  }),
  Object.freeze({
    id: 'gate_stage_3',
    title: '主動力コンデンサ置換（60%）',
    speaker: 'owner',
    text: '規格外のパーツを無理やり噛ませたが、出力は安定してる。純正品なんざなくても、動くものは動くんだよ。',
    hint: '自動生産「星間ダスト凝縮炉」が解禁。次はいよいよ「位相制御リング再構築」',
  }),
  Object.freeze({
    id: 'gate_stage_4',
    title: '位相制御リング再構築（80%）',
    speaker: 'inspector',
    text: '……正直、本気で直すとは思っていませんでした。上層部には私から掛け合います。',
    hint: '定期行商が5日周期・両便同時陳列に進化。深宙域サルベージで4つの最終パーツを揃える',
  }),
  Object.freeze({
    id: 'gate_stage_5',
    title: '星間ゲート再起動（100%）',
    speaker: 'owner',
    text: '……本当に回ったな、このオンボロ。航路が開いたなら、明日からもっと忙しくなる。さあ、店を開けるか。',
    hint: '星間ゲート再起動を達成！ エンドレス営業で図鑑コンプリートや記録更新を楽しもう',
    dialogueLines: Object.freeze([
      Object.freeze({
        speaker: 'inspector',
        text: '……本当に、動きましたね。廃港の通達、正式に取り下げられましたよ。',
      }),
      Object.freeze({
        speaker: 'trader',
        text: 'これでこの港も、銀河の地図に載るな。いい仕事だったぜ、大将。',
      }),
      Object.freeze({
        speaker: 'owner',
        text: '……本当に回ったな、このオンボロ。航路が開いたなら、明日からもっと忙しくなる。さあ、店を開けるか。',
      }),
    ]),
  }),
]);

export const DEBT_DRONE_MORNING_LINES: readonly string[] = Object.freeze([
  'ピピッ。本日の営業を開始する前に、残債の返済計画を確認してください。',
  '廃港予定宙域での零細営業、ご苦労さまです。返済期日はDay 30、自動監視されています。',
  'そのオンボロ工具で稼げる金額には限界がありますよ。こまめな分割返済を推奨します。',
  'ジャンクを並べるだけで借金が返せるなら、誰も苦労はしませんね。……頑張って。',
  '本日の督促ログを更新しました。1,000 CR 単位での返済が可能ですよ、店主さん。',
]);

export const DEBT_DRONE_OVERDUE_LINES: readonly string[] = Object.freeze([
  'ピピッ。返済期日を超過しています。規定により、日次売上の5%（1の位切り上げ）を自動天引きし、残債に毎日1%（上限100 CR）の延滞利息を加算しています。',
  '返済期日超過アラート継続中です。売上の5%自動徴収（1の位切り上げ）に加え、残債へ日利1%（上限100 CR）の延滞利息が発生しています。早めの完済をお勧めします。',
  '延滞回収モード稼働中。日次売上5%天引き・日利1%（上限100 CR）の延滞利息が適用中です。手動での分割・一括返済も引き続き受付中です。',
]);

export function getDebtDroneEarlyClearLine(bonusTp: number): string {
  return `ピピッ……返済期日内の完済を確認しました。優良債務者として評価し、技術ポイント +${bonusTp} TP の報奨を付与します。見事な経営手腕です。`;
}

export interface GateRemainingPart {
  name: string;
  remaining: number;
}

export interface GateHintContext {
  gateStage: number;
  remainingCr?: number;
  remainingParts?: readonly GateRemainingPart[];
  undiscoveredSourceHints?: readonly string[];
}

const OWNER_GATE_STAGE_TITLES: Readonly<Record<number, string>> = Object.freeze({
  0: '外縁ビーコンの修復',
  1: '大型旅客ドックの再生',
  2: '主動力コンデンサの置換',
  3: '位相制御リングの再構築',
  4: '星間ゲートの再起動',
});

const OWNER_GATE_STAGE5_LINES: readonly string[] = Object.freeze([
  '星間ゲートの修復はもう済んでるな。あとは好きなように店を回して、思う存分やっていこう。',
  'ゲートは再起動したし、やるべき納品はもう残ってねえ。今日も自分のペースで店を開けよう。',
  'ゲートの仕事はやり切ったな。これからは好きなように営業を続けていこう。',
]);

function pickHintLine(lines: readonly string[], seed?: number): string {
  if (lines.length === 0) return '';
  const idx =
    seed === undefined
      ? Math.floor(Math.random() * lines.length)
      : Math.abs(Math.floor(seed)) % lines.length;
  return lines[idx] ?? lines[0];
}

function formatSourceHintsSuffix(undiscoveredSourceHints?: readonly string[]): string {
  const unique = Array.from(
    new Set((undiscoveredSourceHints ?? []).map((s) => s.trim()).filter(Boolean))
  );
  if (unique.length === 0) return '';
  if (unique.length === 1) {
    return `素材は${unique[0]}で手に入りそうだ。`;
  }
  return `素材は${unique.map((s) => `「${s}」`).join('・')}で手に入りそうだ。`;
}

export function buildOwnerGateHintLine(ctx: GateHintContext, seed?: number): string {
  const stage = Math.max(0, Math.min(5, Math.floor(ctx.gateStage)));
  if (stage >= 5) {
    return pickHintLine(OWNER_GATE_STAGE5_LINES, seed);
  }

  const stageTitle = OWNER_GATE_STAGE_TITLES[stage] ?? '星間ゲートの修復';
  const remainingCr = Math.max(0, Math.floor(ctx.remainingCr ?? 0));
  const crText = remainingCr > 0 ? `${remainingCr.toLocaleString()} CR` : '';
  const pendingParts = (ctx.remainingParts ?? []).filter((part) => part.remaining > 0);
  const partsText = pendingParts
    .map((part) => `${part.name}×${Math.floor(part.remaining)}`)
    .join('・');
  const sourceSuffix = formatSourceHintsSuffix(ctx.undiscoveredSourceHints);

  let baseLine: string;
  if (crText && partsText) {
    baseLine = pickHintLine(
      [
        `次は${stageTitle}だ。残りは${crText}と、${partsText}だな。`,
        `${stageTitle}に向けて、あと${crText}に${partsText}が必要だ。コツコツ積み上げていこう。`,
        `さて、${stageTitle}の続きだ。資金はあと${crText}、パーツは${partsText}を残すのみだな。`,
      ],
      seed
    );
  } else if (partsText) {
    baseLine = pickHintLine(
      [
        `金の方は目処がついたな。${stageTitle}は、あと${partsText}を揃えればいける。`,
        `残るパーツは${partsText}だ。これを揃えて${stageTitle}を進めよう。`,
      ],
      seed
    );
  } else if (crText) {
    baseLine = pickHintLine(
      [
        `必要なパーツはもう揃ってるな。${stageTitle}には、あと${crText}だ。`,
        `パーツの納品は済んだ。あとは${crText}を用意して${stageTitle}に踏み切るぞ。`,
      ],
      seed
    );
  } else {
    baseLine = `資金もパーツも揃ったな。${stageTitle}、いつでもいけるぞ。`;
  }

  return sourceSuffix ? `${baseLine}${sourceSuffix}` : baseLine;
}

export const INSPECTOR_MORNING_LINES: readonly string[] = Object.freeze([
  'おはようございます。正規ショップの営業記録は順調ですね。……ゲートの件は無理をなさらず。',
  '港の人の流れが少し戻ってきました。あなたのお店の品揃えのおかげかもしれません。',
  '代替パーツの耐久データ、拝見しました。規格外とはいえ驚くほど安定していますね。',
  '上層部でもこの港の再評価が始まっています。引き続き応援していますよ。',
  '星間航路の玄関口として、今日も港は活気に満ちています。良い一日を！',
]);

export const TRADER_GREETING_LINES: readonly string[] = Object.freeze([
  '今回はいい掘り出し物を積んできたぞ。市場が閉まる前に覗いていきな。',
  '外縁の連中から安く買い付けた品だ。腕のいいあんたなら化けさせられるだろ？',
  'ビーコンの電波、よく届いてるぜ。おかげで寄り道しやすくなった。',
  '特売枠もいくつか混ぜておいた。目利きに自信があるなら拾っていくといい。',
  '奥の宙域から珍しい荷を回してもらったぞ。この港も景気が良くなってきたな！',
]);

export const OWNER_SCAVENGE_LINES: readonly string[] = Object.freeze([
  '……懐も棚もスッカラカンか。仕方ない、港の廃棄コンテナを漁って使えそうなジャンクを拾ってきたぞ。',
  '仕入れの金も尽きちまったな……。裏のスクラップ置き場をひっくり返して、なんとか売り物になりそうな屑をかき集めた。',
  '底をついたときは足で稼ぐしかねえ。港湾のゴミ山から、まだ直せそうな部品をいくつか拾い上げてきたぞ。',
  'まいったな、棚が空っぽだ。早朝に廃棄ベイを漁って、どうにか並べる分のジャンクを確保してきた。',
]);

const storyBeatMap = new Map<StoryBeatId, StoryBeatDef>(
  STORY_BEATS.map((beat) => [beat.id, beat])
);

export function getStorySpeaker(id: StorySpeakerId): StorySpeakerDef {
  return STORY_SPEAKERS[id];
}

export function getStoryBeat(id: StoryBeatId): StoryBeatDef {
  const beat = storyBeatMap.get(id);
  if (!beat) {
    throw new Error(`Unknown story beat: ${id}`);
  }
  return beat;
}

export function isStoryBeatId(v: unknown): v is StoryBeatId {
  return typeof v === 'string' && storyBeatMap.has(v as StoryBeatId);
}
