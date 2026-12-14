# Third-party assets

## Lucide and Feather-derived icons

Source: <https://github.com/lucide-icons/lucide>

Licenses: ISC and MIT

Usage:

- Several code-native SVG paths in `apps/desktop/src/app/icon.component.ts` are
  adapted from the permissively licensed Lucide collection.
- Required license text is preserved in `THIRD_PARTY_NOTICES.md`.
- The GitHub provider outline in `apps/desktop/src/app/icon-shapes.ts` uses
  [Feather's GitHub icon (v4.29.2)](https://github.com/feathericons/feather/blob/v4.29.2/icons/github.svg),
  under the Feather MIT license.

## Git Khronos application artwork

The Git Khronos application mark and generated platform icon files are original
project assets. No proprietary application artwork is incorporated.


## Owned media comparison fixtures

`crates/git-core/tests/fixtures/media` contains original small raster images.
`tools/generate-media-fixtures.py` records all pixel values and creates them with
Pillow 12.1.1, a fixture-generation tool rather than an application dependency.
The adjacent manifest records byte hashes, encoded dimensions, frames and EXIF
orientation. No competitor or externally sourced artwork is included.

## NSIS installer wizard

The installer toolchain includes `$PLUGINSDIR/modern-wizard.bmp`.
Its SHA-256 matches `Contrib/Graphics/Wizard/win.bmp` in the
[NSIS 3.13 distribution](https://github.com/tauri-apps/binary-releases/releases/tag/nsis-3.13).
Only the digest is stored here, not the bitmap. It is not used in the
application UI. The overlay retains the distribution and Modern UI 2
notices; a digest match does not establish separate artwork rights.
