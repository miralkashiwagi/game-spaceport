export type GenreId = 'food' | 'med' | 'arm' | 'gad';
export type ItemSource = 'shop' | 'rebuild' | 'trader' | 'salvage' | 'byproduct' | 'mutation';

export interface Recipe {
  readonly target: string;
  readonly unlockSold: number;
  readonly mutation: { readonly itemId: string; readonly rate: number } | null;
  readonly difficulty: number;
}

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly genre: GenreId;
  readonly source: ItemSource;
  readonly buyPrice: number;
  readonly wholesalePrice: number;
  readonly autoBuyPrice: number;
  readonly sellPrice: number;
  readonly turnover: number;
  readonly phase: number;
  readonly recipe: Recipe | null;
  readonly icon: string;
}

export interface NewsEvent {
  readonly id: string;
  readonly text: string;
  readonly prices: Partial<Record<GenreId, number>>;
  readonly turnover: Partial<Record<GenreId, number>>;
  readonly mutation: Partial<Record<GenreId, number>>;
}

export const GENRES: readonly { id: GenreId; name: string; color: string }[] = [
  { id: 'food', name: '食品', color: '#f0a94f' },
  { id: 'med', name: '薬品', color: '#51c6a5' },
  { id: 'arm', name: '武具', color: '#e77877' },
  { id: 'gad', name: '機械類', color: '#57b9d1' },
];

// Pipe-separated product records keep the catalog data-only and independent of the legacy engine.
const records = `
food_r1_base|圧縮栄養ブロック|30|23|35|36|1.2|1|shop|food_r1_mid|10|||2
food_r1_mid|合成ステーキ|0|75|102|120|1.05|1|rebuild|food_r1_final|15|food_r1_mut|0.2|2
food_r1_final|銀河ロイヤルコース|0|190|290|360|0.95|1|rebuild|||||
food_r1_mut|黄金の宇宙トリュフ|0|440|660|800|1.05|1|mutation|||||
food_r2_base|凍結星雲キャビア|1500|1125|1770|2200|0.9|6|shop|food_r2_final|10|food_r2_mut|0.2|4
food_r2_final|皇帝の晩餐セット|0|3200|4800|5800|0.85|6|rebuild|||||
food_r2_mut|不滅の果実|0|7400|11000|13000|0.9|6|mutation|||||
food_sp_base|異星植物の乾燥種子|400|300|472|600|1.05|2|shop|food_sp_step1|10|||3
food_sp_step1|発光キノコの培養パック|0|800|1180|1400|1|2|rebuild|food_sp_step2|15|||3
food_sp_step2|星雲熟成チーズ|0|1850|2800|3400|0.95|2|rebuild|food_sp_final|20|food_sp_mut|0.18|3
food_sp_final|銀河宮廷の晩餐コース|0|4600|7000|8500|0.85|2|rebuild|||||
food_sp_mut|銀河の雫|0|8800|13200|16000|0.9|2|mutation|||||
food_d1_base|培養クロレラ原液|180|135|212|225|1.35|3|shop|food_d1_mid|10|||2
food_d1_mid|合成プロテインバー|0|340|490|560|1.3|3|rebuild|food_d1_final|15|||2
food_d1_final|完全栄養ゼリー飲料|0|780|1120|1300|1.25|3|rebuild|||||
food_d2_base|未発酵の星間酵母|950|710|1120|1180|1|4|shop|food_d2_mid|10|||2
food_d2_mid|深宇宙クラフト麦酒|0|1750|2650|3200|0.95|4|rebuild|food_d2_final|15|||2
food_d2_final|千年熟成アンブロシア|0|4500|6800|8200|0.82|4|rebuild|||||
food_e1_base|隕石クレーターの岩塩|700|525|826|880|1.05|2|trader|food_e1_mid|10|||2
food_e1_mid|真空乾燥ドラゴンミート|0|1300|1950|2350|0.95|2|rebuild|food_e1_final|15|||2
food_e1_final|銀河貴族の燻製フルコース|0|3200|4900|5900|0.85|2|rebuild|||||
food_e2_base|星屑ハーブの茶葉|2600|1950|3068|3250|0.95|5|trader|food_e2_mid|10|||2
food_e2_mid|精神安定アロマ茶|0|4600|7000|8400|0.9|5|rebuild|food_e2_final|15|||2
food_e2_final|星詠みの霊薬ティー|0|11000|16500|19500|0.8|5|rebuild|||||
food_f_base1|漂流冷凍ポッドの保存食|0|180|290|350|1.1|2|salvage|food_f_mid|10|||2
food_f_base2|古代農園の休眠胞子|0|350|560|680|1|2|salvage|food_f_mid|10|||2
food_f_mid|復刻オールドアース料理|0|1100|1680|2050|0.95|2|rebuild|food_f_final|15|||2
food_f_final|失われた王朝の祝宴膳|0|3600|5500|6700|0.85|2|rebuild|||||
food_f_mut|始原の生命スープ|0|7600|11400|13800|0.9|2|mutation|||||
food_g_by1|焦げた栄養カス|0|18|30|36|1.2|1|byproduct|food_g_mid|10|||2
food_g_by2|濃縮フレーバー結晶|0|45|75|90|1.15|1|byproduct|food_g_mid|10|||2
food_g_mid|再生コンソメキューブ|0|220|340|410|1.1|1|rebuild|food_g_final|15|||2
food_g_final|特製スパイスミックス|0|850|1320|1600|1|1|rebuild|food_g_mut|20|||2
food_g_mut|禁断の黄金蜜|0|1100|1650|1850|1.6|1|mutation|||||
med_r1_base|期限切れアンプル|50|38|59|60|1.1|1|shop|med_r1_mid|10|||2
med_r1_mid|ナノ回復スプレー|0|110|152|180|1|1|rebuild|med_r1_final|15|med_r1_mut|0.15|2
med_r1_final|万能再生エリクサー|0|290|440|540|0.92|1|rebuild|||||
med_r1_mut|不老の遺伝子血清|0|720|1080|1300|0.95|1|mutation|||||
med_r2_base|未解析の異星細胞|2200|1650|2596|3200|0.85|6|shop|med_r2_final|10|med_r2_mut|0.15|4
med_r2_final|超再生ナノマシン|0|4500|6800|8200|0.8|6|rebuild|||||
med_r2_mut|魂の結晶カプセル|0|10800|16000|19000|0.82|6|mutation|||||
med_sp_base|劣化した医療ナノ繊維|500|375|590|700|1|2|shop|med_sp_step1|10|||3
med_sp_step1|自己増殖型止血ゲル|0|950|1400|1650|0.95|2|rebuild|med_sp_step2|15|||3
med_sp_step2|人工臓器培養ユニット|0|2200|3300|4000|0.9|2|rebuild|med_sp_final|20|med_sp_mut|0.15|3
med_sp_final|完全再生医療ポッド|0|5400|8100|9800|0.82|2|rebuild|||||
med_sp_mut|時間逆行型細胞液|0|10200|15300|18500|0.85|2|mutation|||||
med_d1_base|使い捨て消毒パック|240|180|283|300|1.25|3|shop|med_d1_mid|10|||2
med_d1_mid|即時凝固バンデージ|0|430|630|740|1.2|3|rebuild|med_d1_final|15|||2
med_d1_final|携帯型救急キット|0|980|1450|1700|1.15|3|rebuild|||||
med_d2_base|粗製神経鎮静剤|1200|900|1416|1500|0.95|4|shop|med_d2_mid|10|||2
med_d2_mid|思考加速ブースター|0|2100|3200|3900|0.9|4|rebuild|med_d2_final|15|||2
med_d2_final|ニューロリンク最適化薬|0|5200|7900|9500|0.8|4|rebuild|||||
med_e1_base|発光苔の抽出エキス|850|638|1003|1080|1|2|trader|med_e1_mid|10|||2
med_e1_mid|深層治癒軟膏|0|1550|2350|2800|0.95|2|rebuild|med_e1_final|15|||2
med_e1_final|奇跡の再生バーム|0|3800|5800|7000|0.85|2|rebuild|||||
med_e2_base|凍結保存された共生菌|3200|2400|3776|4000|0.9|5|trader|med_e2_mid|10|||2
med_e2_mid|適応型免疫カプセル|0|5600|8500|10200|0.85|5|rebuild|med_e2_final|15|||2
med_e2_final|不死鳥の再生血清|0|13200|19800|23500|0.78|5|rebuild|||||
med_f_base1|破損したバイタルセンサー|0|240|380|460|1.05|2|salvage|med_f_mid|10|||2
med_f_base2|未開封の試作ワクチン|0|450|720|860|0.95|2|salvage|med_f_mid|10|||2
med_f_mid|自動診断薬品ウォッチ|0|1400|2150|2600|0.9|2|rebuild|med_f_final|15|||2
med_f_final|自律型ケアユニット|0|4400|6700|8100|0.82|2|rebuild|||||
med_f_mut|神域の治癒フィールド発生器|0|9200|13800|16800|0.85|2|mutation|||||
med_g_by1|使用済み培養培地|0|25|42|50|1.1|1|byproduct|med_g_mid|10|||2
med_g_by2|微量の活性酵素|0|60|98|118|1.05|1|byproduct|med_g_mid|10|||2
med_g_mid|リサイクル栄養点滴|0|290|450|540|1|1|rebuild|med_g_final|15|||2
med_g_final|濃縮バイタルアンプル|0|1100|1700|2050|0.95|1|rebuild|med_g_mut|20|||2
med_g_mut|変異促進カタリスト|0|4200|6400|7800|1|1|mutation|||||
arm_r1_base|錆びたエネルギーセル|80|60|94|95|1|1|shop|arm_r1_mid|10|||2
arm_r1_mid|プラズマカッター|0|170|238|280|0.95|1|rebuild|arm_r1_final|15|arm_r1_mut|0.15|2
arm_r1_final|量子フォースブレード|0|460|700|850|0.85|1|rebuild|||||
arm_r1_mut|古代の軌道投射装置|0|1200|1820|2200|0.88|1|mutation|||||
arm_r2_base|古代機構の残骸コア|3000|2250|3540|4400|0.82|6|shop|arm_r2_final|10|arm_r2_mut|0.15|4
arm_r2_final|重力バリア発生器|0|6300|9500|11500|0.76|6|rebuild|||||
arm_r2_mut|護衛型自律ドローン|0|14500|21500|26000|0.75|6|mutation|||||
arm_sp_base|破損した高出力コイル基部|600|450|708|850|0.95|2|shop|arm_sp_step1|10|||3
arm_sp_step1|高密度プラズマ投射機|0|1150|1700|2000|0.9|2|rebuild|arm_sp_step2|15|||3
arm_sp_step2|位相転移型重装甲|0|2650|4000|4800|0.85|2|rebuild|arm_sp_final|20|arm_sp_mut|0.15|3
arm_sp_final|恒星要塞級防衛システム|0|6500|9800|11800|0.78|2|rebuild|||||
arm_sp_mut|次元位相フィールド装具|0|12200|18200|22000|0.8|2|mutation|||||
arm_d1_base|規格外の徹甲弾薬筒|420|315|495|525|1.1|4|shop|arm_d1_mid|10|||2
arm_d1_mid|高初速パルスツール|0|780|1160|1380|1|4|rebuild|arm_d1_final|15|||2
arm_d1_final|電磁加速ビーコン投射器|0|1850|2780|3300|0.9|4|rebuild|||||
arm_d2_base|焦げた偏向コイル|1500|1125|1770|1860|0.9|4|shop|arm_d2_mid|10|||2
arm_d2_mid|個人用エネルギーシールド|0|2700|4100|4950|0.85|4|rebuild|arm_d2_final|15|||2
arm_d2_final|戦艦級フェイズ障壁コア|0|6200|9400|11400|0.76|4|rebuild|||||
arm_e1_base|高硬度メテオライト鉱石|900|675|1062|1140|0.95|2|trader|arm_e1_mid|10|||2
arm_e1_mid|隕鉄の振動ブレード|0|1750|2650|3200|0.88|2|rebuild|arm_e1_final|15|||2
arm_e1_final|星輝のフォースブレード|0|4400|6700|8100|0.8|2|rebuild|||||
arm_e2_base|封印された高密度エネルギーセル|3800|2850|4484|4750|0.85|5|trader|arm_e2_mid|10|||2
arm_e2_mid|マイクロ重力収束カプセル|0|6800|10300|12400|0.8|5|rebuild|arm_e2_final|15|||2
arm_e2_final|特異点フィールド投射機|0|16000|24000|28500|0.74|5|rebuild|||||
arm_f_base1|大破した防衛タレット基部|0|280|450|540|0.95|2|salvage|arm_f_mid|10|||2
arm_f_base2|未解読の照準AI基板|0|520|820|980|0.9|2|salvage|arm_f_mid|10|||2
arm_f_mid|自動迎撃セントリー機|0|1650|2500|3000|0.85|2|rebuild|arm_f_final|15|||2
arm_f_final|軌道防衛スキャンタレット|0|5200|7900|9600|0.78|2|rebuild|||||
arm_f_mut|古代文明の防壁衛星コア|0|11000|16500|20000|0.8|2|mutation|||||
arm_g_by1|金属スクラップ片|0|30|48|58|1.1|1|byproduct|arm_g_mid|10|||2
arm_g_by2|残留プラズマ滓|0|75|120|145|1|1|byproduct|arm_g_mid|10|||2
arm_g_mid|再生ジャンクツール|0|360|550|660|0.95|1|rebuild|arm_g_final|15|||2
arm_g_final|過充電ディスチャージャー|0|1350|2080|2500|0.9|1|rebuild|arm_g_mut|20|||2
arm_g_mut|高出力エネルギー塊|0|1300|1950|2200|1.55|1|mutation|||||
gad_r1_base|壊れた旧型端末|40|30|47|48|1.15|1|shop|gad_r1_mid|10|||2
gad_r1_mid|リアルタイム翻訳機|0|95|128|150|1.05|1|rebuild|gad_r1_final|15|gad_r1_mut|0.2|2
gad_r1_final|家庭用AI執事|0|240|370|450|0.98|1|rebuild|||||
gad_r1_mut|ホログラム歌姫ユニット|0|580|880|1050|1.15|1|mutation|||||
gad_r2_base|量子演算チップ|1800|1350|2124|2600|0.9|6|shop|gad_r2_final|10|gad_r2_mut|0.2|4
gad_r2_final|個人用ワープ通信機|0|3800|5700|6800|0.85|6|rebuild|||||
gad_r2_mut|ポケット次元倉庫|0|9000|13500|16000|0.9|6|mutation|||||
gad_sp_base|故障した量子測定器|450|338|531|650|1.05|2|shop|gad_sp_step1|10|||3
gad_sp_step1|高精度探査ビーコン|0|880|1300|1550|1|2|rebuild|gad_sp_step2|15|||3
gad_sp_step2|並行世界観測端末|0|2050|3100|3700|0.95|2|rebuild|gad_sp_final|20|gad_sp_mut|0.18|3
gad_sp_final|因果律演算コンピュータ|0|5000|7500|9000|0.85|2|rebuild|||||
gad_sp_mut|無限分岐型ホログラム端末|0|9500|14200|17000|0.88|2|mutation|||||
gad_d1_base|曇った光学レンズ|220|165|260|275|1.3|4|shop|gad_d1_mid|10|||2
gad_d1_mid|高精度スターマップ端末|0|400|590|690|1.22|4|rebuild|gad_d1_final|15|||2
gad_d1_final|亜空間ナビゲーションAI|0|920|1360|1600|1.15|4|rebuild|||||
gad_d2_base|旧式の暗号化チップ|1100|825|1298|1360|0.95|4|shop|gad_d2_mid|10|||2
gad_d2_mid|量子スクランブル通信機|0|1950|2950|3600|0.9|4|rebuild|gad_d2_final|15|||2
gad_d2_final|銀河連邦級情報端末|0|4800|7300|8800|0.82|4|rebuild|||||
gad_e1_base|共鳴クォーツの原石|780|585|920|980|1.05|2|trader|gad_e1_mid|10|||2
gad_e1_mid|重力波探知コンパス|0|1450|2200|2650|0.98|2|rebuild|gad_e1_final|15|||2
gad_e1_final|次元座標トラッカー|0|3600|5500|6600|0.88|2|rebuild|||||
gad_e2_base|謎の幾何学ダイス|2900|2175|3422|3600|0.95|5|trader|gad_e2_mid|10|||2
gad_e2_mid|確率偏重シミュレータ|0|5100|7700|9300|0.88|5|rebuild|gad_e2_final|15|||2
gad_e2_final|未来予測オラクル端末|0|11800|17700|21000|0.8|5|rebuild|||||
gad_f_base1|折れた高利得アンテナ|0|210|330|400|1.1|2|salvage|gad_f_mid|10|||2
gad_f_base2|ブラックボックス記憶媒体|0|400|640|770|1|2|salvage|gad_f_mid|10|||2
gad_f_mid|長距離サルベージレーダー|0|1250|1900|2300|0.95|2|rebuild|gad_f_final|15|||2
gad_f_final|全宙域スキャン衛星|0|4000|6100|7400|0.85|2|rebuild|||||
gad_f_mut|アカシックレコード接続機|0|8500|12700|15400|0.9|2|mutation|||||
gad_g_by1|断線した光ファイバー|0|22|36|44|1.15|1|byproduct|gad_g_mid|10|||2
gad_g_by2|ジャンクコンデンサ|0|52|85|102|1.1|1|byproduct|gad_g_mid|10|||2
gad_g_mid|手作りバッテリーパック|0|250|390|470|1.05|1|rebuild|gad_g_final|15|||2
gad_g_final|無限循環エコジェネレータ|0|980|1520|1840|0.98|1|rebuild|gad_g_mut|20|||2
gad_g_mut|永久機関のミニチュア模型|0|4800|7200|8800|0.95|1|mutation|||||
`.trim();

function parseRecord(record: string): Product {
  const [id, name, buy, wholesale, auto, sell, turnover, phase, source, target, unlock, mutation, rate, difficulty] = record.split('|');
  const recipe = target
    ? {
        target,
        unlockSold: Number(unlock),
        mutation: mutation ? { itemId: mutation, rate: Number(rate) } : null,
        difficulty: Number(difficulty || 2),
      }
    : null;
  return {
    id,
    name,
    genre: id.split('_')[0] as GenreId,
    source: source as ItemSource,
    buyPrice: Number(buy),
    wholesalePrice: Number(wholesale),
    autoBuyPrice: Number(auto),
    sellPrice: Number(sell),
    turnover: Number(turnover),
    phase: Number(phase),
    recipe,
    icon: `/assets/icons/items/${id}.svg`,
  };
}

export const PRODUCTS: readonly Product[] = records.split('\n').map(parseRecord);
export const productById = new Map(PRODUCTS.map((product) => [product.id, product]));

export const NEWS: readonly NewsEvent[] = [
  { id: 'pirate_fleet', text: '海賊艦隊が接近中！【武具】売値1.6倍', prices: { arm: 1.6 }, turnover: {}, mutation: {} },
  { id: 'interstellar_virus', text: '未知の星間ウイルス発生！【薬品】売値1.7倍＆変異率+10pt', prices: { med: 1.7 }, turnover: {}, mutation: { med: 0.1 } },
  { id: 'cargo_convoy', text: '長距離貨物船団が寄港！【食品・機械類】回転率2倍', prices: {}, turnover: { food: 2, gad: 2 }, mutation: {} },
  { id: 'gourmet_fest', text: '宇宙港グルメフェス開催！【食品】売値1.5倍', prices: { food: 1.5 }, turnover: {}, mutation: {} },
  { id: 'new_comm_protocol', text: '新通信規格が発表！【機械類】売値1.8倍', prices: { gad: 1.8 }, turnover: {}, mutation: {} },
  { id: 'medical_corps', text: '巡回医療団が来港！【薬品】回転率2倍', prices: {}, turnover: { med: 2 }, mutation: {} },
  { id: 'frontier_conflict', text: '辺境で紛争勃発！【武具】回転率2倍＆【薬品】売値1.5倍', prices: { med: 1.5 }, turnover: { arm: 2 }, mutation: {} },
] as const;

export function getProduct(id: string): Product | undefined {
  return productById.get(id);
}