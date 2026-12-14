import { describe, expect, it } from 'vitest';
import { countChecklist, parseDetailLines, toggleChecklistLine } from './checklist';

describe('詳細メモの手順チェックリスト', () => {
  const memo = ['条件: 25℃', '[x] 準備する', '[ ] 測定する', '', '[ ]記録する', '補足', '[X] 片付ける'].join('\n');

  it('行頭の [ ] / [x] を手順として読み、番号は普通の文章を挟むと数え直す', () => {
    const lines = parseDetailLines(memo);
    const checks = lines.filter((line) => line.kind === 'check');
    expect(checks.map((line) => [line.number, line.checked, line.text])).toEqual([
      [1, true, '準備する'],
      [2, false, '測定する'],
      [3, false, '記録する'],
      [1, true, '片付ける'],
    ]);
    expect(lines[0]).toEqual({ kind: 'text', text: '条件: 25℃', lineIndex: 0 });
  });

  it('チェックを切り替えると、その行の記号だけが書き換わる', () => {
    const toggled = toggleChecklistLine(memo, 2);
    expect(toggled.split('\n')[2]).toBe('[x] 測定する');
    expect(toggleChecklistLine(toggled, 2)).toBe(memo);
    // 手順でない行は変えない
    expect(toggleChecklistLine(memo, 0)).toBe(memo);
  });

  it('手順の数と完了数を数える', () => {
    expect(countChecklist(memo)).toEqual({ done: 2, total: 4 });
    expect(countChecklist('手順なし')).toEqual({ done: 0, total: 0 });
  });
});
