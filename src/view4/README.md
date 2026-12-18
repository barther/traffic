# View 4.0

Open `?view=4` with either 3.x simulation. Drag to orbit, wheel to zoom, H to hide the controls, Escape for the study. The driver camera picks a southbound vehicle when available. The generic interior, façades, cables, volumetric crowns, roadside finishes, rail hardware and wear are illustrative. The renderer never writes to simulation state.

The seven local JPEGs in `public/view4` are compressed derivatives of [Poly Haven CC0 assets](https://polyhaven.com/license). [Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) supplies the panorama. The textures use the 1K diffuse maps of [Asphalt 02](https://polyhaven.com/a/asphalt_02), [Asphalt 04](https://polyhaven.com/a/asphalt_04), [Grass Ground](https://polyhaven.com/a/grass_ground), [Gravel Stones](https://polyhaven.com/a/gravel_stones), [Rough Wood](https://polyhaven.com/a/rough_wood) and [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01). Existing site and fleet credits still apply.

For a persistent canvas, call `mountStory(host, sim, alpha, onFrame)` from `embed.ts`. Await `ready` and call `scroll('hero', 'ch1Temple', progress)` for each segment, `interactive('driver')` or `interactive()` to release the camera, then `returnToStory()`. In `onFrame`, `projectToScreen(east, north, heightAboveSceneBase)` gives viewport CSS pixels and frustum visibility.

Inspect `?view=4&embed=1` or run `node scripts/site/capture-hero.ts` with Playwright Chromium to rebuild the seven WebPs. The morning scenario uses seed 20261212 at 300 s. Chapter 3 calls T3 then advances to 25 s after arrival.
