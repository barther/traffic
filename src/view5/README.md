# View 5.0 · daylight

Open `/?view=5` for the opt-in lighting and materials pass. Use `?view=4` for the previous treatment. Both share the same site, camera controls and simulation. The light direction, wear, vegetation shading and sky are illustrative. They do not represent observed conditions or a particular date.

The renderer reuses the [View 4 diffuse textures](../view4/README.md). The additional local assets are derivatives of [Poly Haven CC0](https://polyhaven.com/license) sources.

- [Asphalt 02](https://polyhaven.com/a/asphalt_02), [Asphalt 04](https://polyhaven.com/a/asphalt_04), [Grass Ground](https://polyhaven.com/a/grass_ground) and [Gravel Stones](https://polyhaven.com/a/gravel_stones) use the 1K OpenGL normal and ARM maps. The WebP channels hold normal X, normal Y, roughness and occlusion as linear data, at 768 px for asphalt 02 and ballast and 512 px for the other two.
- [Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) supplies the 1K HDR source for `morning.rgba16f`. The 512 × 256 linear half-float probe averages 2 × 2 samples, limits peak radiance to 6 to avoid double-counting direct sun and darkens the reflected lower sky for ground bounce.
