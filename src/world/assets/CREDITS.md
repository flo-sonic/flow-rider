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

# Close fir structure and scanned boulders

`fir-near.glb` contains reduced trunk and branch geometry from the same CC0
Fir Tree 01 B source credited above. Run `node scripts/prepare-fir-lod.mjs` after
source preparation. Its foliage is a 3D envelope projected from the full-source
canopy views. Reducing the original needles by triangle count does not preserve
their visible coverage, so that sparse geometry is not used for close foliage.

`scanned-rock.json`, `rock-albedo.jpg` and `rock-normal.jpg` derive from
[Boulder 01](https://polyhaven.com/a/boulder_01) by Rico Cilliers, CC0. The original
1k diffuse and normal photographs are retained; the mesh is reduced offline to
360 triangles. `node scripts/prepare-rock.mjs` downloads and verifies the pinned
glTF, geometry and texture checksums. These are illustrative geological assets,
rather than scans of individual rocks on Stelvio.

`terrain-chroma.png` uses the Aerial Grass Rock source credited above to preserve
restrained small-scale colour variation. The route's regional palette still
supplies the overall ground colour. Its derivation is in `gen-material-detail.py`.

# Road and mountain surfaces

All 13 presets use Poly Haven's CC0 1k diffuse JPEG
[Asphalt 02](https://polyhaven.com/a/asphalt_02) (`pass-asphalt.jpg`).
The six mountain passes also use
[Stone Wall 04](https://polyhaven.com/a/stone_wall_04) (`pass-stone.jpg`)
for masonry. Both files are bundled unmodified. Local shading adds wear,
paint, stone colour and scale. The textures are representative materials.
[Rock Face 03](https://polyhaven.com/a/rock_face_03) supplies the CC0 1k
diffuse JPEG for exposed cuts, scree and mountain faces (`pass-rock.jpg`).

# Alpine houses

The material sheets in `alpine-house.jpg`, `alpine-windows.jpg` and `alpine-joinery.jpg` were generated with OpenAI image generation for this project. They illustrate regional finishes and window styles. They are not photographs of individual properties.

The regional sheet `brick-slate.jpg` was generated with OpenAI image generation for this project. It contains running-bond brick, overlapping slate, a painted sash window and a transom casement.
