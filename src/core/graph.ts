/** 그래프를 좁은 화면에 줄여 그릴 때 쓴다. 칸마다 가장 큰 값을 남긴다. */
export function highestPerColumn(values: number[], columns: number): number[] {
  return Array.from({ length: columns }, (_, column) => {
    const from = Math.floor((column / columns) * values.length);
    const to = Math.max(from + 1, Math.ceil(((column + 1) / columns) * values.length));
    return Math.max(0, ...values.slice(from, to));
  });
}
