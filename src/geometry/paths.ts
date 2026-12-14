// Drawing geometry of every vehicle path (legacy page geom and lerpY). Converts a position along a path, in metres
// from the path's start, to straight model coordinates: x east, y south, both in metres, and a heading in radians
// (0 = east, PI/2 = south). Both renderers use it: the overhead map draws these coordinates as they are, and the 3D
// scene passes them through warp() (coordinates.ts) to bend each leg to its true angle.
//
// The constants are the legacy page's, unchanged. They duplicate some values of data/geometry (stop lines, path
// lengths) because the legacy page drew with literals; moving them to the data files is a separate change.

/** A point and heading in model coordinates. */
export interface Pose {
  x: number;
  y: number;
  /** Heading, radians. */
  a: number;
}

/** US 78 lane centre: a below x 55, b beyond x 68, linear in between (the eastbound and westbound lanes jog). */
export function lerpY(x: number, a: number, b: number): number {
  return x <= 55 ? a : x >= 68 ? b : a + ((b - a) * (x - 55)) / 13;
}

/**
 * Pose at distance c along a path. stage matters only for the Temple right turn, whose lane moves under the
 * unified signal (stage 4).
 */
export function geom(path: string, c: number, stage: number): Pose {
  let p: number;
  let r: number;
  let x: number;
  if (path === 'SB') return { x: 58.4, y: c, a: Math.PI / 2 };
  if (path === 'NB') {
    const ny = 200 - c;
    if (ny >= 120.1) return { x: 65.15, y: ny, a: -Math.PI / 2 };
    if (ny <= 101.2) return { x: 61.6, y: ny, a: -Math.PI / 2 };
    return { x: 61.6 + (3.55 * (ny - 101.2)) / 18.9, y: ny, a: -Math.PI / 2 - 0.186 };
  }
  if (path === 'EB0') return { x: c, y: lerpY(c, 111.1, 113.2), a: 0 };
  if (path === 'WB0') {
    x = 162.5 - c;
    return { x: x, y: lerpY(x, 104.4, 106.1), a: Math.PI };
  }
  if (path === 'EL') {
    if (c <= 55.6) return { x: c, y: c < 24 ? 111.1 : c < 32 ? 111.1 - (3.35 * (c - 24)) / 8 : 107.75, a: 0 };
    p = Math.min((c - 55.6) / 6, Math.PI / 2);
    r = Math.PI / 2 - p;
    return { x: 55.6 + 6 * Math.cos(r), y: 101.75 + 6 * Math.sin(r), a: -p };
  }
  if (path === 'ER') {
    if (c <= 55.2) return { x: c, y: 114.8, a: 0 };
    p = Math.min((c - 55.2) / 3.2, Math.PI / 2);
    r = -Math.PI / 2 + p;
    return { x: 55.2 + 3.2 * Math.cos(r), y: 118 + 3.2 * Math.sin(r), a: p };
  }
  if (path === 'WL') {
    x = 162.5 - c;
    if (c <= 97.1) return { x: x, y: x > 100 ? 106.1 : x > 92 ? 106.1 + (3.55 * (100 - x)) / 8 : 109.65, a: Math.PI };
    p = Math.min((c - 97.1) / 7, Math.PI / 2);
    r = -Math.PI / 2 - p;
    return { x: 65.4 + 7 * Math.cos(r), y: 116.65 + 7 * Math.sin(r), a: Math.PI - p };
  }
  if (path === 'WR') {
    x = 162.5 - c;
    if (c <= 97.7) return { x: x, y: x > 104 ? 106.1 : x > 96 ? 106.1 - (3.35 * (104 - x)) / 8 : 102.75, a: Math.PI };
    p = Math.min((c - 97.7) / 3.2, Math.PI / 2);
    r = Math.PI / 2 + p;
    return { x: 64.8 + 3.2 * Math.cos(r), y: 99.55 + 3.2 * Math.sin(r), a: Math.PI + p };
  }
  if (path === 'NL') {
    if (c <= 86.6) return { x: 61.7, y: 200 - c, a: -Math.PI / 2 };
    p = Math.min((c - 86.6) / 9, Math.PI / 2);
    r = -p;
    return { x: 52.7 + 9 * Math.cos(r), y: 113.4 + 9 * Math.sin(r), a: -Math.PI / 2 - p };
  }
  if (path === 'TL') {
    if (c <= 97.5) return { x: 162.5 - c, y: 68.4, a: Math.PI };
    p = Math.min((c - 97.5) / 6.6, Math.PI / 2);
    r = -Math.PI / 2 - p;
    return { x: 65 + 6.6 * Math.cos(r), y: 75 + 6.6 * Math.sin(r), a: Math.PI - p };
  }
  if (path === 'TR') {
    const ty = stage === 4 ? 65.2 : 68.4;
    if (c <= 97.5) return { x: 162.5 - c, y: ty, a: Math.PI };
    p = Math.min((c - 97.5) / 3.4, Math.PI / 2);
    r = Math.PI / 2 + p;
    return { x: 65 + 3.4 * Math.cos(r), y: ty - 3.4 + 3.4 * Math.sin(r), a: Math.PI + p };
  }
  if (path === 'NR') {
    if (c <= 80.2) return { x: 65.15, y: 200 - c, a: -Math.PI / 2 };
    p = Math.min((c - 80.2) / 6.6, Math.PI / 2);
    return { x: 71.75 - 6.6 * Math.cos(p), y: 119.8 - 6.6 * Math.sin(p), a: -Math.PI / 2 + p };
  }
  if (path === 'SR') {
    p = Math.min(Math.max(0, (c - 101.3) / 3.1), Math.PI / 2);
    return { x: 55.3 + 3.1 * Math.cos(p), y: 101.3 + 3.1 * Math.sin(p), a: Math.PI / 2 + p };
  }
  if (path === 'SL') {
    p = Math.min(Math.max(0, (c - 101.3) / 11.9), Math.PI / 2);
    return { x: 70.3 - 11.9 * Math.cos(p), y: 101.3 + 11.9 * Math.sin(p), a: Math.PI / 2 - p };
  }
  if (path === 'TE') {
    if (c <= 4.71) {
      p = c / 3;
      return { x: 64.6 - 3 * Math.cos(p), y: 74.6 - 3 * Math.sin(p), a: -Math.PI / 2 + p };
    }
    return { x: 64.6 + (c - 4.71), y: 71.6, a: 0 };
  }
  if (path === 'TW') {
    if (c <= 9.74) {
      p = c / 6.2;
      return { x: 64.6 - 6.2 * Math.cos(p), y: 65.4 + 6.2 * Math.sin(p), a: Math.PI / 2 - p };
    }
    return { x: 64.6 + (c - 9.74), y: 71.6, a: 0 };
  }
  return { x: 0, y: 0, a: 0 };
}
