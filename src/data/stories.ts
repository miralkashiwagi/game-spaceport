/**
 * 節目ストーリー・キャラクターセリフのマスターデータ（v2）。
 */
import { GATE_MAX_STAGE } from '../config/balance.ts';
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
    text: '……20年ぶりの故郷か。すっかり寂れちまったな。ま、嘆いてても始まらねえ。まずはこの店から立て直すか。',
    hint: '市場タブで商品を仕入れ、棚に並べて営業を開始する',
  }),
  Object.freeze({
    id: 'first_auto_supply',
    title: '自動仕入れ解禁',
    speaker: 'owner',
    text: 'この品、すっかり店の定番になったな。卸の方も毎朝の定期便を回してくれるそうだ。ほかの品も売れ筋になれば、同じように任せられるな。',
    hint: '累計25個売った商品は毎朝の自動仕入れが可能になる。ほかの商品も販売数を積むと自動仕入れやリビルドが解禁',
  }),
  Object.freeze({
    id: 'first_rebuild_unlock',
    title: '初リビルド解禁',
    speaker: 'owner',
    text: 'だいぶ手に馴染んだな。この炉で組み直せば、ジャンクでも化けるぞ。ほかの品も数を捌いていけば、同じように組み直せるはずだ。',
    hint: '累計50個売った商品は倉庫の「リビルド」から上位品や変異品へ組み直せる。ほかの商品も販売数を積むと解禁',
  }),
  Object.freeze({
    id: 'first_trader_visit',
    title: '定期行商の初入港',
    speaker: 'trader',
    text: '……おや、見覚えがあるな。昔この港にいた奴だろ？ わざわざ戻って店を開くとは、物好きだな。',
    hint: '定期行商は周期ごとに珍しい品や掘り出し物を積んで入港する。市場タブから覗いてみよう',
  }),
  Object.freeze({
    id: 'first_mutation',
    title: '初変異の発生',
    speaker: 'owner',
    text: '……ほう、想定外の出来に跳ねたか。この旧式リビルド炉、まだ底が知れねえな。',
    hint: 'リビルド時に稀に発生する変異品は、高値や特殊な効果を持つ。高精度スキャナで発生率を上げられる',
  }),
  Object.freeze({
    id: 'debt_cleared',
    title: '正規ショップ認可',
    speaker: 'inspector',
    text: '完済を確認しました。本日より正規ショップとして認可します。……とはいえこの港、近々廃港が決まる見込みですが……。',
    hint: '「星間ゲート修復プロジェクト」が解禁。資金と代替リビルド品を集めて段階修復に挑む',
    dialogueLines: Object.freeze([
      Object.freeze({
        speaker: 'inspector',
        text: '完済を確認しました。本日より正規ショップとして認可します。……とはいえこの港、近々廃港が決まる見込みですが……。',
      }),
      Object.freeze({
        speaker: 'owner',
        text: '廃港か……星間ゲートが止まってからは廃れる一方だもんな。代替品をリビルドして、ゲートをなんぼか直せりゃいいんだが。',
      }),
    ]),
  }),
  Object.freeze({
    id: 'gate_stage_1',
    title: `外縁ビーコン＆補給処復旧（1/${GATE_MAX_STAGE}）`,
    speaker: 'trader',
    text: '外縁のビーコン、点いたな。……港が元気になってくれて嬉しいぜ。ま、俺の商売も少しは変わりそうだがな。',
    hint: '定期行商の来航周期が短縮され、来客数も増加した。次の「大型旅客ドック再生」を目指す',
  }),
  Object.freeze({
    id: 'gate_stage_2',
    title: `大型旅客ドック再生（2/${GATE_MAX_STAGE}）`,
    speaker: 'inspector',
    text: '大型ドックが動いたことで、寄港数が目に見えて増えています。廃港に関しては再検討に入るようですよ。',
    hint: '定期行商の深域便が解禁。さらなる資本と技術を集めて「主動力コンデンサ置換」へ',
  }),
  Object.freeze({
    id: 'salvage_deep_unlock',
    title: '深宙域解禁',
    speaker: 'owner',
    text: '探査機が、あの嵐で崩れた旧ゲートの宙域まで届いたか。……使えるもんが、まだ眠ってるかもな。',
    hint: '深宙域では、星間ゲート再起動の要となる希少な素材が出土する',
  }),
  Object.freeze({
    id: 'gate_stage_3',
    title: `主動力コンデンサ置換（3/${GATE_MAX_STAGE}）`,
    speaker: 'owner',
    text: '出力は安定したな。規格外のパーツでも、動くもんは動くってことだ。',
    hint: '自動生産「星間ダスト凝縮炉」が解禁。次はいよいよ「位相制御リング再構築」',
    dialogueLines: Object.freeze([
      Object.freeze({
        speaker: 'owner',
        text: '出力は安定したな。規格外のパーツでも、動くもんは動くってことだ。',
      }),
      Object.freeze({
        speaker: 'inspector',
        text: '中央から改修の差し止め勧告が届いています。……しかし、安全検査のデータは私から報告しておきましょう。',
      }),
    ]),
  }),
  Object.freeze({
    id: 'gate_stage_4',
    title: `位相制御リング再構築（4/${GATE_MAX_STAGE}）`,
    speaker: 'inspector',
    text: '安全検査の報告、本省も黙殺できなかったようです。位相リングも安定しています。……あとは再起動の最後の要だけですね。',
    hint: '定期行商が5日周期・両便同時陳列に進化。深宙域の食品・薬品で跳躍支援システムの要を揃える',
  }),
  Object.freeze({
    id: 'gate_stage_5',
    title: `跳躍支援システム確立（5/${GATE_MAX_STAGE}）`,
    speaker: 'inspector',
    text: '跳躍時の生体保護と補給基準、すべてクリアしました。これで有人航行の安全審査も通せます。探査機の管制枠も1機分拡張しておきましたよ。',
    hint: '探査機の同時派遣枠が+1機され、来客数もさらに増加した。深宙域の機器・武具で星間ゲート再起動の最後の要を揃える',
    dialogueLines: Object.freeze([
      Object.freeze({
        speaker: 'inspector',
        text: '跳躍時の生体保護と補給基準、すべてクリアしました。これで有人航行の安全審査も通せます。探査機の管制枠も1機分拡張しておきましたよ。',
      }),
      Object.freeze({
        speaker: 'trader',
        text: 'おっ、往来がまた一段と増えそうだな。あとは本体の動力コアと防衛網だけか……いよいよ大詰めだぜ、大将。',
      }),
    ]),
  }),
  Object.freeze({
    id: 'gate_stage_6',
    title: `星間ゲート再起動（6/${GATE_MAX_STAGE}）`,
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
        text: 'やれやれ、また銀河の地図に載っちまったな。いい仕事だったぜ、大将。',
      }),
      Object.freeze({
        speaker: 'owner',
        text: '……本当に回ったな、このオンボロ。航路が開いたなら、明日からもっと忙しくなる。さあ、店を開けるか。',
      }),
    ]),
  }),
  Object.freeze({
    id: 'bonus_banquet_unlock',
    title: '辺境の星間大宴会',
    speaker: 'trader',
    text: 'ゲート復旧おめでとう。せっかくだ、うまい飯と酒で打ち上げしようぜ。',
    hint: '準備金 100,000 CR と定期行商・中宙域の珍味3種を集めて大宴会を開こう',
    dialogueLines: Object.freeze([
      Object.freeze({
        speaker: 'trader',
        text: 'ゲート復旧おめでとう。せっかくだ、うまい飯と酒で打ち上げしようぜ。',
      }),
      Object.freeze({
        speaker: 'trader',
        text: '行商の珍品と中宙域の古酒、それに準備金 100,000 CR。揃ったら声かけてくれ。',
      }),
      Object.freeze({
        speaker: 'owner',
        text: '……どれも滅多にお目にかかれないやつだな。気が向いたら集めてみるよ。',
      }),
    ]),
  }),
  Object.freeze({
    id: 'bonus_banquet_clear',
    title: '今宵、星港のテーブルで',
    speaker: 'trader',
    text: '本当に全部並べやがった！ 香りだけで酒が進むな。',
    hint: '記念バッジ「星間大宴会 主催」と、対象食品（定期行商・中宙域）の売値+10%ボーナスを獲得！',
    dialogueLines: Object.freeze([
      Object.freeze({
        speaker: 'trader',
        text: '本当に全部並べやがった！ 香りだけで酒が進むな。',
      }),
      Object.freeze({
        speaker: 'inspector',
        text: '業務外の特別視察ということで……一杯だけいただきます。',
      }),
      Object.freeze({
        speaker: 'debtDrone',
        text: '飲食機能ハ アリマセン。……デモ、良イ夜デス。',
      }),
    ]),
  }),
]);

export const DEBT_DRONE_MORNING_LINES: readonly string[] = Object.freeze([
  'ピピッ。本日の営業を開始する前に、残債の返済計画を確認してください。',
  '仮営業テナント審査期間は Day 30 までです。残債は自動監視されています。',
  '残債は 1,000 CR 単位での分割返済、または一括返済が可能です。',
  '期日内の完済が確認された場合、規定に基づき早期完済ボーナス（工房EXP）を付与します。',
  '本日の督促ログを更新しました。計画的な返済を推奨します。',
]);

export const DEBT_DRONE_OVERDUE_LINES: readonly string[] = Object.freeze([
  'ピピッ。返済期日を超過しています。規定により、日次売上の5%（1の位切り上げ）を自動天引きし、残債に毎日1%（上限100 CR）の延滞利息を加算しています。',
  '返済期日超過アラート継続中です。売上の5%自動徴収（1の位切り上げ）に加え、残債へ日利1%（上限100 CR）の延滞利息が発生しています。早めの完済をお勧めします。',
  '延滞回収モード稼働中。日次売上5%天引き・日利1%（上限100 CR）の延滞利息が適用中です。手動での分割・一括返済も引き続き受付中です。',
]);

export function getDebtDroneEarlyClearLine(bonusTp: number): string {
  return `ピピッ。期日内の完済を確認しました。優良債務者として評価し、早期完済ボーナス（+${bonusTp} 工房EXP）を付与します。`;
}

export interface GateRemainingPart {
  name: string;
  remaining: number;
  isCategory?: boolean;
}

export interface GateHintContext {
  gateStage: number;
  remainingCr?: number;
  remainingParts?: readonly GateRemainingPart[];
  undiscoveredPartSourceHints?: readonly { readonly partName: string; readonly source: string }[];
  bonusBanquetPending?: boolean;
  bonusBanquetUnlocked?: boolean;
}

const OWNER_GATE_STAGE_TITLES: Readonly<Record<number, string>> = Object.freeze({
  0: '外縁ビーコンの修復',
  1: '大型旅客ドックの再生',
  2: '主動力コンデンサの置換',
  3: '位相制御リングの再構築',
  4: '跳躍支援システムの確立',
  5: '星間ゲートの再起動',
});

const OWNER_GATE_STAGE5_NO_DELIVERY_LINE =
  'ゲートは再起動したし、やるべき納品はもう残ってねえ。今日も自分のペースで店を開けよう。';

const OWNER_GATE_STAGE5_LINES: readonly string[] = Object.freeze([
  '星間ゲートの修復はもう済んでるな。あとは好きなように店を回して、思う存分やっていこう。',
  OWNER_GATE_STAGE5_NO_DELIVERY_LINE,
  'ゲートの仕事はやり切ったな。これからは好きなように営業を続けていこう。',
]);

const OWNER_GATE_STAGE5_PENDING_BANQUET_LINES: readonly string[] = Object.freeze(
  OWNER_GATE_STAGE5_LINES.filter((line) => line !== OWNER_GATE_STAGE5_NO_DELIVERY_LINE)
);

const OWNER_GATE_STAGE5_UNLOCKED_BANQUET_LINES: readonly string[] = Object.freeze([
  'ゲートの仕事はやり切ったな。気が向いたら、打ち上げの支度でも進めてみるか。',
  '星間ゲートの修復はもう済んでるな。マイペースに店を回しつつ、大宴会の用意でもぼちぼち整えるか。',
  '急ぐ仕事もねえしな。好きなように営業しながら、打ち上げ用の飯と酒でも気長に集めてみるか。',
]);

function pickHintLine(lines: readonly string[], seed?: number): string {
  if (lines.length === 0) return '';
  const idx =
    seed === undefined
      ? Math.floor(Math.random() * lines.length)
      : Math.abs(Math.floor(seed)) % lines.length;
  return lines[idx] ?? lines[0];
}

function formatSourceHintsSuffix(
  pendingParts: readonly GateRemainingPart[],
  undiscoveredPartSourceHints?: readonly { readonly partName: string; readonly source: string }[]
): string {
  if (!undiscoveredPartSourceHints || pendingParts.length === 0) return '';

  const entries: Array<{ partName: string; source: string }> = [];
  const seenEntries = new Set<string>();
  for (const raw of undiscoveredPartSourceHints) {
    const partName = raw.partName.trim();
    const source = raw.source.trim();
    if (!partName || !source) continue;
    const key = `${partName}\0${source}`;
    if (seenEntries.has(key)) continue;
    seenEntries.add(key);
    entries.push({ partName, source });
  }
  if (entries.length === 0) return '';

  const hintedPartNames = new Set(entries.map((e) => e.partName));
  const uniqueSources = Array.from(new Set(entries.map((e) => e.source)));
  const coversAllPendingParts =
    pendingParts.length > 0 && pendingParts.every((part) => hintedPartNames.has(part.name));

  if (coversAllPendingParts) {
    if (uniqueSources.length === 1) {
      return `素材は${uniqueSources[0]}で手に入りそうだ。`;
    }
    return `素材は${uniqueSources.map((s) => `「${s}」`).join('・')}で手に入りそうだ。`;
  }

  const groupBySource = new Map<string, string[]>();
  for (const entry of entries) {
    const list = groupBySource.get(entry.source);
    if (list) {
      if (!list.includes(entry.partName)) {
        list.push(entry.partName);
      }
    } else {
      groupBySource.set(entry.source, [entry.partName]);
    }
  }
  const groups = Array.from(groupBySource.entries()).map(([source, partNames]) => ({
    source,
    partNames,
  }));
  if (groups.length === 1) {
    return `${groups[0].partNames.join('・')}の素材は${groups[0].source}で手に入りそうだ。`;
  }
  return `${groups
    .map((g) => `${g.partNames.join('・')}の素材は「${g.source}」`)
    .join('、')}で手に入りそうだ。`;
}

export function buildOwnerGateHintLine(ctx: GateHintContext, seed?: number): string {
  const stage = Math.max(0, Math.min(GATE_MAX_STAGE, Math.floor(ctx.gateStage)));
  if (stage >= GATE_MAX_STAGE) {
    const candidates = ctx.bonusBanquetPending
      ? ctx.bonusBanquetUnlocked
        ? OWNER_GATE_STAGE5_UNLOCKED_BANQUET_LINES
        : OWNER_GATE_STAGE5_PENDING_BANQUET_LINES
      : OWNER_GATE_STAGE5_LINES;
    return pickHintLine(candidates, seed);
  }

  const stageTitle = OWNER_GATE_STAGE_TITLES[stage] ?? '星間ゲートの修復';
  const remainingCr = Math.max(0, Math.floor(ctx.remainingCr ?? 0));
  const crText = remainingCr > 0 ? `${remainingCr.toLocaleString()} CR` : '';
  const pendingParts = (ctx.remainingParts ?? []).filter((part) => part.remaining > 0);
  const partsText = pendingParts
    .map((part) => `${part.name}×${Math.floor(part.remaining)}`)
    .join('・');
  const sourceSuffix = formatSourceHintsSuffix(
    pendingParts,
    ctx.undiscoveredPartSourceHints
  );

  const hasCategoryParts = pendingParts.some((part) => part.isCategory);

  let baseLine: string;
  if (crText && partsText) {
    baseLine = pickHintLine(
      hasCategoryParts
        ? [
            `${stageTitle}か……。あと${crText}と、炉で仕上げた${partsText}がいるな。リビルドを重ねて揃えていくか。`,
            `${stageTitle}には並の品じゃ足りねえ。あと${crText}に、${partsText}……リビルドを重ねて仕上げていこう。`,
            `${stageTitle}まで、あと${crText}と${partsText}だな。稼ぎながら炉を回し続けて、上等な品を揃えるか。`,
          ]
        : [
            `次は${stageTitle}だな。あと${crText}と、${partsText}を炉で仕上げて揃えるか。`,
            `${stageTitle}まで、あと${crText}に${partsText}か。商売しながらリビルドを重ねていくしかねえな。`,
            `${stageTitle}の段取りは、あと${crText}と${partsText}だな。ぼちぼち組み上げていこう。`,
          ],
      seed
    );
  } else if (partsText) {
    baseLine = pickHintLine(
      hasCategoryParts
        ? [
            `金の方は目処がついたな。${stageTitle}は、あと${partsText}をリビルドで仕上げればいける。`,
            `残るは${partsText}だけだ。炉を回し込んで、${stageTitle}の分を仕上げちまおう。`,
          ]
        : [
            `金の方は目処がついたな。${stageTitle}は、あと${partsText}を組み上げればいける。`,
            `残るは${partsText}だな。炉で仕上げて、${stageTitle}を進めよう。`,
          ],
      seed
    );
  } else if (crText) {
    baseLine = pickHintLine(
      [
        `品の用意は済んだな。${stageTitle}まで、あとは${crText}を稼ぎ切るだけだ。`,
        `パーツは揃った。あとは${crText}を貯めて、${stageTitle}に踏み切るぞ。`,
      ],
      seed
    );
  } else {
    baseLine = `金も品も揃ったな。${stageTitle}、いつでもいけるぞ。`;
  }

  return sourceSuffix ? `${baseLine}${sourceSuffix}` : baseLine;
}

export const TRADER_GREETING_LINES: readonly string[] = Object.freeze([
  '今回はいい掘り出し物を積んできたぞ。店を閉める前に覗いていきな。',
  '外縁の連中から安く買い付けた荷だ。あんたの炉なら化けさせられるだろ？',
  'ビーコンの電波、よく届いてるぜ。おかげで寄り道しやすくなった。',
  '特売枠もいくつか混ぜておいた。目利きに自信があるなら拾っていくといい。',
  '奥の宙域から珍しい荷を回してもらったぞ。この港も少しずつ賑やかになってきたな。',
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
