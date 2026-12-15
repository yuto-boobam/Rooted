// src/lib/tree/types.ts
// 木構造レイアウト計算・アニメーションが必要とする最小限のノード形状。
// アプリ固有のノード型（例: RootedのTaskNode）はこれを満たしていればよい。

export type TreeNodeLike = {
  id: string;
  children: TreeNodeLike[];
};

/** width はそのノードのカード幅（perNodeWidth 指定時以外は列幅と同じ） */
export type NodePosition = { x: number; y: number; height: number; width: number };

export type DropZoneSpec = {
  key: string;
  parentId: string;
  insertIndex: number;
  x: number;
  y: number;
  width: number;
};

export type TreeLayout = {
  positions: Map<string, NodePosition>;
  dropZones: DropZoneSpec[];
  /** 深さごとの列幅（index 0 がルート） */
  columnWidths: number[];
  width: number;
  height: number;
};

export type TreeColumn<T extends TreeNodeLike> = {
  parentId: string;
  nodes: T[];
  depth: number;
};

/** computeTreeLayout の追加オプション */
export type TreeLayoutOptions = {
  /** true なら各カードの幅を自分の希望幅（[minCardWidth, 列幅]）にする。false/省略時は列幅に揃える */
  perNodeWidth?: boolean;
  /**
   * カードがレイアウト上の幅より右へはみ出す量（例: 選択時に右へ広がってボタンを置く）。
   * はみ出した分だけ右側の列を後ろへずらし、接続線が隠れないようにする
   */
  extraWidths?: Record<string, number>;
  /**
   * true なら列（深さごとの横位置）を揃えず、子を自分の親カードの右端から gapX だけ
   * 離して置く。各枝は縦に別々の帯を持つため、枝ごとに横位置が違っても重ならない
   */
  branchRelativeX?: boolean;
  /**
   * ノードごとの幅の上限（cardWidth の代わりに使う）。長い本文を出すカードだけ
   * 少し広くしたいときに指定する。指定の無いノードは cardWidth が上限
   */
  maxWidths?: Record<string, number>;
  /**
   * true ならルートを子の並びに合わせず、常に木全体の高さの真ん中に置く。
   * 枝の大きさが上下で偏っていても、ルートが極端に上や下へ寄らない
   * （ルートと真ん中の子を結ぶ線は少し斜めになることがある）
   */
  centerRoot?: boolean;
};

/** カードサイズ・間隔などレイアウト計算に必要な寸法設定 */
export type TreeLayoutConfig = {
  /** 子カードの列幅の上限（希望幅が渡されない場合はこの幅で固定） */
  cardWidth: number;
  /** 希望幅を渡した場合の列幅の下限。省略時は cardWidth（=列幅固定） */
  minCardWidth?: number;
  rootWidth: number;
  gapX: number;
  dropZoneHeight: number;
  defaultNodeHeight: number;
  defaultRootHeight: number;
};
