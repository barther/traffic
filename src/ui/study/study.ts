// The static engineering content below the simulator: the study findings (findings.html) and the model's assumptions
// (assumptions.html), kept as separate files so engineering content stays apart from the application shell. Both are
// the legacy page's markup; the only change is that the findings' inline style attributes became classes
// (src/styles/app.css, part 3), because the page's Content-Security-Policy blocks style attributes.
//
// The two <template> mount points in index.html are replaced by the content itself, so the panels sit directly in
// .wrap and keep its spacing, as they did in the legacy page. Also wires the results table's "Copy as CSV" button.
import findingsHtml from './findings.html?raw';
import assumptionsHtml from './assumptions.html?raw';

function replaceMount(root: ParentNode, id: string, html: string): void {
  const mount = root.querySelector('#' + id);
  if (!mount) throw new Error('Missing mount point #' + id);
  const t = document.createElement('template');
  t.innerHTML = html;
  mount.replaceWith(t.content);
}

/** Inserts the study findings and the assumptions block. */
export function mountStudy(root: HTMLElement): void {
  replaceMount(root, 'study-findings', findingsHtml);
  replaceMount(root, 'study-assumptions', assumptionsHtml);
}

/** "Copy as CSV": copies the results table, or selects it for a manual copy if the clipboard is unavailable. */
export function wireCsvCopy(root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element) || target.id !== 'copy-csv') return;
    const ta = root.querySelector<HTMLTextAreaElement>('#csv');
    const msg = root.querySelector<HTMLElement>('#copy-msg');
    if (!ta || !msg) return;
    function sel(): void {
      if (!ta || !msg) return;
      ta.focus();
      ta.select();
      msg.textContent = 'Selected. Press copy.';
    }
    try {
      navigator.clipboard.writeText(ta.value).then(() => {
        msg.textContent = 'Copied.';
      }, sel);
    } catch {
      sel();
    }
  });
}
