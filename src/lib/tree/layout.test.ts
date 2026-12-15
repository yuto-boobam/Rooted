import { describe, expect, it } from 'vitest';
import { computeTreeLayout } from './layout';
import type { TreeLayoutConfig, TreeNodeLike } from './types';

type Node = TreeNodeLike & { id: string; children: Node[] };

const node = (id: string, children: Node[] = []): Node => ({ id, children });

const CONFIG: TreeLayoutConfig = {
  cardWidth: 200,
  rootWidth: 150,
  gapX: 40,
  dropZoneHeight: 10,
  defaultNodeHeight: 50,
  defaultRootHeight: 80,
};

describe('computeTreeLayout', () => {
  it('ルート単体（子なし）は原点に配置され、既定の高さ・幅を使う', () => {
    const root = node('root');

    const layout = computeTreeLayout(root, new Set(), {}, CONFIG);

    expect(layout.positions.get('root')).toEqual({
      x: 0,
      y: 0,
      height: CONFIG.defaultRootHeight,
      width: CONFIG.rootWidth,
    });
    expect(layout.width).toBe(CONFIG.rootWidth);
    expect(layout.height).toBe(CONFIG.defaultRootHeight);
    expect(layout.dropZones).toEqual([]);
  });

  it('実測高さがあればそれを使い、葉ノードを縦に積み上げてルートを子の中心に合わせる', () => {
    const root = node('root', [node('a'), node('b')]);
    const heights = { root: 80, a: 50, b: 60 };

    const layout = computeTreeLayout(root, new Set(), heights, CONFIG);

    // 子は depthX(1) = rootWidth + gapX = 190 の列に縦積みされる
    expect(layout.positions.get('a')).toEqual({ x: 190, y: 10, height: 50, width: 200 });
    expect(layout.positions.get('b')).toEqual({ x: 190, y: 70, height: 60, width: 200 });

    // ルートは最初と最後の子の中心 (67.5) から自分の高さの半分を引いた位置
    expect(layout.positions.get('root')).toEqual({
      x: 0,
      y: 27.5,
      height: 80,
      width: CONFIG.rootWidth,
    });

    expect(layout.width).toBe(190 + CONFIG.cardWidth);
    expect(layout.height).toBe(140); // 子の合計(110) + ドロップゾーン3枠分(30)

    expect(layout.dropZones).toEqual([
      { key: 'root-0', parentId: 'root', insertIndex: 0, x: 190, y: 0, width: 200 },
      { key: 'root-1', parentId: 'root', insertIndex: 1, x: 190, y: 60, width: 200 },
      { key: 'root-2', parentId: 'root', insertIndex: 2, x: 190, y: 130, width: 200 },
    ]);
  });

  it('閉じているノードの子孫はレイアウト計算から除外される', () => {
    const root = node('root', [node('p', [node('c1'), node('c2')])]);
    const heights = { root: 80, p: 50, c1: 30, c2: 30 };

    const layout = computeTreeLayout(root, new Set(['p']), heights, CONFIG);

    expect(layout.positions.has('c1')).toBe(false);
    expect(layout.positions.has('c2')).toBe(false);
    expect(layout.positions.get('p')).toEqual({ x: 190, y: 15, height: 50, width: 200 });

    // pの子は無視されるため、rootの直接の子(=p)1個分のドロップゾーンしか作られない
    expect(layout.dropZones).toHaveLength(2);
  });

  it('実測高さが無いノードは既定値(葉:defaultNodeHeight / ルート:defaultRootHeight)にフォールバックする', () => {
    const root = node('root', [node('a')]);

    const layout = computeTreeLayout(root, new Set(), {}, CONFIG);

    expect(layout.positions.get('root')?.height).toBe(
      CONFIG.defaultRootHeight,
    );
    expect(layout.positions.get('a')?.height).toBe(CONFIG.defaultNodeHeight);
  });

  it('3階層以上のツリーでも深さに応じてx座標が積み上がる', () => {
    const root = node('root', [node('a', [node('a1')])]);
    const heights = { root: 80, a: 50, a1: 50 };

    const layout = computeTreeLayout(root, new Set(), heights, CONFIG);

    const depth1X = CONFIG.rootWidth + CONFIG.gapX; // 190
    const depth2X = depth1X + CONFIG.cardWidth + CONFIG.gapX; // 430

    expect(layout.positions.get('a')?.x).toBe(depth1X);
    expect(layout.positions.get('a1')?.x).toBe(depth2X);
    expect(layout.width).toBe(depth2X + CONFIG.cardWidth);
  });

  describe('列ごとの幅（desiredWidths）', () => {
    const WIDTH_CONFIG: TreeLayoutConfig = { ...CONFIG, minCardWidth: 100 };

    it('列幅はその列で一番広いノードに揃い、同じ列のカードは同じ幅になる', () => {
      const root = node('root', [node('a', [node('a1')]), node('b')]);
      const desired = { a: 120, b: 160, a1: 110 };

      const layout = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired);

      expect(layout.columnWidths).toEqual([CONFIG.rootWidth, 160, 110]);
      expect(layout.positions.get('a')?.width).toBe(160);
      expect(layout.positions.get('b')?.width).toBe(160);
      // 2列目のx座標は、狭まった1列目の幅を基準に積み上がる
      expect(layout.positions.get('a1')?.x).toBe(190 + 160 + CONFIG.gapX);
      expect(layout.width).toBe(190 + 160 + CONFIG.gapX + 110);
      // ドロップゾーンも差し込み先の列幅に揃う
      expect(layout.dropZones.every((zone) => zone.width === (zone.parentId === 'root' ? 160 : 110))).toBe(true);
    });

    it('希望幅は [minCardWidth, cardWidth] に収められる', () => {
      const root = node('root', [node('a', [node('a1')])]);
      const desired = { a: 30, a1: 999 };

      const layout = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired);

      expect(layout.columnWidths).toEqual([CONFIG.rootWidth, 100, CONFIG.cardWidth]);
    });

    it('閉じているノードの子孫は列幅の計算に含めない', () => {
      const root = node('root', [node('p', [node('wide1'), node('wide2')])]);
      const desired = { p: 120, wide1: 200, wide2: 200 };

      const layout = computeTreeLayout(root, new Set(['p']), {}, WIDTH_CONFIG, desired);

      expect(layout.columnWidths).toEqual([CONFIG.rootWidth, 120]);
      expect(layout.width).toBe(190 + 120);
    });
  });
  describe('カードごとの幅・はみ出し（options）', () => {
    const WIDTH_CONFIG: TreeLayoutConfig = { ...CONFIG, minCardWidth: 100 };

    it('perNodeWidth なら各カードは自分の希望幅になり、列の位置は列内の最大幅で決まる', () => {
      const root = node('root', [node('a', [node('a1')]), node('b')]);
      const desired = { a: 120, b: 160, a1: 110 };

      const layout = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired, {
        perNodeWidth: true,
      });

      expect(layout.positions.get('a')?.width).toBe(120);
      expect(layout.positions.get('b')?.width).toBe(160);
      expect(layout.positions.get('a1')?.x).toBe(190 + 160 + CONFIG.gapX);
    });

    it('extraWidths で右へはみ出すカードがあると、その分だけ右側の列が後ろへずれる', () => {
      const root = node('root', [node('a', [node('a1')]), node('b')]);
      const desired = { a: 120, b: 160, a1: 110 };

      // a(120) が 50 はみ出す → 列の右端は 170（列幅160より右）
      const layout = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired, {
        perNodeWidth: true,
        extraWidths: { a: 50 },
      });

      expect(layout.positions.get('a1')?.x).toBe(190 + 170 + CONFIG.gapX);
      // はみ出しても列幅以内に収まるなら列はずれない
      const inside = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired, {
        perNodeWidth: true,
        extraWidths: { a: 30 },
      });
      expect(inside.positions.get('a1')?.x).toBe(190 + 160 + CONFIG.gapX);
    });

    it('ルートのはみ出しも1列目をずらし、最終列のはみ出しは全体幅に含める', () => {
      const root = node('root', [node('a')]);

      const layout = computeTreeLayout(root, new Set(), {}, CONFIG, undefined, {
        extraWidths: { root: 10, a: 20 },
      });

      expect(layout.positions.get('a')?.x).toBe(CONFIG.rootWidth + 10 + CONFIG.gapX);
      expect(layout.width).toBe(CONFIG.rootWidth + 10 + CONFIG.gapX + CONFIG.cardWidth + 20);
    });

    it('maxWidths を指定したノードだけ cardWidth より広くでき、同じ列の他のカードは cardWidth のまま', () => {
      const root = node('root', [node('a', [node('a1')]), node('b')]);
      const desired = { a: 300, b: 300, a1: 110 };

      const layout = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired, {
        perNodeWidth: true,
        maxWidths: { a: 240 },
      });

      expect(layout.positions.get('a')?.width).toBe(240);
      expect(layout.positions.get('b')?.width).toBe(CONFIG.cardWidth);
      expect(layout.positions.get('a1')?.x).toBe(190 + 240 + CONFIG.gapX);
    });
  });
  describe('枝ごとの横位置（branchRelativeX）', () => {
    const WIDTH_CONFIG: TreeLayoutConfig = { ...CONFIG, minCardWidth: 100 };

    it('子は列に揃わず、自分の親カードの右端から gapX 離れた位置に置かれる', () => {
      const root = node('root', [node('a', [node('a1')]), node('b', [node('b1')])]);
      const desired = { a: 120, b: 180, a1: 110, b1: 100 };

      const layout = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired, {
        perNodeWidth: true,
        branchRelativeX: true,
      });

      const depth1X = CONFIG.rootWidth + CONFIG.gapX; // 190
      expect(layout.positions.get('a')?.x).toBe(depth1X);
      expect(layout.positions.get('b')?.x).toBe(depth1X);
      // 同じ深さでも、親の幅によって横位置が変わる
      expect(layout.positions.get('a1')?.x).toBe(depth1X + 120 + CONFIG.gapX);
      expect(layout.positions.get('b1')?.x).toBe(depth1X + 180 + CONFIG.gapX);
      // 全体幅は一番右に出るカードの右端
      expect(layout.width).toBe(depth1X + 180 + CONFIG.gapX + 100);
      // ドロップゾーンも親ごとの子の位置に揃う
      const zoneA = layout.dropZones.find((zone) => zone.parentId === 'a');
      expect(zoneA?.x).toBe(depth1X + 120 + CONFIG.gapX);
    });

    it('親のはみ出し（extraWidths）の分だけ、その枝の子だけが右へずれる', () => {
      const root = node('root', [node('a', [node('a1')]), node('b', [node('b1')])]);
      const desired = { a: 120, b: 120, a1: 110, b1: 110 };

      const layout = computeTreeLayout(root, new Set(), {}, WIDTH_CONFIG, desired, {
        perNodeWidth: true,
        branchRelativeX: true,
        extraWidths: { a: 30 },
      });

      const depth1X = CONFIG.rootWidth + CONFIG.gapX;
      expect(layout.positions.get('a1')?.x).toBe(depth1X + 120 + 30 + CONFIG.gapX);
      expect(layout.positions.get('b1')?.x).toBe(depth1X + 120 + CONFIG.gapX);
    });
  });
  describe('ルートを全体の真ん中に置く（centerRoot）', () => {
    it('枝の大きさが上下で偏っていても、ルートの中心は全体の高さの真ん中', () => {
      // 上の枝だけ孫が多く、子の並びに合わせると中央からずれる形
      const root = node('root', [
        node('a', [node('a1'), node('a2'), node('a3'), node('a4')]),
        node('b'),
        node('c'),
      ]);

      const aligned = computeTreeLayout(root, new Set(), {}, CONFIG);
      const centered = computeTreeLayout(root, new Set(), {}, CONFIG, undefined, {
        centerRoot: true,
      });

      const centerOf = (layout: typeof aligned) => {
        const pos = layout.positions.get('root')!;
        return pos.y + pos.height / 2;
      };
      expect(centerOf(aligned)).not.toBeCloseTo(aligned.height / 2);
      expect(centerOf(centered)).toBeCloseTo(centered.height / 2);
      // ルート以外の配置は変わらない
      expect(centered.positions.get('b')).toEqual(aligned.positions.get('b'));
      expect(centered.height).toBe(aligned.height);
    });
  });
});
