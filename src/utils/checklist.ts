// src/utils/checklist.ts
// 詳細メモの中に書いた手順のチェックリストを読み書きする。
//
// 行頭（空白は無視）に「[ ]」（未完了）か「[x]」（完了）を書いた行を手順とみなす。
// カードやタスクパネルでは、その行を番号付きのチェックボックスとして表示し、
// クリックで「[ ]」⇔「[x]」を書き換える。番号は手順の行が続く間だけ数え、
// 手順ではない行（普通の文章）を挟むと1から数え直す。空行は数え直さない。
// 手順のチェックはタスクの進捗率には反映しない（カードに「2/5」のように数だけ出す）。

const CHECK_LINE = /^(\s*)\[([ xX])\][ \t]?(.*)$/;

export type DetailLine =
  | { kind: 'text'; text: string; lineIndex: number }
  | { kind: 'check'; text: string; checked: boolean; number: number; lineIndex: number };

/** 詳細メモを1行ずつ「普通の文章」か「手順」に分ける */
export function parseDetailLines(text: string): DetailLine[] {
  let number = 0;
  return text.split('\n').map((line, lineIndex) => {
    const match = CHECK_LINE.exec(line);
    if (!match) {
      if (line.trim() !== '') number = 0;
      return { kind: 'text', text: line, lineIndex };
    }
    number += 1;
    return {
      kind: 'check',
      text: match[3],
      checked: match[2] !== ' ',
      number,
      lineIndex,
    };
  });
}

/** 指定した行の手順のチェックを切り替えた詳細メモを返す（手順の行でなければそのまま） */
export function toggleChecklistLine(text: string, lineIndex: number): string {
  const lines = text.split('\n');
  const match = CHECK_LINE.exec(lines[lineIndex] ?? '');
  if (!match) return text;
  const [, indent, mark, rest] = match;
  const nextMark = mark === ' ' ? 'x' : ' ';
  lines[lineIndex] = `${indent}[${nextMark}] ${rest}`;
  return lines.join('\n');
}

/** 手順の数と、そのうち完了した数 */
export function countChecklist(text: string): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const line of parseDetailLines(text)) {
    if (line.kind !== 'check') continue;
    total += 1;
    if (line.checked) done += 1;
  }
  return { done, total };
}
