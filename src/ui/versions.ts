// The simulation versions a reader can open, as a row of links under the page header. Each version is a page of its
// own (?simulation=<version>); the current one is marked. This is navigation only: choosing a version reloads the
// page on it, and nothing here reads or changes an engine.
import {
  IN_DEVELOPMENT,
  PAGE_SIMULATION_VERSION,
  SIMULATION_VERSIONS,
  VERSION_GEOMETRY,
  type SimulationVersion,
} from '../simulation/version.ts';

/** What each version is, in a few words, for the reader choosing one. */
export const VERSION_LABELS: Readonly<Record<SimulationVersion, string>> = {
  '3.0.4': 'reconstructed site, wider semi left turns',
  '3.0.3': 'reconstructed site, southbound rail clearance',
  '3.0.2': 'reconstructed site, Stage 4 southbound signal correction',
  '3.0.1': 'reconstructed site, corrected',
  '3.0.0': 'reconstructed site, before the corrections',
  '2.0.0': 'schematic model, corrected',
  '1.0.0': 'schematic model, as published',
};

/** The versions, newest first. */
export const PAGE_VERSION_ORDER = (Object.keys(SIMULATION_VERSIONS) as SimulationVersion[]).slice().reverse();

/** The address of a version's page: the bare page for the default, ?simulation=<version> for the others. */
export function versionHref(version: SimulationVersion): string {
  return version === PAGE_SIMULATION_VERSION ? '/' : `/?simulation=${version}`;
}

/** Puts the row of version links after the page header (once). */
export function mountVersionLinks(root: HTMLElement, current: SimulationVersion): HTMLElement {
  const doc = root.ownerDocument;
  root.querySelector('#versions')?.remove();
  const nav = doc.createElement('nav');
  nav.id = 'versions';
  nav.className = 'versions';
  nav.setAttribute('aria-label', 'Simulation version');
  const lead = doc.createElement('span');
  lead.className = 'versions-lead';
  lead.textContent = 'Simulation version:';
  nav.append(lead);
  for (const v of PAGE_VERSION_ORDER) {
    const a = doc.createElement('a');
    a.href = versionHref(v);
    a.dataset.version = v;
    const tags = [VERSION_LABELS[v]];
    if (IN_DEVELOPMENT.includes(v)) tags.push('in development');
    if (v === PAGE_SIMULATION_VERSION) tags.push('default');
    a.textContent = `${v} (${tags.join(', ')})`;
    a.title =
      VERSION_GEOMETRY[v] === 'site'
        ? 'The simulation drawn on the geographic reconstruction of the intersection'
        : 'The simulation drawn on the schematic model of the intersection, with the scorecard';
    if (v === current) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  const header = root.querySelector('header');
  if (header) header.after(nav);
  else root.prepend(nav);
  return nav;
}
