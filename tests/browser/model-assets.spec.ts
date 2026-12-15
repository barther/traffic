// The converted visualization models on the built page (?models=check, docs/engineering/model-assets.md): every file
// in /models/manifest.json loads with three.js r128 under the production Content-Security-Policy, is the geometry and
// the textures the conversion wrote, draws, and is released again. The page measures (src/ui/model-check.ts); this
// compares its measurements with the manifest scripts/assets/convert-models.ts wrote from the files themselves.
//
// The converted binaries are not in the repository, so the comparison is skipped where /models/manifest.json is not
// served. It checks files: nothing here touches the simulation, and the page's vehicles are still built from boxes.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { ModelCheckResult } from '../../src/ui/model-check.ts';
import { watch } from './support.ts';

/** The parts of public/models/manifest.json compared here. */
interface Manifest {
  models: {
    file: string;
    output: { extensionsUsed: string[]; extensionsRequired: string[] };
    triangles: number;
    vertices: number;
    meshes: number;
    textures: { image: number; width: number; height: number; mean: number[] | null }[];
    bbox: { min: number[]; max: number[] };
    size: { length: number; width: number; height: number };
    longAxis: string;
    front: { direction: string | null; basis: string };
    lowestY: number;
    originFromBoxCentre: { x: number; z: number };
  }[];
}

/** One millimetre: the manifest rounds to a tenth of that. */
const MM = 0.001;

/** The manifest the server under test serves, or null (Vite preview answers a missing file with the page itself). */
async function servedManifest(request: APIRequestContext): Promise<Manifest | null> {
  const response = await request.get('/models/manifest.json');
  if (!response.ok() || !(response.headers()['content-type'] ?? '').includes('json')) return null;
  return (await response.json()) as Manifest;
}

const modelCheck = (page: Page): Promise<ModelCheckResult | undefined> =>
  page.evaluate(() => (globalThis.sweetwater as { modelCheck?: ModelCheckResult } | undefined)?.modelCheck);

test.describe('converted model assets', () => {
  test('the default page downloads no model and no model code', async ({ page }) => {
    const requested: string[] = [];
    const scripts: Promise<string>[] = [];
    page.on('request', (r) => requested.push(r.url()));
    page.on('response', (r) => {
      if (/\.js(\?|$)/.test(r.url())) scripts.push(r.text().catch(() => ''));
    });
    await page.goto('/?simulation=2.0.0');
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
    await expect(page.locator('#model-check')).toHaveCount(0);
    expect(await modelCheck(page)).toBeUndefined();
    expect(requested.filter((u) => /\/models\/|model-check|model-assets|GLTFLoader/.test(u))).toEqual([]);
    // Nor is the glTF loader bundled into a chunk the default page does download (its messages name it).
    const code = await Promise.all(scripts);
    expect(code.length).toBeGreaterThan(1);
    expect(code.filter((text) => text.includes('THREE.GLTFLoader')).length).toBe(0);
  });

  test('every model loads under the CSP, matches the manifest, draws and is released', async ({
    page,
    request,
    baseURL,
  }) => {
    const manifest = await servedManifest(request);
    test.skip(
      manifest === null,
      '/models/manifest.json is not served: the converted binaries are not in the repository ' +
        '(node scripts/assets/convert-models.ts <source models dir>, then npm run build)',
    );
    test.setTimeout(600_000);
    const problems = await watch(page, baseURL!);
    await page.goto('/?models=check');
    await expect(
      page.locator('#model-check'),
      'the page has no ?models=check hook (src/main.ts, see docs/engineering/model-assets.md)',
    ).toBeAttached({ timeout: 30_000 });
    await page.waitForFunction(
      () => (globalThis.sweetwater as { modelCheck?: unknown } | undefined)?.modelCheck !== undefined,
      undefined,
      { timeout: 540_000 },
    );
    const result = (await modelCheck(page))!;
    expect(result.error).toBeNull();
    expect(result.manifest).toBe('loaded');
    expect(result.models.map((m) => m.file)).toEqual(manifest!.models.map((m) => m.file));
    expect(manifest!.models.length).toBeGreaterThan(0);

    for (const expected of manifest!.models) {
      const file = expected.file;
      const got = result.models.find((m) => m.file === file)!;
      expect(got.error, file).toBeNull();
      expect(got.loaded, file).toBe(true);

      // A plain file: nothing required, floats only, and the same optional material extensions as written.
      expect(expected.output.extensionsRequired, file).toEqual([]);
      expect([...got.extensionsUsed].sort(), file).toEqual(expected.output.extensionsUsed);
      expect(got.positionTypes, file).toEqual(['Float32Array']);

      // Geometry, from the vertices the browser holds.
      expect({ triangles: got.triangles, vertices: got.vertices, meshes: got.meshes }, file).toEqual({
        triangles: expected.triangles,
        vertices: expected.vertices,
        meshes: expected.meshes,
      });
      for (const k of [0, 1, 2]) {
        expect(Math.abs(got.bbox!.min[k] - expected.bbox.min[k]), `${file} bbox min ${k}`).toBeLessThan(MM);
        expect(Math.abs(got.bbox!.max[k] - expected.bbox.max[k]), `${file} bbox max ${k}`).toBeLessThan(MM);
      }

      // Scale, orientation, ground contact and pivot.
      for (const k of ['length', 'width', 'height'] as const)
        expect(Math.abs(got.size![k] - expected.size[k]), `${file} ${k}`).toBeLessThan(MM);
      expect(got.longAxis, file).toBe(expected.longAxis);
      if (expected.front.basis.startsWith('front and rear')) expect(got.front, file).toBe(expected.front.direction);
      else expect(got.front, file).toBeNull();
      expect(Math.abs(got.lowestY! - expected.lowestY), `${file} lowest y`).toBeLessThan(MM);
      expect(Math.abs(got.originFromBoxCentre!.x - expected.originFromBoxCentre.x), `${file} pivot x`).toBeLessThan(MM);
      expect(Math.abs(got.originFromBoxCentre!.z - expected.originFromBoxCentre.z), `${file} pivot z`).toBeLessThan(MM);

      // Every image of the file became a texture with the pixels the conversion wrote.
      expect([...new Set(got.textures.map((t) => t.image))], file).toEqual(expected.textures.map((t) => t.image));
      for (const texture of got.textures) {
        const written = expected.textures[texture.image];
        expect(texture.decoded, `${file} image ${texture.image}`).toBe(true);
        expect([texture.width, texture.height], `${file} image ${texture.image}`).toEqual([
          written.width,
          written.height,
        ]);
        expect(written.mean, `${file} image ${texture.image}`).not.toBeNull();
        for (const c of [0, 1, 2, 3])
          expect(
            Math.abs(texture.mean![c] - written.mean![c]),
            `${file} image ${texture.image} mean ${c}`,
          ).toBeLessThan(0.01);
      }

      // One frame, all of the model, without a WebGL error.
      expect(got.glError, file).toBe(0);
      expect(got.renderedTriangles, file).toBe(expected.triangles);
      expect(got.drawnFraction, file).toBeGreaterThan(0.005);

      // The renderer held the model while it was drawn and holds nothing of it after dispose().
      const { before, rendered, disposed } = got.memory!;
      expect(rendered.geometries, file).toBeGreaterThan(before.geometries);
      expect(rendered.textures, file).toBe(before.textures + got.textures.length);
      expect(rendered.programs, file).toBeGreaterThan(before.programs);
      expect(disposed, file).toEqual(before);
    }
    await expect(page.locator('#model-check-status')).toHaveText(
      `${manifest!.models.length} of ${manifest!.models.length} models loaded, drawn and released.`,
    );
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });
});
