// Home: the collapsible contents, the chapter reader and the explainer player.

import { VIDEOS } from "./config.js";
import { chapter, chapters, parts, reelsList } from "./data.js";
import { h, icon, store, toast } from "./ui.js";

const root = document.getElementById("view-home");
const done = new Set(store.get("read", []));
const open = new Set(store.get("open", [0]));
let scroller;
let overlay = null;
let filtering = false;

const numbered = chapters.filter((c) => /^\d+$/.test(c.num));

function ring() {
  const n = numbered.filter((c) => done.has(c.id)).length;
  return h("div.progress", h("div.bar", { role: "progressbar", "aria-valuenow": String(n), "aria-valuemin": "0", "aria-valuemax": String(numbered.length), "aria-label": "Chapters read" }, h("i", { style: `width:${(100 * n) / numbered.length}%` })), h("span", `${n} of ${numbered.length} read`));
}

function row(c) {
  const mark = h("span.num", { "aria-hidden": "true" }, done.has(c.id) ? icon("check") : c.num);
  return h(
    "details.chapter" + (done.has(c.id) ? ".done" : ""),
    { "data-id": c.id },
    h("summary", mark, h("span.title", c.title), icon("chevron")),
    h(
      "div.inside",
      h("p", c.summary),
      h(
        "div.actions",
        h("a.chip.solid", { href: `#read/${c.id}` }, icon("book"), "Read"),
        c.explainer && h("a.chip", { href: `#watch/${c.id}` }, icon("play"), `Explainer ${c.explainer}`),
        c.short && h("a.chip", { href: `#reels/${c.id}` }, icon("reels"), `Short ${c.short}`),
      ),
    ),
  );
}

function part(p, i) {
  const [label, name] = p.title.includes(" — ") ? p.title.split(" — ") : [null, p.title];
  return h(
    "details.part",
    {
      open: open.has(i),
      ontoggle(e) {
        // Parts opened by the filter are not a choice to remember.
        if (e.target !== e.currentTarget || filtering) return;
        e.target.open ? open.add(i) : open.delete(i);
        store.set("open", [...open]);
      },
    },
    h("summary", h("span", label && h("small", label), h("strong", name)), h("span.count", String(p.chapters.length)), icon("chevron")),
    p.chapters.map(row),
  );
}

function render() {
  const list = h("div.parts", parts.map(part));
  const none = h("p.empty", { hidden: true }, "No chapter matches. The Book tab searches the full text.");
  const search = h("input", {
    type: "search",
    placeholder: "Filter chapters",
    "aria-label": "Filter chapters",
    oninput() {
      const q = search.value.trim().toLowerCase();
      filtering = Boolean(q);
      let hits = 0;
      [...list.children].forEach((el, i) => {
        let any = false;
        for (const r of el.querySelectorAll(".chapter")) {
          const c = chapter(r.dataset.id);
          r.hidden = Boolean(q) && !`${c.num} ${c.title} ${c.summary}`.toLowerCase().includes(q);
          any ||= !r.hidden;
          hits += !r.hidden;
        }
        el.hidden = !any;
        el.open = q ? any : open.has(i);
      });
      none.hidden = hits > 0;
    },
  });
  const stories = h(
    "nav.stories",
    { "aria-label": "Shorts" },
    reelsList.map((c) => h("a", { href: `#reels/${c.id}` }, h("span.disc" + (store.get("seen", []).includes(c.id) ? ".seen" : ""), h("b", c.num)), h("small", c.title.split(/[:,]/)[0]))),
  );
  scroller = h(
    "div.scroll",
    stories,
    h("div.hero", h("h1", "Zero to Hero"), h("p", "A field guide to building software with coding agents. Read it, watch it, or play it."), ring()),
    h("div.tools", h("label.search", icon("search"), search), h("button", { onclick: () => setAll() }, "Open all")),
    list,
    none,
    h("footer.small", "© 2026 Tamir Cohen · ", h("a", { href: "https://creativecommons.org/licenses/by-nc-sa/4.0/", target: "_blank", rel: "noopener" }, "CC BY-NC-SA 4.0"), " · ", h("a", { href: "https://github.com/Tamircohen28/ai-native-dev-guide", target: "_blank", rel: "noopener" }, "Source on GitHub")),
  );
  const toggle = scroller.querySelector(".tools button");
  function setAll() {
    const on = toggle.textContent === "Open all";
    for (const el of list.children) el.open = on;
    toggle.textContent = on ? "Close all" : "Open all";
  }
  root.replaceChildren(scroller);
}

function closeOverlay() {
  overlay?.querySelector("video")?.pause();
  overlay?.remove();
  overlay = null;
}

const topbar = (title, ...extra) => h("header.topbar", h("a.plain", { href: "#home", "aria-label": "Back to contents" }, icon("back")), h("strong", title), ...extra);

async function reader(id, anchor) {
  const c = chapter(id);
  if (!c) return toast("No such chapter.");
  let body = overlay?.dataset.read === id ? overlay.querySelector(".scroll") : null;
  if (!body) {
    closeOverlay();
    body = h("div.scroll", { tabindex: "-1" }, h("p.empty", "Loading…"));
    overlay = h("div.overlay", { "data-read": id }, topbar(/^\d+$/.test(c.num) ? `Chapter ${c.num}` : `Appendix ${c.num}`, c.explainer && h("a.plain", { href: `#watch/${id}`, "aria-label": "Watch the explainer" }, icon("play"))), body);
    root.append(overlay);
    const mine = overlay;
    const res = await fetch(`chapters/${id}.html`);
    if (mine !== overlay) return;
    if (!res.ok) throw new Error("The chapter did not load.");
    const prose = h("article.prose");
    prose.innerHTML = await res.text(); // built from the book by scripts/site/build.mjs
    if (mine !== overlay) return;
    const i = chapters.indexOf(c);
    const finish = h("button.primary", { onclick: () => mark(!done.has(id)) });
    const mark = (on) => {
      on ? done.add(id) : done.delete(id);
      store.set("read", [...done]);
      finish.textContent = on ? "Read ✓" : "Mark as read";
      root.querySelector(".progress").replaceWith(ring());
      const r = root.querySelector(`.chapter[data-id="${id}"]`);
      const fresh = row(c);
      fresh.open = r.open;
      r.replaceWith(fresh);
    };
    finish.textContent = done.has(id) ? "Read ✓" : "Mark as read";
    body.replaceChildren(
      prose,
      h("div.after", /^\d+$/.test(c.num) && finish, h("div.pager", chapters[i - 1] && h("a", { href: `#read/${chapters[i - 1].id}` }, h("small", "Previous"), chapters[i - 1].title), chapters[i + 1] && h("a", { href: `#read/${chapters[i + 1].id}` }, h("small", "Next"), chapters[i + 1].title))),
    );
    body.focus({ preventScroll: true });
  }
  if (anchor) overlay.querySelector(`#${CSS.escape(`s-${anchor}`)}`)?.scrollIntoView();
}

function player(id) {
  const c = chapter(id);
  if (!c?.explainer) return toast("There is no explainer for this chapter yet.");
  closeOverlay();
  const url = `${VIDEOS}${c.slug}--explainer.mp4`;
  const video = h("video", { controls: true, playsinline: true, autoplay: true, preload: "metadata" }, source(url));
  const note = h("p.small", { hidden: true }, "The video did not load. ", h("a", { href: url }, "Download it instead"), ".");
  // GitHub's signed link expires after a while: reload once, from the same second.
  let at = 0;
  let retried = false;
  video.addEventListener("timeupdate", () => video.currentTime && (at = video.currentTime));
  video.addEventListener("error", () => {
    if (retried) return void (note.hidden = false);
    retried = true;
    video.replaceChildren(source(url));
    video.load();
    video.addEventListener("loadedmetadata", () => (video.currentTime = at), { once: true });
    video.play().catch(() => {});
  }, true);
  overlay = h(
    "div.overlay",
    topbar("Explainer"),
    h("div.scroll.watch", video, note, h("h2", `${c.num}. ${c.title}`), h("p", c.summary), h("div.actions", h("a.chip.solid", { href: `#read/${id}` }, icon("book"), "Read the chapter"), c.short && h("a.chip", { href: `#reels/${id}` }, icon("reels"), `Short ${c.short}`))),
  );
  root.append(overlay);
}

// Safari plays GitHub's downloads only when the page states the type.
export function source(url) {
  return h("source", { src: url, type: "video/mp4" });
}

export function enter(name, [id, anchor]) {
  if (!scroller) render();
  if (name === "read") return reader(id, anchor);
  if (name === "watch") return player(id);
  if (overlay) closeOverlay();
  else scroller.scrollTo({ top: 0, behavior: "smooth" });
}

export function leave() {
  overlay?.querySelector("video")?.pause();
}
