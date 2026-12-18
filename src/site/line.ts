/** A line through the site with distances along it: a track centreline, or a ride along lane centrelines. */
export class Line {
  readonly points: number[][];
  readonly stations: number[];
  readonly length: number;

  constructor(points: number[][]) {
    this.points = points;
    this.stations = [0];
    for (let i = 1; i < points.length; i++)
      this.stations.push(
        this.stations[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
      );
    this.length = this.stations[this.stations.length - 1];
  }

  /**
   * The point at a distance along the line and the unit direction there. Beyond either end the line continues
   * straight, in the direction of its last segment.
   */
  at(s: number, out: { x: number; y: number; tx: number; ty: number } = { x: 0, y: 0, tx: 1, ty: 0 }): typeof out {
    const st = this.stations;
    let lo = 1;
    let hi = st.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (st[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    const a = this.points[lo - 1];
    const b = this.points[lo];
    const len = st[lo] - st[lo - 1] || 1;
    out.tx = (b[0] - a[0]) / len;
    out.ty = (b[1] - a[1]) / len;
    const d = s - st[lo - 1];
    out.x = a[0] + out.tx * d;
    out.y = a[1] + out.ty * d;
    return out;
  }

  /** Distance along the line of its point nearest to p. */
  nearest(p: number[]): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
      if (d < bestD) {
        bestD = d;
        best = this.stations[i - 1] + t * Math.sqrt(len2);
      }
    }
    return best;
  }

  /** Distance along this line at which it crosses another line (the first crossing found), or null. */
  crossingWith(other: number[][]): number | null {
    for (let i = 1; i < this.points.length; i++) {
      const p = this.points[i - 1];
      const r = [this.points[i][0] - p[0], this.points[i][1] - p[1]];
      for (let j = 1; j < other.length; j++) {
        const q = other[j - 1];
        const s = [other[j][0] - q[0], other[j][1] - q[1]];
        const den = r[0] * s[1] - r[1] * s[0];
        if (Math.abs(den) < 1e-12) continue;
        const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / den;
        const u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return this.stations[i - 1] + t * Math.hypot(r[0], r[1]);
      }
    }
    return null;
  }
}

/** A track of the site: its centreline with distances, and where Sweetwater Road crosses it. */
export class Track extends Line {
  /** Distance along the centreline of the Sweetwater Road crossing, metres. */
  readonly crossing: number;

  constructor(centreline: number[][], road: number[][]) {
    super(centreline);
    this.crossing = this.crossingWith(road) ?? this.nearest([0, 0]);
  }
}
