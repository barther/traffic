// The static engineering content below the simulator: the study findings (findings.html) and the model's assumptions
// (assumptions.html). They are kept as separate files so engineering content stays apart from the application shell,
// and the build writes them into index.html in place of its two <template> mount points (vite.config.ts,
// studyContent), so they are plain HTML in the page and read without JavaScript, as in the legacy page. Both are the
// legacy page's markup; the only change is that the findings' inline style attributes became classes
// (src/styles/app.css, part 3), because the page's Content-Security-Policy blocks style attributes.
//
// The page script only wires the results table's "Copy as CSV" button.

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
