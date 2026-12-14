// src/types.ts
// アプリ全体で使用する TypeScript の型定義

/** 優先度の数値（1位, 2位, 3位...）または未設定 */
export type PriorityOrder = number | null;

/** 表示するページ */
export type View = 'dashboard' | 'tree';

/** 1つのタスクノード（木の節 or 葉） */
/** カードに出す本文。概要メモ・ノート・詳細メモ・手順（詳細メモのチェックボックスの行だけ）のどれか1つ */
export type CardBody = 'memo' | 'note' | 'detail' | 'steps';

export type TaskNode = {
  // --- 基本情報 ---
  id: string;
  title: string;
  memo: string; // 概要メモ（1行ほどの短い説明）
  detailMemo: string; // 詳細メモ（具体的な手順・内容など）
  // ノート（やってみた結果など、作業の後に書く内容）。概要メモ・詳細メモは作業の前に書く内容
  note: string;
  // カードに出す本文。'note'（ノート）のときは完了済みでも横線を引かず薄くしない
  // （結果を見せたいノードだけ目立たせるため）。チェックと達成日はそのまま出す。
  // 'detail'（詳細メモ）は5行まで省略せずに出す
  cardBody: CardBody;

  // --- 進捗・完了フラグ ---
  completed: boolean;
  progress: number; // 0–100
  // 保留中。進捗率・期限の警告は未完了と同じ扱いで、見た目（点線の枠・「⏸ 保留」）だけ変える。
  // 親を保留にすると、その下の子タスクも保留として表示する（子のフラグ自体は変えない）
  isOnHold: boolean;

  // --- 優先タスク ---
  isPriority: boolean;
  priorityOrder: PriorityOrder;

  // --- 期限 ---
  dueDate: string | null; // YYYY-MM-DD
  backgroundColor: string | null; // 期限接近時に UI 側で使う背景色

  // --- 日付と登録者管理 ---
  createdBy: string;
  createdAt: string;
  completedAt: string | null;

  // --- 子ノード ---
  children: TaskNode[];
};

/** 1つのプロジェクト */
export type Project = {
  id: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  progress: number;
  rootTask: TaskNode;
};

/** 右側サイドパネルのトグル UI 状態 */
export type RightPanelState = {
  isOpen: boolean;
  isTodayDueOpen: boolean;
  // 「週間」は元はカレンダーセクション内のタブだったが、期限切れタスクと優先タスクの
  // 間に独立したセクションとして配置し直したため、開閉状態も専用に持つ
  isWeeklyOpen: boolean;
  isPriorityListOpen: boolean;
  isCalendarOpen: boolean;
};

/** プロジェクトカードのカラーパレット */
export const PROJECT_COLORS = [
  '#3b82f6',
  '#22c55e',
  '#a855f7',
  '#f97316',
  '#ec4899',
  '#14b8a6',
  '#eab308',
  '#ef4444',
] as const;

/** プロジェクトカードの絵文字アイコン */
export const PROJECT_ICONS = [
  '📁',
  '📚',
  '🎯',
  '💻',
  '🌱',
  '🔬',
  '🎨',
  '📊',
  '🚀',
  '💡',
] as const;

// コピー機能: ノード移動用のD&Dペイロード（application/jsonの{id,parentId,index}）とは
// 完全に独立させ、コピー内容の貼り付けドラッグだけを既存のドロップ処理から区別するための
// 専用MIMEタイプ。dataTransfer.types はdrop前でも安全に参照できるため判定に使う
export const COPY_PASTE_MIME_TYPE = 'application/x-rooted-copy-paste';
