import type { SiteCamera } from '../site/camera.ts';
import type { SiteDebug } from '../site/viewer.ts';
import './view.css';

export function cinema(canvas: HTMLCanvasElement, cam: SiteCamera, debug: SiteDebug, version: string) {
  const box = canvas.parentElement!;
  const hud = document.createElement('div');
  hud.className = 'cinema';
  hud.innerHTML = `<header><b>SW</b><span>Sweetwater Road<small>Douglas County, Georgia</small></span></header>
 <aside>VIEW ${version} &nbsp; / &nbsp; SIMULATED</aside>
 <nav aria-label="Cinematic views"></nav><button class="exit">Study controls ›</button>`;
  box.append(hud);
  const nav = hud.querySelector('nav')!;
  const params = new URLSearchParams(location.search);
  const shots = ['Overview', 'Crossing', 'Rails', 'Driver'];
  if (version === '5.2') shots.push('Shops');
  function choose(i: number) {
    debug.select(null);
    if (i === 0) cam.place(-2, -8, 49, 211, 19, 2.6, 47);
    if (i === 1) cam.place(1, -12, 24, 149, -2, 2.95, 53);
    if (i === 2) cam.place(-6, 3.6, 9.6, 28, -3.4, 1.43, 61);
    if (i === 3) cam.setView('driver');
    if (i === 4) cam.place(30, -25, 19, 140, 5, 1.4);
    for (const [j, button] of Array.from(nav.children).entries()) button.setAttribute('aria-pressed', String(i === j));
  }
  shots.forEach((name, i) => {
    const btn = document.createElement('button');
    btn.textContent = name;
    btn.onclick = () => choose(i);
    nav.append(btn);
  });
  function toggle() {
    hud.hidden = false;
    const on = box.classList.toggle('wide');
    document.body.classList.toggle('in-cinema', on);
    hud.querySelector('.exit')!.textContent = on ? 'Study controls ›' : 'Full screen ›';
    window.dispatchEvent(new Event('resize'));
  }
  hud.querySelector('.exit')!.addEventListener('click', toggle);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && box.classList.contains('wide')) toggle();
    if (e.key.toLowerCase() === 'h' && box.classList.contains('wide')) hud.hidden = !hud.hidden;
  });
  toggle();
  choose(
    Math.max(
      0,
      shots.findIndex((s) => s.toLowerCase() === params.get('shot')?.toLowerCase()),
    ),
  );
}
