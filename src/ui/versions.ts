// The simulation versions a reader can open, as a row of links under the page header. Each version is a page of its
// own (?simulation=<version>); the current one is marked. This is navigation only: choosing a version reloads the
// page on it, and nothing here reads or changes an engine.
import {
  IN_DEVELOPMENT,
  PAGE_SIMULATION_VERSION,
  VERSION_GEOMETRY,
  type SimulationVersion,
} from '../simulation/version.ts';

export function siteVersionLabel(version: SimulationVersion) {
  return version + (IN_DEVELOPMENT.includes(version) ? ', in development' : ', frozen');
}

/** What each version is, in a few words, for the reader choosing one. */
export const VERSION_LABELS: Readonly<
  Record<Exclude<SimulationVersion, '3.1.0' | '3.1.1' | '3.1.2' | '3.1.3' | '3.1.4' | '3.1.6' | '3.1.9'>, string>
> = {
  '3.1.8': 'proposed redesign with evening northbound queue detection',
  '3.1.7': 'earlier timing with independent US 78 left arrows',
  '3.1.5': 'earlier timing with extended US 78 turn bays',
  '3.0.1': 'reconstructed site, corrected',
  '3.0.0': 'reconstructed site, before the corrections',
  '2.0.0': 'schematic model, corrected',
  '1.0.0': 'schematic model, as published',
};

/** The versions, newest first. */
export const PAGE_VERSION_ORDER = Object.keys(VERSION_LABELS) as (keyof typeof VERSION_LABELS)[];

/** The address of a version's page: all simulator pages use explicit versions. */
export function versionHref(version: SimulationVersion): string {
  return `/?simulation=${version}`;
}

/** Puts the row of version links after the page header (once). */
export function mountVersionLinks(root: HTMLElement, current: SimulationVersion): HTMLElement {
  const doc = root.ownerDocument;
  root.querySelector('#versions')?.remove();
  root.querySelector('#study-return')?.remove();
  const back = doc.createElement('nav');
  back.id = 'study-return';
  back.className = 'versions-return';
  back.setAttribute('aria-label', 'Return to Temple’s Turn');
  for (const [href, label] of [
    ['/study', '← Technical study'],
    ['/simulation', 'Engineering workspace'],
    ['/', 'The campaign'],
  ]) {
    const a = doc.createElement('a');
    a.href = href;
    a.textContent = label;
    back.append(a);
  }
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
  if (header) header.after(back, nav);
  else root.prepend(back, nav);
  return nav;
}
