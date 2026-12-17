// The acceptance-test scorecard (legacy blank, startWorker, done, pump, schedule, renderScore, the score-table click
// handler and the watched-test check at the end of renderDom).
//
// Each cell is run to completion in a fresh engine with default timing by a background Web Worker
// (src/workers/simulation.worker.ts), one test at a time, so the map keeps moving. If the worker cannot be created or
// fails, the remaining tests run here on the main thread, one every 40 ms. Selecting a cell instead runs that test on
// the page's own engine ("watch"), at 12x, and records its result in the cell when it finishes.
//
// LEGACY BEHAVIOUR, preserved (docs/architecture/legacy-inventory.md, item 2; KI-20): the worker uses default timing
// and demand, while a watched test runs on the page's engine, whose K keeps any timing plan chosen in the menu and
// whose S keeps what reset() keeps, including the demand multiplier S.load; the two can disagree.
// The group rows are positional (item 10): before test 0 and before test 7.
import type { TestResult } from '../simulation/matrix.ts';
import { TESTS, testApplies } from '../simulation/scorecard.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { ScoreRequest, ScoreResponse } from '../workers/protocol.ts';
import { scoreReply } from '../workers/score.ts';
import type { Lookup } from './dom.ts';

export const STAGE_NAMES: Record<number, string> = {
  1: 'Existing signal',
  2: 'Minimum recall',
  3: 'Detection pilot',
  4: 'Unified signal',
};

export interface Cell {
  /** pass, fail, na (not applicable), pend (still running). */
  status: TestResult['status'] | 'pend' | null;
  note: string;
}

/** Results by stage (1 to 4) and test id. */
export type Matrix = Record<number, Record<string, Cell>>;

export interface CellRef {
  stage: number;
  id: string;
}

export interface ScorecardHooks {
  /** A cell was selected and its test started on the page's engine: unpause, run at 12x, sync the controls. */
  watchStarted(): void;
  /** The watched test finished: back to 1x. */
  watchFinished(): void;
}

export interface ScorecardOptions {
  $: Lookup;
  sim: Simulation;
  /** The map box, scrolled into view when a watched test starts. */
  mapBox: HTMLElement;
  reduceMotion: boolean;
  hooks: ScorecardHooks;
}

/** A matrix with every applicable cell pending (legacy blank). */
function blank(): Matrix {
  const m: Matrix = {};
  for (let q = 1; q <= 4; q++) {
    m[q] = {};
    for (let i = 0; i < TESTS.length; i++)
      m[q][TESTS[i].id] = testApplies(q, TESTS[i].id)
        ? { status: 'pend', note: 'This test is still running.' }
        : { status: 'na', note: 'Not applicable at this stage.' };
  }
  return m;
}

export class Scorecard {
  matrix: Matrix = blank();
  selected: CellRef | null = null;
  watch: CellRef | null = null;
  private readonly $: Lookup;
  private readonly sim: Simulation;
  private readonly mapBox: HTMLElement;
  private readonly reduceMotion: boolean;
  private readonly hooks: ScorecardHooks;
  /** Generation of the current schedule; results from an older one are dropped. */
  private gen = 0;
  /**
   * KI-32 (versions that correct it): a generation per stage, so re-running one stage's column leaves the other stages'
   * queued tests, and the test in progress, in place.
   */
  private readonly stageGen: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  private worker: Worker | null = null;
  private queue: ScoreRequest[] = [];
  private cur: ScoreRequest | null = null;
  /** The class and content of every result cell as last written, in table order; empty before the first render. */
  private drawn: { cls: string; html: string }[] = [];

  constructor(o: ScorecardOptions) {
    this.$ = o.$;
    this.sim = o.sim;
    this.mapBox = o.mapBox;
    this.reduceMotion = o.reduceMotion;
    this.hooks = o.hooks;
    this.$('score').addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest('button[data-test]') : null;
      if (!b) return;
      this.watchCell(+(b.getAttribute('data-stage') || 0), b.getAttribute('data-test') || '');
    });
  }

  /** Clears the matrix and starts the background worker (legacy matrix=blank(); startWorker()). */
  start(): void {
    this.matrix = blank();
    try {
      const w = new Worker(new URL('../workers/simulation.worker.ts', import.meta.url), { type: 'module' });
      this.worker = w;
      w.onmessage = (e: MessageEvent<ScoreResponse>) => {
        this.done(e.data);
      };
      w.onerror = () => {
        // The worker is given up (and its thread released); the tests go on in the page, the one in progress first.
        w.onmessage = null;
        w.onerror = null;
        w.terminate();
        this.worker = null;
        if (this.cur) {
          this.queue.unshift(this.cur);
          this.cur = null;
        }
        this.pump();
      };
    } catch {
      this.worker = null;
    }
  }

  private done(d: ScoreResponse): void {
    this.cur = null;
    const w = this.watch;
    const current = this.perStage ? d.g === this.stageGen[d.stage] : d.g === this.gen;
    // A watched result may have finished while this worker request was queued.
    // Only an explicit reschedule makes the cell pending again.
    if (current && this.matrix[d.stage][d.id].status === 'pend' && !(w && w.stage === d.stage && w.id === d.id)) {
      this.matrix[d.stage][d.id] = d.res;
      this.render();
    }
    this.pump();
  }

  private pump(): void {
    if (this.cur || !this.queue.length) return;
    const q = this.queue.shift() as ScoreRequest;
    this.cur = q;
    if (this.worker) this.worker.postMessage(q);
    else
      setTimeout(() => {
        this.done(scoreReply(q));
      }, 40);
  }

  /** No test is running or queued in the background (read by the browser tests; changes nothing). */
  get idle(): boolean {
    return !this.cur && !this.queue.length;
  }

  /** Whether the page's version keeps a generation per stage (KI-32). */
  private get perStage(): boolean {
    return this.sim.behavior.has('KI-32');
  }

  /**
   * Marks every applicable test of the given stages pending and queues them (legacy schedule). The legacy schedule
   * started a new generation for all stages and emptied the queue, dropping the other stages' tests (KI-32); a version
   * that corrects KI-32 replaces only the given stages' tests.
   */
  schedule(stages: number[]): void {
    const S = this.sim.S;
    this.gen++;
    if (this.perStage) {
      for (const q of stages) this.stageGen[q]++;
      this.queue = this.queue.filter((q) => !stages.includes(q.stage));
    } else this.queue = [];
    for (let i = 0; i < TESTS.length; i++)
      for (let j = 0; j < stages.length; j++) {
        const q = stages[j];
        const id = TESTS[i].id;
        if (testApplies(q, id)) {
          this.matrix[q][id] = { status: 'pend', note: 'This test is still running.' };
          const g = this.perStage ? this.stageGen[q] : this.gen;
          this.queue.push({ g, stage: q, id: id, recall: S.recallMin, version: this.sim.version });
        }
      }
    this.render();
    this.pump();
  }

  /** Stops watching (a stage change or restart). */
  clearWatch(): void {
    this.watch = null;
  }

  /** Runs a cell's test on the page's engine (legacy score-table click handler). */
  private watchCell(st: number, id: string): void {
    const sim = this.sim;
    sim.setStage(st);
    sim.startTest(id);
    this.watch = { stage: st, id: id };
    this.selected = null;
    this.hooks.watchStarted();
    this.render();
    const box = this.mapBox;
    const bb = box.getBoundingClientRect();
    if (bb.top < 0 || bb.bottom > window.innerHeight)
      box.scrollIntoView({ behavior: this.reduceMotion ? 'auto' : 'smooth', block: 'center' });
  }

  /** Records the watched test's result once it has finished (end of legacy renderDom). */
  checkWatch(): void {
    const S = this.sim.S;
    const w = this.watch;
    if (w && S.test && S.test.done) {
      this.matrix[w.stage][w.id] = { status: S.test.status, note: S.test.note };
      this.selected = { stage: w.stage, id: w.id };
      this.watch = null;
      this.hooks.watchFinished();
      this.render();
    }
  }

  /**
   * Draws the score table and the note under it (legacy renderScore), with the legacy page's markup. The table is
   * written whole the first time; after that only a cell whose class or content changed is rewritten, so a result
   * arriving (some sixty times while the tests run) no longer replaces every button: a click in progress on another
   * cell is not lost, and keyboard focus stays where it was (put back on a rewritten cell that had it).
   */
  render(): void {
    const $ = this.$;
    const st = this.sim.S.stage;
    const matrix = this.matrix;
    const watch = this.watch;
    const selected = this.selected;
    const table = $<HTMLTableElement>('score');
    let h = '<tr><th scope="col">Test</th>';
    for (let s = 1; s <= 4; s++)
      h += '<th scope="col" class="' + (s === st ? 'cur' : '') + '">' + STAGE_NAMES[s] + '</th>';
    if (table.tHead) {
      const ths = table.tHead.rows[0]?.cells;
      if (this.drawn.length && ths?.length === 5) for (let s = 1; s <= 4; s++) ths[s].className = s === st ? 'cur' : '';
      else table.tHead.innerHTML = h + '</tr>';
    }
    let b = '';
    const cells: { cls: string; html: string }[] = [];
    for (let i = 0; i < TESTS.length; i++) {
      const T = TESTS[i];
      if (i === 0 || i === 7)
        b +=
          '<tr class="grp"><th scope="colgroup" colspan="5">' +
          (i ? 'Added after the independent review' : 'From page 4 of the plan') +
          '</th></tr>';
      b += '<tr><th scope="row">' + T.name + '</th>';
      for (let s = 1; s <= 4; s++) {
        const r = matrix[s][T.id];
        const run = watch && watch.stage === s && watch.id === T.id;
        const sel = selected && selected.stage === s && selected.id === T.id;
        const cls = run ? 'run' : r.status;
        const lab = run
          ? 'Running'
          : r.status === 'pass'
            ? 'Pass'
            : r.status === 'fail'
              ? 'Fail'
              : r.status === 'pend'
                ? '&hellip;'
                : 'n/a';
        const html =
          r.status === 'na'
            ? '<span class="res na" title="Not applicable at this stage">n/a</span>'
            : '<button class="res ' +
              cls +
              '" id="cell-' +
              s +
              '-' +
              T.id +
              '" data-stage="' +
              s +
              '" data-test="' +
              T.id +
              '" aria-pressed="' +
              (sel ? 'true' : 'false') +
              '" aria-label="' +
              T.name +
              ', ' +
              STAGE_NAMES[s] +
              ': ' +
              lab +
              '. Watch this test.">' +
              lab +
              '</button>';
        cells.push({ cls: s === st ? 'cur' : '', html });
        b += '<td class="' + (s === st ? 'cur' : '') + '">' + html + '</td>';
      }
      b += '</tr>';
    }
    const tds = table.tBodies[0].getElementsByTagName('td');
    if (this.drawn.length !== cells.length || tds.length !== cells.length) table.tBodies[0].innerHTML = b;
    else {
      const active = document.activeElement;
      const focused = active && table.contains(active) ? active.id : '';
      cells.forEach((c, k) => {
        if (c.cls !== this.drawn[k].cls) tds[k].className = c.cls;
        if (c.html !== this.drawn[k].html) tds[k].innerHTML = c.html;
      });
      if (focused && document.activeElement !== active)
        table.querySelector<HTMLElement>('#' + focused)?.focus({ preventScroll: true });
    }
    this.drawn = cells;
    const n = $('note');
    if (watch) {
      const wt = TESTS.filter((x) => x.id === watch.id)[0];
      n.innerHTML = '<b>' + STAGE_NAMES[watch.stage] + ' / ' + wt.name + '.</b> Running on the map at 12× speed.';
    } else if (selected) {
      const rr2 = matrix[selected.stage][selected.id];
      const tt = TESTS.filter((x) => x.id === selected.id)[0];
      n.innerHTML =
        '<b>' +
        STAGE_NAMES[selected.stage] +
        ' / ' +
        tt.name +
        ': ' +
        (rr2.status === 'pass' ? 'Pass' : rr2.status === 'fail' ? 'Fail' : 'Running') +
        '.</b> ' +
        rr2.note;
    } else n.textContent = 'Select a result to see why it passed or failed.';
  }
}
