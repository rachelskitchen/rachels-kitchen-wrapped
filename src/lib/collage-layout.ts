export type CollageInputItem = { name: string; count: number; image: string };
export type CollageTile = {
  x: number;
  y: number;
  size: number;
  rotate: number;
  item: CollageInputItem;
};

// A handful of small, varied tilts so tiles don't all lean the same way —
// index-based rather than random so the same member's collage renders the
// same way on every email open.
const ROTATIONS = [-6, 5, -4, 7, -8, 4, -5, 6, -7, 3, -3, 8];

function overlapFraction(
  x: number,
  y: number,
  size: number,
  other: { x: number; y: number; size: number }
): number {
  const ix = Math.max(0, Math.min(x + size, other.x + other.size) - Math.max(x, other.x));
  const iy = Math.max(0, Math.min(y + size, other.y + other.size) - Math.max(y, other.y));
  const interArea = ix * iy;
  const smallerArea = Math.min(size * size, other.size * other.size);
  return smallerArea === 0 ? 0 : interArea / smallerArea;
}

// Scatters photos outward from the center in a spiral, biggest first, each
// one settling at the first spot that doesn't overlap too much with what's
// already been placed — a word-cloud layout, but for photos. Works for any
// number of items, so it doesn't need a hand-placed layout per member.
export function layoutCollage(
  items: CollageInputItem[],
  canvasW: number,
  canvasH: number,
  opts?: { minSize?: number; maxSize?: number; maxOverlapFraction?: number }
): CollageTile[] {
  if (items.length === 0) return [];

  const minSize = opts?.minSize ?? Math.round(canvasH * 0.28);
  const maxSize = opts?.maxSize ?? Math.round(canvasH * 0.9);
  const maxOverlapFraction = opts?.maxOverlapFraction ?? 0.42;

  const maxCount = items[0].count;
  const minCount = items[items.length - 1].count;

  const placed: CollageTile[] = [];
  const cx = canvasW / 2;
  const cy = canvasH / 2;
  const maxRadius = Math.max(canvasW, canvasH) * 0.75;

  items.forEach((item, i) => {
    const t = maxCount === minCount ? 1 : (item.count - minCount) / (maxCount - minCount);
    const size = Math.round(minSize + (maxSize - minSize) * Math.sqrt(t));

    let best: { x: number; y: number } | null = null;
    let bestOverlap = Infinity;

    outer: for (let radius = 0; radius <= maxRadius; radius += Math.max(6, size * 0.12)) {
      const steps = radius === 0 ? 1 : Math.max(10, Math.round(radius / 5));
      for (let s = 0; s < steps; s++) {
        const angle = (s / steps) * Math.PI * 2 + i * 0.9;
        const x = cx + radius * Math.cos(angle) * 1.2 - size / 2;
        const y = cy + radius * Math.sin(angle) * 0.8 - size / 2;

        const margin = size * 0.12;
        if (x < -margin || y < -margin || x + size > canvasW + margin || y + size > canvasH + margin) {
          continue;
        }

        const overlap = placed.reduce((max, p) => Math.max(max, overlapFraction(x, y, size, p)), 0);
        if (overlap < bestOverlap) {
          bestOverlap = overlap;
          best = { x, y };
        }
        if (bestOverlap <= maxOverlapFraction) break outer;
      }
    }

    if (!best) best = { x: cx - size / 2, y: cy - size / 2 };
    placed.push({ x: best.x, y: best.y, size, rotate: ROTATIONS[i % ROTATIONS.length], item });
  });

  return placed;
}
