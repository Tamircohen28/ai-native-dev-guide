# Changelog

See [docs/CHANGELOG.md](docs/CHANGELOG.md) for the full history. This file mirrors it; change both in the same commit.

All notable changes to this repository are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/); what a bump means for a book is defined in [docs/engineering/build-and-release/versioning.md](docs/engineering/build-and-release/versioning.md).

## [Unreleased]

### Added

- How to play, in the task text of the first CTF challenge: what a flag looks like and how to submit it.
- Learning site on GitHub Pages, laid out like a phone app with four tabs. Home: a collapsible contents with an in-app reader, explainers and shorts. Reels: the 34 shorts as a feed with likes, comments and replies. Book: the PDF with full-text search. CTFs: 12 challenges on simulated Linux machines in the browser, an optional Claude agent that runs on the player's own API key, a leaderboard, sharing and head-to-head duels. It replaces the plain download page; `videos.html` and both PDF addresses stay. New targets: `make site`, `make test-site`, `make preview-site`. The tools now need Node.js 22.13 or later, for `pdfjs-dist`. Design, backend and owner setup: `docs/engineering/architecture/learning-site.md`.
- The chapter 22 explainer (8:46), so every chapter now has both videos: 68 on the `videos-v1` release. The player page, the README's video table and the book's contents page are updated to match.
- Chapter video player: `site/videos.html`, published on GitHub Pages as `videos.html`, plays the `videos-v1` release videos in the browser, one player for all 67, with a link to each video and its chapter. It loads each file through `<source type="video/mp4">`, because Safari refuses GitHub's `application/octet-stream` response otherwise, and reloads once at the same position if GitHub's signed download link expires during a pause. The root README's video table links each video to the player as well as to the download.
- Chapter videos: 67 MP4s, a 16:9 explainer for every chapter except 22 and a vertical short for all 34, attached to the `videos-v1` GitHub release instead of committed. The root README lists them per chapter with running lengths under "Chapter videos", and the book's contents page points there.
- NotebookLM packages: `make notebookLM` now builds the PDF first and splits it into `notebookLM/pdf-split/`, one folder per part with the part's title page and one PDF per chapter, plus `00-front-matter/` (`scripts/notebooklm/split_pdf.py`). The structure is read from the PDF's outline; the run fails unless the files, joined in order, match the book page for page.
- NotebookLM packages: `make notebookLM` (alias `make notebooklm`) writes `notebookLM/`, one folder per section of the book with the sources for one NotebookLM notebook and Video Overview: a generated video outline, the cleaned chapters, a visual-references PDF and PNG figures and diagrams (`scripts/notebooklm/`). The folder is a git-ignored build output.
- PDF edition: the five appendices are no longer printed (about 50 pages fewer); the contents lists them as links to their files on GitHub, and links to an appendix open it there. External links in each chapter carry numbered citation markers that match a numbered Sources reference list, and the table of contents and body links are styled as links.
- A PDF edition of the whole book: `make pdf` builds `dist/AI-Native Development.pdf` with a cover (version, commit, license, build time), a table of contents with page numbers, page numbers on every page and PDF metadata (`scripts/pdf/`). The Book PDF workflow rebuilds it on every push to `main` and publishes it on GitHub Pages; pull requests that touch the book build it as an artifact.
- Repository scaffold around the book: landing page and hero banner, the `docs/` tree, contribution guide, documentation standard (`config/docs/`, `scripts/check-doc-standards.sh`), agent instructions, Makefile and CI.
- Five chapters, renumbering the book from 29 to 34 chapters: 05 Inside the harness (components, the session and turn lifecycle, request assembly, settings and permissions inside the harness, where state lives, trust boundaries); 11 The extension model (CLAUDE.md, skills, subagents, hooks, MCP servers and plugins with their file structures, and how to choose between them); and a three-part workshop, 19 Guide: write a subagent, 20 Guide: write a skill, 21 Guide: build and ship a plugin.
- A settings scope-stack diagram in chapter 09.
- Cheat-sheet rows for the permission check order and 13 authoring commands; 17 glossary terms; the workshop as the level-3 project in the learning path.

### Changed

- PDF build: Paged.js 0.4.3 is vendored under scripts/pdf/vendor/ (checksum recorded) instead of installed from npm, removing the deprecated @babel/polyfill and core-js@2 from the dependency tree; npm ci now installs without deprecation warnings.
- Inline citations: 1,291 links from sourced claims in the 34 chapters to their Sources entries (475 of 508 sources cited); the PDF shows each as a numbered [n].
- License: the repository moves from MIT to CC BY-NC-SA 4.0 (credit required, non-commercial use only, adaptations allowed under the same license).
- Chapters 05 to 29 are now 06 to 34. Every link, heading, footer and cross-reference was remapped, and the contents, ladder, cheat sheet, glossary, learning path and sources follow the new numbering.

### Fixed

- The permission check order is now stated as the docs give it: hooks, deny rules, ask rules, the permission mode, then allow rules (chapters 03 and 09, and the agent-loop figure).
- The force-push guards printed in chapters 16, 21 and 32 now also block a `+`-prefixed refspec; the chapter 21 guard now blocks on malformed input instead of letting it through.

## [0.1.0] - 2026-11-26

First complete edition of the book.

### Added

- 29 chapters in six parts: Foundations, Claude Code core, Extending the harness, Workflows, Production concerns, Field guide.
- Appendices A to E: cheat sheet, glossary, templates, sources and further learning, learning path and exercises.
- 17 SVG figures (a cover, six explanatory figures and ten field-data charts) and 53 inline Mermaid diagrams.
- `scripts/check-book.py`, which checks chapter length, code fences, local links, images and Mermaid rendering.
- Documentation facts verified against the official docs as read on 2026-11-25; every chapter lists its sources and Appendix D collects them.
