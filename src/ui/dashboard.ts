// The controller readout under the map (legacy renderDom, renderPerf, setHead, chip): what the controller is doing,
// the signal indications, the requests the controller can see, the run counters, the performance table and figures,
// the clock, the event log and the halt box. Signal lamps show the displayed indications from signals/display.ts.
// Rendering reads the simulation and never changes it.
import { fmt } from '../shared/format.ts';
import { displayedIndications } from '../signals/display.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { PhaseStat } from '../simulation/types.ts';
import type { Lookup } from './dom.ts';

/** Row order of the performance table. */
const ORDER = ['Southbound', 'Northbound', 'Northbound left', 'Temple', 'US 78 through', 'US 78 left', 'US 78 right'];

function chip(label: string, cls?: string): string {
  return '<span class="chip ' + (cls || '') + '">' + label + '</span>';
}

/** The q quantile by rank, without interpolation. */
function pctl(a: number[], q: number): number {
  if (!a.length) return 0;
  const b = a.slice().sort((x, y) => x - y);
  return b[Math.min(b.length - 1, Math.floor(q * b.length))];
}

function avg(a: number[]): number {
  let t = 0;
  for (let i = 0; i < a.length; i++) t += a[i];
  return a.length ? t / a.length : 0;
}

const US78_LANES = {
  EBT: 'EB through',
  EBL: 'EB left',
  WBT: 'WB through',
  WBL: 'WB left',
} as const;

export class Dashboard {
  private readonly $: Lookup;
  private readonly sim: Simulation;
  /** Whether the scenario controls are locked for a watched test (KI-33; always false on versions without it). */
  private readonly locked: () => boolean;
  /** Readout count; the performance table is rebuilt on every fifth. */
  private perfN = 0;

  constructor($: Lookup, sim: Simulation, locked: () => boolean = () => false) {
    this.$ = $;
    this.sim = sim;
    this.locked = locked;
    if (sim.behavior.has('KI-94')) {
      const anchor = $('h-SB');
      for (const [key, label] of Object.entries(US78_LANES)) {
        const head = anchor.ownerDocument.createElement('div');
        head.id = 'h-' + key;
        head.className = 'head';
        const lamp = anchor.ownerDocument.createElement('span');
        lamp.className = 'lamp';
        head.append(lamp, 'US 78 ' + label);
        anchor.before(head);
      }
    }
  }

  private setHead(id: string, s: string, on: boolean): void {
    const el = this.$(id);
    el.classList.toggle('off', !on);
    el.firstElementChild?.setAttribute('data-s', on ? s : '');
  }

  /** Updates the whole readout (legacy renderDom, up to the watched-test check, which the scorecard does). */
  render(): void {
    const $ = this.$;
    const sim = this.sim;
    const S = sim.S;
    const D = displayedIndications(S);
    const c = S.calls || {};
    const st = S.stage;
    const Cn = S.counters;
    const r = sim.reason();
    $('reason').setAttribute('data-tone', r.tone);
    $('reason-text').textContent = r.text;
    const separate = st === 4 && sim.behavior.has('KI-94');
    this.setHead('h-M', D.M, !separate);
    this.setHead('h-ML', D.ML, !separate);
    if (sim.behavior.has('KI-94')) {
      $('h-M').hidden = $('h-ML').hidden = separate;
      for (const key of Object.keys(US78_LANES) as (keyof typeof US78_LANES)[]) {
        const id = 'h-' + key;
        $(id).hidden = !separate;
        this.setHead(id, D[key], separate);
      }
    }
    this.setHead('h-SB', D.SB, true);
    this.setHead('h-XN', D.XN, true);
    this.setHead('h-NLA', D.NLA, true);
    this.setHead('h-TL', D.TL, st === 4);
    this.setHead('h-TR', D.TR, st === 4);
    const dead = S.flags.fault && st >= 3;
    let html = '';
    html += st === 4 ? chip('A approach', dead ? 'alarm' : c.a ? 'on' : 'live') : chip('A not built');
    html +=
      st >= 3
        ? chip(st === 4 ? 'B clear-zone watch' : 'B before tracks', dead ? 'alarm' : c.b ? 'on' : 'live')
        : chip('B not installed');
    html += chip(st === 4 ? 'C clear-zone watch' : 'C loops past tracks', c.c ? 'on' : 'live');
    html += st === 4 ? chip('D Temple left', c.d ? 'on' : 'live') + chip('E Temple right', c.e ? 'on' : 'live') : '';
    html += chip('Northbound loop', c.nb || c.nl ? 'on' : 'live');
    html += chip('US 78 left lanes', c.el || c.wl ? 'on' : 'live');
    if (c.recall) html += chip('Recall every cycle', 'on');
    if (c.fb) html += chip('Fallback recall', 'alarm');
    if (st === 4 && S.zoneHold) html += chip('Vehicle standing in the zone', 'alarm');
    if (st === 4) html += chip(S.flags.blocked ? 'Exit: no space' : 'Exit: clear', S.flags.blocked ? 'warn' : 'live');
    if (S.pre) html += chip('Railroad preempt', 'warn');
    $('chips').innerHTML = html;
    let mw = Cn.maxWait;
    for (let i = 0; i < S.veh.length; i++) {
      const v = S.veh[i];
      if ((v.path === 'SB' || v.path === 'TL') && !v.done && v.stopped > mw) mw = v.stopped;
    }
    $('s-served').textContent = String(Cn.served);
    $('s-wait').textContent = fmt(mw);
    $('s-missed').textContent = String(Cn.missed);
    $('s-second').textContent = String(st === 4 ? Cn.stood : Cn.second);
    $('l-second').textContent = st === 4 ? 'stood in the clear zone' : 'green ended early';
    $('s-blk').textContent = String(Cn.blockages);
    $('s-empty').textContent = String(Cn.empty);
    $('s-back').textContent = String(S.pend.length);
    $('s-held').textContent = String(Cn.held);
    $('s-box').textContent = String(Cn.boxStood);
    $('st-back').classList.toggle('flag', S.pend.length > 20);
    $('st-box').classList.toggle('flag', Cn.boxStood > 0);
    if (++this.perfN % 5 === 1) this.renderPerf();
    $('st-missed').classList.toggle('flag', Cn.missed > 0);
    $('st-second').classList.toggle('flag', (st === 4 ? Cn.stood : Cn.second) > 0);
    $('st-blk').classList.toggle('flag', Cn.blockages > 0);
    $('clock').textContent = 'Sim time ' + fmt(S.t);
    const items = S.log.slice(-7).reverse();
    let lh = '';
    for (let i = 0; i < items.length; i++)
      lh +=
        '<li class="' + items[i].kind + '"><time>' + fmt(items[i].t) + '</time><span>' + items[i].text + '</span></li>';
    $('log').innerHTML = lh || '<li class="none"><span class="empty">Nothing yet.</span></li>';
    $('halt').hidden = !S.halt;
    if (S.halt) $('halt-text').textContent = S.halt;
    $<HTMLInputElement>('block').checked = S.flags.blocked;
    $<HTMLInputElement>('fault').checked = S.flags.fault;
    $<HTMLButtonElement>('send-train').disabled = $<HTMLButtonElement>('send-train-w').disabled =
      !!S.pre || this.locked();
  }

  /** The performance table and the figures beside it (legacy renderPerf). */
  private renderPerf(): void {
    const $ = this.$;
    const S = this.sim.S;
    const P = S.perf;
    const Cn = S.counters;
    const st = S.stage;
    let h = '';
    let k = '';
    const cw: Record<string, number[]> = {};
    const ch: Record<string, number> = {};
    function open(grp: string, w: number): void {
      (cw[grp] || (cw[grp] = [])).push(w);
    }
    for (let i = 0; i < S.veh.length; i++) {
      const v = S.veh[i];
      if (v.out) continue;
      open(v.grp, v.w);
      if (!(ch[v.grp] >= v.hw)) ch[v.grp] = v.hw;
    }
    for (let i = 0; i < S.pend.length; i++) {
      const e = S.pend[i];
      open(
        e.turn === 'EL' || e.turn === 'WL'
          ? 'US 78 left'
          : e.turn === 'WR' || e.path === 'ER'
            ? 'US 78 right'
            : e.path === 'TP'
              ? 'Temple'
              : e.path === 'SB'
                ? 'Southbound'
                : e.path === 'NB'
                  ? 'Northbound'
                  : e.path === 'NL'
                    ? 'Northbound left'
                    : 'US 78 through',
        S.t - e.t,
      );
    }
    for (let i = 0; i < ORDER.length; i++) {
      const g = ORDER[i];
      const a = P.wait[g] || [];
      const w = cw[g] || [];
      const all = a.concat(w);
      let mx = 0;
      for (let j = 0; j < all.length; j++) if (all[j] > mx) mx = all[j];
      h +=
        '<tr><th scope="row">' +
        g +
        '</th><td>' +
        a.length +
        '</td><td>' +
        w.length +
        '</td><td>' +
        (all.length ? Math.round(pctl(all, 0.95)) + ' s' : '-') +
        '</td><td>' +
        Math.round(mx) +
        ' s</td><td>' +
        Math.round(Math.max(P.head[g] || 0, ch[g] || 0)) +
        ' s</td></tr>';
    }
    $<HTMLTableElement>('perf').tBodies[0].innerHTML = h;
    function row(l: string, val: string, flag?: boolean): void {
      k += '<dt>' + l + '</dt><dd' + (flag ? ' class="flag"' : '') + '>' + val + '</dd>';
    }
    const mv: number[] = [];
    const cr: number[] = [];
    P.nl.forEach((e) => {
      if (e.move != null) mv.push(e.move);
      if (e.cross != null) cr.push(e.cross);
    });
    const dl: string[] = [];
    const AP = ['EB', 'WB', 'NB', 'SB', 'Temple'];
    AP.forEach((a) => {
      const q = P.delay[a];
      if (q && q.n) {
        const d = q.s / q.n;
        const sig = a !== 'Temple' || st === 4;
        dl.push(
          a +
            ' ' +
            d.toFixed(0) +
            ' s ' +
            (sig
              ? d <= 10
                ? 'A'
                : d <= 20
                  ? 'B'
                  : d <= 35
                    ? 'C'
                    : d <= 55
                      ? 'D'
                      : d <= 80
                        ? 'E'
                        : 'F'
              : d <= 10
                ? 'A'
                : d <= 15
                  ? 'B'
                  : d <= 25
                    ? 'C'
                    : d <= 35
                      ? 'D'
                      : d <= 50
                        ? 'E'
                        : 'F'),
        );
      }
    });
    row('Average approach delay and level of service, vehicles served', dl.length ? dl.join(' &middot; ') : 'none yet');
    row(
      'Northbound green arrow to first vehicle moving',
      mv.length
        ? avg(mv).toFixed(1) + ' s avg, ' + Math.max(...mv).toFixed(1) + ' s max (' + mv.length + ')'
        : 'none yet',
      P.nlFail > 0,
    );
    row(
      'Northbound green arrow to first vehicle over the stop line',
      cr.length ? avg(cr).toFixed(1) + ' s avg' : 'none yet',
    );
    row(
      'US 78 left queue: start after green arrow, 1st to 4th',
      P.mlStart[0].length ? P.mlStart.map((x) => (x.length ? avg(x).toFixed(1) : '-')).join(' / ') + ' s' : 'none yet',
    );
    row(
      'Southbound first vehicle over the stop line after green',
      P.first.length ? avg(P.first).toFixed(1) + ' s' : 'none yet',
    );
    row('Southbound queue headway after the third vehicle', P.hwN ? (P.hwSum / P.hwN).toFixed(2) + ' s' : 'none yet');
    function per(x: PhaseStat): string {
      return x.n ? (x.served / x.n).toFixed(1) : '-';
    }
    function un(x: PhaseStat): string {
      return x.green > 1 ? Math.round((100 * x.unused) / x.green) + '%' : '-';
    }
    row(
      'Vehicles per phase: Sweetwater / ' + (st === 4 ? 'Temple / ' : '') + 'US 78 lefts',
      per(P.ph.SW) + ' / ' + (st === 4 ? per(P.ph.TEMPLE) + ' / ' : '') + per(P.ph.ML),
    );
    row(
      'Green with nobody approaching, same order',
      un(P.ph.SW) + ' / ' + (st === 4 ? un(P.ph.TEMPLE) + ' / ' : '') + un(P.ph.ML),
    );
    if (st === 4)
      row(
        'Standing inside the clear zone',
        Cn.stood + ' vehicle' + (Cn.stood === 1 ? '' : 's') + ', ' + Cn.zoneSec.toFixed(1) + ' s',
        Cn.stood > 0,
      );
    row(
      'Standing inside the US 78 intersection',
      Cn.boxStood + ' vehicle' + (Cn.boxStood === 1 ? '' : 's') + ', ' + Cn.boxSec.toFixed(1) + ' s',
      Cn.boxStood > 0,
    );
    row('Stopped on the tracks', String(Cn.blockages), Cn.blockages > 0);
    row('Green arrow shown with a conflicting vehicle inside', Cn.protBad.toFixed(1) + ' s', Cn.protBad > 0);
    if (st === 4)
      row(
        'Clearances run on a timer, detection failed',
        Cn.unverified + (Cn.falseClear ? ' (' + Cn.falseClear + ' with a vehicle still in the path)' : ''),
        Cn.falseClear > 0,
      );
    $('kv').innerHTML = k;
  }
}
