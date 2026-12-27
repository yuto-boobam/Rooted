import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../store';
import { Breadcrumb } from '../components/Breadcrumb';
import { TaskNodeCard } from '../components/TaskNodeCard';
import { selectedCardExtraWidth } from '../components/nodeCardActions';
import { NewTaskModal } from '../components/NewTaskModal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import Header from '../components/Header';
import RightDrawerPanel from '../components/RightDrawerPanel';
import type { TaskNode } from '../types';
import {
  computeTreeLayout,
  useNodeHeights,
  useTreeExpandAnimation,
  findNode,
  buildParentMap,
  ConnectionsOverlay,
  isNodeExpanded,
  type TreeColumn,
} from '../lib/tree';
import { SAMPLE_PROJECT_ID, TUTORIAL_NODE_ID } from '../data/guestSampleProject';
import { estimateTreeCardWidths } from '../utils/nodeCardWidth';
import { collectAutoHeldIds } from '../utils/holdState';
import { TREE_FONT_FAMILY } from '../utils/cardTypography';
import { GuideConnector, type GuideTargetAnchor } from '../components/GuideConnector';
import {
  hasGuestFinishedDrawerGuide,
  markGuestDrawerGuideDone,
} from '../utils/guestTutorialSession';
import {
  TREE_LAYOUT_CONFIG,
  CANVAS_PADDING,
  EXIT_TRANSITION_MS,
  MIN_ZOOM,
  MAX_ZOOM,
  ZOOM_STEP,
  DEFAULT_ZOOM,
  CANVAS_ZOOM_BASE,
  LONG_BODY_EXTRA_WIDTH,
  DRAWER_RESERVED_WIDTH,
} from './TreePage.config';

type DraggedNodeData = {
  id: string;
  parentId: string | null;
  index: number;
};

const {
  rootWidth: ROOT_WIDTH,
  dropZoneHeight: DROP_ZONE_HEIGHT,
} = TREE_LAYOUT_CONFIG;

/** ショートカットキーを無視すべき入力中ターゲットか判定 */
function shouldIgnoreShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  return Boolean(
    target.closest(
      'input, textarea, select, button, a, [contenteditable="true"]',
    ),
  );
}

// ── タスク追加モーダルの状態型
type ModalState =
  | { open: false }
  | { open: true; mode: 'child' | 'sibling'; targetId: string };

export function TreePage() {
  const {
    projects,
    currentProjectId,
    selectedPath,
    collapsedNodeIds,
    rightPanel,
    isPatchNotesModalOpen,
    isGuest,
    drawerGuideStep,
    setDrawerGuideStep,
    showGuideClosingMessage,
    setShowGuideClosingMessage,

    goToDashboard,
    selectNode,
    navigateToPath,
    toggleNodeExpanded,
    toggleRightPanelSection,

    addChildNode,
    addSiblingNode,
    deleteNode,
    toggleComplete,
    updateNodeCompletedAt,
    toggleNodeOnHold,
    updateNodeTitle,
    updateNodeMemo,
    updateNodeNote,
    toggleNodeCardBody,
    updateNodeDetailMemo,
    moveNode,

    isCopyModeActive,
    copySelectionIds,
    toggleCopySelection,
    pasteCopiedNodesInto,

    priorityBulkActionType,
    priorityBulkSelectionIds,
    togglePriorityBulkSelection,

    isDueDateBulkActive,
    dueDateBulkTargetDate,
    dueDateBulkSelectionIds,
    toggleDueDateBulkSelection,
  } = useAppStore();

  // コピー/優先タスク一括操作/期限一括登録は、どれか1つだけが同時にアクティブになる
  // （いずれも開始時にドロワーを閉じるため、閉じている間は他の開始ボタンに
  // アクセスできない）。期限一括登録は「日付をまだ選んでいない」フェーズでは
  // ドロワーが開いたままなので、ツリー上のノード選択はまだ始めない
  const activeSelectionMode: 'copy' | 'priority' | 'dueDate' | null = isCopyModeActive
    ? 'copy'
    : priorityBulkActionType
      ? 'priority'
      : isDueDateBulkActive && dueDateBulkTargetDate
        ? 'dueDate'
        : null;

  const isNodeSelectedInActiveMode = (nodeId: string): boolean => {
    if (activeSelectionMode === 'copy') return copySelectionIds.includes(nodeId);
    if (activeSelectionMode === 'priority') return priorityBulkSelectionIds.includes(nodeId);
    if (activeSelectionMode === 'dueDate') return dueDateBulkSelectionIds.includes(nodeId);
    return false;
  };

  const toggleNodeSelectionInActiveMode = (nodeId: string) => {
    if (activeSelectionMode === 'copy') toggleCopySelection(nodeId);
    else if (activeSelectionMode === 'priority') togglePriorityBulkSelection(nodeId);
    else if (activeSelectionMode === 'dueDate') toggleDueDateBulkSelection(nodeId);
  };

  const project = useMemo(
    () => projects.find((p) => p.id === currentProjectId) ?? null,
    [projects, currentProjectId],
  );

  const projectId = project?.id ?? null;
  const root = project?.rootTask ?? null;
  const rootId = root?.id ?? null;
  const accentColor = project?.color ?? '#3b82f6';

  // 未完了の子がすべて保留のため、自動で保留扱い（「⏸ 保留」を表示）になるノード
  const autoHeldIds = useMemo(() => (root ? collectAutoHeldIds(root) : new Set<string>()), [root]);

  // 祖先のどれかが保留中のノード（自分自身の保留は含めない）。親を保留にすると、
  // その下の子タスクもまとめて保留として表示するために使う
  const heldByAncestorIds = useMemo(() => {
    const ids = new Set<string>();
    const visit = (node: TaskNode, ancestorHeld: boolean) => {
      if (ancestorHeld) ids.add(node.id);
      const selfHeld = (node.isOnHold || autoHeldIds.has(node.id)) && !node.completed;
      node.children.forEach((child) => visit(child, ancestorHeld || selfHeld));
    };
    if (root) visit(root, false);
    return ids;
  }, [root, autoHeldIds]);

  // ── タスク追加モーダルの状態
  const [modal, setModal] = useState<ModalState>({ open: false });

  // ── タスク削除の確認ダイアログの状態
  const [nodePendingDelete, setNodePendingDelete] = useState<TaskNode | null>(null);

  // ── 画面比率（ズーム）
  // zoom はズームバーに出す表示上の倍率。ツリーに実際にかけるCSS zoomは canvasZoom
  // （表示の100% = 実際の0.8倍。TreePage.config.ts の CANVAS_ZOOM_BASE を参照）
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const canvasZoom = zoom * CANVAS_ZOOM_BASE;

  // ── ドラッグで画面を動かす（パン）
  const scrollRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const handleCanvasMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      // カードなど背景以外の要素上では発火させない。ただしノード間の上下の隙間に
      // 置いているドロップゾーン（ドラッグ中のノードを受け取るだけの透明な要素）は
      // 背景として扱う。除外すると、そこが「カードでも背景でもない、押しても何も
      // 起きない空間」になってしまうため
      const target = event.target as HTMLElement;
      const isBackground =
        target === event.currentTarget || target.closest('[data-drop-zone]') !== null;
      if (!isBackground) return;
      if (event.button !== 0) return;

      const scrollEl = scrollRef.current;
      if (!scrollEl) return;

      panStateRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        scrollLeft: scrollEl.scrollLeft,
        scrollTop: scrollEl.scrollTop,
      };
      setIsPanning(true);

      // ドラッグ中に他の要素のテキストが選択されてしまうのを防ぐ
      const previousUserSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const panState = panStateRef.current;
        const scrollTarget = scrollRef.current;
        if (!panState || !scrollTarget) return;

        scrollTarget.scrollLeft =
          panState.scrollLeft - (moveEvent.clientX - panState.startX);
        scrollTarget.scrollTop =
          panState.scrollTop - (moveEvent.clientY - panState.startY);
      };

      const handleMouseUp = () => {
        panStateRef.current = null;
        setIsPanning(false);
        document.body.style.userSelect = previousUserSelect;
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [],
  );

  // ── 背景を押したまま（パン中に）ホイールを回すと縮尺を変える
  // 通常のホイールはこれまでどおり縦スクロールのまま残し、ボタンを押している間だけ
  // ズームに切り替える。カーソル下の位置が動かないよう、ズーム後にスクロール位置を補正する
  const wheelAnchorRef = useRef<{
    contentX: number;
    contentY: number;
    viewX: number;
    viewY: number;
  } | null>(null);
  const wheelDeltaRef = useRef(0);
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    // 1ノッチ（約100px）で ZOOM_STEP 1段分。トラックパッドの細かいイベントは
    // 積算して、一定量たまるごとに1段だけ動かす
    const DELTA_PER_STEP = 100;

    const handleWheel = (event: WheelEvent) => {
      if (!panStateRef.current) return;
      // passive: false で登録しているので、ページのスクロールを止められる
      event.preventDefault();

      const deltaPx = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      wheelDeltaRef.current += deltaPx;
      const steps = Math.trunc(wheelDeltaRef.current / DELTA_PER_STEP);
      if (steps === 0) return;
      wheelDeltaRef.current -= steps * DELTA_PER_STEP;

      const currentZoom = zoomRef.current;
      // 下に回す（deltaY > 0）と縮小、上に回すと拡大
      const nextZoom = clampZoom(currentZoom - steps * ZOOM_STEP);
      if (nextZoom === currentZoom) return;

      const rect = scrollEl.getBoundingClientRect();
      const viewX = event.clientX - rect.left;
      const viewY = event.clientY - rect.top;
      const currentCanvasZoom = currentZoom * CANVAS_ZOOM_BASE;
      wheelAnchorRef.current = {
        contentX: (scrollEl.scrollLeft + viewX) / currentCanvasZoom,
        contentY: (scrollEl.scrollTop + viewY) / currentCanvasZoom,
        viewX,
        viewY,
      };
      zoomRef.current = nextZoom;
      setZoom(nextZoom);
    };

    scrollEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => scrollEl.removeEventListener('wheel', handleWheel);
    // プロジェクト読込前は早期returnでスクロール領域自体が無いので、
    // ツリーが描画されてから（rootIdが決まってから）登録し直す
  }, [rootId]);

  // ホイールズーム後、描画サイズが変わった直後（画面に出る前）にスクロール位置を補正する
  useLayoutEffect(() => {
    const anchor = wheelAnchorRef.current;
    const scrollEl = scrollRef.current;
    if (!anchor || !scrollEl) return;
    wheelAnchorRef.current = null;

    scrollEl.scrollLeft = anchor.contentX * canvasZoom - anchor.viewX;
    scrollEl.scrollTop = anchor.contentY * canvasZoom - anchor.viewY;

    // パンの基準点を今の位置に取り直す。古い基準のままだと、次にマウスを
    // 動かした瞬間にズーム前のスクロール位置へ引き戻されてしまう
    const panState = panStateRef.current;
    if (panState) {
      panState.scrollLeft = scrollEl.scrollLeft;
      panState.scrollTop = scrollEl.scrollTop;
      panState.startX = anchor.viewX + scrollEl.getBoundingClientRect().left;
      panState.startY = anchor.viewY + scrollEl.getBoundingClientRect().top;
    }
  }, [canvasZoom]);

  // モーダルを開くヘルパー
  const openChildModal = useCallback((targetId: string) => {
    setModal({ open: true, mode: 'child', targetId });
  }, []);

  const openSiblingModal = useCallback((targetId: string) => {
    setModal({ open: true, mode: 'sibling', targetId });
  }, []);

  const closeModal = useCallback(() => {
    setModal({ open: false });
  }, []);

  // selectedPath が空の場合はルートを選択状態に戻す
  useEffect(() => {
    if (!rootId) return;
    if (selectedPath.length > 0) return;

    navigateToPath([rootId]);
  }, [rootId, selectedPath.length, navigateToPath]);

  // モーダル確定ハンドラ
  const handleModalConfirm = useCallback(
    (
      title: string,
      memo: string,
      detailMemo: string,
      dueDate: string | null,
      isPriority: boolean,
    ) => {
      if (!modal.open) return;
      if (!projectId) return;

      const newId =
        modal.mode === 'child'
          ? addChildNode(
              projectId,
              modal.targetId,
              title,
              memo,
              detailMemo,
              dueDate,
              isPriority,
            )
          : addSiblingNode(
              projectId,
              modal.targetId,
              title,
              memo,
              detailMemo,
              dueDate,
              isPriority,
            );

      selectNode(newId);
      closeModal();
    },
    [
      modal,
      projectId,
      addChildNode,
      addSiblingNode,
      selectNode,
      closeModal,
    ],
  );

  // ── グローバルキーボードショートカット
  const lastSelectedId = selectedPath[selectedPath.length - 1] ?? null;

  useEffect(() => {
    if (!rootId) return;
    if (modal.open) return;
    // サイドドロワーが開いていてもEnter/Tabでのノード追加は使えるようにする。
    // ドロワー内の入力欄にフォーカスしている間はshouldIgnoreShortcutTargetが
    // 別途弾くため、ここでドロワーの開閉自体をブロックする必要は無い
    if (isPatchNotesModalOpen) return;

    const handler = (event: KeyboardEvent) => {
      if (shouldIgnoreShortcutTarget(event.target)) return;
      if (!lastSelectedId) return;

      if (event.key === 'Enter') {
        event.preventDefault();
        openChildModal(lastSelectedId);
        return;
      }

      if (event.key === 'Tab') {
        event.preventDefault();

        // ルートノードには兄弟を追加しない
        if (lastSelectedId === rootId) return;

        openSiblingModal(lastSelectedId);
      }
    };

    document.addEventListener('keydown', handler);

    return () => {
      document.removeEventListener('keydown', handler);
    };
  }, [
    modal.open,
    isPatchNotesModalOpen,
    lastSelectedId,
    rootId,
    openChildModal,
    openSiblingModal,
  ]);

  // ── パンくずリスト用
  const breadcrumbItems = useMemo(() => {
    if (!root) return [];

    return selectedPath
      .map((id) => {
        const node = findNode(root, id);
        return node ? { id: node.id, title: node.title } : null;
      })
      .filter((item): item is { id: string; title: string } => item !== null);
  }, [root, selectedPath]);

  // ── ノードごとの開閉状態（選択状態とは独立）
  const collapsedSet = useMemo(
    () => new Set(collapsedNodeIds),
    [collapsedNodeIds],
  );

  // ── ゲスト向け誘導ガイド:「操作方法」ノードでの子・兄弟タスク追加→チェック→畳む、の
  // 一連の流れを案内する。ツリーの実際の状態(子の数・完了・開閉)から現在地を毎回
  // 導出しているだけで、専用のフラグは持たない。そのため、練習で作ったタスクを
  // 削除・未完了に戻す等すれば自然に該当ステップへ巻き戻る(セッションを跨いだ状態は
  // 通常のプロジェクトデータと同様zustand persistでlocalStorageに残る)
  const tutorialNode = root ? findNode(root, TUTORIAL_NODE_ID) : null;
  const nodeGuideActive = isGuest && project?.id === SAMPLE_PROJECT_ID && Boolean(tutorialNode);
  const firstPracticeChild = tutorialNode?.children[0] ?? null;
  const secondPracticeChild = tutorialNode?.children[1] ?? null;

  type NodeGuideStep =
    | 'addChild'
    | 'addSibling'
    | 'checkFirstChild'
    | 'checkSecondChild'
    | 'collapseNode'
    | 'done';

  // 子・兄弟タスクは2つとも作った本人が実際にチェックを入れて完了させる(片方だけ
  // 完了した状態でいきなり「たたむ」通知が出るのは不自然、というユーザー指摘を受けて
  // 2段階に分割済み)
  const nodeGuideStep: NodeGuideStep = !nodeGuideActive || !tutorialNode
    ? 'done'
    : tutorialNode.children.length === 0
      ? 'addChild'
      : tutorialNode.children.length === 1
        ? 'addSibling'
        : !firstPracticeChild?.completed
          ? 'checkFirstChild'
          : !secondPracticeChild?.completed
            ? 'checkSecondChild'
            : !collapsedSet.has(tutorialNode.id)
              ? 'collapseNode'
              : 'done';

  const guideTargetId: string | null = (
    {
      addChild: tutorialNode?.id ?? null,
      addSibling: firstPracticeChild?.id ?? null,
      checkFirstChild: firstPracticeChild?.id ?? null,
      checkSecondChild: secondPracticeChild?.id ?? null,
      collapseNode: tutorialNode?.id ?? null,
      done: null,
    } satisfies Record<NodeGuideStep, string | null>
  )[nodeGuideStep];

  const guideBubbleText: string | null = {
    addChild: 'Enterで子タスクを追加してみましょう',
    addSibling: '続けてTabで兄弟タスクも追加してみましょう',
    checkFirstChild: 'チェックを入れて完了にしてみましょう',
    checkSecondChild: 'こちらもチェックを入れてみましょう',
    collapseNode: 'たたんで整理してみましょう',
    done: null,
  }[nodeGuideStep];

  // 吹き出しは常に「操作方法」ノードの真下から出し、そこから点線でその時々の
  // 操作対象を指す(手を抜いて見えないよう、対象に応じて指す位置を変える)
  const guideTargetAnchor: GuideTargetAnchor = (
    {
      addChild: 'bottom',
      addSibling: 'center',
      checkFirstChild: 'checkbox',
      checkSecondChild: 'checkbox',
      collapseNode: 'rightMiddle',
      done: 'top',
    } satisfies Record<NodeGuideStep, GuideTargetAnchor>
  )[nodeGuideStep];

  // 現在開いている「タスク追加モーダル」が、誘導ガイドの対象(操作方法ノードへの
  // 子追加 / 練習用の子ノードへの兄弟追加)かどうか。NewTaskModal側でタイトル・
  // 概要メモの初期値と「追加する」ボタンの誘導に使う
  const guidedModalKind: 'child' | 'sibling' | null = !nodeGuideActive || !modal.open
    ? null
    : modal.mode === 'child' &&
        modal.targetId === tutorialNode?.id &&
        nodeGuideStep === 'addChild'
      ? 'child'
      : modal.mode === 'sibling' &&
          modal.targetId === firstPracticeChild?.id &&
          nodeGuideStep === 'addSibling'
        ? 'sibling'
        : null;

  // ── ゲスト向け誘導ガイド第2段: サイドドロワー(優先タスク・カレンダー)→パッチノート。
  // 第1段(ノード追加)と違い、ドロワー開閉やモーダル開閉は一過性のUI状態で
  // ツリーの状態からは導出できないため、store.tsのdrawerGuideStepを明示的に
  // 進める(Header.tsx/RightDrawerPanel.tsxがこのstepを読んでハイライトを描画する)
  const drawerGuideEligible =
    isGuest && project?.id === SAMPLE_PROJECT_ID && nodeGuideStep === 'done';

  // 第1段が終わった直後、まだ始めていなければ第2段を開始する
  useEffect(() => {
    if (!drawerGuideEligible) return;
    if (drawerGuideStep !== 'idle') return;
    if (hasGuestFinishedDrawerGuide()) return;
    setDrawerGuideStep('openDrawer');
  }, [drawerGuideEligible, drawerGuideStep, setDrawerGuideStep]);

  // ドロワーを開いたら「優先的タスク」の説明へ進む
  useEffect(() => {
    if (drawerGuideStep === 'openDrawer' && rightPanel.isOpen) {
      setDrawerGuideStep('priorityInfo');
    }
  }, [drawerGuideStep, rightPanel.isOpen, setDrawerGuideStep]);

  // 「優先的タスク」「カレンダー」は開閉状態を保持しており、以前に閉じていると
  // 説明対象の中身が見えないまま誘導してしまう。案内するステップに入った時点で、
  // 閉じていれば開いておく(既に開いていれば何もしない)
  useEffect(() => {
    if (drawerGuideStep === 'priorityInfo' && !rightPanel.isPriorityListOpen) {
      toggleRightPanelSection('isPriorityListOpen');
    }
    if (drawerGuideStep === 'calendarInfo' && !rightPanel.isWeeklyOpen) {
      toggleRightPanelSection('isWeeklyOpen');
    }
  }, [
    drawerGuideStep,
    rightPanel.isPriorityListOpen,
    rightPanel.isWeeklyOpen,
    toggleRightPanelSection,
  ]);

  // パッチノートを開いたら誘導完了
  useEffect(() => {
    if (drawerGuideStep === 'openPatchNotes' && isPatchNotesModalOpen) {
      setDrawerGuideStep('done');
      markGuestDrawerGuideDone();
    }
  }, [drawerGuideStep, isPatchNotesModalOpen, setDrawerGuideStep]);

  // 誘導が完了した状態でパッチノートを閉じたら(=一連の案内をひと通り見終えたら)、
  // 締めのメッセージを画面中央に一度だけ表示する(Combo-LABのclosingメッセージ相当)
  const previousPatchNotesOpenRef = useRef(isPatchNotesModalOpen);
  const hasShownGuideClosingRef = useRef(false);

  // 「🔁チュートリアル」ボタン(resetSampleTutorial)はdrawerGuideStepを'idle'に
  // 戻すが、この既視refまでは触れられない。リセットしてもう一度やり直した時に
  // 締めのメッセージが二度と出なくなっていた不具合の修正
  useEffect(() => {
    if (drawerGuideStep === 'idle') {
      hasShownGuideClosingRef.current = false;
    }
  }, [drawerGuideStep]);

  useEffect(() => {
    const wasOpen = previousPatchNotesOpenRef.current;
    previousPatchNotesOpenRef.current = isPatchNotesModalOpen;

    if (
      isGuest &&
      wasOpen &&
      !isPatchNotesModalOpen &&
      drawerGuideStep === 'done' &&
      !hasShownGuideClosingRef.current
    ) {
      hasShownGuideClosingRef.current = true;
      setShowGuideClosingMessage(true);
    }
  }, [isPatchNotesModalOpen, isGuest, drawerGuideStep]);

  useEffect(() => {
    if (!showGuideClosingMessage) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowGuideClosingMessage(false);
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showGuideClosingMessage]);

  // ── 列（カラム）の構築: 開いているノードをすべて辿る（複数の枝を同時に開ける）
  const columns = useMemo<TreeColumn<TaskNode>[]>(() => {
    if (!root) return [];

    const nextColumns: TreeColumn<TaskNode>[] = [];

    const visit = (node: TaskNode, depth: number) => {
      if (node.children.length === 0) return;
      // ルートは常に展開扱い（開閉トグルを持たないため）
      if (depth > 0 && !isNodeExpanded(node, collapsedSet)) return;

      nextColumns.push({ parentId: node.id, nodes: node.children, depth });

      for (const child of node.children) {
        visit(child, depth + 1);
      }
    };

    visit(root, 0);

    return nextColumns;
  }, [root, collapsedSet]);

  // ── 各ノードIDから親IDを引くためのマップ（木構造全体から作るため、開閉で
  // 非表示になっているノードの親も辿れる。開くアニメーションの出発点、
  // 閉じるアニメーションの収束先の計算に使用）
  const parentOf = useMemo(
    () => (root ? buildParentMap(root) : new Map<string, string>()),
    [root],
  );

  // ── 各ノードの実測高さから座標を計算（子ノード群の中心に親を合わせる）
  const nodeHeights = useNodeHeights(canvasZoom);

  // ── 列ごとの幅: 各カードの中身が収まる幅を文字幅から見積もり、列内の最大値に揃える。
  // Webフォントの読み込みが終わると文字幅が変わるため、その時点で測り直す。
  // 日本語のWebフォントは文字の範囲ごとに分かれていて、その範囲の文字が画面に出た時点で
  // 追加で読み込まれるので、最初の1回（ready）だけでなく読み込みが終わるたびに測り直す
  const [fontsLoadedTick, setFontsLoadedTick] = useState(0);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let cancelled = false;
    const bump = () => {
      if (!cancelled) setFontsLoadedTick((tick) => tick + 1);
    };
    fonts.ready.then(bump);
    fonts.addEventListener('loadingdone', bump);
    return () => {
      cancelled = true;
      fonts.removeEventListener('loadingdone', bump);
    };
  }, []);

  // 省スペース表示: オンなら列を揃えず、子を親カードのすぐ右に置く（横位置を枝ごとに決める）
  const compactBranchLayout = useAppStore((state) => state.compactBranchLayout);

  const desiredCardWidths = useMemo(
    () => (root ? estimateTreeCardWidths(root) : {}),
    // fontsLoadedTick はフォント読み込み後の再計測用
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [root, fontsLoadedTick],
  );

  // 選択中のカードは右へ広がってペン・削除ボタンを置く（TaskNodeCard）。広がった分だけ
  // 右側の列をずらし、そのカードから子へ伸びる接続線が隠れないようにする
  const selectedCardExtra = useMemo<Record<string, number> | undefined>(() => {
    if (!root || !lastSelectedId || activeSelectionMode) return undefined;
    return { [lastSelectedId]: selectedCardExtraWidth(lastSelectedId === root.id) };
  }, [root, lastSelectedId, activeSelectionMode]);

  // ノート・詳細メモを表示しているカードだけ幅の上限を広げ、長い文章を少し多く入れる
  // （選択していなくても広げる）
  const longBodyMaxWidths = useMemo(() => {
    const widths: Record<string, number> = {};
    if (!root) return widths;
    const visit = (node: TaskNode) => {
      if (node.cardBody !== 'memo') {
        widths[node.id] = TREE_LAYOUT_CONFIG.cardWidth + LONG_BODY_EXTRA_WIDTH;
      }
      node.children.forEach(visit);
    };
    root.children.forEach(visit);
    return widths;
  }, [root]);

  const layout = useMemo(() => {
    if (!root) return null;
    return computeTreeLayout(
      root,
      collapsedSet,
      nodeHeights,
      TREE_LAYOUT_CONFIG,
      desiredCardWidths,
      // カードは常に中身の幅まで縮める（右端はカードごとに揃わない）
      {
        perNodeWidth: true,
        extraWidths: selectedCardExtra,
        branchRelativeX: compactBranchLayout,
        maxWidths: longBodyMaxWidths,
        // ルートは枝の偏りに関係なく常に全体の高さの真ん中に置く
        centerRoot: true,
      },
    );
  }, [
    longBodyMaxWidths,
    root,
    collapsedSet,
    nodeHeights,
    desiredCardWidths,
    compactBranchLayout,
    selectedCardExtra,
  ]);

  // ── ノードの開閉に伴う「現れる/消える」アニメーション
  const { exitingNodes, enteringNodes } = useTreeExpandAnimation(
    layout,
    parentOf,
    EXIT_TRANSITION_MS,
  );

  if (!project || !root || !projectId) {
    return <ProjectMissingView onBackToDashboard={goToDashboard} />;
  }

  return (
    <div
      className="flex flex-col h-full overflow-hidden"
      style={{ background: 'var(--bg-base)' }}
    >
      {/* ── 共通ヘッダー */}
      <Header
        onLogoClick={goToDashboard}
        breadcrumbsSlot={
          <Breadcrumb
            items={breadcrumbItems}
            onNavigate={(path) => navigateToPath(path)}
          />
        }
      />

      {/* ── 右側スライドインパネル */}
      <RightDrawerPanel />

      {/* ── 操作ガイド */}
      <div
        className="flex items-center gap-4 px-6 py-1.5 text-xs flex-shrink-0"
        style={{
          borderBottom: '1px solid var(--border)',
          color: 'var(--text-muted)',
        }}
      >
        <span>💡 ヒント:</span>
        <span>
          <kbd
            style={{
              background: 'var(--bg-elevated)',
              padding: '1px 5px',
              borderRadius: 4,
              fontSize: 11,
            }}
          >
            Enter
          </kbd>{' '}
          子タスク追加
        </span>
        <span>
          <kbd
            style={{
              background: 'var(--bg-elevated)',
              padding: '1px 5px',
              borderRadius: 4,
              fontSize: 11,
            }}
          >
            Tab
          </kbd>{' '}
          兄弟タスク追加
        </span>
        <span>
          ダブルクリックで書いてあるタイトル・メモを編集 / ペンボタンで概要メモの追加も / カードをドラッグで並び替え /
          背景をドラッグで画面移動
        </span>
      </div>

      {/* ── 枠線の色の意味（期限グラデーション・優先タスクは初見だと分かりにくいため） */}
      <div
        className="flex items-center gap-4 px-6 py-1.5 text-xs flex-shrink-0"
        style={{
          borderBottom: '1px solid var(--border)',
          color: 'var(--text-muted)',
        }}
      >
        <span>🎨 枠線の色:</span>
        <span className="flex items-center" style={{ gap: 6 }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: 'linear-gradient(90deg, hsl(48, 85%, 55%), hsl(26, 85%, 55%))',
            }}
          />
          期限が近い（7日以内、黄→橙）
        </span>
        <span className="flex items-center" style={{ gap: 6 }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: 'hsl(350, 88%, 46%)',
            }}
          />
          期限切れ
        </span>
        <span className="flex items-center" style={{ gap: 6 }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: '#16a34a',
            }}
          />
          優先タスクに登録済み
        </span>
      </div>

      {/* ── ツリービュー本体（縦横スクロール＋画面比率変更＋ドラッグでパン） */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-auto"
        style={{ position: 'relative' }}
      >
        <div
          style={{
            position: 'relative',
            width: ((layout?.width ?? 0) + CANVAS_PADDING * 2) * canvasZoom + DRAWER_RESERVED_WIDTH,
            height: ((layout?.height ?? 0) + CANVAS_PADDING * 2) * canvasZoom,
          }}
        >
          <div
              onMouseDown={handleCanvasMouseDown}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: (layout?.width ?? 0) + CANVAS_PADDING * 2 + DRAWER_RESERVED_WIDTH / canvasZoom,
                height: (layout?.height ?? 0) + CANVAS_PADDING * 2,
                // ツリー内の文字は BIZ UDPゴシック（src/utils/cardTypography.ts）
                fontFamily: TREE_FONT_FAMILY,
                // transform: scale() は等倍で描いた文字を後から縮小するため、縮小時に
                // 文字がにじむ。CSS zoom はその倍率でレイアウト・フォント描画をやり直す
                // ので、どの倍率でも文字がくっきり表示される。子孫要素の
                // getBoundingClientRect() はtransform時と同じく「画面上の見た目の値」を
                // 返すため、接続線等の「実測値 ÷ zoom」の座標計算はそのまま使える
                zoom: canvasZoom,
                cursor: isPanning ? 'grabbing' : 'grab',
                userSelect: isPanning ? 'none' : undefined,
              }}
            >
              <ConnectionsOverlay
                columns={columns}
                zoom={canvasZoom}
                layout={layout}
              />

              {/* ゲスト向け誘導ガイド:「操作方法」ノードの真下に吹き出しを1つ出し、
                  点線で今回の操作対象を指し示す(詳細はプロジェクトの記憶参照) */}
              {nodeGuideActive && tutorialNode && guideTargetId && guideBubbleText && (
                <GuideConnector
                  anchorNodeId={tutorialNode.id}
                  targetNodeId={guideTargetId}
                  targetAnchor={guideTargetAnchor}
                  text={guideBubbleText}
                  zoom={canvasZoom}
                />
              )}

              {/* ルートノードカード */}
              <div
                style={{
                  position: 'absolute',
                  left: CANVAS_PADDING,
                  top: CANVAS_PADDING,
                  width: ROOT_WIDTH,
                  transform: `translate(${layout?.positions.get(root.id)?.x ?? 0}px, ${layout?.positions.get(root.id)?.y ?? 0}px)`,
                  transition: 'transform 220ms ease',
                }}
              >
                <TaskNodeCard
                  node={root}
                  isSelected={
                    selectedPath[selectedPath.length - 1] === root.id
                  }
                  isRoot
                  accentColor={accentColor}
                  onClick={() => selectNode(root.id)}
                  onToggleComplete={() => toggleComplete(project.id, root.id)}
                  onChangeCompletedAt={(date) =>
                    updateNodeCompletedAt(project.id, root.id, date)
                  }
                  onUpdateTitle={(title) =>
                    updateNodeTitle(project.id, root.id, title)
                  }
                  onUpdateMemo={(memo) =>
                    updateNodeMemo(project.id, root.id, memo)
                  }
                  onUpdateNote={(note) => updateNodeNote(project.id, root.id, note)}
                  onUpdateDetailMemo={(detailMemo) =>
                    updateNodeDetailMemo(project.id, root.id, detailMemo)
                  }
                  onToggleCardBody={(body) => toggleNodeCardBody(project.id, root.id, body)}
                  onAddChild={() => openChildModal(root.id)}
                  onAddSibling={() => {
                    // rootには兄弟なし
                  }}
                  onDelete={() => {
                    // rootは削除不可
                  }}
                  parentId={null}
                  dragIndex={0}
                  onDragOver={() => {
                    // TaskNodeCard側の型に合わせた no-op
                  }}
                  onDrop={(draggedData: DraggedNodeData) => {
                    if (draggedData.id === root.id) return;

                    // ルートにドロップした場合は常にルートの子になる
                    moveNode(project.id, draggedData.id, root.id);
                  }}
                  selectionMode={activeSelectionMode ?? undefined}
                  isSelectedInMode={isNodeSelectedInActiveMode(root.id)}
                  onToggleSelection={() => toggleNodeSelectionInActiveMode(root.id)}
                  onPasteDrop={() => pasteCopiedNodesInto(project.id, root.id)}
                />
              </div>

              {/* 各ノードカード（実測レイアウトによる絶対配置） */}
              {columns.flatMap((column) =>
                column.nodes.map((node, nodeIndex) => {
                  const pos = layout?.positions.get(node.id);
                  if (!pos) return null;

                  // 新規出現中のノードは、最終位置ではなく親の出発位置から描画する
                  const renderPos = enteringNodes.get(node.id) ?? pos;

                  return (
                    <div
                      key={node.id}
                      style={{
                        position: 'absolute',
                        left: CANVAS_PADDING,
                        top: CANVAS_PADDING,
                        width: pos.width,
                        transform: `translate(${renderPos.x}px, ${renderPos.y}px)`,
                        transition: 'transform 220ms ease',
                      }}
                    >
                      <TaskNodeCard
                        node={node}
                        isSelected={
                          selectedPath[selectedPath.length - 1] === node.id
                        }
                        accentColor={accentColor}
                        onClick={() => selectNode(node.id)}
                        isExpanded={isNodeExpanded(node, collapsedSet)}
                        // 分岐（子が複数）していない開閉は見た目がほぼ変わらないため、
                        // 分岐しているノードだけ開閉ボタンを出す（Combo-LABと同じ仕様）
                        onToggleExpand={
                          node.children.length > 1
                            ? () => toggleNodeExpanded(node.id)
                            : undefined
                        }
                        onToggleComplete={() =>
                          toggleComplete(project.id, node.id)
                        }
                        onChangeCompletedAt={(date) =>
                          updateNodeCompletedAt(project.id, node.id, date)
                        }
                        onToggleOnHold={() => toggleNodeOnHold(project.id, node.id)}
                        isOnHoldInherited={heldByAncestorIds.has(node.id)}
                        isOnHoldAuto={autoHeldIds.has(node.id)}
                        onUpdateTitle={(title) =>
                          updateNodeTitle(project.id, node.id, title)
                        }
                        onUpdateMemo={(memo) =>
                          updateNodeMemo(project.id, node.id, memo)
                        }
                        onUpdateNote={(note) => updateNodeNote(project.id, node.id, note)}
                        onUpdateDetailMemo={(detailMemo) =>
                          updateNodeDetailMemo(project.id, node.id, detailMemo)
                        }
                        onToggleCardBody={(body) => toggleNodeCardBody(project.id, node.id, body)}
                        onAddChild={() => openChildModal(node.id)}
                        onAddSibling={() => openSiblingModal(node.id)}
                        onDelete={() => setNodePendingDelete(node)}
                        parentId={column.parentId}
                        dragIndex={nodeIndex}
                        onDragOver={() => {
                          // TaskNodeCard側の型に合わせた no-op
                        }}
                        onDrop={(draggedData: DraggedNodeData) => {
                          if (draggedData.id === node.id) return;

                          // カードの上へのドロップは常に「子タスク」として追加
                          moveNode(project.id, draggedData.id, node.id);
                        }}
                        isGuideTarget={node.id === guideTargetId}
                        selectionMode={activeSelectionMode ?? undefined}
                        isSelectedInMode={isNodeSelectedInActiveMode(node.id)}
                        onToggleSelection={() => toggleNodeSelectionInActiveMode(node.id)}
                        onPasteDrop={() => pasteCopiedNodesInto(project.id, node.id)}
                      />
                    </div>
                  );
                }),
              )}

              {/* 閉じられて消えていくノード（閉じた親ノードの位置に吸い込まれながらフェードアウト） */}
              {Array.from(exitingNodes.entries())
                .filter(([id]) => !layout?.positions.has(id))
                .map(([id, pos]) => {
                  const node = findNode(root, id);
                  if (!node) return null;

                  return (
                    <div
                      key={id}
                      style={{
                        position: 'absolute',
                        left: CANVAS_PADDING,
                        top: CANVAS_PADDING,
                        width: pos.width,
                        transform: `translate(${pos.x}px, ${pos.y}px)`,
                        transition: `transform ${EXIT_TRANSITION_MS}ms ease, opacity ${EXIT_TRANSITION_MS}ms ease`,
                        opacity: 0,
                        pointerEvents: 'none',
                      }}
                    >
                      <TaskNodeCard
                        node={node}
                        isSelected={false}
                        accentColor={accentColor}
                        onClick={() => {
                          // フェードアウト中は操作不可
                        }}
                        onToggleComplete={() => {
                          // フェードアウト中は操作不可
                        }}
                        onChangeCompletedAt={() => {
                          // フェードアウト中は操作不可（日付の見た目だけ残す）
                        }}
                        onUpdateTitle={() => {
                          // フェードアウト中は操作不可
                        }}
                        onUpdateMemo={() => {
                          // フェードアウト中は操作不可
                        }}
                        onAddChild={() => {
                          // フェードアウト中は操作不可
                        }}
                        onAddSibling={() => {
                          // フェードアウト中は操作不可
                        }}
                        onDelete={() => {
                          // フェードアウト中は操作不可
                        }}
                        parentId={null}
                        dragIndex={0}
                        onDragOver={() => {
                          // フェードアウト中は操作不可
                        }}
                        onDrop={() => {
                          // フェードアウト中は操作不可
                        }}
                      />
                    </div>
                  );
                })}

              {/* 兄弟間ドロップゾーン（実測レイアウトによる絶対配置） */}
              {layout?.dropZones.map((dropZone) => (
                <div
                  key={dropZone.key}
                  data-drop-zone
                  style={{
                    position: 'absolute',
                    left: CANVAS_PADDING + dropZone.x,
                    top: CANVAS_PADDING + dropZone.y,
                    width: dropZone.width,
                    height: DROP_ZONE_HEIGHT,
                  }}
                >
                  <DropZone
                    accentColor={accentColor}
                    onDrop={(data) => {
                      if (data.id === dropZone.parentId) return;

                      moveNode(
                        project.id,
                        data.id,
                        dropZone.parentId,
                        dropZone.insertIndex,
                      );
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
      </div>

      {/* ── 画面比率（ズーム）バー: 画面右下に常に固定表示する。
          z-indexはツリーのカード(10)より上、タスク追加モーダル(50)・ヘッダーのポップアップ
          (59〜)・タスク集中パネル(700)より下にする（パネルを開いている間はその下に隠れる） */}
      <div
        style={{
          position: 'fixed',
          right: 16,
          bottom: 16,
          zIndex: 40,
        }}
      >
        <ZoomBar zoom={zoom} onChange={setZoom} />
      </div>

      {/* ── タスク追加モーダル */}
      {modal.open && (
        <NewTaskModal
          mode={modal.mode}
          onConfirm={handleModalConfirm}
          onClose={closeModal}
          defaultTitle={
            guidedModalKind === 'child'
              ? '子タスク作成'
              : guidedModalKind === 'sibling'
                ? '兄弟タスク作成'
                : undefined
          }
          defaultMemo={
            guidedModalKind === 'child'
              ? '子タスクを追加すると、木が下に深くなります'
              : guidedModalKind === 'sibling'
                ? '兄弟タスクを追加すると、木が横に広がります'
                : undefined
          }
          guideHintText={
            guidedModalKind ? '入力できたら「追加する」を押しましょう' : undefined
          }
        />
      )}

      {/* ── タスク削除の確認 */}
      <ConfirmDialog
        isOpen={nodePendingDelete !== null}
        title="タスクを削除"
        message={`「${nodePendingDelete?.title ?? ''}」を削除しますか？\n子タスクもすべて削除されます。`}
        confirmLabel="削除する"
        onConfirm={() => {
          if (nodePendingDelete) deleteNode(project.id, nodePendingDelete.id);
          setNodePendingDelete(null);
        }}
        onCancel={() => setNodePendingDelete(null)}
      />

      {/* ── 誘導完了後の締めのメッセージ */}
      {showGuideClosingMessage && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            display: 'grid',
            placeItems: 'center',
            padding: 18,
            background: 'rgba(2, 6, 23, 0.76)',
            backdropFilter: 'blur(10px)',
          }}
          onMouseDown={() => setShowGuideClosingMessage(false)}
          role="presentation"
        >
          <div
            style={{
              width: 'min(360px, 100%)',
              borderRadius: 22,
              border: '1px solid var(--border)',
              background: 'var(--bg-elevated)',
              boxShadow: '0 24px 90px rgba(0, 0, 0, 0.55)',
              padding: '24px 22px',
              textAlign: 'center',
            }}
            role="dialog"
            aria-modal="true"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div style={{ fontSize: 28, lineHeight: 1 }}>🌱</div>
            <h2
              style={{
                margin: '12px 0 0',
                fontSize: 16,
                fontWeight: 900,
                color: 'var(--text-primary)',
              }}
            >
              基本操作は以上です
            </h2>
            <p
              style={{
                margin: '10px 0 0',
                fontSize: 12.5,
                lineHeight: 1.7,
                color: 'var(--text-secondary)',
              }}
            >
              画面右側のドロワーを使うと、期限の管理や優先タスクの一覧表示もできます。この画面ではサンプルの内容を自由に編集できるので、ぜひ触ってみてください。
            </p>
            <button
              type="button"
              style={{
                marginTop: 18,
                padding: '10px 24px',
                borderRadius: 999,
                border: 'none',
                background: 'var(--accent)',
                color: '#fff',
                fontSize: 13,
                fontWeight: 800,
                cursor: 'pointer',
              }}
              onClick={() => setShowGuideClosingMessage(false)}
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// プロジェクトが見つからない場合のフォールバック表示
// ────────────────────────────────────────────────────────────

function ProjectMissingView({
  onBackToDashboard,
}: {
  onBackToDashboard: () => void;
}) {
  return (
    <div
      className="flex flex-col h-full overflow-hidden"
      style={{ background: 'var(--bg-base)' }}
    >
      <Header onLogoClick={onBackToDashboard} />

      <RightDrawerPanel />

      <main
        className="flex-1 flex items-center justify-center"
        style={{ color: 'var(--text-main)' }}
      >
        <div
          style={{
            width: 'min(420px, calc(100vw - 32px))',
            border: '1px solid var(--border)',
            borderRadius: 18,
            padding: 24,
            background: 'var(--bg-elevated)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 38, marginBottom: 12 }}>📂</div>

          <h2
            style={{
              margin: 0,
              fontSize: 18,
              fontWeight: 800,
              color: 'var(--text-main)',
            }}
          >
            プロジェクトが見つかりません
          </h2>

          <p
            style={{
              margin: '10px 0 18px',
              color: 'var(--text-muted)',
              fontSize: 13,
              lineHeight: 1.7,
            }}
          >
            選択中のプロジェクトが削除されたか、保存データとの整合性が崩れている可能性があります。
          </p>

          <button
            type="button"
            onClick={onBackToDashboard}
            style={{
              height: 36,
              padding: '0 14px',
              borderRadius: 11,
              border: '1px solid rgba(59, 130, 246, 0.42)',
              background: 'rgba(37, 99, 235, 0.18)',
              color: '#bfdbfe',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 800,
            }}
          >
            プロジェクト一覧へ戻る
          </button>
        </div>
      </main>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// ドロップゾーン: カードの間に配置し、兄弟タスクとしてドロップできる領域
// ────────────────────────────────────────────────────────────

function DropZone({
  accentColor,
  onDrop,
}: {
  accentColor: string;
  onDrop: (data: DraggedNodeData) => void;
}) {
  const [isOver, setIsOver] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        setIsOver(true);
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setIsOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setIsOver(false);

        try {
          const rawData = event.dataTransfer.getData('application/json');
          const parsedData = JSON.parse(rawData) as Partial<DraggedNodeData>;

          if (parsedData && typeof parsedData.id === 'string') {
            onDrop({
              id: parsedData.id,
              parentId:
                typeof parsedData.parentId === 'string'
                  ? parsedData.parentId
                  : null,
              index:
                typeof parsedData.index === 'number'
                  ? parsedData.index
                  : 0,
            });
          }
        } catch (error) {
          console.error('Drop error', error);
        }
      }}
      className="flex-shrink-0 flex items-center justify-center transition-all duration-150"
      style={{
        height: 24,
        width: '100%',
        position: 'relative',
        zIndex: 20,
      }}
    >
      <div
        className="w-full rounded-full transition-all duration-150 pointer-events-none"
        style={{
          height: isOver ? 3.2 : 0,
          background: accentColor,
          boxShadow: isOver ? `0 0 8px ${accentColor}` : 'none',
        }}
      />
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// 画面比率（ズーム）バー: PowerPointなどの下部ズームバーに相当
// ────────────────────────────────────────────────────────────

/** ズーム値を許容範囲に収め、小数第2位で丸める（浮動小数の誤差で 0.30000004 等にならないように） */
function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function ZoomBar({
  zoom,
  onChange,
}: {
  zoom: number;
  onChange: (zoom: number) => void;
}) {
  const clamp = clampZoom;

  return (
    <div
      className="flex-shrink-0 flex items-center gap-2"
      style={{
        height: 32,
        padding: '0 10px',
        borderRadius: 11,
        background: 'rgba(15, 23, 42, 0.85)',
        border: '1px solid rgba(148, 163, 184, 0.2)',
      }}
    >
      <button
        type="button"
        onClick={() => onChange(clamp(zoom - ZOOM_STEP))}
        className="flex-shrink-0 flex items-center justify-center"
        style={{
          width: 18,
          height: 18,
          borderRadius: '50%',
          border: '1px solid rgba(148, 163, 184, 0.3)',
          background: 'transparent',
          color: '#e5e7eb',
          cursor: 'pointer',
          fontSize: 13,
          lineHeight: 1,
        }}
        title="縮小"
      >
        −
      </button>

      <input
        type="range"
        min={MIN_ZOOM}
        max={MAX_ZOOM}
        step={0.05}
        value={zoom}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
        style={{ width: 80, cursor: 'pointer' }}
      />

      <button
        type="button"
        onClick={() => onChange(clamp(zoom + ZOOM_STEP))}
        className="flex-shrink-0 flex items-center justify-center"
        style={{
          width: 18,
          height: 18,
          borderRadius: '50%',
          border: '1px solid rgba(148, 163, 184, 0.3)',
          background: 'transparent',
          color: '#e5e7eb',
          cursor: 'pointer',
          fontSize: 13,
          lineHeight: 1,
        }}
        title="拡大"
      >
        ＋
      </button>

      <button
        type="button"
        onClick={() => onChange(1)}
        style={{
          minWidth: 34,
          textAlign: 'center',
          fontSize: 12,
          fontWeight: 700,
          color: '#94a3b8',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
        }}
        title="100%に戻す"
      >
        {Math.round(zoom * 100)}%
      </button>
    </div>
  );
}
