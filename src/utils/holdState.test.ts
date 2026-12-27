import { describe, expect, it } from 'vitest';
import type { TaskNode } from '../types';
import { collectAutoHeldIds } from './holdState';

const node = (
  id: string,
  children: TaskNode[] = [],
  state: { completed?: boolean; isOnHold?: boolean } = {},
): TaskNode =>
  ({
    id,
    title: id,
    children,
    completed: state.completed ?? false,
    isOnHold: state.isOnHold ?? false,
  }) as TaskNode;

describe('collectAutoHeldIds', () => {
  it('残っている未完了の子がすべて保留なら親も保留扱い（完了済みの子は数えない）', () => {
    const root = node('root', [
      node('a', [node('a1', [], { completed: true }), node('a2', [], { isOnHold: true })]),
      node('b', [node('b1', [], { isOnHold: true }), node('b2')]),
    ]);
    const ids = collectAutoHeldIds(root);
    expect(ids.has('a')).toBe(true);
    expect(ids.has('b')).toBe(false);
  });

  it('条件を満たす限り上へ伝わるが、ルートと完了済みは対象外', () => {
    const root = node('root', [
      node('a', [node('a1', [node('x', [], { isOnHold: true })])]),
      node('done', [node('y', [], { isOnHold: true })], { completed: true }),
    ]);
    const ids = collectAutoHeldIds(root);
    expect([...ids].sort()).toEqual(['a', 'a1']);
  });

  it('子がすべて完了済み、または子が無いノードは保留扱いにしない', () => {
    const root = node('root', [node('a', [node('a1', [], { completed: true })]), node('b')]);
    expect(collectAutoHeldIds(root).size).toBe(0);
  });
});
