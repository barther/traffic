// The cached survey is in site metres. Only annotation widths have a screen-space minimum.
import { crossingEdges, pathADrawing, mastArms, staggeredArms, type PlanSource } from '../path-a-drawing.ts';
import type { Site2D } from '../data2d.ts';
import { pose, shiftedPath, type SitePaths } from '../paths.ts';
import { stageArrangement } from '../stage.ts';

export const paper = '#EDEAE2',
  ink = '#1F2224',
  white = '#F4F2ED',
  yellow = '#E2B93B',
  blue = '#A9CDEA';
const road = '#3B3E41',
  ballast = '#CFC8BA';
type Line = number[][];
export function base(
  c: CanvasRenderingContext2D,
  site: Site2D,
  paths: SitePaths,
  source: PlanSource,
  stage: number,
  scale: number,
  detection = true,
  zone = true,
) {
  const { G, K, behavior } = source;
  const drawing = stage === 4 && behavior.has('KI-84') ? pathADrawing(source) : null;
  const layout = stageArrangement(stage);
  const px = 1 / scale;
  const r = site.roadway;
  c.lineJoin = 'round';
  function trace(points: Line) {
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  }
  function fill(poly: Line[], color: string) {
    c.beginPath();
    for (const ring of poly) {
      trace(ring);
      c.closePath();
    }
    c.fillStyle = color;
    c.fill('evenodd');
    if (color === road) {
      c.lineWidth = px;
      c.strokeStyle = color;
      c.stroke();
    }
  }
  function line(points: Line, color: string, width: number, dash: number[] = []) {
    c.beginPath();
    trace(points);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  for (const poly of site.pavement.parking) fill(poly, '#E0DCD2');
  for (const poly of site.pavement.ballast) fill(poly, ballast);
  for (const poly of [...site.pavement.concrete, ...r.concrete]) fill(poly, '#DED9CD');
  for (const b of site.buildings) fill([b.footprint], '#D4CFC4');
  for (const poly of [...r.shoulders, ...r.pavement]) fill(poly, road);
  const lane = site.proposedLane;
  const proposed = !drawing && layout.unified && behavior.has('KI-36');
  if (proposed) fill([lane.ring], road);
  for (const m of r.markings) line(m.line, m.color === 'yellow' ? yellow : white, Math.max(px * 0.75, m.width), m.dash);
  if (!drawing) for (const b of r.stopBars) if (!layout.hiddenStopBars.includes(b.lane)) fill([b.ring], white);
  if (proposed) {
    fill([lane.bar], white);
    line([...lane.ring, lane.ring[0]], blue, Math.max(0.18, px), [1.15, 0.65]);
    line(lane.line, white, 0.13, [1, 1]);
  }
  if (drawing) {
    drawing.paint(c, true);
    for (const arm of Object.values(behavior.has('KI-88') ? staggeredArms : mastArms)) {
      line(arm, '#89929b', 0.28);
      line([arm[0], [arm[0][0] + 0.05, arm[0][1]]], ink, 0.6);
    }
  }
  function strip(id: string, from: number, to: number) {
    if (!detection) return;
    const tr = G.templeRight;
    const path =
      id === 'TR' && tr && behavior.has('KI-36')
        ? shiftedPath(paths.TR, 'TR', tr.open, tr.full, [tr.shift[0], tr.shift[1]])
        : paths[id];
    const points = Array.from({ length: 9 }, (_, i) => {
      if (drawing) return drawing.point(id, from + ((to - from) * i) / 8);
      const p = pose(path, from + ((to - from) * i) / 8);
      return [p.x, p.y];
    });
    line(points, '#7E96AB', 1.85);
    line(points, blue, 1.4);
  }
  strip('EL', ...G.elLoop);
  strip('WL', ...G.wlLoop);
  strip('NL', ...G.nlLoop);
  if (!drawing) strip('SB', K.cN, K.xLine + 0.5);
  strip('NB', K.nbLoop, K.nbLine + 0.5);
  if (stage >= 3) strip('SB', K.bN, K.bS);
  if (layout.unified) {
    if (drawing) strip('SBL', K.aN, K.aS);
    strip('SB', K.aN, K.aS);
    strip('TL', K.tStop - 14, K.tStop + 0.5);
    const right = K.trStop ?? K.tStop;
    strip('TR', right - 14, right + 0.5);
  }
  for (const track of site.tracks) {
    const mid = track.at(track.crossing);
    for (let s = 0; s < track.length; s += 0.6) {
      if (
        drawing
          ? s - track.crossing > crossingEdges[0] && s - track.crossing < crossingEdges[1]
          : Math.abs(s - track.crossing) < 6
      )
        continue;
      const { x, y, tx, ty } = track.at(s);
      line(
        [
          [x - ty * 1.4, y + tx * 1.4],
          [x + ty * 1.4, y - tx * 1.4],
        ],
        '#A9A398',
        0.22,
      );
    }
    for (const side of [-0.75, 0.75]) {
      line(
        track.stations.map((s) => {
          const { x, y, tx, ty } = track.at(s);
          return [x - ty * side, y + tx * side];
        }),
        '#726F67',
        Math.max(0.14, px),
      );
    }
    if (!zone) continue;
    const north = pose(paths.SB, K.trkN),
      south = pose(paths.SB, K.trkS);
    const h = Math.hypot(north.x - south.x, north.y - south.y) / 2;
    c.save();
    c.translate(mid.x, mid.y);
    c.rotate(Math.atan2(mid.ty, mid.tx));
    c.beginPath();
    c.rect(drawing ? crossingEdges[0] : -5.7, -h, drawing ? crossingEdges[1] - crossingEdges[0] : 11.4, 2 * h);
    c.clip();
    for (let x = -12; x < (drawing ? 10 : 6); x += 1.4)
      line(
        [
          [x, -h],
          [x + 2 * h, h],
        ],
        yellow,
        0.24,
      );
    c.restore();
  }
}
