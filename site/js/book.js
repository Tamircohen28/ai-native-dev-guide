// Book: the whole PDF with full-text search, drawn by PDF.js. A plain <iframe> would not do:
// phone browsers show one page of an embedded PDF, or none, and offer no search.

import { h, icon, store } from "./ui.js";

const FILE = "ai-native-development.pdf";
const root = document.getElementById("view-book");
let started = false;

async function start() {
  const count = h("span.count", { role: "status" });
  const query = h("input", { type: "search", placeholder: "Search the book", "aria-label": "Search the book", enterkeyhint: "search" });
  const page = h("input", { type: "number", min: "1", value: "1", "aria-label": "Page" });
  const total = h("span", "/ …");
  const step = (label, name, fn) => h("button.plain", { "aria-label": label, disabled: true, onclick: fn }, icon(name));
  const back = step("Previous match", "up", () => find("again", true));
  const forth = step("Next match", "down", () => find("again", false));
  const box = h("div.pdf", { tabindex: "0" }, h("div.pdfViewer"));
  const status = h("p.empty", "Loading the book…");
  const out = step("Zoom out", "minus", () => viewer.decreaseScale());
  const zoomIn = step("Zoom in", "plus", () => viewer.increaseScale());
  root.replaceChildren(
    h("header.pdfbar", h("label.search", icon("search"), query, count), back, forth, h("span.pages", page, total), out, zoomIn, h("a.plain", { href: "AI-Native%20Development.pdf", download: "AI-Native Development.pdf", "aria-label": "Download the PDF" }, icon("download"))),
    h("div.pdfwrap", box, status),
  );

  let viewer;
  let bus;
  const find = (type, previous = false) => bus.dispatch("find", { source: window, type, query: query.value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: previous, matchDiacritics: false });

  try {
    if (!document.getElementById("pdf-css")) document.head.append(h("link", { id: "pdf-css", rel: "stylesheet", href: "vendor/pdfjs/pdf_viewer.css" }));
    const lib = await import("../vendor/pdfjs/pdf.min.mjs");
    globalThis.pdfjsLib = lib; // the viewer module reads it from there
    const { EventBus, PDFFindController, PDFLinkService, PDFViewer } = await import("../vendor/pdfjs/pdf_viewer.mjs");
    lib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
    bus = new EventBus();
    const linkService = new PDFLinkService({ eventBus: bus, externalLinkTarget: 2, externalLinkRel: "noopener" });
    const findController = new PDFFindController({ eventBus: bus, linkService });
    viewer = new PDFViewer({ container: box, eventBus: bus, linkService, findController });
    linkService.setViewer(viewer);
    const doc = await lib.getDocument({ url: FILE, isEvalSupported: false }).promise;
    bus.on("pagesinit", () => {
      viewer.currentScaleValue = "page-width";
      viewer.currentPageNumber = Math.min(store.get("page", 1), doc.numPages);
      total.textContent = `/ ${doc.numPages}`;
      page.max = String(doc.numPages);
      status.remove();
      out.disabled = zoomIn.disabled = false;
    });
    bus.on("pagechanging", ({ pageNumber }) => {
      page.value = String(pageNumber);
      store.set("page", pageNumber);
    });
    const show = ({ matchesCount: m }) => {
      const none = !m?.total;
      count.textContent = !query.value ? "" : none ? "No match" : `${m.current} of ${m.total}`;
      back.disabled = forth.disabled = none;
    };
    bus.on("updatefindmatchescount", show);
    bus.on("updatefindcontrolstate", show);
    viewer.setDocument(doc);
    linkService.setDocument(doc, null);
  } catch (e) {
    console.error(e);
    status.replaceChildren("The reader did not start here. ", h("a", { href: FILE }, "Open the PDF directly"), ".");
    return;
  }

  query.addEventListener("input", () => find(""));
  query.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    find("again", e.shiftKey);
  });
  page.addEventListener("change", () => (viewer.currentPageNumber = Math.max(1, Math.min(viewer.pagesCount, Number(page.value) || 1))));
  let width = box.clientWidth;
  new ResizeObserver(() => {
    if (!box.clientWidth || box.clientWidth === width) return;
    width = box.clientWidth;
    viewer.currentScaleValue = "page-width";
  }).observe(box);
}

export function enter() {
  if (started) return;
  started = true;
  return start();
}
