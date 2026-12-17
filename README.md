# MarineVerse

Explore the Alex reef transect in 3D. Select a coral colony to see its estimated size, location, proposed taxonomy and supporting observations. Switch between Gaussian splats and the textured mesh to compare the same view.

## Explore the map

- The camera starts still, looking 60° down along the diver’s route at colony 249. Tap **Forward** or **Backward** to step in the direction of the view. Hold either button or **W** / **S** to swim continuously. Press **R** to reset.
- Steer freely by right-dragging, Shift-dragging or twisting with two fingers. **Shift** + arrow keys also rotate the view.
- Drag to pan and scroll to zoom. Double-click a colony to move closer.
- Choose **Natural**, **Tint** or **Instances** to change how colony boundaries appear.
- Press **/** to search 1,008 proposed colonies by ID, taxon or growth form. Share a selection by copying the address, including its fragment (for example, `#colony-249`).
- Download the [colony catalogue](data/colonies.csv) or review the [boundary changes](data/boundary-changes.csv) and [visual comparisons](data/boundaries.jpg).

The boundaries and taxonomic assignments are estimates. Some colonies can be merged, split or missed. The inferred substrate is illustrative. See **About this map** in the viewer for methods, references and limitations.

## Run locally

From the repository root, start a static HTTP server.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [MarineVerse locally](http://127.0.0.1:8000/). The viewer fetches local data files and uses a web worker, so serve it over HTTP. A browser with WebGL 2 and hardware acceleration gives the smoothest navigation.

## Project layout

| Path | Contents |
| --- | --- |
| `index.html` | Viewer entry point |
| `assets/` | Styles, coral icon and [Manrope font license](assets/fonts/OFL.txt) |
| `src/` | Map controls, colony selection, mesh and overhead views |
| `src/gs/` | Gaussian renderer, tile decoding and depth sorting |
| `data/gs/` | Tile manifest and 80 pairs of overview and detailed Gaussian tiles |
| `data/tiles/` | Reef textures, camera grid, mesh heights and colony masks |
| `data/` | Catalogue, CSV exports and boundary comparisons |

## GitHub Pages

The static site is ready to serve from the root of `gh-page`. In **Settings → Pages**, choose **Deploy from a branch**, select `gh-page` and `/(root)`, then save. The site uses relative paths and requires no build step.
