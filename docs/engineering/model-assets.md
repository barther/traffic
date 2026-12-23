# Model assets: converted visualization models that load under the site's Content-Security-Policy

**Fleet update.** The measurements below describe the original conversion. The current manifest replaces the
Innerscene bus with two CC0 school bus levels and adds seven pairs of North American freight models from
`sweetwater-new-models.zip`. The light bus uses the round wheels from the detailed bus. These sixteen plain GLBs
are checked in. The converter verifies their output hashes and keeps them when rebuilding the original assets.

The requester supplied 33 glTF binary (GLB) models of road vehicles, rail vehicles and signal and crossing equipment
(17 models; 16 of them in two levels of detail). This document describes the offline pipeline that converts them into
files three.js r128 loads with no decoder, the loader for them, the check that runs on the page, and what was measured
on 14 December 2026.

**Equipment models.** Eight more files, two levels each of four models, are made for this scene: the crossing gate, its
arm bracket and three- and four-section signal heads. See
[Equipment models](#equipment-models).

**Nothing is wired into the page.** The page still builds every vehicle and train from boxes
(`src/rendering/three/vehicles.ts`, `railroad.ts`). The models are generic visual proxies: the simulation's vehicle and
train dimensions (`data/traffic/vehicle-types.json`, `data/timing/railroad.json`) stay authoritative, the engine reads
none of this, and no simulated result can change because of it. The Content-Security-Policy is unchanged.

## Why a conversion is needed

All 32 files by "tevy" require three extensions: `EXT_meshopt_compression`, `KHR_mesh_quantization` and
`KHR_texture_basisu` (KTX2 textures, with no PNG or JPEG fallback). The school bus requires none.

The site's policy is `script-src 'self'`, `connect-src 'self'`, `worker-src 'self' blob:`, `img-src 'self' data: blob:`
(`worker/middleware/headers.ts`, `public/_headers`). Measured in headless Chromium 158 with three.js r128's own
`GLTFLoader`, `MeshoptDecoder` and `KTX2Loader`, serving the original files with exactly that policy:

| What r128 does with an original file                                       | Under the policy                            |
| -------------------------------------------------------------------------- | ------------------------------------------- |
| `MeshoptDecoder` calls `WebAssembly.instantiate`                           | Blocked by `script-src 'self'`              |
| `KTX2Loader` reads the embedded KTX2 image by XHR from a `blob:` URL       | Blocked by `connect-src 'self'`             |
| Its Zstandard decoder `fetch()`es a `data:` URL (and then needs wasm)      | Blocked by `connect-src 'self'`             |
| The Basis transcoder runs in a `blob:` worker and calls `new Function`     | Worker starts; call blocked by `script-src` |
| In Chromium, embedded PNGs go to `ImageBitmapLoader`: `fetch()` of `blob:` | Blocked by `connect-src 'self'`             |

With the policy as it is, none of the 33 originals loaded, the school bus included. Loading the originals unchanged
would need `'unsafe-eval'` in `script-src` and `blob:` and `data:` in `connect-src` (tried on a scratch server, never
in the repository). The owner's decision is to leave the policy alone and convert the files instead.

## The pipeline

`scripts/assets/convert-models.ts` reads the original files from a directory outside the repository and writes
converted files and a manifest:

```bash
node scripts/assets/convert-models.ts <source models dir> [out dir, default public/models]
```

For each file listed in `scripts/assets/model-sources.json` it

1. checks the input against the recorded sha256, before anything is written, and stops on a mismatch, a missing file,
   an extension it does not know, an animation or a skin;
2. decodes `EXT_meshopt_compression` (glTF-Transform's reader with the `meshoptimizer` decoder);
3. replaces every integer vertex attribute of `KHR_mesh_quantization` by 32-bit floats holding the values the integers
   stand for (a normalized integer divided by its range, as the glTF specification decodes it). Indices are untouched;
4. transcodes the largest mip level of every KTX2 texture to RGBA with the Basis Universal transcoder that ships with
   three.js r128 (the one `KTX2Loader` would run in the browser), and writes it as an 8-bit PNG. PNG and JPEG images
   already in a file (the school bus) are carried over byte for byte;
5. removes the three extensions, keeps the optional material extensions, and writes a self-contained GLB with no
   required extension;
6. reads the written file back with no decoder registered, fails if it still requires an extension, has an integer
   vertex attribute or a non-native image, and measures it from its vertices for the manifest.

Node names, hierarchy, meshes, materials and node transforms are kept. Nothing is baked, rescaled or re-oriented: the
node scales that carried the dequantization factor are still on the nodes.

**Why PNG.** A plain glTF 2.0 file may only use PNG or JPEG without an extension (WebP needs `EXT_texture_webp`, which
would be a required extension here because there is no fallback image). PNG is lossless, so the conversion adds no
texture error to what Basis compression already did; it needs no image library (it is written with `node:zlib`, and
every PNG is decoded again and compared with its pixels before it is used); and none of the 89 transcoded textures has
an alpha channel, so they are written as RGB (87) or greyscale (2). JPEG would be smaller but lossy a second time, and
was not tried.

**Determinism.** The output has no timestamp. Two runs on the same machine gave byte-identical files (33 GLB and the
manifest). The PNG bytes depend on the zlib build, which the manifest records, so another Node.js version can give
different bytes for the same pixels.

### Tools

| Tool                                              | Version       | Used for                                          |
| ------------------------------------------------- | ------------- | ------------------------------------------------- |
| `@gltf-transform/core` (devDependency)            | 4.5.1         | Reading and writing GLB, the document model       |
| `@gltf-transform/extensions` (devDependency)      | 4.5.1         | Meshopt, quantization, Basis, material extensions |
| `meshoptimizer` (devDependency)                   | 1.3.0         | Decoder for `EXT_meshopt_compression`             |
| `ktx-parse` (devDependency)                       | 1.1.0         | Reading the KTX2 container                        |
| Basis transcoder (`three/examples/js/libs/basis`) | three 0.128.0 | KTX2 (ETC1S and UASTC) to RGBA                    |
| `node:zlib` of Node.js                            | 22.23.5       | Zstandard levels of UASTC textures; PNG           |

The transcoder script prints one `DEP0005` deprecation warning (`Buffer()`) when it starts under Node.js. No tool is
downloaded at run time and nothing needs a network.

### Sources

`scripts/assets/model-sources.json` lists the 33 files with size, sha256, creator, licence and model page, copied from
the `manifest.csv` of the package they were delivered in, and the `asset.copyright` string inside each file. All
declare CC0 1.0. The original files are not in the repository; with this list they can be fetched again and checked.
Each converted file carries its source file name, sha256, generator and page in `asset.extras`.

### Output

`public/models/` is ignored by git: the converted binaries are not committed (see [open decision](#open-decision)).
Vite serves the directory at `/models/` in development and copies it into `dist/client/` on `npm run build`, so a
build made on a machine that has it includes it, and a deployment from that build would publish it.

Sizes in bytes, measured on 14 December 2026:

| Set                  | Files | Original   | Converted  | Ratio | Original, gzip -9 | Converted, gzip -9 |
| -------------------- | ----- | ---------- | ---------- | ----- | ----------------- | ------------------ |
| `lod1`               | 16    | 9,774,748  | 16,972,244 | 1.74  | 8,462,351         | 11,171,318         |
| `lod2`               | 16    | 2,340,780  | 4,148,204  | 1.77  | 1,766,067         | 2,415,729          |
| School bus (one LOD) | 1     | 593,508    | 592,848    | 1.00  | 75,151            | 88,865             |
| All                  | 33    | 12,709,036 | 21,713,296 | 1.71  | 10,303,569        | 13,675,912         |

Textures are 8.3 MB of the originals and 10.1 MB of the converted files; the rest of the growth is geometry, which is
no longer meshopt-compressed or quantized. The largest converted file is `road/cruiser-motorcycle-lod1.glb`
(2,145,932 bytes), the smallest `infrastructure/traffic-light-lod2.glb` (89,304 bytes). `manifest.json` is 117,629
bytes. The gzip columns say what transfer compression could do; whether a host applies it to `.glb` was not tested.

`public/models/manifest.json` records, per file: the source (sha256, size, creator, licence, page, copyright,
generator, extensions), the output (sha256, size, extensions used and required), triangle, vertex, mesh, node and
material counts, each texture (format, size, bytes, mean colour, what it was), and from the vertices with their node
transforms applied: the bounding box, length × width × height in metres, the long axis, which way the model faces
where its node names say so, the lowest y and where the origin is relative to the box centre.

## The loader

`src/rendering/three/model-assets.ts` exports `loadModelAsset(url)`. It uses r128's `GLTFLoader` with one plugin that
loads every texture through `TextureLoader`, which puts the embedded image's `blob:` URL on an `<img>` (allowed by
`img-src`), in place of `ImageBitmapLoader`, which r128 picks in Chromium and which `fetch()`es the `blob:` URL
(blocked by `connect-src`). r128 itself uses `TextureLoader` in Firefox, so every browser runs the same path. It needs
no WebAssembly, worker or eval. A file that still requires an extension, or has an image that is not an embedded PNG
or JPEG, is refused before any texture is requested.

The result has the scene as the file describes it (own axes, metres, node names, transforms), the textures with their
image indices, and `dispose()`, which takes the model out of its parent and releases every geometry, material and
texture the loader created for it.

## The check on the page

`src/ui/model-check.ts` exports `runModelCheck(root)`. It fetches `/models/manifest.json`, loads each listed file with
`loadModelAsset` into a 320 × 200 WebGL canvas of its own, draws one frame and disposes of it, and records per file:
loaded or the error, triangle, vertex and mesh counts, the bounding box from the vertices, size, long axis, facing,
lowest y and pivot, each texture's size and mean colour (read back through a 2D canvas), `gl.getError()`, and
`renderer.info` (geometries, textures, programs) before the load, after the frame and after `dispose()`. A missing
manifest is a result (`manifest: 'absent'`), not an error.

It runs only when asked for, with `?models=check`, by these lines at the end of `src/main.ts`:

```ts
// ?models=check loads every converted visualization model, draws a frame of each and releases it again
// (docs/engineering/model-assets.md). A test and review aid, downloaded only when asked for: the simulation does not
// use the models and the page's vehicles are still built from boxes.
if (new URLSearchParams(location.search).get('models') === 'check')
  void import('./ui/model-check.ts').then(async (m) =>
    Object.assign(globalThis.sweetwater!, { modelCheck: await m.runModelCheck(root) }),
  );
```

The result is then `globalThis.sweetwater.modelCheck`. The module is imported dynamically, so the default page does
not download it; see [bundle size](#bundle-size-one-line-of-viteconfigts-to-change) for what it does download.

`tests/browser/model-assets.spec.ts` runs the check on the built page served by `vite preview`, which sends the
production policy, and compares it with the manifest. It is skipped when `/models/manifest.json` is not served (the
binaries are not in the repository, so CI has none), and fails with a message naming the missing hook when the models
are served but the page does not run the check.

### Bundle size

`vite.config.ts` used to put every module under `node_modules/three/` into the `three` chunk, which the default page
downloads. `GLTFLoader.js` is under that path, so the hook would have put it in that chunk although only the check
imports it. The rule now takes only `node_modules/three/build/`, the library itself, and the loader stays with the
check. Measured builds (bytes, and gzip -9):

| Build                                     | `three` chunk     | `model-check` chunk |
| ----------------------------------------- | ----------------- | ------------------- |
| Without the hook                          | 511,919 (124,878) | none                |
| With the hook and the old rule (not kept) | 554,157 (137,673) | 6,388 (3,087)       |
| With the hook and the rule as it is now   | 516,016 (126,245) | 45,157 (14,830)     |

The default page's `three` chunk is therefore 4,097 bytes (1,367 gzipped) larger than before the hook existed,
because the loader uses classes of three.js the page otherwise leaves out and one module cannot be split across
chunks. That is the whole cost to the default page. The browser test checks that the default page requests no model
and no chunk named after these modules, and that its `three` chunk does not contain the loader.

## Validation on 14 December 2026

Environment: Node.js 22.23.5, headless Chromium 158.0.8127.88, WebGL 2 on SwiftShader (software), three.js 0.128.0.

**Conversion.** 33 of 33 files converted; every input matched its sha256. The converter's own read-back passed for
every file (no required extension, float vertex attributes only, PNG images only). The Khronos glTF-Validator
(2.0.0-dev.3.10, run from a scratch directory) reported 0 errors in the 33 converted files, 93 warnings
(`MESH_PRIMITIVE_GENERATED_TANGENT_SPACE`: normal maps without tangents, as in the originals) and 16 notes
(`ACCESSOR_INDEX_TRIANGLE_DEGENERATE`).

**Geometry against the originals.** Triangle counts of the converted files equal the originals' (334,787 in all).
The bounding boxes agree with the boxes measured earlier from the original files as r128 decoded them in the browser
to within 0.05 mm, which is the manifest's rounding.

**On the page, under the policy** (`npm run build`, `vite preview`, `tests/browser/model-assets.spec.ts`, passed):

- 33 of 33 models loaded, with no console error, no Content-Security-Policy violation, no failed request and no
  request to another origin;
- triangle, vertex and mesh counts equal the manifest; bounding box, size, lowest y and pivot within 1 mm (largest
  difference 0.05 mm); long axis and facing equal;
- all 97 textures decoded at the size in the manifest, each mean colour within 0.0005 of the manifest's (of 255);
- one frame of each drawn with `gl.getError()` 0 and the manifest's triangle count;
- after `dispose()`, `renderer.info` returned to its values before the load for every model: 0 geometries, 0 textures
  and 0 programs;
- the default page requested no model and no `model-check` chunk.

The same test was run against a build without the hook (it failed with the message naming the hook) and against a
build made with `public/models` moved away (it was skipped).

**Appearance.** Each original was rendered by r128 with its decoders (no policy), and the converted file by r128 with
the loader's texture path, with the same lights and cameras: 640 × 400, four views (from above, from +x, from +z, and
a perspective view). The table gives, for the view with the largest difference, the mean absolute difference per
colour channel (of 255) over the pixels the model covers, and the share of those pixels where a channel differs by
more than 8 (`infra/` stands for `infrastructure/`). Rendering the same original twice gave identical images, except
one view of the school bus (mean 0.38 over the frame), which has an alpha-blended material.

| File                              | Orig. kB | Conv. kB | Triangles | Tex. | L × W × H m         | Faces | Low y | Diff. | % > 8 |
| --------------------------------- | -------- | -------- | --------- | ---- | ------------------- | ----- | ----- | ----- | ----- |
| `infra/level-crossing-gate-lod1`  | 476      | 726      | 3646      | 3    | 6.67 × 0.75 × 4.18  | –     | -0.10 | 5.90  | 32.5  |
| `infra/level-crossing-gate-lod2`  | 99       | 166      | 908       | 2    | 6.64 × 0.74 × 4.18  | –     | -0.10 | 6.06  | 35.5  |
| `infra/railway-crossing-lod1`     | 257      | 306      | 2096      | 3    | 7.43 × 0.66 × 3.30  | –     | -0.04 | 3.05  | 15.7  |
| `infra/railway-crossing-lod2`     | 92       | 113      | 818       | 3    | 7.43 × 0.66 × 3.30  | –     | -0.04 | 2.88  | 15.4  |
| `infra/traffic-light-lod1`        | 226      | 278      | 2102      | 3    | 0.73 × 0.58 × 3.51  | –     | 0.00  | 1.44  | 5.4   |
| `infra/traffic-light-lod2`        | 76       | 89       | 560       | 3    | 0.58 × 0.50 × 3.51  | –     | 0.00  | 0.31  | 0.1   |
| `infra/traffic-signal-mast-lod1`  | 485      | 615      | 3225      | 9    | 6.42 × 0.84 × 7.20  | –     | -0.12 | 2.09  | 10.7  |
| `infra/traffic-signal-mast-lod2`  | 227      | 275      | 826       | 9    | 6.40 × 0.84 × 7.20  | –     | -0.12 | 1.90  | 9.6   |
| `rail/covered-freight-wagon-lod1` | 971      | 1815     | 14032     | 3    | 16.50 × 3.31 × 4.18 | –     | 0.61  | 0.91  | 1.1   |
| `rail/covered-freight-wagon-lod2` | 176      | 312      | 2434      | 2    | 16.50 × 3.31 × 4.16 | –     | 0.60  | 0.46  | 0.4   |
| `rail/diesel-locomotive-lod1`     | 1077     | 2082     | 21272     | 3    | 19.90 × 3.37 × 4.66 | +z    | 0.61  | 1.32  | 3.8   |
| `rail/diesel-locomotive-lod2`     | 221      | 445      | 4682      | 2    | 19.90 × 3.16 × 4.20 | +z    | 0.62  | 0.61  | 1.7   |
| `rail/rail-tank-wagon-lod1`       | 897      | 1590     | 11464     | 3    | 12.70 × 3.07 × 4.98 | –     | 0.61  | 0.60  | 0.6   |
| `rail/rail-tank-wagon-lod2`       | 169      | 307      | 2442      | 2    | 12.70 × 2.87 × 4.98 | –     | 0.60  | 0.50  | 0.2   |
| `road/city-bus-lod1`              | 251      | 455      | 11435     | 2    | 12.40 × 2.80 × 3.10 | +z    | 0.00  | 0.10  | 0.0   |
| `road/city-bus-lod2`              | 96       | 174      | 4036      | 1    | 12.40 × 2.80 × 3.10 | +z    | 0.00  | 0.01  | 0.0   |
| `road/cruiser-motorcycle-lod1`    | 1200     | 2146     | 23156     | 3    | 2.41 × 0.91 × 1.31  | +z    | -0.00 | 0.89  | 1.8   |
| `road/cruiser-motorcycle-lod2`    | 242      | 510      | 6924      | 2    | 2.41 × 0.90 × 1.30  | +z    | 0.00  | 0.83  | 3.8   |
| `road/delivery-van-lod1`          | 196      | 393      | 12034     | 2    | 5.95 × 2.46 × 2.55  | +z    | 0.00  | 0.04  | 0.0   |
| `road/delivery-van-lod2`          | 67       | 114      | 3253      | 1    | 5.95 × 2.46 × 2.55  | +z    | 0.00  | 0.01  | 0.0   |
| `road/dump-truck-lod1`            | 968      | 1572     | 29460     | 4    | 9.35 × 3.24 × 3.63  | +z    | -0.03 | 2.95  | 18.9  |
| `road/dump-truck-lod2`            | 224      | 435      | 6286      | 3    | 9.35 × 3.24 × 3.59  | +z    | 0.01  | 0.43  | 1.3   |
| `road/family-sedan-lod1`          | 1007     | 2002     | 60300     | 3    | 4.91 × 2.10 × 1.45  | +z    | 0.00  | 0.17  | 0.0   |
| `road/family-sedan-lod2`          | 123      | 216      | 5632      | 1    | 4.91 × 2.10 × 1.44  | +z    | 0.00  | 0.01  | 0.0   |
| `road/hatchback-lod1`             | 217      | 385      | 10512     | 2    | 4.10 × 2.03 × 1.46  | +z    | 0.00  | 0.03  | 0.0   |
| `road/hatchback-lod2`             | 77       | 138      | 4086      | 1    | 4.10 × 2.03 × 1.46  | +z    | 0.00  | 0.01  | 0.0   |
| `road/pickup-truck-lod1`          | 335      | 504      | 11702     | 3    | 5.30 × 2.21 × 1.82  | +z    | 0.00  | 0.13  | 0.3   |
| `road/pickup-truck-lod2`          | 111      | 164      | 3903      | 1    | 5.30 × 2.21 × 1.81  | +z    | 0.00  | 0.12  | 0.2   |
| `road/school-bus`                 | 594      | 593      | 7540      | 8    | 11.20 × 2.50 × 3.10 | +x    | 0.00  | 0.00  | 0.0   |
| `road/semi-truck-lod1`            | 987      | 1705     | 38496     | 4    | 20.02 × 3.26 × 4.20 | +z    | -0.01 | 2.11  | 10.7  |
| `road/semi-truck-lod2`            | 268      | 563      | 11042     | 3    | 20.02 × 3.27 × 4.20 | +z    | -0.01 | 0.49  | 0.3   |
| `road/suv-lod1`                   | 223      | 398      | 10902     | 2    | 4.65 × 2.14 × 1.70  | +z    | 0.00  | 0.02  | 0.0   |
| `road/suv-lod2`                   | 73       | 125      | 3581      | 1    | 4.65 × 2.14 × 1.70  | +z    | 0.00  | 0.01  | 0.0   |

For 18 files the largest difference is below 0.5 and for 26 below 2. The seven above 2 are both crossing gates, both
railway crossings, the dump truck and semi truck at `lod1`, and the signal mast at `lod1`: thin or striped parts seen
small. The cause was isolated on six files by also rendering the originals transcoded to RGBA with the file's own mip
levels: against that rendering the converted file differs as much as against the block-compressed one (crossing gate
`lod2`, perspective: 6.30 against 6.06), while the two renderings of the original differ less (1.92). So most of the
difference is the mip chain. The originals ship mip levels made by their author; a PNG has none, and r128 lets the GPU
generate them. Where a texture is drawn at or above its own resolution the images are the same (locomotive `lod1`
from +z: 0.02). Contact sheets and per-view numbers are in the scratch directory of the session, not in the
repository.

Appearance the conversion does not change, because r128 already renders it that way:

- **Windows are opaque.** r128 reads `KHR_materials_transmission` but leaves the materials non-transparent; the glass
  of the tevy vehicles draws as opaque grey in the originals and in the converted files alike.
- **Lamp emission is weaker than authored.** r128 has no handler for `KHR_materials_emissive_strength`, nor for
  `KHR_materials_ior` and `KHR_materials_specular`; they are ignored in both.

## Verified by running, and inferred

Verified by running, on the date above: everything in the validation section; the policy table (Chromium only); the
two-run determinism; the bundle sizes.

Inferred from reading r128's code, not run: that Firefox takes the same `TextureLoader` path (only Chromium is
installed here); that other Chromium-based browsers behave as headless Chromium 158 did. Not tested at all: hardware
GPUs (all rendering was on SwiftShader), mobile browsers, memory use, and frame rate with many instances.

## Known limits

- **Orientation.** The tevy vehicles face +z with +x to their left; the school bus faces +x. The page's box vehicles
  are built along local +x. A tevy model would need a quarter turn about y. The files are not re-oriented.
- **Rail models sit 0.6 m above their origin** (lowest y 0.60 to 0.62 m): the wheels are not at y = 0.
- **Pivots.** The vehicles are centred on their origin in x and z to within 0.04 m, except the city bus (0.20 m),
  the dump truck (0.17 m along, 0.09 m across) and the semi truck (0.12 m). Signal and crossing models have their
  origin at the post or pole, and the crossing gates, railway crossings and signal masts reach 0.04 to 0.12 m below
  y = 0.
- **Fit to the simulated classes** (uniform scale to the simulated length; simulated sizes stay authoritative): car
  4.6 m: SUV × 0.99, sedan × 0.94, pickup × 0.87, hatchback × 1.12; motorcycle × 0.91; bus: city bus × 0.97, school
  bus × 1.07; semi × 1.12, then 3.66 m in overall width against a simulated 2.6 m; locomotive × 1.15; rail car:
  covered wagon × 0.92, tank wagon × 1.20. **There is no box truck:** the only model near the single-unit truck's
  9.1 m is an articulated dump truck 3.06 m across its bed against a simulated 2.5 m. (This is the uniform scale of
  the check page. The site scene of simulation 3.0.1 does not scale evenly: it fits each road vehicle model to the
  simulated length and width, and no longer draws the dump truck; see KI-45 in the
  [known issues](known-issues.md).)
- **Motorcycle bounding box.** A box taken from the file's accessor bounds (what r128's `Box3.setFromObject` uses) is
  0.16 m too tall because of a rotated node; the manifest and the check measure vertices.
- **The school bus has eight 2048 × 2048 textures** of nearly flat colour. They are carried over unchanged and cost
  GPU memory out of proportion to what they show.
- **Level of detail is not chosen for you**: both files of a model are converted; nothing picks one.
- **Mip levels** are generated by the GPU (see appearance above).
- **Crossing equipment** is generic; whether it resembles the equipment at this crossing was not assessed.

## Rail models made in code

Three rail models are built in the page rather than read from a file: the locomotive (`src/site/actors/road-diesel.ts`)
and the three-bay and two-bay covered hoppers (`src/site/actors/covered-hopper.ts`), from the shapes in
`src/site/actors/rail-kit.ts`. `library.ts` loads them only when a train needs them. They are original, approximate
proxies of common North American types: no drawing of a particular model was used, and nothing here says what equipment
was seen at the crossing. Road numbers, reporting marks and weights are made up.

The two-bay hopper draws `hopper-short`, which was the three-bay car squeezed to 13.7 m and counted as a stand-in. Unit
lengths still come from `data/traffic/rail-equipment.json`. The files `rail/diesel-locomotive` and
`rail/rail-covered-hopper` are no longer drawn; they stay with the rest of the converted set.

## Equipment models

The site scene draws its crossing gates and signal heads with models built for it, in place of the generic
crossing-gate model and the plain boxes it used before.

| Model                   | Replaces                                                  | Triangles, `lod1` / `lod2` |
| ----------------------- | --------------------------------------------------------- | -------------------------- |
| `crossing-gate`         | `level-crossing-gate` and a textured crossbuck            | 8,390 / 2,318              |
| `crossing-gate-bracket` | Nothing: turns with the arm and carries its counterweight | 394 / 254                  |
| `signal-head-3`         | A box with three visors                                   | 1,488 / 550                |
| `signal-head-4`         | A box with four visors                                    | 2,048 / 744                |

**What is and is not known about them.** Positions, headings and arm lengths come from the
placements (`src/site/actors/placements.ts`), as before. Everything else is typical of such equipment and was **not**
surveyed at this crossing: the gate mechanism, the height of the arm's shaft (1.12 m), the height
of the mast (4.9 m), the crossbuck and the band pattern. The simulation reads none of it.

**Sources.** `scripts/assets/equipment/cad` holds each part as Partdown CAD text, and `scripts/assets/equipment/stl` the
same part as exported from it (millimetres, z up). To rebuild the files and their manifest entries:

```bash
node scripts/assets/build-equipment-models.ts
```

The output is deterministic. `convert-models.ts` carries these entries over, as it does the freight cars.
`tests/unit/equipment-models.test.ts` checks the files against the manifest and the parts.

**What stays in code.** The lenses are drawn by `equipment.ts`, which lights the section the displayed indication names.
A gate arm is built to the length its placement gives (`gate-arm.ts`), so its bands are 16 in wide on every arm. Until a
model has loaded, a head keeps its plain form. The arm now reaches `armLength` from the mast, as that field
is defined; the earlier drawing measured it from a pivot 0.55 m out and so drew every arm 0.55 m too long.

`level-crossing-gate` is no longer drawn. Its files stay with the rest of the converted set.

## Where the binaries live

The owner decided on 14 December 2026 to commit all of them. The 33 converted files and their manifest (21.7 MB) are
in `public/models/` and ship with the application, so a clean checkout builds the complete site with no download.
The originals stay outside the repository; `scripts/assets/model-sources.json` lists each with its source page,
licence and SHA-256, and `scripts/assets/convert-models.ts` rebuilds the converted set from them byte for byte
(checked against the manifest's hashes). The scene is to load the low-detail files first (4.7 MB with the school bus)
and the high-detail ones progressively, by distance from the camera.
