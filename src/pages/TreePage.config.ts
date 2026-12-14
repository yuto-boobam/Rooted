// src/pages/TreePage.config.ts
// TreePageの見た目に関する調整値をまとめたもの。
// カードサイズや間隔を変えたいだけならこのファイルの値を編集すればよい。
//
// 以前はzoomの初期値を下げてCSSの transform: scale() で画面全体を縮小して
// 見える範囲を広げていたが、transformによる縮小は文字がぼやける（サブピクセルの
// フォントヒンティングが効かなくなる）ため、代わりにここの寸法・TaskNodeCard.tsxの
// フォントサイズ自体を実測0.8倍した値に置き換えて対応している。zoomの初期値は
// 100%（=変形なし）に戻し、必要な追加ズームだけユーザー操作に委ねる。
// 現在はズーム自体をCSSの zoom プロパティで行っており（TreePage.tsx）、縮小しても
// その倍率のフォントとして描き直されるため、どの倍率でも文字はにじまない
// （ただし極端に縮小すれば文字が物理的に小さくなるのは避けられない）

import type { TreeLayoutConfig } from '../lib/tree';

/** カードサイズ・列間隔など、木構造レイアウト計算に渡す寸法設定。
 * 文字は11pxを保ちつつ、幅は240pxに抑え、長いタイトル・メモは2行折り返しで収める */
export const TREE_LAYOUT_CONFIG: TreeLayoutConfig = {
  // 子カードの幅は中身が収まる幅を [minCardWidth, cardWidth] に収めたもの
  // （src/utils/nodeCardWidth.ts で見積もる）。列を揃える表示では、列の位置は
  // その列で一番広いカードで決まる。省スペース表示では列を揃えず枝ごとに決める。
  // 上限はタイトルが全角約17〜18文字まで1行に入る幅（ペン・削除ボタンは選択時に右へ広げて置く）
  cardWidth: 240,
  minCardWidth: 120,
  // ルートは兄弟が存在せず横方向の競合が起きないため、目立たせるために子カードより
  // 広くしている。接続線(ConnectionsOverlay.tsx)は実測DOM座標ベースで描画されるため、
  // ここを変えても線がずれることはない
  rootWidth: 260,
  gapX: 40,
  dropZoneHeight: 14.4,
  // 実測前のフォールバック値（メモなしの子カードの実寸に近い値）。カードの最小高さには使わない
  defaultNodeHeight: 40,
  defaultRootHeight: 96,
};

/** キャンバス端の余白(px)（元の48pxの0.8倍） */
export const CANVAS_PADDING = 38.4;

// タスク集中パネル（RightDrawerPanel.tsx）の最大幅と合わせた値。ドロワーが開くと
// 画面右端のノードが隠れてしまうが、キャンバスの横スクロール範囲がノードの存在する
// 範囲までしかないため、それ以上右へスクロールしてドロワーの裏から逃がすことが
// できなかった。ズーム倍率に関わらずドロワー自体は画面上で常に同じ幅なので、この
// 余白もズームでスケールさせず画面ピクセル固定で加算する
export const DRAWER_RESERVED_WIDTH = 420;

/** ノードが閉じて消えるフェードアウトの所要時間(ms) */
export const EXIT_TRANSITION_MS = 200;

// ── 画面比率（ズーム）設定 ───────────────────────────────────────────────
export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 1.5;
export const ZOOM_STEP = 0.1;
/** ツリー画面を開いたときの初期ズーム（表示上の倍率）。100%で開く */
export const DEFAULT_ZOOM = 1;
/** 表示上の100%で実際にかけるCSS zoomの倍率。表示の倍率×この値でツリーを描く。
 * 2026-12に、それまでの80%の大きさを新しい100%にした（100%以上はほぼ使わず、
 * 100%でもまだ大きかったため）。寸法やフォントサイズを0.8倍に書き換えるのではなく
 * CSS zoomで縮めるので、どの倍率でもその大きさのフォントとして描き直され、
 * 文字はにじまない（transform: scale() のような後からの縮小ではない） */
export const CANVAS_ZOOM_BASE = 0.8;

/** ノート・詳細メモを表示しているカードだけ、幅の上限を cardWidth より広げる量。
 * 長い文章を出すので、全角3文字ぶん（画面上11px×3）多く入るようにする。
 * ツリー内の文字は縮小分を割り戻して指定している（src/utils/cardTypography.ts）ので、
 * 同じく 11 / CANVAS_ZOOM_BASE を1文字として数える */
export const LONG_BODY_EXTRA_WIDTH = (11 / CANVAS_ZOOM_BASE) * 3;
