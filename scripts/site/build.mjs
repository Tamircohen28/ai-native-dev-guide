#!/usr/bin/env node
// Assembles the GitHub Pages site into dist/site. Run it with `make site`.
//
//   1. Copies site/ (the app, plain HTML, CSS and JavaScript modules; no bundler).
//   2. Renders book/*.md to HTML fragments, Mermaid diagrams included, for the in-app reader.
//   3. Writes data/book.json: parts, chapters and video lengths. The lengths come from
//      site/videos.html, so they live in one place.
//   4. Copies PDF.js and the PDF built by `make pdf`.
//
// --fast skips the Mermaid diagrams and tolerates a missing PDF. For local work only.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const bookDir = path.join(root, "book");
const siteDir = path.join(root, "site");
const out = path.join(root, "dist", "site");
const fast = process.argv.includes("--fast");
const REPO = "https://github.com/Tamircohen28/ai-native-dev-guide";

const fail = (msg) => {
  console.error(`site: ERROR: ${msg}`);
  process.exit(1);
};
const read = (f) => fs.readFileSync(f, "utf8");

// --- Contents and videos --------------------------------------------------------------

function videos() {
  const m = /const PARTS = (\[[^]*?\n {4}\]);/.exec(read(path.join(siteDir, "videos.html")));
  if (!m) fail("no PARTS table in site/videos.html");
  const bySlug = new Map();
  for (const [, chapters] of JSON.parse(m[1])) {
    for (const [, , slug, explainer, short, shortTitle] of chapters) bySlug.set(slug, { explainer, short, shortTitle });
  }
  return bySlug;
}

function contents() {
  const text = read(path.join(bookDir, "README.md")).split("\n## Contents\n")[1]?.split(/\n## /)[0];
  if (!text) fail("book/README.md has no '## Contents' section");
  const clips = videos();
  const parts = [];
  for (const line of text.split("\n")) {
    let m;
    if ((m = /^### (.+)$/.exec(line))) parts.push({ title: m[1].trim(), chapters: [] });
    else if ((m = /^\|\s*(\w+)\s*\|\s*\[(.+?)\]\(([\w-]+)\.md\)\s*\|\s*(.*?)\s*\|$/.exec(line))) {
      const [, num, title, slug, summary] = m;
      const id = slug.split("-")[0];
      parts.at(-1).chapters.push({ id, num, title, slug, summary: summary.replace(/`/g, ""), ...clips.get(slug) });
      if (/^\d+$/.test(num) && !clips.has(slug)) fail(`site/videos.html does not list ${slug}`);
    }
  }
  if (parts.flatMap((p) => p.chapters).length < 30) fail("could not read the contents tables in book/README.md");
  return parts;
}

// --- Markdown ---------------------------------------------------------------------------

// GitHub's heading anchors.
const slugify = (t) => t.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderer(known, diagrams) {
  const md = new MarkdownIt({ html: false, linkify: true });
  md.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
  const r = md.renderer.rules;
  r.link_open = (tokens, i, opts, env, self) => {
    const t = tokens[i];
    const href = t.attrGet("href");
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      t.attrSet("target", "_blank");
      t.attrSet("rel", "noopener");
    } else {
      const [file, hash] = href.split("#");
      const slug = file.replace(/\.md$/, "");
      if (!file) t.attrSet("href", `#read/${env.id}/${hash}`);
      else if (known.has(slug)) t.attrSet("href", `#read/${known.get(slug)}${hash ? `/${hash}` : ""}`);
      else if (file === "README.md") t.attrSet("href", "#home");
      else {
        t.attrSet("href", `${REPO}/blob/main/${path.posix.normalize(`book/${file}`)}${hash ? `#${hash}` : ""}`);
        t.attrSet("target", "_blank");
        t.attrSet("rel", "noopener");
      }
    }
    return self.renderToken(tokens, i, opts);
  };
  r.image = (tokens, i, opts, env, self) => {
    const src = tokens[i].attrGet("src");
    if (!fs.existsSync(path.join(bookDir, src))) fail(`${env.id}: image not found: ${src}`);
    return `<img src="${escapeHtml(src)}" alt="${escapeHtml(self.renderInlineAsText(tokens[i].children, opts, env))}" loading="lazy">`;
  };
  r.heading_open = (tokens, i, opts, env, self) => {
    const text = tokens[i + 1].children.map((c) => (c.type === "text" || c.type === "code_inline" ? c.content : "")).join("");
    let slug = slugify(text);
    const n = env.slugs.get(slug) ?? 0;
    env.slugs.set(slug, n + 1);
    if (n) slug += `-${n}`;
    // Prefixed: a heading called "home" must not collide with the app's own ids.
    tokens[i].attrSet("id", `s-${slug}`);
    return self.renderToken(tokens, i, opts);
  };
  const fence = r.fence;
  r.fence = (tokens, i, opts, env, self) => {
    if (tokens[i].info.trim() !== "mermaid") return fence(tokens, i, opts, env, self);
    diagrams.push({ id: env.id, source: tokens[i].content });
    return `<figure class="diagram">@@DIAGRAM_${diagrams.length - 1}@@</figure>\n`;
  };
  r.table_open = () => '<div class="table"><table>\n';
  r.table_close = () => "</table></div>\n";
  return md;
}

async function drawDiagrams(diagrams) {
  const { default: puppeteer } = await import("puppeteer");
  const { renderMermaid } = await import("@mermaid-js/mermaid-cli");
  const browser = await puppeteer.launch({ args: ["--no-sandbox"] });
  const queue = diagrams.map((d, i) => [d, i]);
  try {
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let job; (job = queue.shift()); ) {
          const [d, i] = job;
          const { data } = await renderMermaid(browser, d.source, "svg", { backgroundColor: "transparent", mermaidConfig: { theme: "neutral" }, svgId: `diagram-${i}` });
          d.svg = Buffer.from(data).toString("utf8").replace(/^<\?xml[^>]*>\s*/, "");
        }
      }),
    );
  } finally {
    await browser.close();
  }
}

async function chapters(parts) {
  const all = parts.flatMap((p) => p.chapters);
  const known = new Map(all.map((c) => [c.slug, c.id]));
  const diagrams = [];
  const md = renderer(known, diagrams);
  const pages = all.map((c) => {
    const text = read(path.join(bookDir, `${c.slug}.md`))
      .replace(/<!--[^]*?-->/g, (m, at, s) => (s.slice(0, at).split("```").length % 2 ? "" : m)) // keep comments shown in code
      .replace(/\n---\s*\n[^\n]*\[Contents\]\(README\.md\)[^\n]*\s*$/, "\n");
    return [c, md.render(text, { id: c.id, slugs: new Map() })];
  });
  if (fast) diagrams.forEach((d) => (d.svg = `<pre>${escapeHtml(d.source)}</pre>`));
  else await drawDiagrams(diagrams);
  fs.mkdirSync(path.join(out, "chapters"));
  for (const [c, html] of pages) {
    fs.writeFileSync(path.join(out, "chapters", `${c.id}.html`), html.replace(/@@DIAGRAM_(\d+)@@/g, (_, n) => diagrams[n].svg));
  }
  return [pages.length, diagrams.length];
}

// --- Assemble -----------------------------------------------------------------------------

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "data"), { recursive: true });
fs.cpSync(siteDir, out, { recursive: true, filter: (f) => f !== path.join(siteDir, "backend") });
fs.cpSync(path.join(bookDir, "assets"), path.join(out, "assets"), { recursive: true, filter: (f) => !f.includes("_src") });

const parts = contents();
fs.writeFileSync(path.join(out, "data", "book.json"), JSON.stringify({ parts }));
const [pages, diagrams] = await chapters(parts);

// The legacy build of PDF.js also runs on phones a few years old.
const pdfjs = path.join(root, "node_modules", "pdfjs-dist");
const vendor = path.join(out, "vendor", "pdfjs");
fs.mkdirSync(vendor, { recursive: true });
fs.copyFileSync(path.join(pdfjs, "LICENSE"), path.join(vendor, "LICENSE"));
for (const f of ["build/pdf.min.mjs", "build/pdf.worker.min.mjs", "web/pdf_viewer.mjs", "web/pdf_viewer.css"]) {
  fs.copyFileSync(path.join(pdfjs, "legacy", f), path.join(vendor, path.basename(f)));
}
fs.cpSync(path.join(pdfjs, "legacy", "web", "images"), path.join(vendor, "images"), { recursive: true });

const pdf = path.join(root, "dist", "AI-Native Development.pdf");
if (fs.existsSync(pdf)) {
  fs.copyFileSync(pdf, path.join(out, "AI-Native Development.pdf"));
  fs.copyFileSync(pdf, path.join(out, "ai-native-development.pdf")); // for links that do not survive %20
} else if (!fast) fail("dist/AI-Native Development.pdf is missing: run make pdf first");

console.log(`site: ${pages} chapters, ${diagrams} diagrams${fast ? " (not drawn: --fast)" : ""}, written to dist/site`);
