// src/components/CompletedDateChip.tsx
// 完了済みカードのタイトル行の右端に出す達成日（例:「✓ 12/9」）と、押すと開く
// 月表示のカレンダー。チェックを入れた時点で今日の日付で完了し、日付が違う場合は
// ここから後で選び直す（チェックのたびにカレンダーを出すと手間が増えるため）。
//
// カレンダーはdocument.bodyへポータルで描画する。ツリーはCSS zoomで拡縮され、
// カード同士の重なり順もあるため、カードの中に置くとズームで大きさが変わったり
// 隣のカードに隠れたりするため。

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { formatDueDateShort } from '../utils/dueDate';
import { cardFontPx } from '../utils/cardTypography';
import { toDateKey, todayDateKey } from '../store';

const WEEK_DAYS = ['日', '月', '火', '水', '木', '金', '土'];
const POPOVER_WIDTH = 224;
/** 画面端にぴったり付かないための余白 */
const VIEWPORT_MARGIN = 8;

/** チップの文字（「✓ 」+ 日付）。カード幅の見積もり(nodeCardWidth.ts)も同じ文字で測っている。
 * 達成日の記録が無い完了済みタスク（日付機能より前に完了したもの等）は「未設定」と出し、
 * そこから後で日付を入れられるようにする */
function completedDateChipLabel(completedAt: string | null): string {
  return completedAt ? `✓ ${formatDueDateShort(completedAt)}` : '✓ 未設定';
}

export function CompletedDateChip({
  completedAt,
  accentColor,
  onChange,
}: {
  completedAt: string | null;
  accentColor: string;
  onChange: (date: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={chipRef}
        type="button"
        className="flex-shrink-0"
        style={{
          marginTop: 1.5,
          padding: '0 3px',
          borderRadius: 4,
          // ツリーのカード内に置くので、カードの文字と同じく縮小分を割り戻す
          fontSize: cardFontPx(10),
          lineHeight: `${cardFontPx(13)}px`,
          fontWeight: 500,
          color: completedAt ? 'var(--text-secondary)' : 'var(--text-muted)',
          background: isOpen ? 'var(--bg-elevated)' : 'transparent',
          border: 'none',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'var(--bg-elevated)';
        }}
        onMouseLeave={(e) => {
          if (!isOpen) e.currentTarget.style.background = 'transparent';
        }}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((open) => !open);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        title={completedAt ? '達成日を変更' : '達成日を設定'}
        aria-label={`達成日 ${completedAt ?? '未設定'}（クリックで変更）`}
      >
        {completedDateChipLabel(completedAt)}
      </button>

      {isOpen &&
        createPortal(
          <CalendarPopover
            anchorRef={chipRef}
            value={completedAt}
            accentColor={accentColor}
            onSelect={(date) => {
              onChange(date);
              setIsOpen(false);
            }}
            onClose={() => setIsOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}

function CalendarPopover({
  anchorRef,
  value,
  accentColor,
  onSelect,
  onClose,
}: {
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  value: string | null;
  accentColor: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [displayMonth, setDisplayMonth] = useState(() => {
    // 未設定なら今月を開く
    if (!value) return new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const [year, month] = value.split('-').map(Number);
    return new Date(year, (month || 1) - 1, 1);
  });

  // チップの真下に出す。下に入りきらなければ上に、右端からはみ出すなら左へずらす
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;
    if (!anchor || !popover) return;
    const anchorRect = anchor.getBoundingClientRect();
    const height = popover.offsetHeight;
    let top = anchorRect.bottom + 4;
    if (top + height > window.innerHeight - VIEWPORT_MARGIN) {
      top = Math.max(VIEWPORT_MARGIN, anchorRect.top - 4 - height);
    }
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, anchorRect.left),
      window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN,
    );
    setPosition({ left, top });
  }, [anchorRef, displayMonth]);

  // 外側クリック・Esc・スクロール（ズーム・パン含む）で閉じる。スクロールで閉じるのは、
  // 固定位置のカレンダーだけが残ってチップから離れてしまうのを防ぐため
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const handleScroll = (event: Event) => {
      if (popoverRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    window.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [anchorRef, onClose]);

  const today = todayDateKey();
  const cells = useMemo(() => {
    const year = displayMonth.getFullYear();
    const month = displayMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const result: (string | null)[] = Array(firstDay).fill(null);
    for (let day = 1; day <= daysInMonth; day += 1) {
      result.push(toDateKey(new Date(year, month, day)));
    }
    return result;
  }, [displayMonth]);

  const moveMonth = (delta: number) =>
    setDisplayMonth(
      (current) => new Date(current.getFullYear(), current.getMonth() + delta, 1),
    );

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="達成日を選択"
      style={{
        position: 'fixed',
        left: position?.left ?? -9999,
        top: position?.top ?? -9999,
        width: POPOVER_WIDTH,
        padding: 10,
        borderRadius: 10,
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-hover)',
        boxShadow: '0 8px 28px rgba(0,0,0,0.45)',
        zIndex: 1000,
        fontSize: 12,
        color: 'var(--text-primary)',
        userSelect: 'none',
      }}
      // ポータル内のイベントもReact上はカードへバブリングするため、カードの選択・
      // ダブルクリック編集・ドラッグが反応しないようここで止める
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="flex items-center justify-between"
        style={{ marginBottom: 6, fontWeight: 600 }}
      >
        <button type="button" style={navButtonStyle} onClick={() => moveMonth(-1)} aria-label="前の月">
          ‹
        </button>
        <span>
          {displayMonth.getFullYear()}年{displayMonth.getMonth() + 1}月
        </span>
        <button type="button" style={navButtonStyle} onClick={() => moveMonth(1)} aria-label="次の月">
          ›
        </button>
      </div>

      <div style={gridStyle}>
        {WEEK_DAYS.map((label, index) => (
          <div
            key={label}
            style={{
              textAlign: 'center',
              fontSize: 10,
              color: index === 0 ? '#f87171' : index === 6 ? '#60a5fa' : 'var(--text-secondary)',
              paddingBottom: 2,
            }}
          >
            {label}
          </div>
        ))}
        {cells.map((date, index) => {
          if (!date) return <div key={`empty-${index}`} />;
          const isSelected = date === value;
          const isToday = date === today;
          return (
            <button
              key={date}
              type="button"
              style={{
                height: 26,
                borderRadius: 6,
                border: isToday && !isSelected ? `1px solid ${accentColor}` : '1px solid transparent',
                background: isSelected ? accentColor : 'transparent',
                color: isSelected ? '#fff' : 'var(--text-primary)',
                fontWeight: isSelected || isToday ? 700 : 400,
                fontSize: 12,
                cursor: 'pointer',
              }}
              onMouseEnter={(e) => {
                if (!isSelected) e.currentTarget.style.background = 'var(--bg-elevated)';
              }}
              onMouseLeave={(e) => {
                if (!isSelected) e.currentTarget.style.background = 'transparent';
              }}
              onClick={() => onSelect(date)}
            >
              {Number(date.slice(8))}
            </button>
          );
        })}
      </div>

      <div className="flex justify-end" style={{ marginTop: 6 }}>
        <button
          type="button"
          style={{ ...navButtonStyle, width: 'auto', padding: '2px 8px', fontSize: 11 }}
          onClick={() => onSelect(today)}
        >
          今日にする
        </button>
      </div>
    </div>
  );
}

const navButtonStyle: CSSProperties = {
  width: 24,
  height: 24,
  borderRadius: 6,
  border: '1px solid var(--border)',
  background: 'var(--bg-elevated)',
  color: 'var(--text-primary)',
  cursor: 'pointer',
  lineHeight: 1,
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(7, 1fr)',
  gap: 2,
};
