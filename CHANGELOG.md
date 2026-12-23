# Changelog

All notable changes to this project are documented in this file. The format follows the spirit of
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/): an `[Unreleased]` section plus
versioned, dated entries in reverse-chronological order (SemVer), with changes listed as
flat bullets prefixed by type (`Bugfix:`, `Feature:`, …) rather than grouped into
Added/Changed/Fixed sections. Each release links to its git tag. The versions before this file
existed were reconstructed from the git history.

Versioning note: minor releases mark visible feature jumps; patch releases cover bugfixes and
maintenance updates, including text and style polish that does not change behavior.

## [Unreleased]
- Feature: the enlarged view goes from one picture to the next, through the two inputs and every step of the diagram, and uses the whole window.
- Feature: the example images carry the citation of their dataset, with the KAIST license and the LLVIP terms of use, which ask for that reference.
- Feature: the About page shows the projects that fund the research behind the tool, and the main page names them at the bottom, as the funders ask for.
- Feature: link to report a problem, which opens a short form with the address of the page already filled in.
- License: the code is released under the MIT License, as the other web tools, except the example images and their fusions, which keep the terms of their datasets, and the logos.
- Performance: the examples show their exact result at once, computed beforehand with the same Python code. The page downloads Python, some 54 MB, only for other images, resolutions, or equalization.
- UI: the tool uses the same pieces of the shared theme as the others (image cards, picture viewer, chart windows), so it looks and behaves alike, also with the keyboard and in the dark theme.
- UI: thermal data is drawn in the red of the shared palette, as in the papers, and the R channel moves to orange so the two stay apart.
- UI: the labels of the diagrams can be read in the light theme.
- UI: the icon and the preview images have the same colors as the page.
- Bugfix: the published page loaded none of its styles or scripts after the repository was renamed to `multispectral-fusion`. Its addresses follow the new name.
- Bugfix: the quick preview of PCA and Factor Analysis showed red and blue swapped until the exact result arrived.
- Bugfix: the page said that the result was ready while Python was still computing the exact one. It now calls it a preview, and offers the download when the exact result arrives.
- Bugfix: if Python did not load, for example without connection, the tool kept the approximate results until the page was reloaded. It now tries again with the next image or method.
- Bugfix: on phones and tablets, parts of the diagram and the thermal histogram fell out of the page. The diagram now fits any width.
- Bugfix: the status line and the diagram kept the method, the language, or the example of the previous run.
- Bugfix: the diagrams wrote their formulas in capitals, so α read as A and σ as Σ.
- Bugfix: parts of the Spanish version were still in English, and the steps of the diagrams showed an internal key instead of their name.
- Docs: clearer texts in both languages, which now cover the three families of methods, and not only static fusion.
- Docs: the README lists the articles behind the methods, and acknowledges the projects that fund the work.

## [0.2.0](https://github.com/enheragu/multiespectral-fusion/releases/tag/v0.2.0) - 2026-06-25
- Feature: About page and navigation menu.
- Bugfix: the footer links to the author's page, and the shared scripts load from the theme instead of local copies.

## [0.1.0](https://github.com/enheragu/multiespectral-fusion/releases/tag/v0.1.0) - 2026-06-24
- First version: interactive demo of early fusion of visible (RGB) and LWIR thermal images, with three families (static, reprojection, and adaptive α-fusion). Each method shows its fusion diagram, and the reference Python implementation runs in the browser with Pyodide.
- UI: favicon, og-images, and related publications.
