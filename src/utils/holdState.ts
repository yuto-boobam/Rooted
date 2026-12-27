// src/utils/holdState.ts
// 「子から自動で保留扱いになる」ノードを求める。
//
// 未完了の子がすべて保留（自分で保留にした子か、同じく自動で保留扱いになった子）なら、
// その親も「⏸ 保留」と表示する。進められる子が1つも無い＝親も止まっている、という意味。
// 親の保留フラグ（isOnHold）は書き換えない表示だけのものなので、子の保留を解除したり、
// 未完了の子を足したりすると自動で消える。条件を満たす限り上の階層へも伝わるが、
// ルートは保留ボタンを持たないので対象外。完了済みのノードも対象外。

import type { TaskNode } from '../types';

/** 自分の保留フラグは立っていないが、未完了の子がすべて保留のため保留扱いになるノードのID */
export function collectAutoHeldIds(root: TaskNode): Set<string> {
  const ids = new Set<string>();

  // 戻り値: このノードが（自分の保留フラグか、子からの自動で）保留扱いかどうか
  const visit = (node: TaskNode, isRoot: boolean): boolean => {
    // 子は完了済みでも訪れる（その下の未完了のノードも判定するため）
    const childHeld = node.children.map((child) => visit(child, false));
    if (node.completed) return false;
    if (node.isOnHold) return true;
    if (isRoot) return false;

    const incomplete = node.children.filter((child) => !child.completed);
    const allHeld =
      incomplete.length > 0 &&
      node.children.every((child, index) => child.completed || childHeld[index]);
    if (allHeld) ids.add(node.id);
    return allHeld;
  };

  visit(root, true);
  return ids;
}
