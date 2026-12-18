import { demo, published } from './demo.ts';
import { home, petition } from './home.ts';
import { brand, masthead, footer, studyMark, versionBadge, type Page } from './shell.ts';

export function pageHTML(page: Page) {
  const study = `<main class="inner research"><h1>The technical study</h1><p>${studyMark('Simulated')} ${versionBadge('1.0.0')} ${versionBadge('3.0.1 dev')}</p>
 <p>Read the published findings and assumptions alongside the simulation. The reconstructed site is still in development.</p>
 <a class="action" href="/?simulation=1.0.0#study-version">Read the full study →</a> <a class="action outline" href="/?simulation=3.0.1">Open the engineering workspace →</a>${published}</main>`;
  const content = { home, demo, study, petition: petition(true) };
  return `<div class="campaign" data-page="${page}">${masthead(page)}${content[page]}${footer}</div>`;
}
export const title = (page: Page) =>
  brand +
  ' · ' +
  {
    home: 'Sweetwater Road, Lithia Springs',
    demo: 'Side by side',
    study: 'The technical study',
    petition: 'The petition',
  }[page];
