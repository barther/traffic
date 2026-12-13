// Element lookup by id within the page root (the legacy page's $ helper). The page's elements are static, so a
// missing one is a broken page and fails loudly.

export type Lookup = <T extends HTMLElement = HTMLElement>(id: string) => T;

export function lookup(root: ParentNode): Lookup {
  return <T extends HTMLElement = HTMLElement>(id: string): T => {
    const el = root.querySelector<T>('#' + id);
    if (!el) throw new Error('Missing element #' + id);
    return el;
  };
}
