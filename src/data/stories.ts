/**
 * 節目ストーリー・キャラクターセリフのマスターデータ。
 */
import type { StoryBeatDef, StoryBeatId, StorySpeakerDef, StorySpeakerId } from '../types.ts';

export const STORY_SPEAKERS: Readonly<Record<StorySpeakerId, StorySpeakerDef>> = Object.freeze({
  owner: Object.freeze({
    id: 'owner',
    name: '店主',
    role: 'テック・リビルドショップ',
    tone: 'owner',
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
    text: 'ボロい店だが、工具はまだ生きてる。まずはジャンクを仕入れて、棚を埋めるとするか。',
    hint: '市場タブでジャンクを仕入れ、棚に並べて営業を開始する',
  }),
  Object.freeze({
    id: 'first_day_end',
    title: 'はじめての売上',
    speaker: 'owner',
    text: '初日はこんなところか。扱っているうちに様子もわかってくるだろう。',
    hint: '販売実績を貯めつつ、借金返済や棚・倉庫の拡張を目指す',
  }),
  Object.freeze({
    id: 'first_rebuild_unlock',
    title: '構造が見えた',
    speaker: 'owner',
    text: 'しばらく扱ってみたがこいつの仕組みが掴めたぞ。組み直せば、もっといい値がつく。',
    hint: '倉庫からリビルドして上位品を作り、棚に並べてみる',
  }),
  Object.freeze({
    id: 'first_auto_supply',
    title: '自動補充の解放',
    speaker: 'owner',
    text: '自動仕入れ端末を導入したな。市場で買うより少し値は張るが、手間が省けるぞ。累計販売数を伸ばせば手数料も下がっていく。',
    hint: '棚の「⋮」メニューや図鑑詳細から自動補充のON/OFFと目標在庫数を設定できる',
  }),
  Object.freeze({
    id: 'rank_g',
    title: '正規ショップ認可',
    speaker: 'inspector',
    text: '借金の完済を確認しました。本日より正規ショップ「ランクG」として認可します。',
    hint: '特殊規格ジャンクや新設備を活用し、ランクF昇格を目指す',
  }),
  Object.freeze({
    id: 'first_trader',
    title: '定期行商の入港',
    speaker: 'trader',
    text: 'こっちの港にも顔を出すことにした。珍しい品も積んである、気が向いたら覗きな。',
    hint: '市場タブの定期行商から、限定品を仕入れてみる',
  }),
  Object.freeze({
    id: 'rank_f',
    title: 'ランクF 到達',
    speaker: 'owner',
    text: 'サルベージ探査機に高精度スキャナか。港の外から珍しいものを拾って、変異も狙えそうだな。',
    hint: 'サルベージ探査機や高精度スキャナを導入し、宙域回収と変異リビルドで図鑑を広げる',
  }),
  Object.freeze({
    id: 'rank_e',
    title: 'ランクE 到達',
    speaker: 'owner',
    text: 'バイオ商会とも取引できるようになったか。自動陳列ドローンも整えて、もう一段回していくか。',
    hint: 'バイオ商会の新素材や自動陳列ドローンを活用して売上を伸ばす',
  }),
  Object.freeze({
    id: 'rank_d',
    title: 'ランクD 到達',
    speaker: 'trader',
    text: 'あんたの店、外縁航路でも評判だ。奥の深域便の荷も回せるようにしておいた。軍需デポも開いたみたいだな。',
    hint: '軍需デポ・深域便・亜空間マーケティングを活用して上位リビルドと売上を伸ばす',
  }),
  Object.freeze({
    id: 'rank_c',
    title: 'ランクC 到達',
    speaker: 'owner',
    text: '深宇宙ブローカーからの仕入れか……。ここから先は、腕の見せどころだな。',
    hint: '古代遺物ブローカーとランク2素材を活用して高単価品を狙う',
  }),
  Object.freeze({
    id: 'rank_b',
    title: 'ランクB 到達',
    speaker: 'owner',
    text: 'ずいぶん賑やかになったもんだ。最高ランクまで、あと一歩か。',
    hint: '卸契約や自動仕入れを整え、ランクA昇格を目指す',
  }),
  Object.freeze({
    id: 'rank_a',
    title: '最高ランクA 認定',
    speaker: 'inspector',
    text: 'ランクA到達、見事です。星間交易ルートの買収権が正式に開放されました。',
    hint: '資金を貯め、最終目標「星間交易ルート買収」を目指す',
  }),
  Object.freeze({
    id: 'clear',
    title: '星間交易オーナー',
    speaker: 'owner',
    text: '……本当にここまで来たか。さて、明日も変わらず店を開けるとしよう。',
    hint: 'エンドレス営業で図鑑コンプリートを目指す',
  }),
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
