// The reference-geometry overlay (src/rendering/reference-overlay.ts): what its painter draws, and that drawing it
// cannot change a simulated result. The dataset drawn is the synthetic one (the model drawn as a dataset), with
// synthetic terrain added. The browser test (tests/browser/reference-overlay.spec.ts) checks the same on the page.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { warp } from '../../src/geometry/coordinates.ts';
import { geom } from '../../src/geometry/paths.ts';
import {
  localToModel,
  modelAlignment,
  pointAt,
  polylineLength,
  type XY,
} from '../../src/geometry/reference-geometry.ts';
import {
  MAX_ARROWHEADS,
  OVERLAY_LAYERS,
  arrowheads,
  modelPathLines,
  paintReferenceOverlay,
  type OverlayContext,
  type OverlayLayer,
} from '../../src/rendering/reference-overlay.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { FIXED } from '../../src/simulation/parameters.ts';
import { canonicalState } from '../regression/support/state-digest.mjs';
import { ROOT } from '../support/legacy.ts';
import { synthetic, withTerrain } from '../support/reference.ts';

const G = withTerrain(synthetic());
const EXTENT = { x0: -60, y0: -20, x1: 222.5, y1: 220 };
const COUNTS = {
  curbs: G.layers.curbs.features.length,
  rails: G.layers.rails.features.length,
  markings: G.layers.markings.features.length,
  stopBars: G.layers.stopBars.features.length,
  paths: G.layers.paths.features.length,
  joins: G.joins.length,
  terrain: 1,
  model: 16,
};

/** A stand-in for a 2D context that records what is drawn on it. */
function recorder(): { ctx: OverlayContext; calls: string[]; points: number[][]; fills: number; strokes: number } {
  const rec = { calls: [] as string[], points: [] as number[][], fills: 0, strokes: 0 };
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    lineJoin: 'miter',
    lineCap: 'butt',
    globalAlpha: 1,
    save: () => void rec.calls.push('save'),
    restore: () => void rec.calls.push('restore'),
    beginPath: () => void rec.calls.push('beginPath'),
    closePath: () => void rec.calls.push('closePath'),
    moveTo: (x: number, y: number) => void rec.points.push([x, y]),
    lineTo: (x: number, y: number) => void rec.points.push([x, y]),
    arc: (x: number, y: number) => void rec.points.push([x, y]),
    rect: () => void rec.calls.push('rect'),
    stroke: () => void rec.strokes++,
    fill: () => void rec.fills++,
    setLineDash: () => undefined,
  } as unknown as OverlayContext;
  return Object.assign(rec, { ctx });
}

const ALL = new Set<OverlayLayer>(OVERLAY_LAYERS.map((l) => l.id));
const extents = (sim: { K: { W: number; L: number } }) => ({ W: sim.K.W, L: sim.K.L, templeExit: FIXED.templeExit });

describe('reference overlay: the painter', () => {
  it('offers curbs, rails, stop bars, movement paths and join points as separate layers', () => {
    const ids = OVERLAY_LAYERS.map((l) => l.id);
    for (const id of ['curbs', 'rails', 'stopBars', 'paths', 'joins']) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('draws every feature of every layer that is on', () => {
    const r = recorder();
    const sim = createSim();
    const drawn = paintReferenceOverlay(r.ctx, G, {
      layers: ALL,
      modelPaths: modelPathLines(1, extents(sim)),
      extent: EXTENT,
    });
    expect(drawn).toEqual(COUNTS);
    expect(Object.values(COUNTS).every((n) => n > 0)).toBe(true);

    expect(r.calls.filter((c) => c === 'save').length).toBe(r.calls.filter((c) => c === 'restore').length);
  });

  it('draws nothing when no layer is on, and only the layer asked for when one is', () => {
    const none = recorder();
    paintReferenceOverlay(none.ctx, G, { layers: new Set(), modelPaths: [], extent: EXTENT });
    expect([none.points.length, none.fills, none.strokes]).toEqual([0, 0, 0]);
    for (const l of OVERLAY_LAYERS) {
      const r = recorder();
      const sim = createSim();
      const drawn = paintReferenceOverlay(r.ctx, G, {
        layers: new Set([l.id]),
        modelPaths: modelPathLines(1, extents(sim)),
        extent: EXTENT,
      });
      const others = Object.entries(drawn).filter(([id, n]) => id !== l.id && n > 0);
      expect(others, l.id).toEqual([]);
      expect(drawn[l.id], l.id).toBeGreaterThan(0);
    }
  });

  it('draws the join points where the alignment puts them', () => {
    const r = recorder();
    paintReferenceOverlay(r.ctx, G, { layers: new Set<OverlayLayer>(['joins']), modelPaths: [], extent: EXTENT });
    const a = modelAlignment(G);
    expect(r.points).toEqual(G.joins.map((j) => localToModel(j.xy, a)));
  });

  it('stays inside the area the overlay sheet covers', () => {
    const r = recorder();
    paintReferenceOverlay(r.ctx, G, { layers: ALL, modelPaths: [], extent: EXTENT });
    for (const p of r.points) {
      expect(p[0]).toBeGreaterThanOrEqual(EXTENT.x0);
      expect(p[0]).toBeLessThanOrEqual(EXTENT.x1);
      expect(p[1]).toBeGreaterThanOrEqual(EXTENT.y0);
      expect(p[1]).toBeLessThanOrEqual(EXTENT.y1);
    }
  });

  it("draws the simulation's own paths where the 3D view draws its vehicles", () => {
    const sim = createSim();
    for (const stage of [1, 4]) {
      const lines = modelPathLines(stage, extents(sim));
      expect(lines.map((l) => l.path)).toHaveLength(16);
      for (const l of lines) {
        expect(l.xy.length, l.path).toBeGreaterThan(5);
        // Every drawn point is a vehicle pose of render.ts: geom() bent by warp().
        const g = geom(l.path, l.path === 'SR' || l.path === 'SL' ? 101.5 : 10, stage);
        const w = warp(g.x, g.y, g.a);
        expect(
          l.xy.some((p) => Math.hypot(p[0] - w.x, p[1] - w.y) < 1e-9),
          `${l.path} stage ${stage}`,
        ).toBe(true);
      }
    }
    // The Temple right-turn lane moves at stage 4; nothing else does.
    const s1 = modelPathLines(1, extents(sim));
    const s4 = modelPathLines(4, extents(sim));
    expect(s1.filter((l, i) => JSON.stringify(l) !== JSON.stringify(s4[i])).map((l) => l.path)).toEqual(['TR']);
  });
});

describe('reference overlay: arrowheads', () => {
  /** The way they were placed before: a point looked up from the start of the line for every 14 m. */
  const lookedUp = (line: XY[]) => {
    const len = polylineLength(line);
    const at: number[] = [];
    for (let s = 7; s < len - 4; s += 14) at.push(s);
    at.push(Math.max(len - 1.2, len / 2));
    return at.map((s) => pointAt(line, s));
  };

  it('are where they were on every path of the dataset: every 14 m, and one just before the end', () => {
    for (const f of G.layers.paths.features) {
      const want = lookedUp(f.xy);
      const got = arrowheads(f.xy);
      expect(got.length).toBe(want.length);
      got.forEach((q, i) => {
        expect(q.xy[0]).toBeCloseTo(want[i].xy[0], 9);
        expect(q.xy[1]).toBeCloseTo(want[i].xy[1], 9);
        expect(q.dir).toEqual(want[i].dir);
      });
    }
  });

  it('a line of any length gets at most MAX_ARROWHEADS, found in one walk along it', () => {
    // 50,000 vertices zigzagging across a 5 km extent: about 250,000 km of line, which a lookup every 14 m could not
    // finish (the review's case).
    const line: XY[] = Array.from({ length: 50_000 }, (_, i): XY => [i % 2 ? 2500 : -2500, (i % 7) * 100]);
    const t0 = performance.now();
    const got = arrowheads(line);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(got.length).toBe(MAX_ARROWHEADS);
    for (const q of got) expect(Math.hypot(q.dir[0], q.dir[1])).toBeCloseTo(1, 9);
    expect(arrowheads([[0, 0]])).toEqual([]);
    expect(
      arrowheads([
        [1, 1],
        [1, 1],
      ]),
    ).toEqual([]);
  });
});

describe('reference overlay: read-only', () => {
  it('painting the overlay between steps leaves the engine state bit-identical', () => {
    const run = (withOverlay: boolean): string[] => {
      const sim = createSim();
      sim.S.flags.traffic = 3;
      sim.S.profile = '2023PM';
      const digests: string[] = [];
      for (const stage of [1, 4]) {
        sim.setStage(stage);
        sim.addTrain(1);
        for (let i = 0; i < 12; i++) {
          sim.advance(10);
          if (withOverlay) {
            const r = recorder();
            paintReferenceOverlay(r.ctx, G, {
              layers: ALL,
              modelPaths: modelPathLines(sim.S.stage, extents(sim)),
              extent: EXTENT,
            });
          }
          digests.push(canonicalState(sim.S));
        }
      }
      return digests;
    };
    const plain = run(false);
    const overlaid = run(true);
    expect(overlaid).toEqual(plain);
    // The run is long enough to mean something: vehicles moved and a train came through.
    expect(new Set(plain).size).toBe(plain.length);
  });

  it('the overlay modules cannot reach the engine: no value import from the simulation or signal code', () => {
    // The page hands the overlay a stage getter and three lengths (app.ts). Types aside, the overlay's own modules
    // import nothing from src/simulation or src/signals, so they hold nothing they could call to change a result.
    for (const file of [
      'src/rendering/reference-overlay.ts',
      'src/ui/reference-overlay-panel.ts',
      'src/geometry/reference-geometry.ts',
    ]) {
      const src = ts.createSourceFile(file, readFileSync(resolve(ROOT, file), 'utf8'), ts.ScriptTarget.ES2022, true);
      const bad: string[] = [];
      src.forEachChild((n) => {
        if (!ts.isImportDeclaration(n)) return;
        const from = (n.moduleSpecifier as ts.StringLiteral).text;
        if (!/\/(simulation|signals)\//.test(from)) return;
        if (!n.importClause?.isTypeOnly) bad.push(from);
      });
      expect(bad, file).toEqual([]);
      // The one dynamic import allowed is the panel fetching a dataset shipped with the page.
      const dynamic = [...src.text.matchAll(/import\((['"])(.+?)\1\)/g)].map((m) => m[2]);
      expect(
        dynamic.filter((d) => !/^\.\.\/\.\.\/data\/reference\/[\w-]+\.json$/.test(d)),
        file,
      ).toEqual([]);
    }
  });

  it('the engine, the studies and the Worker read no reference dataset', () => {
    for (const dir of ['src/simulation', 'src/signals', 'study', 'src/workers', 'worker']) {
      const out = ts.sys.readDirectory(resolve(ROOT, dir), ['.ts'], undefined, undefined);
      expect(out.length, dir).toBeGreaterThan(0);
      for (const f of out) expect(/reference-geometry|reference-overlay/.test(readFileSync(f, 'utf8')), f).toBe(false);
    }
  });

  it('a dataset without terrain or without some layers is drawn without them', () => {
    const g = synthetic();
    g.layers.curbs.features = [];
    const r = recorder();
    const drawn = paintReferenceOverlay(r.ctx, g, { layers: ALL, modelPaths: [], extent: EXTENT });
    expect(drawn).toMatchObject({ curbs: 0, terrain: 0, rails: COUNTS.rails, paths: COUNTS.paths });
  });
});
