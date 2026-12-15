# Ground surface sources

Powered by Poly Haven.

The packed terrain texture is derived from these CC0 albedo scans.

- [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock), 1k diffuse JPEG, MD5 `e920ce36afd0abff000b8366d3d768d3`.
- [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02), 1k diffuse JPEG, MD5 `b5795e9b9e43d718ace73448c97d57ab`.

[Poly Haven asset licence](https://polyhaven.com/en/license) states that its assets are CC0. Source photographs supply surface detail. They do not represent imagery of Stelvio. The route's elevation and land cover still determine geography. No live API access is used by the app.

Run `python3 scripts/gen-material-detail.py` with NumPy and Pillow to reproduce the 512 px packed texture. The script downloads the specified source JPEGs into the ignored cache and checks their hashes. Red contains normalised turf detail and green contains normalised stone detail. Both channels are linear brightness multipliers, with regional albedo supplied by the existing terrain pipeline.

# Fir canopy and needle sources

Powered by Poly Haven.

The eight-view fir canopy and needle texture are derived from [Fir Tree 01](https://polyhaven.com/a/fir_tree_01), variant B, by Rico Cilliers and Rob Tuytel, distributed under Poly Haven's CC0 licence. The selected variant from the original glTF is used only in the offline bake. The original high-polygon model is not part of the application bundle.

`prepare-fir-source.py` verifies the original glTF, the byte range containing variant B and the bark, needle and alpha JPEGs using pinned checksums. `bake-fir.mjs` renders the eight views into a small atlas using the existing Electron/Three.js installation. Its temporary HTTP server binds only to localhost. The application loads the committed PNG files offline. Tree distribution still follows the route's mapped forest cover. The individual fir shapes are illustrative assets, rather than a survey of individual trees on Stelvio.

# Broadleaf canopy views

`broadleaf-views.png` is baked from Switchback's existing deterministic
`treeFrame`, `crownCards` and procedural foliage textures. It uses no external
tree model or photographic leaf asset. Run `node scripts/bake-broadleaf.mjs` to
reproduce the eight views and their conservative canopy envelope. These are
illustrative broadleaf forms rather than a botanical survey of Flanders or Alpe.
