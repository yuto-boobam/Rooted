import { Fragment, useState, useRef, useLayoutEffect } from 'react';
import type { CardBody, TaskNode } from '../types';
import { COPY_PASTE_MIME_TYPE } from '../types';
import { getDueUrgencyColors } from '../utils/dueDateColor';
import { daysUntil, formatDueDateShort } from '../utils/dueDate';
import { applyManualLineBreaks } from '../utils/textDisplay';
import { CompletedDateChip } from './CompletedDateChip';
import { TREE_LAYOUT_CONFIG } from '../pages/TreePage.config';
import { CHECKLIST_COUNT_GAP, NOTE_INDENT, STEPS_PLACEHOLDER } from '../utils/nodeCardWidth';
import { cardFontPx } from '../utils/cardTypography';
import { countChecklist, parseDetailLines, toggleChecklistLine } from '../utils/checklist';
import {
  ACTION_BUTTON_GAP,
  ACTION_ICON_BUTTON_STYLE,
  ACTION_RIGHT_INSET,
  selectedCardExtraWidth,
} from './nodeCardActions';

const { rootWidth: ROOT_WIDTH, defaultRootHeight: ROOT_HEIGHT } =
  TREE_LAYOUT_CONFIG;

// ノートの色。作業前に書く概要メモ（灰色）と、作業後に書くノートを見分けるため紫系にする。
// 紫は期限の警告（黄〜赤）・優先（緑）・選択（アクセント色）のどれとも重ならない。
// 文字は紫を本文色に混ぜ、ダークでは淡い紫、ライトでは濃い紫になるようにする
const NOTE_LINE_COLOR = '#8b5cf6';
const NOTE_TEXT_COLOR = `color-mix(in srgb, ${NOTE_LINE_COLOR} 45%, var(--text-primary))`;

// カードに出す複数行の本文（ノート／詳細メモ）ごとの見た目。詳細メモは概要メモと同じ
// 「作業前に書く内容」なので灰色系にし、紫のノートと見分ける
const LONG_BODY_STYLES: Record<
  Exclude<CardBody, 'memo'>,
  // maxLines: null は省略せずに全部出す
  { line: string; text: string; maxLines: number | null; placeholder: string; label: string }
> = {
  note: {
    line: NOTE_LINE_COLOR,
    text: NOTE_TEXT_COLOR,
    // 詳細メモと同じく7行までは省略せずに見せる
    maxLines: 7,
    placeholder: 'ノート',
    label: 'ノート',
  },
  detail: {
    line: 'var(--text-muted)',
    text: 'var(--card-body-text)',
    // 7行までは省略せずに見せる。それより長い分は「…」にして全文はタスクパネルで読む
    maxLines: 7,
    placeholder: '詳細メモ',
    label: '詳細メモ',
  },
  // 手順: 詳細メモのうちチェックボックスの行だけを出す。手順の数だけ全部見せる
  steps: {
    line: 'var(--text-muted)',
    text: 'var(--card-body-text)',
    maxLines: null,
    placeholder: '詳細メモ',
    label: '手順',
  },
};

/** 入力欄にフォーカスし、カーソルを文字の末尾に置く（編集開始時に先頭へ置かれて
 * 末尾までクリックし直す手間をなくすため） */
function focusAtEnd(el: HTMLInputElement | HTMLTextAreaElement | null) {
  if (!el) return;
  el.focus();
  const end = el.value.length;
  el.setSelectionRange(end, end);
}

type Props = {
  node: TaskNode;
  isSelected: boolean;
  isRoot?: boolean;
  accentColor: string;

  onClick: () => void;
  onToggleComplete: () => void;
  onUpdateTitle: (title: string) => void;
  onUpdateMemo: (memo: string) => void;
  // ノート（作業の後に書く結果など）の更新と、カードにノート⇔概要メモのどちらを出すかの切り替え
  onUpdateNote?: (note: string) => void;
  onUpdateDetailMemo?: (detailMemo: string) => void;
  // カードに出す本文の切り替え。今と同じものを渡すと概要メモの表示に戻る
  onToggleCardBody?: (body: Exclude<CardBody, 'memo'>) => void;
  onAddChild: () => void;
  onAddSibling: () => void;
  onDelete: () => void;
  // 完了済みカードの達成日をカレンダーから選び直す（未指定なら日付を表示しない）
  onChangeCompletedAt?: (date: string) => void;
  // 保留⇔通常の切り替え（ルートには渡さない＝ボタンを出さない）
  onToggleOnHold?: () => void;
  // 祖先のどれかが保留中。自分のフラグに関係なく保留として表示する
  isOnHoldInherited?: boolean;
  // 未完了の子がすべて保留のため、自動で保留扱い。自分のフラグは立っていないが「⏸ 保留」を出す
  isOnHoldAuto?: boolean;

  // 子ノードの開閉（子を持つノードのみ）
  isExpanded?: boolean;
  onToggleExpand?: () => void;

  // ドラッグ&ドロップ用
  parentId: string | null;
  dragIndex: number;
  onDragOver: (index: number) => void;
  onDrop: (draggedData: { id: string; parentId: string | null; index: number }) => void;

  // ゲスト向け誘導ガイド(TreePage.tsx)がこのノードを次の操作対象として示す時にtrue。
  // 光るリング演出を表示する(吹き出し自体はGuideConnector.tsxが別途描画する。
  // 詳細はプロジェクトの記憶参照)
  isGuideTarget?: boolean;

  // コピー/優先タスク一括操作/期限一括登録など、複数ノードを選んでから一括で
  // 何かを適用する系の操作で共通して使う選択モード。同時に複数のモードが
  // アクティブになることはない（どれも開始時にドロワーを閉じ、閉じている間は
  // 他の開始ボタンにアクセスできないため）。undefinedの間はクリックが通常の
  // onClick（単一選択）として扱われる
  selectionMode?: 'copy' | 'priority' | 'dueDate';
  isSelectedInMode?: boolean;
  onToggleSelection?: () => void;

  // コピー内容（RightDrawerPanel.tsxのプレビューカード）をこのカードへドロップして
  // 貼り付けるためのハンドラ。既存のonDrop（ノード移動）とは別経路で呼ばれる
  onPasteDrop?: () => void;
};

export function TaskNodeCard({
  node,
  isSelected,
  isRoot = false,
  accentColor,
  onClick,
  onToggleComplete,
  onUpdateTitle,
  onUpdateMemo,
  onUpdateNote,
  onUpdateDetailMemo,
  onToggleCardBody,
  onAddChild,
  onAddSibling,
  onDelete,
  onChangeCompletedAt,
  onToggleOnHold,
  isOnHoldInherited = false,
  isOnHoldAuto = false,
  isExpanded = true,
  onToggleExpand,
  parentId,
  dragIndex,
  onDragOver,
  onDrop,
  isGuideTarget = false,
  selectionMode,
  isSelectedInMode = false,
  onToggleSelection,
  onPasteDrop,
}: Props) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [isEditingMemo, setIsEditingMemo] = useState(false);
  // ノート／詳細メモ（複数行の本文）の編集中
  const [isEditingLong, setIsEditingLong] = useState(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const memoRef = useRef<HTMLInputElement>(null);
  const longRef = useRef<HTMLTextAreaElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // 編集モード（ペンボタン）: タイトルと概要メモを同時に編集できる状態。
  // メモが空でもメモ入力欄が現れ、カードがその分広がる
  const [isEditMode, setIsEditMode] = useState(false);
  // カードには概要メモ・ノート・詳細メモのどれか1つを出す。ノート／詳細メモの表示中は
  // 概要メモの代わりにそれを出し、ペンでもそれを編集する（完了済みでも編集できる）
  const cardBody = node.cardBody;
  const showNote = cardBody === 'note';
  const longBody = cardBody === 'memo' ? null : cardBody;
  // 手順の表示でも、編集するのは詳細メモ全体（手順の行はその中に書くため）
  const longText =
    cardBody === 'note' ? node.note : cardBody === 'memo' ? '' : node.detailMemo;
  const updateLongText = (text: string) => {
    if (cardBody === 'note') onUpdateNote?.(text);
    else if (cardBody !== 'memo') onUpdateDetailMemo?.(text);
  };
  // 概要メモを出す場面: 概要メモ表示の未完了カード、または詳細メモ表示のカード
  // （詳細メモの上に「簡単な概要」として一緒に出す。完了済みでも出す）。ノート表示では出さない
  const showMemoWithDetail = cardBody === 'detail' || cardBody === 'steps';
  const canEditMemo = cardBody === 'memo' ? !node.completed : showMemoWithDetail;
  // 詳細メモの中の手順（行頭の [ ] / [x]）。カードには「2/5」のように数だけ出す
  const checklist = countChecklist(node.detailMemo);

  // 詳細メモの表示: 手順の行は番号とチェックボックスを付けて出し、クリックでチェックを切り替える。
  // stepsOnly（手順の表示）では普通の文章の行を出さない（番号はタスクパネルと同じものを使う）
  const renderDetailText = (text: string, stepsOnly = false) =>
    parseDetailLines(text)
      .filter((line) => !stepsOnly || line.kind === 'check')
      .map((line, index) => (
      <Fragment key={line.lineIndex}>
        {index > 0 && '\n'}
        {line.kind === 'text' ? (
          line.text
        ) : (
          <>
            {`${line.number}. `}
            <button
              type="button"
              role="checkbox"
              aria-checked={line.checked}
              aria-label={`手順${line.number}を${line.checked ? '未完了に戻す' : '完了にする'}`}
              onClick={(e) => {
                e.stopPropagation();
                if (selectionMode || isEditMode) return;
                onUpdateDetailMemo?.(toggleChecklistLine(text, line.lineIndex));
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: cardFontPx(10),
                height: cardFontPx(10),
                marginRight: cardFontPx(3),
                verticalAlign: '-0.1em',
                borderRadius: cardFontPx(2.5),
                border: `1px solid ${line.checked ? accentColor : 'var(--text-muted)'}`,
                background: line.checked ? accentColor : 'transparent',
                padding: 0,
                cursor: 'pointer',
              }}
            >
              {line.checked && (
                <svg width="75%" height="75%" viewBox="0 0 10 10" fill="none" stroke="#fff" strokeWidth="2">
                  <polyline points="1.5,5 4,7.5 8.5,2.5" />
                </svg>
              )}
            </button>
            <span
              style={
                line.checked
                  ? { textDecoration: 'line-through', color: 'var(--text-muted)' }
                  : undefined
              }
            >
              {line.text}
            </span>
          </>
        )}
      </Fragment>
    ));
  // 完了済みを薄く・横線付きで目立たなくしないのは、ノートを表示しているときだけ
  const isDimmedCompleted = node.completed && !showNote;

  const enterEditMode = () => {
    setIsEditMode(true);
    setIsEditingTitle(true);
    setIsEditingMemo(canEditMemo);
    setIsEditingLong(longBody !== null);
    setTimeout(() => focusAtEnd(titleRef.current), 0);
  };

  // ダブルクリックは「タイトル変更専用」: タイトルだけを、今の行数のまま編集する
  const startTitleEdit = () => {
    setIsEditingTitle(true);
    setTimeout(() => focusAtEnd(titleRef.current), 0);
  };

  // ダブルクリック: 「すでに書いてある項目」だけを編集可能にする。
  // メモがあればタイトルとメモを同時に編集でき（ダブルクリックした方にカーソル）、
  // メモが無ければタイトルだけ（空のメモ欄は出さず、カードを大きくしない）。
  // 空のメモを新しく書き足したい場合はペン（編集）ボタンを使う
  // ノートの表示中は概要メモの代わりにノートが、詳細メモの表示中は概要メモと詳細メモの両方が対象になる
  const startDoubleClickEdit = (focus: 'title' | 'memo' | 'long') => {
    const hasMemo = Boolean(node.memo) && canEditMemo;
    const hasLong = longBody !== null && Boolean(longText);
    if (!hasMemo && !hasLong) {
      startTitleEdit();
      return;
    }
    setIsEditMode(true);
    setIsEditingTitle(true);
    setIsEditingMemo(canEditMemo);
    setIsEditingLong(longBody !== null);
    setTimeout(() => {
      const target =
        focus === 'memo' ? memoRef.current : focus === 'long' ? longRef.current : titleRef.current;
      focusAtEnd(target);
    }, 0);
  };

  // タイトル入力欄は内容の行数ぶんの高さだけにする（固定2行だとカードが無駄に大きくなるため）
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!isEditingTitle || !el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [isEditingTitle, node.title]);

  // ノート／詳細メモの入力欄も内容の行数ぶんだけの高さにする
  useLayoutEffect(() => {
    const el = longRef.current;
    if (!isEditingLong || !el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [isEditingLong, longText]);

  const exitEditMode = () => {
    setIsEditMode(false);
    setIsEditingTitle(false);
    setIsEditingMemo(false);
    setIsEditingLong(false);
  };

  // 編集モード中は、タイトル⇔メモ間のフォーカス移動では閉じず、カードの外へ
  // フォーカスが出た時だけ閉じる
  const handleEditorBlur = (
    e: React.FocusEvent<HTMLElement>,
    closeSingle: () => void,
  ) => {
    if (!isEditMode) {
      closeSingle();
      return;
    }
    const next = e.relatedTarget as Node | null;
    if (next && cardRef.current?.contains(next)) return;
    exitEditMode();
  };

  const isLeaf = node.children.length === 0;
  const showCompletedDate = node.completed && Boolean(onChangeCompletedAt) && !isEditingTitle;
  // 保留の表示: 自分が保留か、未完了の子がすべて保留（どちらも「⏸ 保留」を出す）か、
  // 祖先が保留（点線の枠だけ）。完了済みは対象外
  const isHeld = !node.completed && (node.isOnHold || isOnHoldAuto || isOnHoldInherited);
  const showHoldBadge = !node.completed && (node.isOnHold || isOnHoldAuto) && !isEditingTitle;
  const progress = node.progress;

  // ── 選択時だけ右へ広げて置くボタン（削除はルート以外）。ペンは編集モード中は
  // 押せないよう隠すが、カードの幅が変わらないよう場所は残す
  const showActions = isSelected && !selectionMode;
  const showEditButton = showActions;
  const showDeleteButton = showActions && !isRoot;
  const showHoldButton = showActions && !isRoot && Boolean(onToggleOnHold);
  const showBodyToggleButtons = showActions && Boolean(onToggleCardBody);
  const basePaddingRight = isRoot ? 14 : 11.2;
  const actionExtra = showActions ? selectedCardExtraWidth(isRoot) : 0;
  // 概要メモ・ノート・詳細メモは、選択中に右へ広げた部分（ボタンの下の空き）まで文章を
  // 広げて詰めて表示する。ボタンがあるのはタイトルの行だけなので重ならない
  const bodyMarginRight = -actionExtra;

  // ── キーボード操作（タイトル編集中）
  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isEditMode) {
      // 編集モードでは子・兄弟の追加はせず、Enter/Tabでメモ欄へ、Escで終了する
      if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        if (isEditingMemo) focusAtEnd(memoRef.current);
        else if (isEditingLong) focusAtEnd(longRef.current);
        else exitEditMode();
      }
      if (e.key === 'Escape') exitEditMode();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      setIsEditingTitle(false);
      onAddChild(); // Enter → 子タスクを追加
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      setIsEditingTitle(false);
      onAddSibling(); // Tab → 兄弟タスクを追加
    }
    if (e.key === 'Escape') {
      setIsEditingTitle(false);
    }
  };

  // 期限が7日以内（当日・超過含む）なら橙色→赤色→深紅のグラデーションで警告表示。
  // 完了済みノードは対象外。未完了で期限に余裕がある／未設定の場合は
  // ノード同士を結ぶ線と同じ見た目になるよう、半透明の白
  // （var(--text-primary)。ライトモード実装時は黒に切り替わる想定）にする。
  const dueUrgency =
    !node.completed && node.dueDate
      ? getDueUrgencyColors(daysUntil(node.dueDate))
      : null;
  const DEFAULT_BORDER_COLOR = 'color-mix(in srgb, var(--text-primary) 50%, transparent)';
  // モードごとに見分けられるよう別色にする（コピー=緑、優先タスク一括操作=アンバー、
  // 期限一括登録=水色）
  const SELECTION_MODE_COLORS: Record<string, string> = {
    copy: '#22c55e',
    priority: '#16a34a',
    dueDate: '#38bdf8',
  };
  const selectionModeColor = selectionMode ? SELECTION_MODE_COLORS[selectionMode] : null;
  const isBulkSelected = Boolean(selectionMode) && isSelectedInMode;

  // ルートは兄弟タスクが存在せず幅を気にする必要がないため、選択中でも期限警告中
  // でもない「平常時」だけ、プロジェクトのアクセントカラーで縁取り、目立たせる
  // （選択/一括選択/期限警告の色は従来通り最優先で表示する）
  //
  // 優先タスク登録中は枠線だけをドロワーの優先タスクと同じ緑にする（Combo-LABでも
  // 使っていた方式）。期限が近い場合でも枠線は緑を優先し、「期限: a/b」の文字色は
  // dueUrgency.accentのまま独立させることで、優先登録済みでも期限の逼迫度を見逃さない
  const borderColor = isBulkSelected && selectionModeColor
    ? selectionModeColor
    : isSelected
      ? accentColor
      : isDimmedCompleted
        ? 'var(--border)'
        : node.isPriority
          ? SELECTION_MODE_COLORS.priority
          : dueUrgency
            ? dueUrgency.accent
            : isRoot
              ? `color-mix(in srgb, ${accentColor} 55%, transparent)`
              : DEFAULT_BORDER_COLOR;
  const glowStyle = isBulkSelected && selectionModeColor
    ? `0 0 0 2px ${selectionModeColor}55`
    : isSelected
      ? `0 0 0 1px ${accentColor}40`
      : isRoot && !node.completed && !dueUrgency
        ? `0 0 0 1px ${accentColor}25, 0 6px 22px ${accentColor}20`
        : 'none';

  return (
    <div
      ref={cardRef}
      id={`node-${node.id}`}
      draggable={!isRoot && !isEditMode}
      onDragStart={(e) => {
        e.dataTransfer.setData(
          'application/json',
          JSON.stringify({ id: node.id, parentId, index: dragIndex })
        );
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        e.preventDefault();
        const isPasteDrag = e.dataTransfer.types.includes(COPY_PASTE_MIME_TYPE);
        e.dataTransfer.dropEffect = isPasteDrag ? 'copy' : 'move';
        setIsDragOver(true);
        onDragOver(dragIndex);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);

        if (e.dataTransfer.types.includes(COPY_PASTE_MIME_TYPE)) {
          onPasteDrop?.();
          return;
        }

        try {
          const data = JSON.parse(e.dataTransfer.getData('application/json'));
          if (data && data.id) {
            onDrop(data);
          }
        } catch (err) {
          console.error('Drop error', err);
        }
      }}
      onClick={() => {
        if (selectionMode) {
          onToggleSelection?.();
          return;
        }
        onClick();
      }}
      // カードのダブルクリックで、すでに書いてあるタイトル（・概要メモ）を編集する
      // （概要メモ自身のダブルクリックはメモ側にカーソルを置くため別処理）
      onDoubleClick={(e) => {
        if (selectionMode || isEditMode || isEditingTitle) return;
        if ((e.target as HTMLElement).closest('button, input, textarea')) return;
        startDoubleClickEdit('title');
      }}
      className={`animate-fadeIn flex flex-col cursor-pointer transition-all duration-150 select-none relative z-10${isGuideTarget ? ' tutorial-spotlight-ring' : ''}`}
      style={{
        gap: isRoot ? 6.4 : 4,
        borderRadius: isRoot ? 14 : 9.6,
        padding: isRoot ? '13px 14px' : '7px 11.2px',
        paddingRight: basePaddingRight + actionExtra,
        background: isSelected
          ? `${accentColor}10`
          : isRoot
            ? `linear-gradient(135deg, ${accentColor}22, ${accentColor}05)`
            : 'var(--bg-surface)',
        // 保留中は点線の枠にする（色は期限の警告などそのままの色を使う）
        border: `${isRoot ? 2 : 1}px ${isHeld ? 'dashed' : 'solid'} ${isDragOver ? accentColor : borderColor}`,
        boxShadow: isDragOver ? `0 0 0 2px ${accentColor}30` : glowStyle,
        // 子カードは中身の分だけの高さにする（レイアウト用の既定高さを最小値に流用すると
        // 中身の少ないカードに空白ができるため）。ルートは存在感を出すため最小高さを残す
        minHeight: !node.completed && isRoot ? ROOT_HEIGHT : undefined,
        width: isRoot
          ? ROOT_WIDTH + actionExtra
          : actionExtra > 0
            ? `calc(100% + ${actionExtra}px)`
            : '100%',
      }}
    >
      {isBulkSelected && selectionModeColor && (
        <div
          style={{
            position: 'absolute',
            left: -8,
            top: -8,
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: selectionModeColor,
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: cardFontPx(11),
            fontWeight: 900,
            zIndex: 25,
            boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
          }}
        >
          ✓
        </div>
      )}

      {/* ── 開閉トグル（子を持つノードのみ、右端の接続線上に配置） */}
      {!isLeaf && onToggleExpand && (
        <button
          className="flex-shrink-0 flex items-center justify-center transition-all"
          style={{
            position: 'absolute',
            right: -10,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 20,
            height: 20,
            borderRadius: '50%',
            border: `1.4px solid ${borderColor}`,
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            zIndex: 20,
            cursor: 'pointer',
          }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand();
          }}
          title={isExpanded ? '子タスクを閉じる' : '子タスクを開く'}
        >
          <svg
            width="9"
            height="9"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            style={{
              transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
              transition: 'transform 150ms',
            }}
          >
            <polyline points="9,6 15,12 9,18" />
          </svg>
        </button>
      )}

      {/* ── 上部：チェックボックス＋タイトル＋削除ボタン */}
      <div className="flex items-start" style={{ gap: 6.4 }}>
        {/* チェックボックス（leafのみ有効） */}
        <button
          className="flex-shrink-0 flex items-center justify-center transition-all"
          style={{
            marginTop: 0.8,
            width: 15,
            height: 15,
            borderRadius: 4,
            border: `1.4px solid ${node.completed ? accentColor : 'var(--text-muted)'}`,
            background: node.completed ? accentColor : 'transparent',
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (isLeaf) onToggleComplete();
          }}
          title={isLeaf ? (node.completed ? '未完了に戻す' : '完了にする') : '子タスクが存在するため直接完了できません'}
        >
          {node.completed && (
            <svg width="8.5" height="8.5" viewBox="0 0 10 10" fill="none" stroke="#fff" strokeWidth="2">
              <polyline points="1.5,5 4,7.5 8.5,2.5" />
            </svg>
          )}
        </button>

        {/* タイトル */}
        {isEditingTitle ? (
          <textarea
            ref={titleRef}
            className="input-inline font-medium flex-1"
            value={node.title}
            autoFocus
            rows={1}
            onChange={(e) => onUpdateTitle(e.target.value)}
            onKeyDown={handleTitleKeyDown}
            onBlur={(e) => handleEditorBlur(e, () => setIsEditingTitle(false))}
            onClick={(e) => e.stopPropagation()}
            style={{
              fontSize: cardFontPx(isRoot ? 13 : 11),
              lineHeight: 1.4,
              resize: 'none',
              overflow: 'hidden',
            }}
          />
        ) : (
          // チェックボックス（marginTop 0.8 + 高さ15）と同じ最小高さの枠内で上下中央に置く。
          // 1行ならチェックボックスの真横に揃い、2行に折り返すと枠より高くなるため上揃えの位置になる
          <div
            className="flex items-center"
            style={{
              minHeight: 15.8,
              minWidth: 0,
              // 完了済み（達成日あり）はタイトルの幅だけにして、達成日をタイトルの
              // すぐ後ろに続ける。flex-1で伸ばすと、列幅に合わせて広がったカードでは
              // 日付が右端へ離れてしまうため
              flex: showCompletedDate || showHoldBadge ? '0 1 auto' : 1,
            }}
          >
          <span
            className="font-medium flex-1"
            style={{
              fontSize: cardFontPx(isRoot ? 13 : 11),
              fontWeight: isRoot ? 800 : undefined,
              lineHeight: 1.25,
              color: isDimmedCompleted
                ? 'var(--text-muted)'
                : isHeld
                  ? 'var(--text-secondary)'
                  : 'var(--text-primary)',
              textDecoration: isDimmedCompleted ? 'line-through' : 'none',
              minWidth: 0,
              overflow: 'hidden',
              wordBreak: 'break-word',
              whiteSpace: 'pre-line',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
            }}
            title={node.title || undefined}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startDoubleClickEdit('title');
            }}
          >
            {node.title ? applyManualLineBreaks(node.title) : '（タイトルなし）'}
          </span>
          </div>
        )}

        {/* 達成日（完了済みのみ）。押すとカレンダーが開いて日付を選び直せる */}
        {showCompletedDate && onChangeCompletedAt && (
          <CompletedDateChip
            completedAt={node.completedAt}
            accentColor={accentColor}
            onChange={onChangeCompletedAt}
          />
        )}

        {/* 保留中の印（自分が保留のときだけ。祖先が保留のときは点線の枠だけで示す） */}
        {showHoldBadge && (
          <span
            className="flex-shrink-0"
            style={{
              marginTop: 1.5,
              padding: '0 3px',
              borderRadius: 4,
              fontSize: cardFontPx(10),
              lineHeight: `${cardFontPx(13)}px`,
              fontWeight: 600,
              color: 'var(--text-secondary)',
              background: 'var(--bg-elevated)',
              whiteSpace: 'nowrap',
            }}
            title={
              node.isOnHold
                ? '保留中（選択して ⏸ ボタンで解除）'
                : '残っている子タスクがすべて保留のため保留中（子の保留を解除すると戻る）'
            }
          >
            ⏸ 保留
          </span>
        )}

        {/* ペン（編集）・保留・削除ボタン: 選択中だけ、右へ広げた部分に絶対配置する */}
        {(showEditButton || showDeleteButton) && (
          <div
            style={{
              position: 'absolute',
              top: (isRoot ? 13 : 7) - 1.1,
              right: ACTION_RIGHT_INSET,
              display: 'flex',
              gap: ACTION_BUTTON_GAP,
            }}
          >
            {showEditButton && (
              <button
                type="button"
                className="btn-icon"
                style={{
                  ...ACTION_ICON_BUTTON_STYLE,
                  visibility: isEditMode ? 'hidden' : undefined,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  enterEditMode();
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                title={`タイトルと${longBody ? LONG_BODY_STYLES[longBody].label : '概要メモ'}を編集`}
                aria-label={`タイトルと${longBody ? LONG_BODY_STYLES[longBody].label : '概要メモ'}を編集`}
              >
                <svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </button>
            )}
            {showBodyToggleButtons &&
              (['note', 'detail'] as const).map((body) => {
                const active = cardBody === body;
                const label = active ? '概要メモを表示' : `${LONG_BODY_STYLES[body].label}を表示`;
                return (
                  <button
                    key={body}
                    type="button"
                    className="btn-icon"
                    style={{
                      ...ACTION_ICON_BUTTON_STYLE,
                      color: active ? accentColor : undefined,
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      exitEditMode();
                      onToggleCardBody?.(body);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    title={label}
                    aria-label={label}
                    aria-pressed={active}
                  >
                    {body === 'note' ? (
                      // ノート: 罫線の入った紙
                      <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 3h11l3 3v15H5z" />
                        <line x1="9" y1="10" x2="15" y2="10" />
                        <line x1="9" y1="14" x2="15" y2="14" />
                      </svg>
                    ) : (
                      // 詳細メモ: 行の多い文章
                      <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                        <line x1="4" y1="5" x2="20" y2="5" />
                        <line x1="4" y1="10" x2="20" y2="10" />
                        <line x1="4" y1="15" x2="20" y2="15" />
                        <line x1="4" y1="20" x2="13" y2="20" />
                      </svg>
                    )}
                  </button>
                );
              })}
            {showHoldButton && (
              <button
                type="button"
                className="btn-icon"
                style={{
                  ...ACTION_ICON_BUTTON_STYLE,
                  // 完了済みは保留にできないので隠す（カード幅が変わらないよう場所は残す）
                  visibility: node.completed ? 'hidden' : undefined,
                  color: node.isOnHold ? accentColor : undefined,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleOnHold?.();
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                title={node.isOnHold ? '保留を解除' : '保留にする'}
                aria-label={node.isOnHold ? '保留を解除' : '保留にする'}
                aria-pressed={node.isOnHold}
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="5" width="4" height="14" rx="1" />
                  <rect x="14" y="5" width="4" height="14" rx="1" />
                </svg>
              </button>
            )}
            {showDeleteButton && (
              <button
                type="button"
                className="btn-icon"
                style={ACTION_ICON_BUTTON_STYLE}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                title="このノードを削除"
                aria-label="このノードを削除"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── 概要メモ（未完了の概要メモ表示のカード。詳細メモの表示中は完了済みでも、
          詳細メモの上に「簡単な概要」として一緒に出す） */}
      {(cardBody === 'memo' ? !node.completed : showMemoWithDetail) && (
        <>
          {isEditingMemo ? (
            <input
              ref={memoRef}
              type="text"
              className="input-inline"
              placeholder="概要メモを入力..."
              value={node.memo}
              autoFocus={!isEditMode}
              onChange={(e) => onUpdateMemo(e.target.value)}
              onBlur={(e) => handleEditorBlur(e, () => setIsEditingMemo(false))}
              onKeyDown={(e) => {
                // 詳細メモも一緒に編集しているときは、Enterで詳細メモへ移る
                if (e.key === 'Enter' && isEditMode && isEditingLong) {
                  e.preventDefault();
                  focusAtEnd(longRef.current);
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Escape') {
                  if (isEditMode) exitEditMode();
                  else setIsEditingMemo(false);
                }
              }}
              onClick={(e) => e.stopPropagation()}
              style={{
                fontSize: cardFontPx(11),
                color: 'var(--card-body-text)',
                marginRight: bodyMarginRight,
              }}
            />
          ) : ((isRoot && !showMemoWithDetail) || node.memo) && (
            // メモが空なら行ごと表示しない（ペンボタンの編集モードで追加できる）。
            // ルートの概要メモ表示だけは空でも案内文を出す
            <p
              style={{
                fontSize: cardFontPx(11),
                color: node.memo ? 'var(--card-body-text)' : 'var(--text-muted)',
                marginRight: bodyMarginRight,
                minHeight: 14.9,
                lineHeight: 1.35,
                // 最大2行まで折り返して表示し、3行目以降は「…」で省略する
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 2,
                overflow: 'hidden',
                overflowWrap: 'anywhere',
              }}
              title={node.memo || undefined}
              onDoubleClick={(e) => {
                if (selectionMode || isEditMode || isEditingTitle) return;
                e.stopPropagation();
                startDoubleClickEdit('memo');
              }}
            >
              {node.memo || '概要メモ（ペンボタンで編集）'}
            </p>
          )}
        </>
      )}

      {/* ── ノート／詳細メモ（その表示に切り替えたノードのみ。完了済みでも出す）。
          左の線で概要メモと見分ける */}
      {longBody && (
        isEditingLong ? (
          <textarea
            ref={longRef}
            className="input-inline"
            placeholder={`${LONG_BODY_STYLES[longBody].placeholder}を入力...（Escで終了）`}
            value={longText}
            autoFocus={!isEditMode}
            rows={1}
            onChange={(e) => updateLongText(e.target.value)}
            onBlur={(e) => handleEditorBlur(e, () => setIsEditingLong(false))}
            onKeyDown={(e) => {
              // Enterは改行。Esc か Ctrl/⌘+Enter で編集を終える
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                if (isEditMode) exitEditMode();
                else setIsEditingLong(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
            style={{
              fontSize: cardFontPx(11),
              lineHeight: 1.35,
              color: LONG_BODY_STYLES[longBody].text,
              marginRight: bodyMarginRight,
              resize: 'none',
              overflow: 'hidden',
            }}
          />
        ) : (
          <p
            style={{
              fontSize: cardFontPx(11),
              lineHeight: 1.35,
              color:
                (longBody === 'steps' ? checklist.total > 0 : longText)
                  ? LONG_BODY_STYLES[longBody].text
                  : 'var(--text-muted)',
              borderLeft: `2px solid ${LONG_BODY_STYLES[longBody].line}`,
              paddingLeft: NOTE_INDENT,
              marginRight: bodyMarginRight,
              whiteSpace: 'pre-line',
              // 決めた行数までは全部見せ、それより長い分は「…」で省略する（全文はタスクパネル）
              // 行数の上限が無い（手順）ときは普通のblockにする。-webkit-boxのまま
              // line-clampを外すとflexの扱いになり、改行が消えて手順が1行に詰まるため
              ...(LONG_BODY_STYLES[longBody].maxLines === null
                ? { display: 'block' }
                : {
                    display: '-webkit-box',
                    WebkitBoxOrient: 'vertical' as const,
                    WebkitLineClamp: LONG_BODY_STYLES[longBody].maxLines,
                  }),
              overflow: 'hidden',
              overflowWrap: 'anywhere',
            }}
            title={longText || undefined}
            onDoubleClick={(e) => {
              if (selectionMode || isEditMode || isEditingTitle) return;
              e.stopPropagation();
              startDoubleClickEdit('long');
            }}
          >
            {longBody === 'steps'
              ? checklist.total > 0
                ? renderDetailText(longText, true)
                : STEPS_PLACEHOLDER
              : !longText
                ? `${LONG_BODY_STYLES[longBody].placeholder}（ペンボタンで記入）`
                : longBody === 'detail'
                  ? renderDetailText(longText)
                  : longText}
          </p>
        )
      )}

      {/* ── 達成済みノードはタイトル＋チェックのみに圧縮（詳細はサイドドロワーで編集） */}
      {!node.completed && (
        <>
          {/* ── 期限と手順の数（絵文字は本文より行の高さが大きく、行間が間延びするため行高を詰める） */}
          {(node.dueDate || checklist.total > 0) && (
            <div
              className="flex items-center font-medium"
              style={{ gap: CHECKLIST_COUNT_GAP, fontSize: cardFontPx(11), lineHeight: 1.2 }}
            >
              {node.dueDate && (
                <span
                  className="flex items-center"
                  style={{ gap: 3.2, color: dueUrgency?.accent ?? 'var(--text-primary)' }}
                >
                  <span style={{ fontSize: cardFontPx(10), lineHeight: 1 }}>📅</span>
                  <span>期限: {formatDueDateShort(node.dueDate)}</span>
                </span>
              )}
              {checklist.total > 0 && (
                // クリックでカードの本文を手順の表示に切り替える（押し直すと概要メモに戻る）
                <button
                  type="button"
                  className="font-medium"
                  style={{
                    padding: '0 2px',
                    margin: '0 -2px',
                    borderRadius: 3,
                    border: 'none',
                    background: cardBody === 'steps' ? 'var(--bg-elevated)' : 'transparent',
                    font: 'inherit',
                    lineHeight: 'inherit',
                    cursor: onToggleCardBody ? 'pointer' : 'default',
                    color:
                      checklist.done === checklist.total ? accentColor : 'var(--text-secondary)',
                  }}
                  onClick={(e) => {
                    if (!onToggleCardBody || selectionMode) return;
                    e.stopPropagation();
                    exitEditMode();
                    onToggleCardBody('steps');
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  title={
                    cardBody === 'steps'
                      ? '概要メモの表示に戻す'
                      : '詳細メモの手順のうち完了した数（クリックで手順を表示）'
                  }
                  aria-pressed={cardBody === 'steps'}
                >
                  ☑ {checklist.done}/{checklist.total}
                </button>
              )}
            </div>
          )}

          {/* ── 進捗バー（子がある場合のみ） */}
          {!isLeaf && (
            <div className="flex items-center" style={{ gap: 6.4, lineHeight: 1.2 }}>
              <span
                className="font-medium"
                style={{
                  flex: '0 0 auto',
                  fontSize: cardFontPx(11),
                  color: isSelected
                    ? accentColor
                    : (dueUrgency?.accent ?? 'var(--text-primary)'),
                }}
              >
                {progress}%
              </span>
              <div className="progress-bar" style={{ flex: 1 }}>
                <div
                  className="progress-bar__fill"
                  style={{ width: `${progress}%`, background: accentColor }}
                />
              </div>
            </div>
          )}

        </>
      )}
    </div>
  );
}

