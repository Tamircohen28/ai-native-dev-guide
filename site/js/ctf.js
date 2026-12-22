// CTFs: the challenge list, the machine, the leaderboard and the head-to-head duels.

import { enabled, me, needUser, onUser, rpc } from "./api.js";
import { chapter } from "./data.js";
import { boot, byId, CHALLENGES, flagFor, pointsFor, TOTAL } from "./ctf/challenges.js";
import { createTerminal } from "./ctf/term.js";
import { attempt, avatar, h, icon, share, store, toast } from "./ui.js";

const root = document.getElementById("view-ctf");
const TIERS = { 1: "Easy", 2: "Medium", 3: "Hard" };
const SITE = "AI-Native Development CTF";

// Progress lives in this browser until the player signs in, then on the server only: a copy left
// here would come back after "Delete my data", or go to the next account used in this browser.
const local = store.get("ctf", null) ?? { seed: crypto.randomUUID(), solves: {}, hints: {} };
const save = () => store.set("ctf", local);
save();

const seed = () => me()?.seed ?? local.seed;
const solves = () => ({ ...local.solves, ...me()?.solves });
const score = () => Object.values(solves()).reduce((n, s) => n + s.points, 0);

let page = null; // what is on screen: "list", "board", a challenge id or "duel/CODE"
let visible = false;
let refreshDuel = () => {}; // updates the duel on screen; the terminals outlive the page they were made on
const machines = new Map(); // "seed/id" -> terminal, so that a box survives leaving the page

const header = (title, back, ...extra) => h("header.topbar", h("a.plain", { href: back, "aria-label": "Back" }, icon("back")), h("strong", title), ...extra);
const show = (...nodes) => root.replaceChildren(h("div.page", ...nodes));

function machine(challenge, itsSeed, handlers) {
  const key = `${itsSeed}/${challenge.id}`;
  if (!machines.has(key)) machines.set(key, createTerminal({ challenge, boot: () => boot(challenge, itsSeed), ...handlers }));
  return machines.get(key);
}

// Opens the keyboard only where there is a real one: on a phone it would hide the brief.
const wake = (term) => (term.bottom(), matchMedia("(hover: hover)").matches && term.focus());

function brief(c, open = true) {
  const text = c.brief.split("`").map((s, i) => (i % 2 ? h("code", s) : s));
  const ch = chapter(String(c.chapter).padStart(2, "0"));
  return h("details.brief", { open }, h("summary", h("b", "Your task"), h(`span.tier.t${c.tier}`, TIERS[c.tier]), h("span", `${c.points} pts`), icon("chevron")), h("p", text), ch && h("p.small", "From ", h("a", { href: `#read/${ch.id}` }, `chapter ${ch.num}, ${ch.title}`)));
}

// --- List --------------------------------------------------------------------------------

function list() {
  page = "list";
  const done = solves();
  const n = CHALLENGES.filter((c) => done[c.id]).length;
  const next = CHALLENGES.find((c) => !done[c.id]);
  show(
    h(
      "div.scroll.ctf",
      h(
        "section.score",
        h("div", h("b", String(score())), h("span", ` / ${TOTAL} points`)),
        h("div.bar", h("i", { style: `width:${(100 * score()) / TOTAL}%` })),
        h("p", `${n} of ${CHALLENGES.length} solved.`, !me() && enabled ? " Sign in to put your score on the leaderboard." : ""),
        h(
          "div.actions",
          next && h("a.chip.solid", { href: `#ctf/${next.id}` }, icon("terminal"), n ? "Continue" : "Start"),
          h("a.chip", { href: "#ctf/leaderboard" }, icon("trophy"), "Leaderboard"),
          h("button.chip", { onclick: createDuel }, icon("swords"), "Duel a friend"),
          h("button.chip", { onclick: () => share(SITE, `I have ${score()} of ${TOTAL} points in the ${SITE} (${n} of ${CHALLENGES.length} solved). Can you beat that?`, "#ctf") }, icon("share"), "Share"),
        ),
        h("form.join", { onsubmit: (e) => (e.preventDefault(), (location.hash = `#duel/${e.target.code.value.trim().toUpperCase()}`)) }, h("input", { name: "code", placeholder: "Duel code", "aria-label": "Duel code", autocapitalize: "characters", autocomplete: "off", maxlength: "12", required: true }), h("button", "Open")),
      ),
      [1, 2, 3].map((t) => [
        h("h2", TIERS[t]),
        h(
          "div.cards",
          CHALLENGES.filter((c) => c.tier === t).map((c) =>
            h(
              "a.card" + (done[c.id] ? ".done" : ""),
              { href: `#ctf/${c.id}` },
              h("span.num", done[c.id] ? icon("check") : icon("terminal")),
              h("span", h("strong", c.title), h("small", done[c.id] ? `Solved for ${done[c.id].points} points` : `${c.points} points`)),
              icon("chevron"),
            ),
          ),
        ),
      ]),
      h("p.small", "The machines are simulated in your browser: nothing you type can harm anything. Type claude in a machine to bring in an agent with your own Claude API key."),
    ),
  );
}

// --- Play -------------------------------------------------------------------------------

function play(c) {
  page = c.id;
  const term = machine(c, seed(), {
    hint() {
      const used = local.hints[c.id] ?? 0;
      if (solves()[c.id]) return c.hints.map((x, i) => `${i + 1}. ${x}`).join("\n");
      if (used >= c.hints.length) return `No more hints.\n${c.hints.map((x, i) => `${i + 1}. ${x}`).join("\n")}`;
      local.hints[c.id] = used + 1;
      save();
      return `${used + 1}. ${c.hints[used]}\n(Now worth ${pointsFor(c, used + 1)} of ${c.points} points.)`;
    },
    submit: (flag) => submit(c, flag),
  });
  const next = CHALLENGES[CHALLENGES.indexOf(c) + 1];
  show(header(c.title, "#ctf", h("button.plain", { "aria-label": "Hint", onclick: () => term.run("hint") }, icon("hint")), next && h("a.plain", { href: `#ctf/${next.id}`, "aria-label": "Next challenge" }, icon("next"))), brief(c), term.el);
  wake(term);
}

async function submit(c, flag) {
  const hints = local.hints[c.id] ?? 0;
  const had = solves()[c.id];
  let points;
  if (me()) {
    const res = await rpc("submit", { p_challenge: c.id, p_flag: flag, p_hints: hints });
    if (!res.correct) return { ok: false, text: "Not the flag. Keep looking." };
    points = res.points;
    me().solves[c.id] = { points, hints };
  } else {
    if (flag !== flagFor(seed(), c.id)) return { ok: false, text: "Not the flag. Keep looking." };
    points = had?.points ?? pointsFor(c, hints);
  }
  if (!me()) {
    local.solves[c.id] ??= { points, hints };
    save();
  }
  if (had) return { ok: true, text: "Correct. You had already solved this one." };
  won(c, points);
  return { ok: true, text: `Correct! +${points} points. You have ${score()}.` };
}

function won(c, points) {
  const next = CHALLENGES.find((x) => !solves()[x.id]);
  const bar = h(
    "div.won",
    h("strong", `Solved: +${points}`),
    h("button.chip", { onclick: () => share(SITE, `I solved "${c.title}" for ${points} points in the ${SITE}. Your turn.`, `#ctf/${c.id}`) }, icon("share"), "Share"),
    next ? h("a.chip.solid", { href: `#ctf/${next.id}` }, "Next") : h("a.chip.solid", { href: "#ctf" }, "All solved"),
  );
  root.querySelector(".won")?.remove();
  root.querySelector(".brief")?.after(bar);
}

// After a sign-in: send up what was solved before it. The flags are per player, so each one
// is worked out again from the player's own seed.
async function syncUp(user) {
  let sent = 0;
  for (const c of CHALLENGES) {
    const s = local.solves[c.id];
    if (!s) continue;
    try {
      if (user.solves[c.id]) {
        delete local.solves[c.id];
        continue;
      }
      const { points } = await rpc("submit", { p_challenge: c.id, p_flag: flagFor(user.seed, c.id), p_hints: s.hints });
      user.solves[c.id] = { points, hints: s.hints };
      delete local.solves[c.id];
      sent++;
    } catch {
      break; // tried again at the next visit
    }
  }
  save();
  if (sent) toast(`${sent} solved ${sent === 1 ? "challenge" : "challenges"} added to your account.`);
}

// --- Leaderboard -----------------------------------------------------------------------------

async function leaderboard() {
  page = "board";
  const body = h("div.scroll.board", h("p.empty", "Loading…"));
  show(header("Leaderboard", "#ctf"), body);
  try {
    const rows = await rpc("leaderboard");
    const join = !me() && h("button.primary", { onclick: () => needUser("Sign in to put your score on the leaderboard.") }, "Join the leaderboard");
    body.replaceChildren(
      rows.length
        ? h("ol", rows.map((r) => h("li" + (r.me ? ".me" : ""), h("b", String(r.rank)), avatar(r), h("span", h("strong", r.handle), h("small", `${r.solved} solved`)), h("em", String(r.points)))))
        : h("p.empty", "Nobody is here yet. The first solved challenge takes the top."),
      join || "",
    );
  } catch (e) {
    body.replaceChildren(h("p.empty", e.message));
  }
}

// --- Duels --------------------------------------------------------------------------------------

async function createDuel() {
  if (!needUser("Sign in to challenge a friend: three machines, 20 minutes, same boxes for both.")) return;
  await attempt(async () => {
    const d = await rpc("duel_create");
    location.hash = `#duel/${d.code}`;
  });
}

const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

function duel(code) {
  const mine = (page = `duel/${code}`);
  const here = () => visible && page === mine;
  const top = h("div.versus", h("p.empty", "Loading…"));
  const stage = h("div.stage");
  const time = h("time.clock");
  show(header("Duel", "#ctf", time), top, stage);

  let d = null;
  let skew = 0; // server clock minus this device's clock
  let staged = null;
  let chosen = null;

  const invite = () => share(SITE, `I challenge you to a head-to-head CTF: 3 machines, 20 minutes. Code ${code}.`, `#duel/${code}`);
  const side = (p, name) => h("div.side" + (d.winner === name ? ".winner" : ""), p ? [avatar(p), h("strong", p.handle), h("b", String(p.points))] : [h("span.avatar", "?"), h("strong", "Waiting"), h("b", "–")]);

  function choose(id) {
    chosen = id;
    const c = byId(id);
    const itsSeed = d.seed;
    const term = machine(c, itsSeed, {
      hint: () => "No hints in a duel.",
      async submit(flag) {
        const res = await rpc("duel_submit", { p_code: code, p_challenge: id, p_flag: flag });
        if (!res.correct) return { ok: false, text: "Not the flag. Keep looking." };
        refreshDuel(res.duel);
        return { ok: true, text: `Correct! +${c.points} points.` };
      },
    });
    stage.replaceChildren(picker(), brief(c), term.el);
    wake(term);
  }
  const own = () => [d.host, d.guest].find((p) => p?.me);
  const picker = () =>
    h("div.picker", { role: "group", "aria-label": "Machines" }, d.challenges.map((id) => h("button.chip" + (id === chosen ? ".solid" : ""), { "aria-pressed": String(id === chosen), onclick: () => choose(id) }, own()?.solved.includes(id) && icon("check"), byId(id).title)));

  function update(next) {
    d = next;
    skew = new Date(d.now) - Date.now();
    top.replaceChildren(side(d.host, "host"), h("span", "vs"), side(d.guest, "guest"));
    const state = `${d.status}/${d.playing}`;
    if (state === staged) {
      if (d.status === "running" && d.playing) stage.querySelector(".picker")?.replaceWith(picker());
      return;
    }
    staged = state;
    if (d.status === "waiting") {
      stage.replaceChildren(
        d.playing
          ? h("div.note-box", h("p", "Send this code to a friend. The clock starts when they join."), h("p.code", code), h("button.primary", { onclick: invite }, "Invite a friend"))
          : h("div.note-box", h("p", `${d.host.handle} challenges you: 3 machines, 20 minutes, most points wins.`), h("button.primary", { onclick: join }, "Accept the duel")),
      );
    } else if (d.status === "starting") stage.replaceChildren(h("div.note-box", h("p", "Get ready."), h("p.countdown")));
    else if (d.status === "running") {
      if (d.playing) choose(chosen ?? d.challenges[0]);
      else stage.replaceChildren(h("div.note-box", h("p", "This duel is on. The scores update as they play.")));
    } else if (d.status === "over") {
      const winner = d.winner === "draw" ? null : d[d.winner];
      const text = !winner ? "It's a draw." : winner.me ? "You won!" : `${winner.handle} won.`;
      stage.replaceChildren(
        h(
          "div.note-box",
          h("h2", text),
          h("p", `${d.host.handle} ${d.host.points} : ${d.guest.points} ${d.guest.handle}`),
          h("div.actions", h("button.chip.solid", { onclick: () => share(SITE, `${d.host.handle} ${d.host.points} : ${d.guest.points} ${d.guest.handle} in a head-to-head CTF.`, `#duel/${code}`) }, icon("share"), "Share the result"), h("button.chip", { onclick: createDuel }, icon("swords"), "New duel"), h("a.chip", { href: "#ctf" }, "Practise")),
        ),
      );
    } else stage.replaceChildren(h("div.note-box", h("p", "Nobody accepted this duel within a day."), h("button.primary", { onclick: createDuel }, "New duel")));
  }

  refreshDuel = (next) => next.code === code && update(next);

  async function join() {
    if (!needUser("Sign in to accept the duel.")) return;
    await attempt(async () => update(await rpc("duel_join", { p_code: code })));
  }

  let tick;
  let asking = false;
  let last = 0;
  async function poll() {
    if (asking) return;
    asking = true;
    last = Date.now();
    try {
      const got = await rpc("duel", { p_code: code });
      if (here()) update(got);
    } catch (e) {
      if (!d) {
        clearInterval(tick);
        top.replaceChildren(h("p.empty", e.message));
      }
    }
    asking = false;
  }
  tick = setInterval(() => {
    if (!here() || !root.contains(stage)) return clearInterval(tick);
    if (!d) return;
    const now = Date.now() + skew;
    const toStart = new Date(d.starts_at) - now;
    const left = new Date(d.ends_at) - now;
    time.textContent = d.status === "running" ? clock(Math.max(0, left)) : "";
    const count = stage.querySelector(".countdown");
    if (count) count.textContent = String(Math.max(0, Math.ceil(toStart / 1000)));
    if (d.status === "over" || d.status === "expired") return clearInterval(tick);
    const due = (d.status === "starting" && toStart <= 0) || (d.status === "running" && left <= 0);
    const wait = due ? 800 : document.hidden ? 30_000 : 3000;
    if (Date.now() - last > wait) poll();
  }, 250);
  return poll();
}

// --- Tab ----------------------------------------------------------------------------------

function open(name, [id]) {
  if (name === "duel" && id) return duel(id.toUpperCase());
  if (id === "leaderboard") return leaderboard();
  const c = byId(id);
  return c ? play(c) : list();
}

let where = ["ctf", []];
export function enter(name, args) {
  visible = true;
  where = [name, args];
  return open(name, args);
}

export function leave() {
  visible = false;
}

// Part of "Delete my data": the server's copy is gone, so drop this browser's too.
export function forget() {
  Object.assign(local, { solves: {}, hints: {} });
  save();
  if (visible) attempt(() => open(...where));
}

let known = null;
onUser(async (user) => {
  if (user && user.handle !== known) await syncUp(user);
  if (known === (user?.handle ?? null)) return;
  known = user?.handle ?? null;
  if (visible) attempt(() => open(...where));
});
