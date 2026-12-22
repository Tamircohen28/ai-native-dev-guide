<p align="center"><img src="assets/banner.svg" alt="ai-native-dev-guide" width="600" /></p>

# AI-Native Development: Zero to Hero

<p align="center">
  <a href="https://github.com/Tamircohen28"><img src="https://img.shields.io/badge/author-Tamir%20Cohen-181717?logo=github" alt="Author" /></a>
  <a href="https://github.com/TamirCohen28/ai-native-dev-guide/actions/workflows/ci.yml"><img src="https://github.com/TamirCohen28/ai-native-dev-guide/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-CC%20BY--NC--SA%204.0-lightgrey.svg" alt="License: CC BY-NC-SA 4.0" /></a>
  <a href="docs/CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.1.0-blue" alt="Version" /></a>
</p>

<p align="center"><sub>AI targets: Claude Code · Cursor · Codex · Gemini CLI · OpenCode — declared, not yet version-validated (<a href="docs/engineering/build-and-release/platform-targets.json">platform-targets.json</a>)</sub></p>

A field guide to building software *with* coding agents rather than next to them. The book starts from what a token is and ends with unattended agents running behind gates in CI, using Claude Code as the worked example and showing how the same ideas carry to other agentic tools. It explains how the machinery works, shows configuration that holds up in daily use, and gives as much room to what went wrong as to what went right.

**[Open the learning site](https://tamircohen28.github.io/ai-native-dev-guide/)**: read, watch, search and play · **[Start reading: the book's cover and contents page](book/README.md)** · **[Read the PDF online](https://tamircohen28.github.io/ai-native-dev-guide/ai-native-development.pdf)** · **[Download the PDF](https://tamircohen28.github.io/ai-native-dev-guide/AI-Native%20Development.pdf)**, rebuilt from `main` on every push · **[Watch the chapter videos](https://tamircohen28.github.io/ai-native-dev-guide/videos.html)**

## What is in the book

- **34 chapters in six parts**, from tokens and the context window to headless runs, security and cost, including three hands-on workshop guides that build a subagent, a skill and a plugin. Every chapter is one Markdown file you can read on GitHub or offline.
- **One fixed chapter shape**: a mental model with a diagram, the mechanics with examples you can copy, a "From the field" section, a symptom-cause-fix table, a checklist, exercises and sources.
- **Two kinds of evidence, kept apart**: dated official documentation, and one developer's field data from about four weeks of real sessions. Field numbers are labelled as one person's numbers, never as benchmarks.
- **68 videos**: for each of the 34 chapters, a 16:9 explainer (about 6 to 10 minutes) and a vertical short (under 90 seconds). See [Chapter videos](#chapter-videos).
- **[A learning site](https://tamircohen28.github.io/ai-native-dev-guide/)** shaped like a phone app: the chapters, a feed of the shorts with likes and comments, the PDF with search, and 12 capture-the-flag machines in the browser with a leaderboard and duels. See [Learning site](docs/engineering/architecture/learning-site.md).
- **Five appendices**: a cheat sheet, a glossary, copy-ready templates, the full bibliography, and a level-by-level learning path with a 30-day plan and capstone projects.
- **62 Mermaid diagrams and 17 SVG figures**: diagrams render inline on GitHub; the charts are static SVG files built from the field data.
- **A checker that gates every change**: `scripts/check-book.py` verifies chapter length, code fences, local links, images and Mermaid rendering before anything merges.

## Contents

| Part | What it covers |
|---|---|
| [I — Foundations](book/README.md#part-i--foundations) | What AI-native development is, tokens and the context window, the agentic loop, caching and cost, the harness architecture and what happens on each turn |
| [II — Claude Code core](book/README.md#part-ii--claude-code-core) | Install and first session, the CLI, `CLAUDE.md` and memory, settings and permissions, steering a long session |
| [III — Extending the harness](book/README.md#part-iii--extending-the-harness) | The extension model and how to choose between its pieces, the Model Context Protocol in theory and practice, subagents, skills, hooks, plugins, interface customisation, and workshop guides that build and ship a subagent, a skill and a plugin |
| [IV — Workflows](book/README.md#part-iv--workflows) | Explore-plan-implement-verify, testing, git and review, parallel work, orchestration, headless and CI, cross-tool setups |
| [V — Production concerns](book/README.md#part-v--production-concerns) | Security and guardrails, cost and observability, repo standards and team adoption |
| [VI — Field guide](book/README.md#part-vi--field-guide) | A troubleshooting catalogue, nine case studies, a prompt cookbook with anti-patterns |
| [Appendices](book/README.md#appendices) | Cheat sheet, glossary, templates, sources, learning path and exercises |

The chapter-by-chapter list, with one line on what each chapter gives you, is on the [book's contents page](book/README.md#contents).

## Chapter videos

Each chapter has a 16:9 explainer and a vertical short. The files are attached to the [`videos-v1` release](https://github.com/Tamircohen28/ai-native-dev-guide/releases/tag/videos-v1) rather than committed, so cloning the repository stays small. **[Watch them in the browser](https://tamircohen28.github.io/ai-native-dev-guide/videos.html)**: ▶ opens a video in the player page, and "download" saves the MP4. The times are running lengths.

| # | Chapter | Explainer | Short |
|---|---|---|---|
| 1 | [What AI-native development is](book/01-what-is-ai-native-development.md) | [▶ 7:02](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#01-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/01-what-is-ai-native-development--explainer.mp4) | [▶ 1:10](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#01-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/01-what-is-ai-native-development--short.mp4) |
| 2 | [LLMs, tokens and the context window](book/02-llms-tokens-and-the-context-window.md) | [▶ 10:01](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#02-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/02-llms-tokens-and-the-context-window--explainer.mp4) | [▶ 1:17](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#02-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/02-llms-tokens-and-the-context-window--short.mp4) |
| 3 | [The agentic loop and tool use](book/03-the-agentic-loop-and-tool-use.md) | [▶ 7:21](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#03-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/03-the-agentic-loop-and-tool-use--explainer.mp4) | [▶ 1:01](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#03-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/03-the-agentic-loop-and-tool-use--short.mp4) |
| 4 | [Prompt caching, compaction and cost](book/04-prompt-caching-compaction-and-cost.md) | [▶ 10:29](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#04-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/04-prompt-caching-compaction-and-cost--explainer.mp4) | [▶ 1:18](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#04-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/04-prompt-caching-compaction-and-cost--short.mp4) |
| 5 | [Inside the harness: architecture and what happens under the hood](book/05-inside-the-harness.md) | [▶ 7:51](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#05-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/05-inside-the-harness--explainer.mp4) | [▶ 0:54](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#05-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/05-inside-the-harness--short.mp4) |
| 6 | [Install and first session](book/06-install-and-first-session.md) | [▶ 6:21](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#06-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/06-install-and-first-session--explainer.mp4) | [▶ 1:11](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#06-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/06-install-and-first-session--short.mp4) |
| 7 | [CLI, slash commands and shortcuts](book/07-cli-slash-commands-and-shortcuts.md) | [▶ 6:36](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#07-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/07-cli-slash-commands-and-shortcuts--explainer.mp4) | [▶ 1:14](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#07-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/07-cli-slash-commands-and-shortcuts--short.mp4) |
| 8 | [CLAUDE.md and memory](book/08-claude-md-and-memory.md) | [▶ 6:36](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#08-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/08-claude-md-and-memory--explainer.mp4) | [▶ 1:12](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#08-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/08-claude-md-and-memory--short.mp4) |
| 9 | [Settings and permissions](book/09-settings-and-permissions.md) | [▶ 7:47](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#09-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/09-settings-and-permissions--explainer.mp4) | [▶ 1:12](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#09-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/09-settings-and-permissions--short.mp4) |
| 10 | [Plan mode, checkpoints and context management](book/10-plan-mode-checkpoints-and-context-management.md) | [▶ 7:43](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#10-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/10-plan-mode-checkpoints-and-context-management--explainer.mp4) | [▶ 1:19](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#10-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/10-plan-mode-checkpoints-and-context-management--short.mp4) |
| 11 | [The extension model: what each piece is and how to choose](book/11-the-extension-model.md) | [▶ 9:14](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#11-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/11-the-extension-model--explainer.mp4) | [▶ 1:11](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#11-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/11-the-extension-model--short.mp4) |
| 12 | [MCP: how the protocol works](book/12-mcp-how-it-works.md) | [▶ 6:59](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#12-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/12-mcp-how-it-works--explainer.mp4) | [▶ 1:20](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#12-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/12-mcp-how-it-works--short.mp4) |
| 13 | [MCP in practice: using and building servers](book/13-mcp-in-practice.md) | [▶ 8:47](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#13-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/13-mcp-in-practice--explainer.mp4) | [▶ 1:06](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#13-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/13-mcp-in-practice--short.mp4) |
| 14 | [Subagents](book/14-subagents.md) | [▶ 9:14](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#14-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/14-subagents--explainer.mp4) | [▶ 1:11](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#14-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/14-subagents--short.mp4) |
| 15 | [Skills](book/15-skills.md) | [▶ 7:12](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#15-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/15-skills--explainer.mp4) | [▶ 1:06](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#15-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/15-skills--short.mp4) |
| 16 | [Hooks](book/16-hooks.md) | [▶ 7:55](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#16-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/16-hooks--explainer.mp4) | [▶ 1:11](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#16-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/16-hooks--short.mp4) |
| 17 | [Plugins and marketplaces](book/17-plugins-and-marketplaces.md) | [▶ 7:56](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#17-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/17-plugins-and-marketplaces--explainer.mp4) | [▶ 1:10](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#17-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/17-plugins-and-marketplaces--short.mp4) |
| 18 | [Output styles, status line and keybindings](book/18-output-styles-statusline-keybindings.md) | [▶ 8:41](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#18-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/18-output-styles-statusline-keybindings--explainer.mp4) | [▶ 1:10](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#18-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/18-output-styles-statusline-keybindings--short.mp4) |
| 19 | [Guide: write a subagent](book/19-guide-write-a-subagent.md) | [▶ 7:58](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#19-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/19-guide-write-a-subagent--explainer.mp4) | [▶ 1:09](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#19-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/19-guide-write-a-subagent--short.mp4) |
| 20 | [Guide: write a skill](book/20-guide-write-a-skill.md) | [▶ 6:56](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#20-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/20-guide-write-a-skill--explainer.mp4) | [▶ 1:05](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#20-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/20-guide-write-a-skill--short.mp4) |
| 21 | [Guide: build and ship a plugin](book/21-guide-build-and-ship-a-plugin.md) | [▶ 7:08](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#21-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/21-guide-build-and-ship-a-plugin--explainer.mp4) | [▶ 1:15](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#21-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/21-guide-build-and-ship-a-plugin--short.mp4) |
| 22 | [Explore, plan, implement, verify](book/22-explore-plan-implement-verify.md) | [▶ 8:46](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#22-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/22-explore-plan-implement-verify--explainer.mp4) | [▶ 1:05](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#22-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/22-explore-plan-implement-verify--short.mp4) |
| 23 | [Testing and verification loops](book/23-testing-and-verification-loops.md) | [▶ 8:41](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#23-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/23-testing-and-verification-loops--explainer.mp4) | [▶ 1:08](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#23-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/23-testing-and-verification-loops--short.mp4) |
| 24 | [Git, pull requests and code review](book/24-git-prs-and-code-review.md) | [▶ 9:07](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#24-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/24-git-prs-and-code-review--explainer.mp4) | [▶ 1:18](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#24-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/24-git-prs-and-code-review--short.mp4) |
| 25 | [Parallel work: worktrees and background tasks](book/25-parallel-work-worktrees-and-background-tasks.md) | [▶ 7:25](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#25-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/25-parallel-work-worktrees-and-background-tasks--explainer.mp4) | [▶ 1:10](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#25-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/25-parallel-work-worktrees-and-background-tasks--short.mp4) |
| 26 | [Multi-agent orchestration](book/26-multi-agent-orchestration.md) | [▶ 8:15](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#26-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/26-multi-agent-orchestration--explainer.mp4) | [▶ 1:23](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#26-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/26-multi-agent-orchestration--short.mp4) |
| 27 | [Headless mode, CI and the Agent SDK](book/27-headless-ci-and-the-agent-sdk.md) | [▶ 8:06](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#27-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/27-headless-ci-and-the-agent-sdk--explainer.mp4) | [▶ 1:27](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#27-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/27-headless-ci-and-the-agent-sdk--short.mp4) |
| 28 | [One repo, many agents: AGENTS.md and cross-tool setups](book/28-cross-tool-agents-md-cursor-codex-gemini.md) | [▶ 7:58](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#28-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/28-cross-tool-agents-md-cursor-codex-gemini--explainer.mp4) | [▶ 1:20](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#28-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/28-cross-tool-agents-md-cursor-codex-gemini--short.mp4) |
| 29 | [Security and guardrails](book/29-security-and-guardrails.md) | [▶ 8:36](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#29-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/29-security-and-guardrails--explainer.mp4) | [▶ 1:25](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#29-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/29-security-and-guardrails--short.mp4) |
| 30 | [Cost, usage and observability](book/30-cost-usage-and-observability.md) | [▶ 9:08](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#30-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/30-cost-usage-and-observability--explainer.mp4) | [▶ 1:04](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#30-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/30-cost-usage-and-observability--short.mp4) |
| 31 | [Repo standards and team adoption](book/31-repo-standards-and-team-adoption.md) | [▶ 8:01](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#31-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/31-repo-standards-and-team-adoption--explainer.mp4) | [▶ 1:15](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#31-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/31-repo-standards-and-team-adoption--short.mp4) |
| 32 | [Troubleshooting: common problems and fixes](book/32-troubleshooting-common-problems.md) | [▶ 7:33](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#32-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/32-troubleshooting-common-problems--explainer.mp4) | [▶ 1:22](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#32-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/32-troubleshooting-common-problems--short.mp4) |
| 33 | [Case studies from real work](book/33-case-studies-from-real-work.md) | [▶ 7:51](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#33-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/33-case-studies-from-real-work--explainer.mp4) | [▶ 1:22](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#33-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/33-case-studies-from-real-work--short.mp4) |
| 34 | [Prompt cookbook and anti-patterns](book/34-prompt-cookbook-and-anti-patterns.md) | [▶ 6:33](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#34-explainer) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/34-prompt-cookbook-and-anti-patterns--explainer.mp4) | [▶ 0:54](https://tamircohen28.github.io/ai-native-dev-guide/videos.html#34-short) · [download](https://github.com/Tamircohen28/ai-native-dev-guide/releases/download/videos-v1/34-prompt-cookbook-and-anti-patterns--short.mp4) |

## Prerequisites

- **To read:** a Markdown viewer that renders Mermaid diagrams. GitHub does; so do VS Code with a Mermaid extension and Obsidian.
- **To follow the exercises:** a terminal, git, and basic comfort with one programming language. No machine-learning background is assumed.
- **To build the PDF yourself (optional):** Node.js 22.13 or later and Python 3 with `pypdf`, then `make pdf`. See the [command reference](docs/user/reference/commands.md#scriptspdfbuildmjs).
- **To make NotebookLM video packages (optional):** Node.js 22.13 or later, then `make notebookLM`. It writes one folder per section of the book to `notebookLM/` (not committed), each holding the sources for one NotebookLM notebook and Video Overview. See the [command reference](docs/user/reference/commands.md#notebooklm-packages).
- **To validate changes (optional):** Python 3 for `scripts/check-book.py`, and the Mermaid CLI (`mmdc`, from the npm package `@mermaid-js/mermaid-cli`) so `make check-book` can render every diagram.

## Quick Start

```bash
git clone https://github.com/TamirCohen28/ai-native-dev-guide.git
cd ai-native-dev-guide
make install
```

`make install` installs nothing: it checks that the tools the checks use (Python 3, jq, git, and optionally the Mermaid CLI) are present. Nothing is built and nothing runs, because the book is the Markdown under `book/`.

**Read it.** Open [`book/README.md`](book/README.md) and pick a starting point from its "Who this is for" table. New to coding agents: start at chapter 1. Stuck on something right now: go to [chapter 32](book/32-troubleshooting-common-problems.md), then the [cheat sheet](book/A-cheat-sheet.md).

**Validate it** (only needed when you change something):

```bash
make agent:check   # the repository gate that CI runs; checks the book without rendering Mermaid
make check-book    # the full book check; renders every Mermaid block when mmdc is installed
```

More detail: [docs/user/quick-start.md](docs/user/quick-start.md) for reading paths, [docs/user/reference/commands.md](docs/user/reference/commands.md) for every command and flag.

The repository also carries instructions for coding agents, so an agent that opens it knows the authoring rules before it edits a chapter. [`AGENTS.md`](AGENTS.md) is the one canonical file; each tool reaches it in its own way.

### Claude Code

Claude Code loads [`CLAUDE.md`](CLAUDE.md), whose first line imports `AGENTS.md`. It also picks up the project skill under `.claude/skills/` and the constraints rule in `.claude/rules/`.

### Cursor

Cursor applies the always-on rule [`.cursor/rules/000-project.mdc`](.cursor/rules/000-project.mdc), which points to `AGENTS.md` and adds nothing of its own.

### Codex

Codex reads the root `AGENTS.md` directly. No adapter file is needed.

## How the book was sourced

Facts about tools come from primary documentation: the official Claude Code, Claude API and Model Context Protocol docs as read on **2026-11-25**, plus engineering posts, studies and security reports. Version-sensitive facts are marked "as of Nov 2026". Observations about real use come from one developer's repositories, configuration and session transcripts, anonymised and labelled as field data. A claim that could not be confirmed on a primary page was left out or marked. [Appendix D](book/D-sources.md) lists every source and explains the method.

Coding agents change quickly. Where your installed version disagrees with a chapter, trust the tool's own help and the official docs, and treat the chapter as dated.

## Documentation

Everything about the repository around the book is in [docs/](docs/README.md): [user docs](docs/user/README.md) for readers, [engineering docs](docs/engineering/README.md) for contributors, and the [changelog](docs/CHANGELOG.md).

## Contributing

Corrections and improvements are welcome. Read [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) first: it covers branch and commit conventions and the authoring rules every chapter follows.

---

CC-BY-NC-SA-4.0 © [Tamir Cohen](https://github.com/Tamircohen28)

<p align="center"><a href="https://github.com/TamirCohen28">Have a Question?</a>&nbsp;·&nbsp;<a href="https://github.com/TamirCohen28/ai-native-dev-guide/issues/new/choose">Open an Issue</a></p>
