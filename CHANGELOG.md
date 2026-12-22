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
- Bugfix: the addresses of the site follow the new name of the repository, `multispectral-fusion`; with the old one the published page loaded none of its styles or scripts.
- Feature: the example images carry the citation of their dataset under the selector, with the KAIST license and the LLVIP terms of use, which ask for that reference.
- License: the code is released under the MIT License, as the other web tools, except the sample images, which keep the terms of their datasets, and the logos, which belong to their owners.
- Feature: the About page shows the projects that fund the research behind the tool, with their periods and the funder logos, and every other page names them in one line at the bottom, with a link to the About page.
- Docs: a *Publications* section in the README with the published and accepted articles of the static early fusion and early reprojection methods.
- Docs: acknowledgments in the README, with the projects that fund the research behind the tool (TED2021-130901B-I00, PID2023-149575OB-I00 and CIPROM/2024/8), the research group where it is developed, and a strip with the project periods and logos, as the funders ask for in the dissemination of results.
- UI: thermal data is drawn in the red of the shared palette, as in the papers, and the R channel moves to orange so the two stay apart.
- Refactor: the About page uses the shared theme layout, without its own styles and scripts.
- Docs: clearer texts (shorter sentences, consistent terms, American spelling, abbreviations defined at first use), with typos fixed in English and Spanish.
- Bugfix: parts of the Spanish version were still in English (titles, histograms, pipeline card labels, image actions, the fusion error message, footer credits and screen-reader labels) and are now translated. The pipeline step labels also showed an internal key instead of their text in both languages.

## [0.2.0](https://github.com/enheragu/multiespectral-fusion/releases/tag/v0.2.0) - 2026-06-25
- Feature: About page and navigation menu.
- Bugfix: the footer links to the author's page, and the shared scripts load from the theme instead of local copies.

## [0.1.0](https://github.com/enheragu/multiespectral-fusion/releases/tag/v0.1.0) - 2026-06-24
- First version: interactive demo of early fusion of visible (RGB) and LWIR thermal images, with three families (static, reprojection, and adaptive α-fusion). Each method shows its fusion diagram, and the reference Python implementation runs in the browser with Pyodide.
- UI: favicon, og-images, and related publications.
