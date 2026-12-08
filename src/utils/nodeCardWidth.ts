// src/utils/nodeCardWidth.ts
// ノードカードの「中身が折り返さずに収まる幅」を、文字幅の実測から見積もる。
// 木のレイアウト（computeTreeLayout の desiredWidths）が、列ごとの幅を
// 「その列で一番広いカード」に揃えるために使う。DOMで測ると「列幅で決まった
// カード幅を測る」循環になるため、canvasのmeasureTextで文字だけを測っている。
//
// ここの寸法は TaskNodeCard.tsx の子カードのスタイルと対応している。
// カードの余白・フォントサイズを変えたらここも合わせて直すこと。

import type { TaskNode } from '../types';
import { formatDueDateShort } from './dueDate';
import { applyManualLineBreaks } from './textDisplay';

const FONT_SIZE = 11;
/** 枠線(1px×2) + 左右padding(11.2px×2) */
const CARD_CHROME = 2 + 11.2 * 2;
/** タイトル行の文字以外: チェックボックス15 + gap6.4 + 編集(ペン)ボタン(gap6.4+18) + 削除ボタン(gap6.4+18) */
const TITLE_ROW_EXTRA = 15 + 6.4 + (6.4 + 18) + (6.4 + 18);
/** 期限行の文字以外: 絵文字(10px)のおおよその幅 + gap3.2 */
const DUE_ROW_EXTRA = 13 + 3.2;
/** 進捗行: 「100%」+ gap6.4 + 進捗バーとして最低限見せたい長さ */
const PROGRESS_BAR_MIN = 50;
/** canvasとDOMの描画差・丸め誤差で、ぎりぎり省略記号が出ないようにする余裕 */
const SAFETY_MARGIN = 4;

let canvasContext: CanvasRenderingContext2D | null = null;
let fontFamily: string | null = null;

function measure(text: string, weight: number): number {
  if (!canvasContext) {
    canvasContext = document.createElement('canvas').getContext('2d');
  }
  if (!canvasContext) return 0;
  if (!fontFamily) {
    fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
  }
  canvasContext.font = `${weight} ${FONT_SIZE}px ${fontFamily}`;
  return canvasContext.measureText(text).width;
}

function widestLine(text: string, weight: number): number {
  return Math.max(0, ...text.split('\n').map((line) => measure(line, weight)));
}

/** 1枚の子カードの中身が収まる幅(px) */
export function estimateNodeCardWidth(node: TaskNode): number {
  const title = node.title ? applyManualLineBreaks(node.title) : '（タイトルなし）';
  const widths = [TITLE_ROW_EXTRA + widestLine(title, 500)];

  // 達成済みカードはタイトル行だけに圧縮表示される
  if (!node.completed) {
    if (node.memo) widths.push(widestLine(node.memo, 400));
    if (node.dueDate) {
      widths.push(
        DUE_ROW_EXTRA + measure(`期限: ${formatDueDateShort(node.dueDate)}`, 500),
      );
    }
    if (node.children.length > 0) {
      widths.push(measure('100%', 500) + 6.4 + PROGRESS_BAR_MIN);
    }
  }

  return Math.ceil(CARD_CHROME + Math.max(...widths) + SAFETY_MARGIN);
}

/** 木の全ノード（ルート除く）の希望幅をまとめて求める */
export function estimateTreeCardWidths(root: TaskNode): Record<string, number> {
  const result: Record<string, number> = {};
  const visit = (node: TaskNode) => {
    node.children.forEach((child) => {
      result[child.id] = estimateNodeCardWidth(child);
      visit(child);
    });
  };
  visit(root);
  return result;
}

/** Webフォントの読み込み完了後に測り直すため、キャッシュしたフォント名を捨てる */
export function resetNodeCardWidthCache(): void {
  fontFamily = null;
}
