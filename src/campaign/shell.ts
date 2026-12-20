import { PAGE_SIMULATION_VERSION } from '../simulation/version.ts';
export const brand = 'Temple’s Turn';
export type Page = 'home' | 'demo' | 'study' | 'petition';
type Evidence = 'Documented' | 'Reported' | 'Simulated' | 'Still open';
type StudyMark =
  | 'Measured'
  | 'Agency data'
  | 'Public source'
  | 'Field observation'
  | 'Unverified'
  | 'Derived'
  | 'Assumed'
  | 'Simulated'
  | 'Unresolved';
export function badge(mark: Evidence) {
  return `<span class="tag" data-evidence="${mark}">${mark}</span>`;
}
export function studyMark(mark: StudyMark) {
  return `<span class="tag" data-mark="${mark}">${mark}</span>`;
}
export function versionBadge(version: '1.0.0' | '3.0.1 dev' | typeof PAGE_SIMULATION_VERSION) {
  return `<span class="version" data-version="${version}">${version}</span>`;
}
export const sign = '<a href="/petition" class="action green">Read the petition</a>';
export const pause =
  '<button data-action="pause" aria-label="Pause simulation"><span aria-hidden="true">❚❚</span> <span class="pause-label">Pause</span></button>';
const studyLinks = [
  ['Brief', '/study'],
  ['Findings', '/study/findings'],
  ['Workspace', '/simulation'],
  ['Data', '/data'],
];
function linksFor(links: string[][], path: string) {
  return links
    .map(([name, url]) => `<a href="${url}" ${url === path ? 'aria-current="page"' : ''}>${name}</a>`)
    .join('');
}
export const workspaceNav = `<nav aria-label="Sections" id="context">${linksFor(studyLinks, '/simulation')}</nav><a href="/">The campaign</a>`;
export function masthead(page: Page, pathname = '/' + page) {
  const study = page === 'study';
  const links = study
    ? studyLinks
    : [
        ['The problem', '/#chapters'],
        ['Try it', '/demo'],
        ['The proposal', '/#proposal'],
      ];
  const context = `<nav id="context" aria-label="Sections">${linksFor(links, pathname)}${study ? '' : sign}</nav>`;
  return `<header class="mast">
<a class="brand" href="/"><svg viewBox="0 0 36 36" aria-hidden="true" width="36" height="36"><rect width="36" height="36" fill="#1F2224"/><path d="M14 0V36M14 10H36" stroke="#F4F2ED" stroke-width="6"/><path d="M0 23H36M0 28H36" stroke="#E2B93B" stroke-width="2"/></svg><span>${brand}<small>Sweetwater Rd · Lithia Springs, GA</small></span></a>
<nav class="switch" aria-label="Switch between campaign and study"><a href="/" ${study ? '' : 'aria-current="true"'}>The campaign</a><a href="/study" ${study ? 'aria-current="true"' : ''}>The technical study</a></nav>
${study ? `<div id="study-menu">${context}${sign}</div>` : context}
${page === 'home' || page === 'demo' ? pause : ''}
<button class="menu" aria-controls="${study ? 'study-menu' : 'context'}" aria-label="Open menu" aria-expanded="false">☰</button>${sign}</header>`;
}
export const footer = `<footer><div class="inner"><div><b>Place</b>Temple St · Sweetwater Rd · US 78<br>Lithia Springs, Douglas County, GA</div><div><b>What runs here</b>Simulation ${PAGE_SIMULATION_VERSION} · Proposed redesign<br>Earlier studies kept by version<br><a href="https://github.com/barther/traffic">Source code on GitHub</a></div><div><b>Sources</b>USGS lidar 2020 · USDA NAIP 2025<br>GDOT P.I. 0013563 · OpenStreetMap</div><div><b>Status</b>Independent resident project. No agency or railroad has reviewed or endorsed this work.</div></div></footer>`;
export const layouts =
  '<div class="group"><button data-layout="1" aria-pressed="true">Today</button><button data-layout="4" aria-pressed="false">Proposed redesign</button></div>';
export const times =
  '<div class="group"><button data-speed="1" aria-pressed="true">1×</button><button data-speed="4" aria-pressed="false">4×</button></div>';
export const train = '<button data-action="train">Send a train</button>';
export const demand = `<div class="group"><button data-profile="2023AM" aria-pressed="true">Morning rush <span>· 2023 AM</span></button><button data-profile="2023PM" aria-pressed="false">Evening rush <span>· 2023 PM</span></button></div>`;
export const driver = '<button data-action="driver">Driver’s view</button>';
export const map = (id: string) =>
  `<div class="map" data-map="${id}"><canvas tabindex="0" aria-label="${id} simulation. Select a vehicle or use arrow keys to inspect it."></canvas><div class="inspector" hidden><button aria-label="Close inspector">×</button><div></div></div></div>`;
export const scene = '<div class="scene" hidden></div>';
export const status = '<div class="status" role="status"></div>';
