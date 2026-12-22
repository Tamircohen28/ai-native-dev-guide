// Reels: the chapter shorts as a full-screen feed. One plays at a time, the next starts when
// it ends, and only the neighbours of the current one are loaded.

import { enabled, me, needUser, onUser, rpc } from "./api.js";
import { VIDEOS } from "./config.js";
import { reelsList } from "./data.js";
import { source } from "./home.js";
import { ago, attempt, avatar, compact, h, icon, share, sheet, store, toast } from "./ui.js";

const root = document.getElementById("view-reels");
const reels = new Map(); // chapter id -> {c, el, video, ...}
let feed = null;
let current = null;
let active = false;
let muted = true;
let stats = {};

const next = (r) => [...reels.values()][[...reels.values()].indexOf(r) + 1];

function build(c) {
  const video = h("video", { playsinline: true, preload: "metadata", muted: true });
  const bar = h("i");
  const like = h("button", { "aria-label": "Like", "aria-pressed": "false", onclick: () => setLike(r, !r.liked) }, icon("heart"), h("span", "0"));
  const talk = h("button", { "aria-label": "Comments", onclick: () => comments(r) }, icon("comment"), h("span", "0"));
  const sound = h("button.sound", { "aria-label": "Turn sound on", onclick: () => setMuted(!muted) }, icon("muted"));
  const heart = h("div.burst", { "aria-hidden": "true" }, icon("heart"));
  const el = h(
    "article.reel",
    { "data-id": c.id, "aria-label": `Chapter ${c.num}: ${c.title}` },
    h("div.poster", { "aria-hidden": "true" }, h("b", c.num), h("span", c.shortTitle ?? c.title)),
    video,
    h("div.shade"),
    h("div.paused", icon("play")),
    heart,
    h("div.meta", h("a.where", { href: `#read/${c.id}` }, `Chapter ${c.num} · ${c.title}`), c.shortTitle && h("p", c.shortTitle), h("div.actions", h("a.chip", { href: `#read/${c.id}` }, "Read"), c.explainer && h("a.chip", { href: `#watch/${c.id}` }, `Explainer ${c.explainer}`))),
    h("div.rail", like, talk, h("button", { "aria-label": "Share", onclick: () => share("AI-Native Development", `${c.shortTitle ?? c.title} (chapter ${c.num}, ${c.short})`, `#reels/${c.id}`) }, icon("share"), h("span", "Share")), sound),
    h("div.time", bar),
  );
  const r = { c, el, video, like, talk, sound, likes: 0, comments: 0, liked: false, loaded: false };

  // One tap pauses, two taps like.
  let tap = null;
  const surface = el.querySelector(".shade");
  surface.addEventListener("click", () => {
    if (tap) {
      clearTimeout(tap);
      tap = null;
      heart.classList.remove("on");
      void heart.offsetWidth; // restart the animation
      if (!enabled || me()) heart.classList.add("on");
      if (!r.liked) setLike(r, true);
      return;
    }
    tap = setTimeout(() => {
      tap = null;
      video.paused ? play(r) : (video.pause(), el.classList.add("held"));
    }, 260);
  });
  video.addEventListener("timeupdate", () => (bar.style.width = `${(100 * video.currentTime) / (video.duration || 1)}%`));
  video.addEventListener("playing", () => el.classList.add("live"));
  video.addEventListener("ended", () => {
    const seen = new Set(store.get("seen", []));
    store.set("seen", [...seen.add(c.id)]);
    const n = next(r);
    if (n && !document.querySelector("dialog[open]")) n.el.scrollIntoView({ behavior: "smooth" });
    else play(r);
  });
  let retried = false;
  video.addEventListener("error", () => {
    if (!r.loaded) return;
    if (retried) return el.classList.add("broken");
    retried = true;
    load(r, true);
    if (r === current) play(r);
  }, true);
  return r;
}

function load(r, again = false) {
  if (r.loaded && !again) return;
  r.loaded = true;
  r.video.replaceChildren(source(`${VIDEOS}${r.c.slug}--short.mp4`));
  r.video.load();
}

function unload(r) {
  if (!r.loaded) return;
  r.loaded = false;
  r.video.pause();
  r.video.replaceChildren();
  r.video.load();
  r.el.classList.remove("live");
}

async function play(r) {
  r.el.classList.remove("held");
  r.video.muted = muted;
  try {
    await r.video.play();
  } catch (e) {
    // Browsers refuse sound until the reader has touched the page: play silently instead.
    if (e.name === "NotAllowedError" && !r.video.muted) {
      setMuted(true);
      r.video.play().catch(() => r.el.classList.add("held"));
    } else if (e.name === "NotAllowedError") r.el.classList.add("held");
  }
}

function setMuted(on) {
  muted = on;
  for (const r of reels.values()) {
    r.video.muted = on;
    r.sound.replaceChildren(icon(on ? "muted" : "sound"));
    r.sound.setAttribute("aria-label", on ? "Turn sound on" : "Turn sound off");
  }
}

function focus(r) {
  if (current !== r) {
    current?.video.pause();
    if (r.video.readyState) r.video.currentTime = 0;
  }
  current = r;
  const all = [...reels.values()];
  const i = all.indexOf(r);
  all.forEach((x, k) => (k >= i - 1 && k <= i + 1 ? load(x) : unload(x)));
  history.replaceState(null, "", `#reels/${r.c.id}`);
  if (active) play(r);
}

function paint(r) {
  r.like.setAttribute("aria-pressed", String(r.liked));
  r.like.querySelector("span").textContent = compact(r.likes);
  r.talk.querySelector("span").textContent = compact(r.comments);
}

async function loadStats() {
  if (!enabled) return;
  try {
    stats = await rpc("reels");
  } catch {
    return; // the feed works without counts
  }
  for (const r of reels.values()) {
    const s = stats[Number(r.c.id)] ?? {};
    Object.assign(r, { likes: s.likes ?? 0, comments: s.comments ?? 0, liked: Boolean(s.liked) });
    paint(r);
  }
}

async function setLike(r, on) {
  if (!needUser("Sign in to like reels.")) return;
  if (r.busy) return;
  const before = { liked: r.liked, likes: r.likes };
  r.busy = true;
  Object.assign(r, { liked: on, likes: r.likes + (on ? 1 : -1) });
  paint(r);
  try {
    r.likes = await rpc("like_reel", { p_chapter: Number(r.c.id), p_on: on });
  } catch (e) {
    Object.assign(r, before);
    toast(e.message);
  }
  r.busy = false;
  paint(r);
}

// --- Comments -------------------------------------------------------------------------

async function comments(r) {
  if (!enabled) return toast("Comments are switched off on this copy of the site.");
  const n = Number(r.c.id);
  let replyTo = null;
  const list = h("div.comments", { "aria-live": "polite" }, h("p.empty", "Loading…"));
  const more = h("button", { hidden: true, onclick: () => attempt(() => page(list.querySelector(".comment.thread:last-of-type")?.dataset.id)) }, "Load more");
  const input = h("textarea", { rows: 1, maxlength: "500", placeholder: "Add a comment…", "aria-label": "Your comment" });
  const target = h("div.replying", { hidden: true });
  const post = h("button.primary", { type: "submit" }, "Post");
  const form = h("form", {
    async onsubmit(e) {
      e.preventDefault();
      const body = input.value.trim();
      if (!body || !needUser("Sign in to comment.")) return;
      post.disabled = true;
      await attempt(async () => {
        const c = await rpc("comment", { p_chapter: n, p_body: body, p_parent: replyTo?.id ?? null });
        list.querySelector(".empty")?.remove();
        if (c.parent) list.querySelector(`.thread[data-id="${c.parent}"] .replies`)?.append(item(c));
        else list.prepend(item(c));
        input.value = "";
        setReply(null);
        r.comments++;
        paint(r);
      });
      post.disabled = false;
    },
  }, target, h("div.compose", input, post));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  function setReply(c) {
    replyTo = c;
    target.hidden = !c;
    if (c) {
      target.replaceChildren(`Replying to ${c.handle} `, h("button.link", { type: "button", onclick: () => setReply(null) }, "Cancel"));
      input.focus();
    }
  }

  function item(c) {
    const count = h("span", String(c.likes || ""));
    const heart = h("button.plain", {
      "aria-label": `Like ${c.handle}'s comment`,
      "aria-pressed": String(c.liked),
      async onclick() {
        if (!needUser("Sign in to like comments.")) return;
        const on = heart.getAttribute("aria-pressed") !== "true";
        await attempt(async () => {
          const likes = await rpc("like_comment", { p_id: c.id, p_on: on });
          heart.setAttribute("aria-pressed", String(on));
          count.textContent = String(likes || "");
        });
      },
    }, icon("heart"), count);
    const el = h(
      "div.comment" + (c.parent ? "" : ".thread"),
      { "data-id": String(c.id) },
      avatar(c),
      h(
        "div.said",
        h("div", h("strong", c.handle), " ", h("time", { datetime: c.at }, ago(c.at))),
        h("p", c.body),
        h(
          "div.does",
          h("button.link", { onclick: () => needUser("Sign in to reply.") && setReply(c) }, "Reply"),
          c.can_delete && h("button.link", {
            onclick: () => confirm("Delete this comment?") && attempt(async () => {
              await rpc("delete_comment", { p_id: c.id });
              r.comments = Math.max(0, r.comments - el.querySelectorAll(".comment").length - 1);
              paint(r);
              el.remove();
            }),
          }, "Delete"),
          !c.mine && h("button.link", {
            onclick: () => needUser("Sign in to report a comment.") && attempt(async () => {
              await rpc("report_comment", { p_id: c.id });
              toast("Reported. Thank you.");
            }),
          }, "Report"),
        ),
        !c.parent && h("div.replies", (c.replies ?? []).map(item)),
      ),
      heart,
    );
    return el;
  }

  async function page(before) {
    const got = await rpc("comments", { p_chapter: n, p_before: before ? Number(before) : null });
    list.querySelector(".empty")?.remove();
    list.append(...got.map(item));
    more.hidden = got.length < 30;
    if (!list.children.length) list.append(h("p.empty", "No comments yet. Start the conversation."));
  }

  sheet("Comments", h("div.scroll", list, more), form).classList.add("tall");
  try {
    await page();
  } catch (e) {
    list.replaceChildren(h("p.empty", `Comments did not load. ${e.message}`));
  }
}

// --- Tab ----------------------------------------------------------------------------------

export function enter(_, [id]) {
  const first = !feed;
  if (first) {
    for (const c of reelsList) reels.set(c.id, build(c));
    feed = h("div.feed", { tabindex: "0", "aria-label": "Shorts" }, [...reels.values()].map((r) => r.el));
    root.replaceChildren(feed);
    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) if (active && e.isIntersecting) focus(reels.get(e.target.dataset.id));
    }, { root: feed, threshold: 0.6 });
    for (const r of reels.values()) watch.observe(r.el);
    feed.addEventListener("keydown", (e) => {
      if (e.target !== feed) return;
      if (e.key === " ") {
        e.preventDefault();
        current.video.paused ? play(current) : current.video.pause();
      } else if (e.key === "m") setMuted(!muted);
    });
    onUser(loadStats);
    loadStats();
  }
  active = true;
  const r = reels.get(id) ?? current ?? [...reels.values()][0];
  r.el.scrollIntoView({ behavior: "instant" });
  focus(r);
}

export function leave() {
  active = false;
  current?.video.pause();
}
document.addEventListener("visibilitychange", () => {
  if (!active || !current) return;
  if (document.hidden) current.video.pause();
  else if (!current.el.classList.contains("held")) play(current);
});
