import { describe, expect, it } from 'vitest';
import { CENTER } from '@/core/edit';
import { boxOf, motionAt, sizeOf, slid } from '@/core/stage';

const stage = { width: 1_080, height: 1_920 };
const wide = { width: 1_920, height: 1_080 };
const rounded = (box: object) =>
  Object.values(box).map((value) => Math.round(value as number) + 0) as number[];

describe('화면에 놓을 자리(왼쪽, 위, 너비, 높이)', () => {
  it('꽉 채우면 양옆이 잘리고, 남길 곳을 고를 수 있다', () => {
    expect(rounded(boxOf(CENTER, wide, stage))).toEqual([-1_167, 0, 3_413, 1_920]);
    expect(rounded(boxOf({ fit: 'fill', x: 0 }, wide, stage))).toEqual([0, 0, 3_413, 1_920]);
    expect(rounded(boxOf({ fit: 'fill', x: 1 }, wide, stage))).toEqual([-2_333, 0, 3_413, 1_920]);
  });

  it('전체를 보이면 위아래가 비고, 줄이면 옮길 수 있다', () => {
    expect(rounded(boxOf({ fit: 'whole', x: 0.5 }, wide, stage))).toEqual([0, 656, 1_080, 608]);
    const small = { fit: 'whole', x: 1, y: 0, zoom: 0.5 } as const;
    expect(rounded(boxOf(small, wide, stage))).toEqual([540, 0, 540, 304]);
  });

  it('옆으로 돌리면 가로와 세로가 바뀐다', () => {
    const turned = { fit: 'whole', x: 0.5, turn: 90 } as const;
    expect(rounded(boxOf(turned, wide, stage))).toEqual([0, 0, 1_080, 1_920]);
  });
});

describe('화면 비율', () => {
  it('짧은 쪽이 고른 해상도가 된다', () => {
    expect(sizeOf({ ratio: '9:16', background: 'black' }, 1_080)).toEqual(stage);
    expect(sizeOf({ ratio: '16:9', background: 'black' }, 720)).toEqual({
      width: 1_280,
      height: 720,
    });
    expect(sizeOf({ ratio: '4:5', background: 'black' }, 1_080)).toEqual({
      width: 1_080,
      height: 1_350,
    });
  });
});

describe('움직임', () => {
  it('천천히 확대는 처음에 그대로고 끝에서 가장 크다', () => {
    expect(motionAt('zoomIn', 0, 4_000).zoom).toBe(1);
    expect(motionAt('zoomIn', 4_000, 4_000).zoom).toBeCloseTo(1.2);
    expect(motionAt('zoomOut', 0, 4_000).zoom).toBeCloseTo(1.2);
    // 전환하느라 끝을 지나 더 보여도 거기서 멈춘다.
    expect(motionAt('zoomIn', 5_000, 4_000).zoom).toBeCloseTo(1.2);
  });

  it('쿵 확대는 0.15초 만에 커져서 그대로 있다', () => {
    expect(motionAt('punch', 0, 4_000).zoom).toBe(1);
    expect(motionAt('punch', 150, 4_000).zoom).toBeCloseTo(1.25);
    expect(motionAt('punch', 3_000, 4_000).zoom).toBeCloseTo(1.25);
  });

  it('흔들어도 화면 밖이 드러나지 않는다', () => {
    for (let ms = 0; ms < 2_000; ms += 7) {
      const { zoom, dx, dy } = motionAt('shake', ms, 2_000);
      expect(Math.max(Math.abs(dx), Math.abs(dy))).toBeLessThanOrEqual((zoom - 1) / 2);
    }
  });
});

describe('끌어서 옮기기', () => {
  const picture = { width: 1920, height: 1080 };
  const stage = { width: 90, height: 160 };
  it('꽉 채운 화면은 빈 곳이 생기지 않는 데까지만 간다', () => {
    const fill = { fit: 'fill', x: 0.5 } as const;
    // 오른쪽으로 끌면 왼쪽이 더 보인다.
    expect(slid(fill, picture, stage, 40, 0).x).toBeLessThan(0.4);
    expect(slid(fill, picture, stage, 9_999, 50)).toEqual({ fit: 'fill', x: 0 });
    // 가운데에 가까우면 붙는다.
    expect(slid({ fit: 'fill', x: 0.4 }, picture, stage, -20, 0, 5).x).toBe(0.5);
  });
  it('작게 줄인 화면은 가운데가 화면 안에 있는 데까지 간다', () => {
    const small = { fit: 'whole', x: 0.5, zoom: 0.5 } as const;
    const { left, width } = boxOf(slid(small, picture, stage, 9_999, 0), picture, stage);
    expect(left + width / 2).toBeCloseTo(90, 0);
    expect(slid(small, picture, stage, 0, -20).y).toBeLessThan(0.5);
  });
});
