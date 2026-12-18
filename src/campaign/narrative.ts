import type { Shot, StoryCamera } from '../view4/story.ts';
import type { SurveySheet } from '../site/view2d/sheet.ts';
import { scenario, sheetFor, warm } from './model.ts';

const shots: Shot[] = ['hero', 'ch1Temple', 'ch2Pinch', 'ch3Train', 'beforeAfter'];
const posters = ['hero-poster', 'ch1-temple', 'ch2-pinch', 'ch3-train', 'before'];
// World coordinates for the live renderer, then fallback poster percentages.
const pins: [string, number, number, number, number, number][][] = [
  [],
  [
    ['Temple St · stop sign', -1.5, 25.7, 2, 62, 40],
    ['Southbound line on Sweetwater', -17, 33, 1, 75, 36],
  ],
  [
    ['One car between the rails and US 78', -1, -7, 1, 44, 48],
    ['Norfolk Southern crossing 726570V', -5, -1, 0, 32, 61],
  ],
  [['Crossing gate', 7.3, -1.7, 2, 82, 40]],
  [],
];
export function narrative(root: HTMLElement, onChapter: (n: number) => void) {
  const chapters = [...root.querySelectorAll<HTMLElement>('.chapter')];
  const rail = root.querySelector<HTMLElement>('.rail')!;
  const poster = root.querySelector<HTMLElement>('.poster')!;
  const labels = [...root.querySelectorAll<HTMLElement>('.pin')];
  const stage = root.querySelector<HTMLElement>('.stage')!;
  let chapter = -1,
    manual = false,
    segment = 0,
    t = 0;
  function annotate(camera?: StoryCamera, sheet?: SurveySheet) {
    if (manual || chapter <= 0) return;
    const rect = stage.getBoundingClientRect();
    for (const [i, pin] of pins[chapter].entries()) {
      const [, x, y, z, left, top] = pin,
        el = labels[i];
      const p = camera?.projectToScreen(x, y, z);
      const at = sheet?.project({ x, y });
      const px = p ? p.x - rect.left : (at?.x ?? (rect.width * left) / 100);
      const py = p ? p.y - rect.top : (at?.y ?? (rect.height * top) / 100);
      el.hidden = p ? !p.visible : false;
      el.style.left = px + 'px';
      el.style.top = py + 'px';
      // Keep labels on the scene side of the chapter card and clear of the chapter rail.
      const flip = chapter === 2 || (px > rect.width - 185 && px > 720);
      el.classList.toggle('flip', flip);
      const room = flip ? px - (chapter === 2 ? 8 : 465) : rect.width - px - 72;
      el.style.maxWidth = Math.max(116, room) + 'px';
    }
  }
  function update(camera?: StoryCamera) {
    if (manual) return;
    const mobile = innerWidth < 768;
    const centers = chapters.map((el) => {
      const box = el.getBoundingClientRect();
      return box.top + (mobile ? -310 : box.height / 2 - innerHeight / 2);
    });
    centers.unshift(root.querySelector('.hero')!.getBoundingClientRect().top);
    segment = 0;
    while (segment < 3 && centers[segment + 1] <= 0) segment++;
    t = Math.max(0, Math.min(1, -centers[segment] / Math.max(1, centers[segment + 1] - centers[segment])));
    camera?.scroll(shots[segment], shots[segment + 1], t);
    const n = segment + (t >= 0.5 ? 1 : 0);
    if (n === chapter) {
      if (!camera && !stage.querySelector('.map.ready')) annotate();
      return;
    }
    chapter = n;
    rail.hidden = n === 0;
    Array.from(rail.children).forEach((a, i) =>
      i === n - 1 ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current'),
    );
    poster.style.backgroundImage = n ? `url(/media/${posters[n]}.webp)` : '';
    labels.forEach((el, i) => {
      const pin = pins[n][i];
      el.hidden = !pin;
      if (pin) el.innerHTML = `<b>${i ? 'B' : 'A'}</b><span>${pin[0]}</span>`;
    });
    annotate();
    onChapter(n);
  }
  return {
    update,
    annotate,
    manual(on: boolean) {
      manual = on;
      rail.hidden = on || chapter === 0;
      labels.forEach((el, i) => (el.hidden = on || !pins[chapter]?.[i]));
      root.classList.toggle('manual', on);
      // Keep keyboard navigation inside the full-screen controls.
      root
        .querySelectorAll<HTMLElement>(':scope > :not(main), main > :not(.story), .story > :not(.stage)')
        .forEach((el) => (el.inert = on));
      root.querySelector<HTMLElement>('.console')!.hidden = !on;
    },
  };
}

export function proposal(root: HTMLElement) {
  const box = root.querySelector<HTMLElement>('#plan')!;
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-point]');
  function choose(id: string) {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.point === id));
  }
  for (const b of buttons) b.onclick = () => choose(b.dataset.point!);
  choose('0');
  const canvas = box.querySelector('canvas')!;
  const run = scenario(4, '2023AM');
  const sheet = sheetFor(canvas, run);
  // Number the features at their site positions. Offset adjacent markers for touch.
  const anchors = [
    [-6, 19],
    [15, 36],
    [-17, 33],
    [9, -23],
    [-7, -19],
    [-2, 0],
    [-14, 2],
  ];
  function draw() {
    sheet.draw(run.live.view());
    box.querySelectorAll<HTMLElement>('button').forEach((b, i) => {
      const [x, y] = anchors[i],
        p = sheet.project({ x, y });
      b.style.left = p.x + 'px';
      b.style.top = p.y + 'px';
    });
  }
  new ResizeObserver(draw).observe(box);
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      void warm([run], () => false).then(draw);
    },
    { rootMargin: '400px' },
  );
  observer.observe(box);
}
