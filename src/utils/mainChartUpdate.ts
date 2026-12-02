export interface MainChartPoint {
  time: number;
  value: number;
  volume: number;
  isUp: boolean;
}

export function getMainChartUpdateStart(previous: MainChartPoint[], next: MainChartPoint[]): number | null {
  if (!previous.length || next.length < previous.length) return null;

  const last = previous.length - 1;
  for (let i = 0; i <= last; i++) {
    const a = previous[i];
    const b = next[i];
    if (a.time !== b.time) return null;
    if (a.value !== b.value || a.volume !== b.volume || a.isUp !== b.isUp) {
      return i === last ? last : null;
    }
  }
  return previous.length;
}
