// Movement diagnostics of the 3.0.1 page: a selector that sends one vehicle of any type on any route the geometry
// permits, and the account of demand by movement (src/simulation/movements.ts).
//
// The selector adds a vehicle to the simulation, which is one of the actions the page has always had (its "add a
// vehicle" buttons); it decides nothing else. A route that the present stage and timing plan prohibit is not sent,
// and the panel says why. The table only reads the simulation. Everything it shows is simulated.
import {
  MOVEMENT_NAMES,
  movementStats,
  restriction,
  ROUTES,
  unaccounted,
  type MovementStats,
  type Route,
} from '../simulation/movements.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { VehicleTypeName } from '../simulation/types.ts';
import './movement-panel.css';

const TYPES: readonly [VehicleTypeName, string][] = [
  ['car', 'Car'],
  ['moto', 'Motorcycle'],
  ['bus', 'Bus'],
  ['su', 'Single-unit truck'],
  ['semi', 'Tractor and semitrailer'],
];

const COLUMNS: readonly [keyof MovementStats, string, string][] = [
  ['requested', 'Requested', 'Arrivals generated, and vehicles sent by hand, whose route includes the movement'],
  ['restricted', 'Restricted', 'Of those, not admitted because the timing plan prohibits a movement of their route'],
  [
    'waiting',
    'Waiting at the edge',
    'Generated and not restricted, waiting at the edge of the model for room to enter',
  ],
  ['admitted', 'Admitted', 'Entered the model'],
  [
    'diverted',
    'Diverted',
    'Admitted, then gave up a left and took another route (from Temple Street to the right; from 3.1.9, a tractor-trailer from Sweetwater Road straight ahead)',
  ],
  ['completed', 'Completed', 'Admitted and finished the movement'],
  ['inProgress', 'In progress', 'Admitted, on the way to the movement or making it'],
  ['unserved', 'Unserved', 'Waiting at the edge or in progress: asked for the movement and has not made it'],
];

export interface MovementPanel {
  readonly element: HTMLElement;
  /** Brings the table and the selector's state up to date with the simulation. */
  render(): void;
  /** Sends one vehicle, as the Send button does. Returns what the panel then says. */
  send(route: string, type: VehicleTypeName): string;
}

/** Builds the panel after `after` and returns it. The simulation must keep the account (Simulation.S.mv). */
export function mountMovementPanel(doc: Document, after: Element, sim: Simulation): MovementPanel {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const root = el('section', '', 'site-movements');
  root.id = 'site-movements';
  root.append(el('h2', 'Movements (simulated)'));
  root.append(
    el(
      'p',
      'Send one vehicle on any route the geometry permits, and see every vehicle of this run by movement. Sixteen movements: through US 78 on each road, the eight turns at US 78, and the turns out of and into Temple Street. A vehicle that makes two of them (a Temple Street left that then turns at US 78) is counted in both.',
      'hint',
    ),
  );

  const send = el('div', '', 'send');
  const routeSel = el('select');
  routeSel.id = 'movement-route';
  for (const r of ROUTES) {
    const o = el('option', r.name);
    o.value = r.id;
    routeSel.append(o);
  }
  const typeSel = el('select');
  typeSel.id = 'movement-type';
  for (const [id, name] of TYPES) {
    const o = el('option', name);
    o.value = id;
    typeSel.append(o);
  }
  const button = el('button', 'Send one vehicle');
  button.id = 'movement-send';
  button.type = 'button';
  const routeLabel = el('label', 'Route');
  routeLabel.append(routeSel);
  const typeLabel = el('label', 'Vehicle');
  typeLabel.append(typeSel);
  send.append(routeLabel, typeLabel, button);
  const said = el('p', '', 'said');
  said.id = 'movement-said';
  said.setAttribute('role', 'status');
  root.append(send, said);

  const table = el('table');
  table.id = 'movement-stats';
  const head = el('tr');
  head.append(el('th', 'Movement'));
  for (const [, name, title] of COLUMNS) {
    const th = el('th', name);
    th.title = title;
    th.scope = 'col';
    head.append(th);
  }
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  const cells = new Map<string, HTMLTableCellElement>();
  const rows = new Map<string, HTMLTableRowElement>();
  for (const s of movementStats(sim.context) ?? []) {
    const tr = el('tr');
    tr.dataset.movement = s.movement;
    const name = el('td', `${MOVEMENT_NAMES[s.movement]} (${s.movement})`);
    tr.append(name);
    for (const [key] of COLUMNS) {
      const td = el('td', '0');
      td.dataset.col = key;
      cells.set(`${s.movement}.${key}`, td);
      tr.append(td);
    }
    rows.set(s.movement, tr);
    body.append(tr);
  }
  table.append(thead, body);
  const scroll = el('div', '', 'scroll');
  scroll.append(table);
  const check = el('p', '', 'hint');
  check.id = 'movement-check';
  root.append(scroll, check);
  after.after(root);

  const routeOf = (id: string): Route => ROUTES.find((r) => r.id === id) ?? ROUTES[0];
  let message = '';
  let refused = false;

  function state(): void {
    const why = restriction(sim.context, routeOf(routeSel.value).movements);
    button.disabled = why !== null;
    said.textContent = why ?? message;
    said.classList.toggle('refused', why !== null || refused);
  }

  function dispatch(routeId: string, type: VehicleTypeName): string {
    const route = routeOf(routeId);
    routeSel.value = route.id;
    typeSel.value = type;
    const why = restriction(sim.context, route.movements);
    refused = false;
    if (why) message = why;
    else {
      const v = sim.add(route.path, type, { ...route.options });
      const what = TYPES.find(([id]) => id === type)?.[1] ?? type;
      if (v) message = `Sent vehicle ${v.id}, a ${what.toLowerCase()}: ${route.name}.`;
      else {
        refused = true;
        message = 'No room at the edge of the model yet: the approach is backed up to it. Try again in a moment.';
      }
      sim.log(v ? `Sent by hand: ${what.toLowerCase()}, ${route.name}.` : message, v ? 'ok' : 'warn');
    }
    state();
    return said.textContent ?? '';
  }

  button.addEventListener('click', () => dispatch(routeSel.value, typeSel.value as VehicleTypeName));
  routeSel.addEventListener('change', () => {
    message = '';
    refused = false;
    state();
  });

  function render(): void {
    for (const s of movementStats(sim.context) ?? []) {
      for (const [key] of COLUMNS) {
        const td = cells.get(`${s.movement}.${key}`)!;
        const text = String(s[key]);
        if (td.textContent !== text) td.textContent = text;
      }
      rows.get(s.movement)!.classList.toggle('none', s.requested === 0);
    }
    const missing = unaccounted(sim.context);
    const text = missing.length
      ? `Not accounted for: ${missing.join('; ')}`
      : 'Every vehicle is accounted for: requested = restricted + waiting + admitted, and admitted = completed + diverted + in progress, for every movement.';
    if (check.textContent !== text) check.textContent = text;
    state();
  }

  render();
  return { element: root, render, send: dispatch };
}
