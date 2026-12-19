import { PAGE_SIMULATION_VERSION } from '../../src/simulation/version.ts';
// node scripts/site/capture-hero.ts (Playwright Chromium, or CHROMIUM_PATH).
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Shot, StoryCamera } from '../../src/view4/story.ts';
import type { SiteViewer } from '../../src/site/viewer.ts';

type CaptureWindow = Window & { sweetwaterStory: StoryCamera; sweetwaterSite: SiteViewer };
const images = new Map<string, Buffer>();
await build({ logLevel: 'warn' });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const errors: string[] = [];
    for (const stage of [1, 4]) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 810 },
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
      });
      page.setDefaultTimeout(480000);
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      const url =
        server.resolvedUrls!.local[0] +
        `?simulation=${PAGE_SIMULATION_VERSION}&view=4&embed=1&paused=1&profile=2023AM&seed=20261212&stage=` +
        stage;
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!(window as unknown as CaptureWindow).sweetwaterStory);
      await page.evaluate(() => {
        const { sim } = globalThis.sweetwater!;
        sim.advance(300 - sim.S.t);
        if (Math.abs(sim.S.t - 300) > 0.001) throw new Error('Simulation stopped before 300 s');
      });
      async function grab(shot: Shot, name: string, width = 1440, height = 810) {
        await page.setViewportSize({ width, height });
        const start = await page.evaluate((shot) => {
          const { sweetwaterStory: story, sweetwaterSite: site } = window as unknown as CaptureWindow;
          story.scroll(shot);
          return site.state().frames;
        }, shot);
        await page.waitForFunction((start) => {
          const s = (window as unknown as CaptureWindow).sweetwaterSite.state();
          const a = s.actors;
          return s.frames >= start + 3 && a?.equipmentReady && !a.models.loading && !a.equipment.loading;
        }, start);
        await page.waitForLoadState('networkidle');
        const data = await page.evaluate(
          () =>
            new Promise<string>((resolve, reject) => {
              requestAnimationFrame(() => {
                const canvas = document.querySelector<HTMLCanvasElement>('#site-gl')!;
                const stats = (window as unknown as CaptureWindow).sweetwaterSite.state().actors!;
                if (
                  canvas.getContext('webgl2')!.getError() ||
                  stats.models.failed.length ||
                  stats.equipment.failed.length
                ) {
                  reject(new Error('Renderer or model error'));
                  return;
                }
                resolve(canvas.toDataURL('image/webp', 0.81));
              });
            }),
        );
        if (!data.startsWith('data:image/webp;base64,')) throw new Error('No WebP frame');
        const bytes = Buffer.from(data.split(',')[1], 'base64');
        console.log(name, bytes.length);
        images.set(name, bytes);
      }
      await grab('beforeAfter', stage === 1 ? 'before' : 'after');
      if (stage === 1) {
        // Hero and Before have identical framing and state under reduced motion.
        await grab('hero', 'hero-poster', 1600, 900);
        await grab('hero', 'hero-mobile', 720, 1120);
        await grab('ch1Temple', 'ch1-temple');
        await grab('ch2Pinch', 'ch2-pinch');
        await page.evaluate(() => {
          const { app, sim } = globalThis.sweetwater!;
          if (!(app as unknown as { callTrain: (id: string) => boolean }).callTrain('T3'))
            throw new Error('T3 unavailable');
          // The chapter describes 25 seconds after arrival, excluding the warning.
          const arrival = sim.S.trains[0].arriveAt;
          sim.advance(arrival - sim.S.t + 25);
          if (Math.abs(sim.S.t - arrival - 25) > 0.001) throw new Error('Simulation halted during T3');
        });
        await grab('ch3Train', 'ch3-train');
      }
      await page.close();
    }
    if (errors.length) throw new Error(errors.join('\n'));
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
const total = [...images.values()].reduce((n, b) => n + b.length, 0);
if (total >= 1500000) throw new Error('Poster budget exceeded: ' + total);
await mkdir('public/media', { recursive: true });
for (const [name, data] of images) await writeFile('public/media/' + name + '.webp', data);
console.log('Total', total);
