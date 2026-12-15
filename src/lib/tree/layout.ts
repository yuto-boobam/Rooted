// src/lib/tree/layout.ts

import type {
  NodePosition,
  DropZoneSpec,
  TreeLayout,
  TreeLayoutConfig,
  TreeLayoutOptions,
  TreeNodeLike,
} from './types';

/**
 * このノードの子を展開表示するかどうか。分岐（子が複数）していないノードは
 * 開閉ボタン自体を持たない（開閉しても見た目がほぼ変わらないため）。そのため、
 * 過去に複数の子を持っていた頃に折りたたまれたまま子が減って1つ以下になった
 * ノードが、開くボタンも無いまま永久に折りたたまれたように見えてしまわないよう、
 * 子が1つ以下のノードは常に展開扱いにする
 */
export function isNodeExpanded(node: TreeNodeLike, collapsedSet: Set<string>): boolean {
  return node.children.length <= 1 || !collapsedSet.has(node.id);
}

/**
 * 実測したカード高さを元に、各ノードの座標を計算する。
 * 子を持つノードは「自分の子ノード群の中心」に縦位置を合わせ、葉ノードは
 * 木全体で重ならないよう順番に積み上げる（いわゆる tidy tree レイアウト）。
 *
 * desiredWidths（ノードごとの「中身が収まる幅」）を渡すと、列（深さ）ごとに
 * 表示中ノードの最大値を [minCardWidth, cardWidth] に収めた値を列幅にする。
 * 同じ列のカードは右端が揃ったまま、短いタスクだけの列は丸ごと細くなる。
 * 省略時は従来どおり全列 cardWidth 固定。
 *
 * options.perNodeWidth で各カードを自分の希望幅にでき（右端は揃わない）、
 * options.extraWidths でカードが右へはみ出す量を指定すると、その分だけ
 * 右側の列が後ろへずれる（はみ出したカードの右端から接続線が見えるように）。
 * options.branchRelativeX を指定すると列を揃えず、子は自分の親カードの右端
 * （はみ出し含む）から gapX だけ離して置く（横位置を枝ごとに決める）。
 * options.centerRoot を指定するとルートは常に木全体の高さの真ん中に来る。
 */
export function computeTreeLayout<T extends TreeNodeLike>(
  root: T,
  collapsedSet: Set<string>,
  heights: Record<string, number>,
  config: TreeLayoutConfig,
  desiredWidths?: Record<string, number>,
  options: TreeLayoutOptions = {},
): TreeLayout {
  const {
    perNodeWidth = false,
    extraWidths,
    branchRelativeX = false,
    maxWidths,
    centerRoot = false,
  } = options;
  const {
    cardWidth,
    minCardWidth = cardWidth,
    rootWidth,
    gapX,
    dropZoneHeight,
    defaultNodeHeight,
    defaultRootHeight,
  } = config;

  // ノードごとの幅の上限（options.maxWidths があればそちら）
  const maxWidthOf = (id: string) => maxWidths?.[id] ?? cardWidth;

  const heightOf = (id: string, isRoot: boolean) =>
    heights[id] ?? (isRoot ? defaultRootHeight : defaultNodeHeight);

  // ルートは開閉トグルを持たないため常に展開扱い
  const isExpanded = (node: TreeNodeLike, depth: number) =>
    depth === 0 || isNodeExpanded(node, collapsedSet);

  // 0段目: 表示中のノードから深さごとの列幅を決める
  const columnWidths: number[] = [rootWidth];
  const collectWidths = (node: TreeNodeLike, depth: number) => {
    if (depth > 0) {
      const desired = desiredWidths?.[node.id] ?? cardWidth;
      const clamped = Math.min(maxWidthOf(node.id), Math.max(minCardWidth, desired));
      columnWidths[depth] = Math.max(columnWidths[depth] ?? minCardWidth, clamped);
    }
    if (isExpanded(node, depth)) {
      node.children.forEach((child) => collectWidths(child, depth + 1));
    }
  };
  collectWidths(root, 0);

  const widthAt = (depth: number) => columnWidths[depth] ?? cardWidth;

  // 各カードの幅（ルートは rootWidth、perNodeWidth なら自分の希望幅、それ以外は列幅）
  const nodeWidthOf = (id: string, depth: number) => {
    if (depth === 0) return widthAt(depth);
    if (!perNodeWidth) return Math.min(widthAt(depth), maxWidthOf(id));
    const desired = desiredWidths?.[id] ?? widthAt(depth);
    return Math.min(widthAt(depth), maxWidthOf(id), Math.max(minCardWidth, desired));
  };

  // 列の右端までの幅: カードのはみ出し（extraWidths）を含めた、その列で一番右に出る位置
  const columnExtents: number[] = columnWidths.slice();
  const collectExtents = (node: TreeNodeLike, depth: number) => {
    const extra = extraWidths?.[node.id] ?? 0;
    if (extra > 0) {
      columnExtents[depth] = Math.max(
        columnExtents[depth] ?? 0,
        nodeWidthOf(node.id, depth) + extra,
      );
    }
    if (isExpanded(node, depth)) {
      node.children.forEach((child) => collectExtents(child, depth + 1));
    }
  };
  if (extraWidths) collectExtents(root, 0);

  const extentAt = (depth: number) => columnExtents[depth] ?? widthAt(depth);

  const columnXs: number[] = [0];
  for (let depth = 1; depth <= columnWidths.length; depth += 1) {
    columnXs[depth] = columnXs[depth - 1] + extentAt(depth - 1) + gapX;
  }
  const depthX = (depth: number) => columnXs[depth];

  const requiredCache = new Map<string, number>();

  // 1段目: 各ノードが必要とする縦幅を子から積み上げて求める
  const computeRequired = (node: TreeNodeLike, depth: number): number => {
    const cached = requiredCache.get(node.id);
    if (cached !== undefined) return cached;

    const own = heightOf(node.id, depth === 0);
    const children = isExpanded(node, depth) ? node.children : [];

    let required = own;
    if (children.length > 0) {
      const block =
        children.reduce(
          (sum, child) => sum + computeRequired(child, depth + 1),
          0,
        ) +
        (children.length + 1) * dropZoneHeight;

      required = Math.max(own, block);
    }

    requiredCache.set(node.id, required);
    return required;
  };

  computeRequired(root, 0);

  // 2段目: 必要な縦幅を元に、実際の座標を割り当てる
  const positions = new Map<string, NodePosition>();
  const dropZones: DropZoneSpec[] = [];
  let maxDepth = 0;

  let maxRight = 0;

  // 戻り値: このノード自身の縦方向の中心Y座標
  const assign = (
    node: TreeNodeLike,
    depth: number,
    topY: number,
    x: number,
  ): number => {
    maxDepth = Math.max(maxDepth, depth);

    const own = heightOf(node.id, depth === 0);
    const required = requiredCache.get(node.id) ?? own;
    const children = isExpanded(node, depth) ? node.children : [];
    const width = nodeWidthOf(node.id, depth);
    maxRight = Math.max(maxRight, x + width + (extraWidths?.[node.id] ?? 0));

    if (children.length === 0) {
      // required === own のため、そのまま配置してよい
      positions.set(node.id, { x, y: topY, height: own, width });
      return topY + own / 2;
    }

    // 子の横位置: 列揃えなら深さごとの列、枝ごとなら自分の右端（はみ出し含む）+ gapX
    const childX = branchRelativeX
      ? x + width + (extraWidths?.[node.id] ?? 0) + gapX
      : depthX(depth + 1);
    const childZoneWidth = branchRelativeX
      ? Math.max(...children.map((child) => nodeWidthOf(child.id, depth + 1)))
      : widthAt(depth + 1);

    const block =
      children.reduce(
        (sum, child) => sum + (requiredCache.get(child.id) ?? 0),
        0,
      ) +
      (children.length + 1) * dropZoneHeight;

    let cursorY = topY + (required - block) / 2;

    dropZones.push({
      key: `${node.id}-0`,
      parentId: node.id,
      insertIndex: 0,
      x: childX,
      y: cursorY,
      width: childZoneWidth,
    });
    cursorY += dropZoneHeight;

    const childCenters: number[] = [];

    children.forEach((child, index) => {
      childCenters.push(assign(child, depth + 1, cursorY, childX));
      cursorY += requiredCache.get(child.id) ?? 0;

      dropZones.push({
        key: `${node.id}-${index + 1}`,
        parentId: node.id,
        insertIndex: index + 1,
        x: childX,
        y: cursorY,
        width: childZoneWidth,
      });
      cursorY += dropZoneHeight;
    });

    // 子が奇数個なら真ん中の子の中心に、偶数個なら最初と最後の子の中心の中間に
    // 自分を合わせる。奇数個のとき真ん中の子と親の中心が数pxずれると、両者を結ぶ
    // ほぼ水平な線が小さくうねって「たるんで」見えるため、ぴったり水平に揃える。
    // ただし自分の持ち場（[topY, topY + required]）からはみ出さないよう安全域にクランプする。
    const rawCenter =
      childCenters.length % 2 === 1
        ? childCenters[(childCenters.length - 1) / 2]
        : (childCenters[0] + childCenters[childCenters.length - 1]) / 2;
    // centerRoot なら、ルートだけは子に合わせず全体（＝自分の持ち場）の真ん中に置く
    const nodeY =
      centerRoot && depth === 0
        ? topY + (required - own) / 2
        : Math.min(Math.max(rawCenter - own / 2, topY), topY + required - own);

    positions.set(node.id, { x, y: nodeY, height: own, width });
    return nodeY + own / 2;
  };

  assign(root, 0, 0, 0);

  const totalHeight = requiredCache.get(root.id) ?? heightOf(root.id, true);
  const totalWidth = branchRelativeX
    ? maxRight
    : depthX(maxDepth) + extentAt(maxDepth);

  return {
    positions,
    dropZones,
    columnWidths: columnWidths.slice(0, maxDepth + 1),
    width: totalWidth,
    height: totalHeight,
  };
}
