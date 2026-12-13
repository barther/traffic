// Colours both renderers draw with, read from the stylesheet's custom properties (legacy page C and readTokens), so the
// map and the 3D overlays follow the page's design tokens. The palette is one shared, mutable object: readTokens()
// refills it in place (again once the web fonts have loaded, as the legacy page did) and every painter reads the
// current values.

/** Custom properties read from :root (without the leading --). */
export const TOKEN_KEYS = [
  'land',
  'road',
  'mark',
  'ctr',
  'ballast',
  'rail',
  'veh',
  'veh-2',
  'ink',
  'muted',
  'accent',
  'accent-ink',
  'loop',
  'surface',
  'line',
  'bad',
  'warn',
  'sig-r',
  'sig-y',
  'sig-g',
  'lamp-off',
] as const;

export type TokenKey = (typeof TOKEN_KEYS)[number];

/** Ground colours derived from the tokens on the flat map; the 3D ground texture overrides them (render.ts). */
export type DerivedKey = 'tie' | 'row' | 'shoulder' | 'lot' | 'land2' | 'land3';

export type Palette = Record<TokenKey | DerivedKey, string>;

export function createPalette(): Palette {
  const C = {} as Palette;
  for (const k of TOKEN_KEYS) C[k] = '';
  C.tie = C.row = C.shoulder = C.lot = C.land2 = C.land3 = '';
  return C;
}

/** Fills C from the document's computed custom properties (legacy readTokens). */
export function readTokens(C: Palette, doc: Document): void {
  const cs = getComputedStyle(doc.documentElement);
  TOKEN_KEYS.forEach((k) => {
    C[k] = cs.getPropertyValue('--' + k).trim();
  });
  C.tie = C.rail;
  C.row = C.land;
  C.shoulder = C.road;
  C.lot = C.land;
  C.land2 = C.land;
  C.land3 = C.land;
}
