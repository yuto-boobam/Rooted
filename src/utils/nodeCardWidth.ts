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
import { TREE_FONT_FAMILY, cardFontPx } from './cardTypography';
import { countChecklist, parseDetailLines } from './checklist';
import { collectAutoHeldIds } from './holdState';

const FONT_SIZE = cardFontPx(11);
/** 枠線(1px×2) + 左右padding(11.2px×2) */
const CARD_CHROME = 2 + 11.2 * 2;
/** タイトル行の文字以外: チェックボックス15 + gap6.4
 * （ペン・削除ボタンは選択時にカードを右へ広げて置くため、ここには含めない） */
const TITLE_ROW_EXTRA = 15 + 6.4;
/** 期限行の文字以外: 絵文字(10px)のおおよその幅 + gap3.2 */
const DUE_ROW_EXTRA = 13 + 3.2;
/** 達成日チップ（CompletedDateChip.tsx）の文字以外: タイトルとの間のgap6.4 + 左右padding3×2。
 * 文字は10pxだが、ここでは11pxで測るため少し広めに見積もられる（＝省略されにくい側に倒れる） */
const COMPLETED_CHIP_EXTRA = 6.4 + 3 * 2;
/** 進捗行: 「100%」+ gap6.4 + 進捗バーとして最低限見せたい長さ */
const PROGRESS_BAR_MIN = 50;
/** ノート欄の左の線（概要メモと見分けるため）と、線から文字までの間隔 */
const NOTE_LEFT_BORDER = 2;
export const NOTE_INDENT = 5;
/** 期限と手順の数（「☑ 2/5」）の間隔 */
export const CHECKLIST_COUNT_GAP = 8;
/** 手順の行のチェックボックス（10px相当）と右の余白（3px相当） */
const CHECKBOX_WIDTH = cardFontPx(10 + 3);
/** 手順の表示に切り替えたのに手順が1つも無いときの案内文（TaskNodeCardと共有） */
export const STEPS_PLACEHOLDER = '手順なし（詳細メモの行頭に [ ] で記入）';
/** canvasとDOMの描画差・丸め誤差で、ぎりぎり省略記号が出ないようにする余裕 */
const SAFETY_MARGIN = 4;

let canvasContext: CanvasRenderingContext2D | null = null;

function measure(text: string, weight: number): number {
  if (!canvasContext) {
    canvasContext = document.createElement('canvas').getContext('2d');
  }
  if (!canvasContext) return 0;
  canvasContext.font = `${weight} ${FONT_SIZE}px ${TREE_FONT_FAMILY}`;
  return canvasContext.measureText(text).width;
}

function widestLine(text: string, weight: number): number {
  return Math.max(0, ...text.split('\n').map((line) => measure(line, weight)));
}

/** 詳細メモの一番長い行の幅。手順の行は「1. 」とチェックボックスの分を足す。
 * stepsOnly なら手順の行だけを測る（手順の表示では普通の文章の行を出さないため） */
function detailMemoWidth(text: string, stepsOnly = false): number {
  return Math.max(
    0,
    ...parseDetailLines(text).map((line) =>
      line.kind === 'text'
        ? stepsOnly
          ? 0
          : measure(line.text, 400)
        : measure(`${line.number}. `, 400) + CHECKBOX_WIDTH + measure(line.text, 400),
    ),
  );
}

/** 1枚の子カードの中身が収まる幅(px)。autoHeld は未完了の子がすべて保留のため
 * 保留扱いになっている（「⏸ 保留」を出す）かどうか */
export function estimateNodeCardWidth(node: TaskNode, autoHeld = false): number {
  const title = node.title ? applyManualLineBreaks(node.title) : '（タイトルなし）';
  // 達成済みカードはタイトル行の右端に達成日（「✓ 12/9」）を出すので、その分も足す
  // （達成日の記録が無ければ「✓ 未設定」）
  const completedChipWidth = node.completed
    ? COMPLETED_CHIP_EXTRA +
      measure(
        node.completedAt ? `✓ ${formatDueDateShort(node.completedAt)}` : '✓ 未設定',
        500,
      )
    : 0;
  // 保留中（自分か、子からの自動）なら、タイトルの後ろに「⏸ 保留」を出す分も足す（チップと同じ寸法）
  const holdBadgeWidth =
    !node.completed && (node.isOnHold || autoHeld)
      ? COMPLETED_CHIP_EXTRA + measure('⏸ 保留', 600)
      : 0;
  const widths = [
    TITLE_ROW_EXTRA + widestLine(title, 500) + completedChipWidth + holdBadgeWidth,
  ];

  // 詳細メモ・手順の表示中は、その上に概要メモも出す（完了済みでも出す）
  if ((node.cardBody === 'detail' || node.cardBody === 'steps') && node.memo) {
    widths.push(widestLine(node.memo, 400));
  }

  // ノート／詳細メモ／手順の表示中は、概要メモの代わりにそれを出す（完了済みでも出す）
  if (node.cardBody !== 'memo') {
    const hasSteps = countChecklist(node.detailMemo).total > 0;
    const bodyWidth =
      node.cardBody === 'note'
        ? widestLine(node.note || 'ノート（ペンボタンで記入）', 400)
        : node.cardBody === 'steps'
          ? hasSteps
            ? detailMemoWidth(node.detailMemo, true)
            : measure(STEPS_PLACEHOLDER, 400)
          : node.detailMemo
            ? detailMemoWidth(node.detailMemo)
            : measure('詳細メモ（ペンボタンで記入）', 400);
    widths.push(NOTE_LEFT_BORDER + NOTE_INDENT + bodyWidth);
  }

  // 達成済みカードはタイトル行だけに圧縮表示される（ノート／詳細メモは上で足した）
  if (!node.completed) {
    if (node.memo && node.cardBody === 'memo') widths.push(widestLine(node.memo, 400));
    // 期限と手順の数（「☑ 2/5」）は同じ行に並ぶ
    const checklist = countChecklist(node.detailMemo);
    const metaParts: number[] = [];
    if (node.dueDate) {
      metaParts.push(DUE_ROW_EXTRA + measure(`期限: ${formatDueDateShort(node.dueDate)}`, 500));
    }
    if (checklist.total > 0) {
      metaParts.push(measure(`☑ ${checklist.done}/${checklist.total}`, 500));
    }
    if (metaParts.length > 0) {
      widths.push(
        metaParts.reduce((sum, w) => sum + w, 0) + CHECKLIST_COUNT_GAP * (metaParts.length - 1),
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
  const autoHeldIds = collectAutoHeldIds(root);
  const visit = (node: TaskNode) => {
    node.children.forEach((child) => {
      result[child.id] = estimateNodeCardWidth(child, autoHeldIds.has(child.id));
      visit(child);
    });
  };
  visit(root);
  return result;
}

