// src/components/nodeCardActions.ts
// ノードカードのペン（編集）・削除ボタンの寸法と、選択時にカードが右へ広がる量の計算。
// TaskNodeCard（ボタンの配置）と TreePage（広がった分だけ右側の列をずらす）の両方で使う。

import type { CSSProperties } from 'react';

/** タイトル行のペン（編集）・削除ボタン。横幅はアイコンぎりぎりにして、
 * 選択時にカードが右へ広がる量を最小限にしている */
export const ACTION_ICON_BUTTON_STYLE: CSSProperties = {
  width: 15,
  height: 18,
  margin: '-1.1px 0',
};
/** ペン・削除ボタンの組のボタン同士の間隔 */
export const ACTION_BUTTON_GAP = 1;
/** 文章（本文の右端）とボタンの組の間隔 */
const ACTION_TEXT_GAP = 2.4;
/** ボタンの組の右側（カードの右枠まで）の余白 */
export const ACTION_RIGHT_INSET = 6;

/**
 * 選択中のカードは右へ広がり、広がった部分にペン・削除ボタンを置く。
 * ボタンのために常に場所を空けておくと、非選択時も無駄にカードが大きくなり、
 * タイトルだけ早く折り返すため。本文の幅は選択前と同じに保つ（折り返し＝高さが
 * 変わってツリーが動かないよう、広げた分だけ右paddingを足す）。
 * 戻り値は、通常の右padding（子11.2 / ルート14）からはみ出して足す幅。
 */
function actionAreaExtraWidth(buttonCount: number, basePaddingRight: number): number {
  if (buttonCount === 0) return 0;
  const buttonsWidth =
    buttonCount * (ACTION_ICON_BUTTON_STYLE.width as number) +
    (buttonCount - 1) * ACTION_BUTTON_GAP;
  return ACTION_TEXT_GAP + buttonsWidth + ACTION_RIGHT_INSET - basePaddingRight;
}

/** 選択中のカードが右へ広がる量。ルートはペン＋ノート切替＋詳細メモ切替、
 * 子はそれに保留＋削除を足した5つ。
 * ツリーのレイアウト（TreePage）も、この分だけ右側の列をずらすのに使う */
export function selectedCardExtraWidth(isRoot: boolean): number {
  return isRoot ? actionAreaExtraWidth(3, 14) : actionAreaExtraWidth(5, 11.2);
}
