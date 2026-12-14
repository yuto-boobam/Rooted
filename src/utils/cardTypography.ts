// src/utils/cardTypography.ts
// ツリーのカードの文字（フォントと大きさ）の決まり。
//
// ツリー全体は CSS zoom で CANVAS_ZOOM_BASE（0.8）倍に縮めて描いている（表示の100%＝以前の80%）。
// カードの幅や余白はその縮小のまま小さく保ちたいが、文字まで0.8倍（11px→8.8px）にすると
// 小さすぎてぼやけて見えるため、文字だけは縮小分を割り戻し、表示の100%で画面上ちょうど
// 指定のpx（本文11px）になるようにする（整数pxのほうがくっきり描かれる）。
// 日本語は画面表示での読みやすさを重視した BIZ UDPゴシック（Webフォント、index.htmlで読み込む）、
// 英数字は今まで通り Inter を使う。

import { CANVAS_ZOOM_BASE } from '../pages/TreePage.config';

export const TREE_FONT_FAMILY =
  "'Inter', 'BIZ UDPGothic', -apple-system, BlinkMacSystemFont, sans-serif";

/** 表示の100%のとき画面上で px になる、ツリー内で指定するフォントサイズ */
export function cardFontPx(px: number): number {
  return px / CANVAS_ZOOM_BASE;
}
