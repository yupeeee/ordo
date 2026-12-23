# Developing ordo

The repository is the website. The browser loads ES modules, CSS, fonts and artwork directly from the source tree. Publishing requires no build step.

## Publish on GitHub Pages

1. Extract the archive into a clean directory. Keep `index.html`, `.nojekyll`, `sw.js`, `manifest.webmanifest`, `src/`, `assets/` and `vendor/` at the repository root.
2. Commit the complete tree to the publishing branch. Include file deletions when replacing a deployment so obsolete modules cannot remain on the site.
3. Under **Settings → Pages**, choose **Deploy from a branch**, select the branch and **/(root)**, then save.
4. Open the published site, create a slide and save a project. After the offline worker finishes installing, reload offline to check the cache.

Paths are relative to the site root. The same tree works at a repository subpath such as `/ordo/`.

## Develop locally

Use Node.js 20 or newer and run `npm run dev`. Open [the local editor](http://127.0.0.1:4173/ordo/). The server bypasses the offline cache so a reload shows your changes. Set `PORT` to change the port.

For a full check, install the test dependencies and run the test suites.

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

Set `CHROMIUM_PATH` to use an installed Chromium executable. The browser suite serves the site at `/ordo/` with the production worker. It checks desktop and mobile editing, file handling, offline use, citations and exports. It compares each slide and the exported PDF before and after a project or standalone HTML round trip in both aspect ratios.

## Source map

| Area | Start here |
| --- | --- |
| Page markup, controls and dialogs | `index.html` |
| Hosted startup, paper search and installable app | `src/hosted/start.js`, `src/hosted/offline-index.js`, `manifest.webmanifest`, `sw.js` |
| Editor startup and fonts | `src/main.js` |
| Editor language and template labels | `src/editor/language.js`, `src/editor/shell-language.js` |
| Document state, outline, heading links and numbering | `src/deck/` |
| Layouts, starting text and slide editors | `src/slides/registry.js` and the factories under `src/slides/` |
| Slide tree, inspector, toolbar, preview and undo | `src/editor/` |
| Text ranges and LaTeX | `src/text/` |
| Paper lookup, citations and generated references | `src/citations/` |
| Shared slide rendering and presentation controls | `src/render/`, `src/present.js` |
| Project files, validation and save destinations | `src/files/` |
| Standalone HTML and PDF | `src/export/`, `src/hosted/portable-assets.js` |
| Interface, slide and table styles | `src/styles/`, `src/slides/table/table.css` |
| Branding, fonts, icons and paper data | `assets/` |

## Layouts

The registry defines the gallery order and supplies the names used by the inspector and slide tree. The deck protects Title, Outline and one Section. Section titles drive the outline, and citations generate reference pages.

| Layout | Stored ID | Module under `src/slides/` |
| --- | --- | --- |
| Title | `title` | `title/title.js` |
| Outline | `outline` | `outline.js` |
| Section | `section` | `section.js` |
| List | `text` | `points.js` |
| Columns | `columns` | `points.js` |
| Statement | `statement` | `statement.js` |
| Equation | `equation` | `equations.js` |
| Table | `table` | `table/table.js` |
| Figure with text | `figure` | `figures.js` |
| Figure grid | `pair` | `figures.js` |

Use `statement.js` as a starting point for a new layout. Define the fields and renderer, then register the factory in `registerSlideTypes()`. Supply custom validation, editing or text enumeration for dynamic content. Check clearing, saving, loading and both aspect ratios. The preview, thumbnails, presentation and PDF share a 960-unit canvas with heights of 540 or 720.

## Files and offline use

- A `.ordo` project stores the authored slides, settings and active selection. Shared image data is stored once. The editor keeps edits and file handles in memory for the current session. Each fresh page load opens the starter presentation or the deck embedded in a standalone HTML file.
- Shift extends a range of content slides. Command-click or Ctrl-click toggles individual slides. The selection skips section dividers and follows deck order. Only the active slide is saved. A group move or paste assigns the destination heading to every member in one undo step.
- `src/files/image-compression.js` fits large still images within 3488 × 1608 pixels, covering the largest figure areas at 3840 × 2160 for both slide ratios. PNG, JPEG and WebP inputs below 128 KiB are kept. Larger inputs are replaced only for savings of at least 10%. JPEG candidates are decoded and compared with the resized pixels for both average error and localized color changes. The check targets presentation size. Resizing can discard detail visible at higher zoom.
- New imports, project saves and standalone HTML exports share this image processing. Existing projects load as saved. `projectRecord` prepares a snapshot, caches decisions for the current images and marks checked pictures with `optimized` to avoid repeated lossy encoding. The first overwrite of a linked project asks for confirmation if saving would replace any embedded images.
- Standalone HTML embeds the editor, fonts, artwork, KaTeX and presentation data. Keep imports reachable from `src/main.js` static, relative and inside `src/`. The offline paper catalog stays on the website. Cited metadata travels with the presentation.
- The image importer in `src/files/images.js` uses native decoding first. The HEIF worker and decoder listed in `#ordoHeif` are cached for offline use and excluded from startup progress. Standalone exports embed both as inert text. Use `tests/fixtures/quadrants.heic` to check conversion. It contains four 32×24 solid color blocks encoded with Pillow and pillow-heif at quality 95.
- `src/files/pdf-figure.js` loads PDF.js on demand and renders one page at presentation size. The project stores only the resulting PNG or JPEG. The offline worker caches the modules and resources listed in `#ordoPdf`. Standalone HTML embeds them in a compressed bundle.
- The hosted opening screen tracks stylesheets and modules using the offline inventory. Keep the preloaded editor styles in cascade order in `index.html`. The loader applies them before measuring the first slide and gives any remaining fonts up to two seconds to finish. Late fonts trigger a fresh layout.
- The hosted page uses Ordo Latin subsets of the four bundled Pretendard weights for the starter deck. When replacing those fonts, regenerate the subsets with FontTools using the ranges in `src/styles/latin.css`. The PDF and standalone HTML exporters use the complete faces in `src/styles/fonts.css`.
- Translate template labels in `src/editor/shell-language.js` and dynamic controls with `t(english, korean)`. Provide Korean slide examples via `ko.start` on field definitions. Only untouched examples created in the current session follow language changes. After adding Korean text, run `python scripts/korean-fonts.py` with FontTools to refresh the four hosted subsets.
- Run `npm run precache` after adding, renaming or removing a runtime file. Commit the generated `src/hosted/precache.js`. Paper pack filenames include a content digest, so update the pack directory when replacing a pack.
- Run `npm run release` to regenerate the offline inventory and create `releases/ordo-pages.zip`. The archive includes the source, documentation and tests. Installed dependencies and local output stay outside the archive.

## Credits

PDF figures use [Mozilla PDF.js](https://github.com/mozilla/pdf.js) from `pdfjs-dist@6.5.438`. Run `node scripts/vendor-pdfjs.mjs /path/to/unpacked/package` to copy the legacy ES modules and package the character maps, fallback fonts, image decoders and license notices. See `vendor/pdfjs/LICENSE` for the licenses.

Font notices are in `assets/fonts/`. KaTeX and es-module-lexer licenses are in `vendor/katex/LICENSE` and `vendor/es-module-lexer/LICENSE`. See `src/hosted/sources.txt` for bibliography sources and coverage.

The HEIF worker uses the WebAssembly bundle from [libheif-js 1.23.7](https://github.com/catdad-experiments/libheif-js/tree/58e826020e6d52021d9351427a4c037cbc554212) and [libheif 1.23.7](https://github.com/strukturag/libheif/tree/v1.23.7). The LGPL license is in `vendor/libheif/LICENSE` and included as a comment before the original npm `libheif-wasm/libheif-bundle.js` so it travels with standalone exports.
