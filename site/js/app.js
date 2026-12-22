// Entry point: the tab bar and the address. The address after # is the whole navigation
// state, so every chapter, reel, challenge and duel has a link that can be shared:
//   #home  #read/08  #read/08/heading  #watch/08  #reels/08  #book  #ctf  #ctf/ID
//   #ctf/leaderboard  #duel/CODE

import { deleteMyData, init, me, needUser, onUser, signOut } from "./api.js";
import * as book from "./book.js";
import * as ctf from "./ctf.js";
import * as home from "./home.js";
import * as reels from "./reels.js";
import { attempt, avatar, h, icon, sheet, toast } from "./ui.js";

const TABS = { home, read: home, watch: home, reels, book, ctf, duel: ctf };
const VIEW = { read: "home", watch: "home", duel: "ctf" };
// Where each tab was left, so that switching away and back keeps the place.
const last = {};
let current = null;

function route(e) {
  // The old address, not the last one routed: the reels update theirs as they scroll.
  if (current && e) last[VIEW[current] ?? current] = new URL(e.oldURL).hash;
  let hash = location.hash.slice(1);
  try {
    hash = decodeURIComponent(hash);
  } catch {
    /* a mangled link, such as one cut off after a "%": it falls through to Home */
  }
  const [raw, ...args] = hash.split("/");
  const name = Object.hasOwn(TABS, raw) ? raw : "home";
  const view = VIEW[name] ?? name;
  if (current && TABS[current] !== TABS[name]) TABS[current].leave?.();
  current = name;
  last[view] = location.hash;
  for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== `view-${view}`;
  for (const a of document.querySelectorAll(".tabs a")) {
    if (a.dataset.tab === view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  document.body.dataset.view = view;
  attempt(() => TABS[name].enter(name, args));
}

for (const a of document.querySelectorAll(".tabs a")) {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    const tab = a.dataset.tab;
    // Tapping the tab you are on goes to its top, as phone apps do.
    const active = a.getAttribute("aria-current");
    location.hash = active ? `#${tab}` : last[tab] || `#${tab}`;
  });
}

function account() {
  const user = me();
  if (!user) return needUser("Sign in to like, comment and put your score on the leaderboard.");
  const box = sheet(
    "Account",
    h("div.person", avatar(user), h("strong", user.handle)),
    h("button", { onclick: () => (signOut(), box.close()) }, "Sign out"),
    h("button.danger", {
      async onclick() {
        if (!confirm("Delete your likes, comments, scores and duels? This cannot be undone.")) return;
        await attempt(async () => {
          await deleteMyData();
          ctf.forget();
          box.close();
          toast("Your data is deleted.");
        });
      },
    }, "Delete my data"),
  );
}
const button = document.getElementById("account");
button.addEventListener("click", account);
onUser((user) => button.replaceChildren(user ? avatar(user) : icon("user")));

// The on-screen keyboard covers the page on iOS: size the app to what is left.
const fit = () => document.documentElement.style.setProperty("--app-height", `${window.visualViewport.height}px`);
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", fit);
  fit();
}

// Sign-in first: it may put back the address the reader left from.
const ready = init();
if (new URL(location.href).searchParams.has("code")) await ready;
window.addEventListener("hashchange", route);
route();
