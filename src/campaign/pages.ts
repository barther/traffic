import { petition } from './petition.ts';
import { demo } from './demo.ts';
import { home } from './home.ts';
import { brand, masthead, footer, type Page } from './shell.ts';

export function pageHTML(page: Page, study = '', pathname?: string) {
  const content = { home, demo, study, petition };
  return `<div class="campaign" data-page="${page}">${masthead(page, pathname)}${content[page]}${footer}</div>`;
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
