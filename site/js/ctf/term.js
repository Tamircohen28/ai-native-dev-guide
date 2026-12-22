// The terminal: draws the screen, reads the keyboard, and handles the commands that belong to
// the game (submit, hint, reset) or need the whole screen (nano, claude).

import { h, sheet } from "../ui.js";
import { Agent, MODELS } from "./agent.js";

const KEY = "guide.anthropic-key";
const MAX_LINES = 1500;

// sessionStorage: the key goes away with the tab, and other sites on this domain that share
// its localStorage never see it.
const keys = {
  get: () => {
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY);
    } catch {
      /* asked again next time */
    }
  },
};

const AGENT_HELP = `/help     this list
/model    show or change the model, for example /model sonnet
/key      forget the API key and enter another
/cost     tokens used so far
/clear    forget the conversation
/exit     back to the shell
Ctrl+C stops Claude while it works.`;

// opts: {challenge, boot() -> Shell, submit(flag) -> text, hint() -> text | null}
export function createTerminal({ challenge, boot, submit, hint }) {
  let sh = boot();
  let mode = "shell"; // shell | agent | answer (a question is waiting) | busy
  let agent = null;
  let answer = null;
  let at = 0; // position in the history
  let draft = "";
  const agentHistory = [];

  const screen = h("div.screen", { role: "log", "aria-live": "polite", "aria-label": "Terminal output" });
  const prompt = h("label.prompt", { for: `in-${challenge.id}` });
  const input = h("input", { id: `in-${challenge.id}`, type: "text", autocapitalize: "none", autocomplete: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "go", "aria-label": "Command line" });
  const spinner = h("div.busy", { hidden: true }, "✻ Working… ", h("button", { onclick: () => agent?.stop() }, "Stop"));
  const line = h("form.line", { onsubmit: (e) => (e.preventDefault(), enter()) }, prompt, input);
  const body = h("div.term-body", { onclick: () => !String(getSelection()) && focus() }, screen, spinner, line);
  const keysRow = h(
    "div.keys",
    { "aria-label": "Extra keys" },
    [["Tab", () => complete()], ["↑", () => recall(-1)], ["↓", () => recall(1)], ["^C", () => interrupt()], ..."|/-~.*'\"$>".split("").map((c) => [c, () => insert(c)])].map(([label, fn]) =>
      // pointerdown is cancelled so that the on-screen keyboard stays open.
      h("button", { type: "button", tabindex: "-1", onpointerdown: (e) => e.preventDefault(), onclick: () => (fn(), focus()) }, label),
    ),
  );
  const el = h("div.term", body, keysRow);

  const focus = () => input.focus({ preventScroll: true });
  const bottom = () => (body.scrollTop = body.scrollHeight);

  function print(text, kind = "out") {
    screen.append(h(`div.${kind}`, text.replace(/\n$/, "")));
    while (screen.childNodes.length > MAX_LINES) screen.firstChild.remove();
    bottom();
  }

  function draw() {
    input.type = "text";
    if (mode === "agent") prompt.replaceChildren(h("b.agent", "> "));
    else {
      const { who, dir } = sh.prompt();
      prompt.replaceChildren(h("b", who), ":", h("i", dir), sh.user === "root" ? "# " : "$ ");
    }
    line.hidden = mode === "busy";
    bottom();
  }

  function insert(text) {
    const [a, b] = [input.selectionStart, input.selectionEnd];
    input.setRangeText(text, a, b, "end");
  }

  function recall(step) {
    const list = mode === "agent" ? agentHistory : sh.history;
    if (mode === "answer" || !list.length) return;
    if (at === list.length) draft = input.value;
    at = Math.max(0, Math.min(list.length, at + step));
    input.value = at === list.length ? draft : list[at];
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function complete() {
    if (mode !== "shell") return;
    const before = input.value.slice(0, input.selectionStart);
    const options = sh.complete(before);
    if (!options.length) return;
    const word = /[^\s|;&<>()'"]*$/.exec(before)[0];
    let common = options[0];
    for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
    if (options.length === 1 && !common.endsWith("/")) common += " ";
    if (common.length > word.length) insert(common.slice(word.length));
    else if (options.length > 1) {
      echo(input.value);
      print(options.map((o) => o.replace(/(.*\/)(?=.)/, "")).join("  "));
    }
  }

  const echo = (text) => {
    screen.append(h("div.echo", [...prompt.cloneNode(true).childNodes], text));
    bottom();
  };

  function interrupt() {
    if (mode === "busy") return agent?.stop();
    if (mode === "answer") return answer(null);
    echo(`${input.value}^C`);
    input.value = "";
    at = sh.history.length;
  }

  // Reads one line for a question. Resolves null when the player cancels.
  function question(label, { secret = false } = {}) {
    const back = mode;
    mode = "answer";
    prompt.replaceChildren(label);
    line.hidden = false;
    input.type = secret ? "password" : "text";
    input.value = "";
    focus();
    bottom();
    return new Promise((resolve) => {
      answer = (value) => {
        answer = null;
        mode = back;
        input.value = "";
        draw();
        resolve(value);
      };
    });
  }

  async function permission() {
    const choose = (n) => answer?.(n);
    const buttons = h("div.choices", h("button", { onclick: () => choose("1") }, "1. Yes"), h("button", { onclick: () => choose("2") }, "2. Yes, and don't ask again"), h("button", { onclick: () => choose("3") }, "3. No"));
    screen.append(h("div.note", "Run this command?"), buttons);
    spinner.hidden = true;
    let got;
    do got = await question("1/2/3: ");
    while (got !== null && !/^\s*([123yn]|yes|no)?\s*$/i.test(got));
    buttons.remove();
    spinner.hidden = false;
    const c = got?.trim()[0]?.toLowerCase();
    if (got === null) agent.stop();
    return c === "1" || c === "y" ? "yes" : c === "2" ? "always" : got === "" ? permission() : "no";
  }

  // --- claude ---

  async function getKey() {
    if (keys.get()) return keys.get();
    print("To use Claude here you need your own Claude API key (platform.claude.com, API keys). It stays in this tab, is sent only to api.anthropic.com, and is forgotten when you close the tab. Requests are billed to your key. Every challenge can also be solved without it.", "note");
    const got = (await question("API key: ", { secret: true }))?.trim();
    if (!got) return print("No key entered.", "note"), null;
    if (!got.startsWith("sk-ant-")) return print("That does not look like a Claude API key: they start with sk-ant-.", "error"), null;
    keys.set(got);
    return got;
  }

  async function claude(rest) {
    const key = await getKey();
    if (!key) return draw();
    if (!agent) {
      agent = new Agent({
        shell: sh.fork(),
        challenge,
        key,
        ui: {
          print,
          ask: permission,
          busy(on) {
            mode = on ? "busy" : "agent";
            spinner.hidden = !on;
            draw();
          },
        },
      });
    }
    agent.key = key;
    mode = "agent";
    at = agentHistory.length;
    print(`✻ Claude agent · ${agent.model}\n  Asks before each command. /help for commands, /exit to leave.`, "claude");
    draw();
    const first = rest.trim().replace(/^(["'])([^]*)\1$/, "$2");
    if (first) await toAgent(first);
  }

  async function toAgent(text) {
    const [cmd, arg] = text.trim().split(/\s+/);
    if (!cmd.startsWith("/")) return agent.send(text);
    if (cmd === "/exit" || cmd === "/quit") {
      mode = "shell";
      at = sh.history.length;
    } else if (cmd === "/clear") {
      agent.clear();
      screen.replaceChildren();
    } else if (cmd === "/cost") print(`${agent.usage.requests} requests, ${agent.usage.input.toLocaleString("en")} input tokens (cached ones included), ${agent.usage.output.toLocaleString("en")} output tokens.\nPrices: claude.com/pricing`);
    else if (cmd === "/key") {
      keys.set(null);
      const key = await getKey();
      if (key) agent.key = key;
      else mode = "shell";
    } else if (cmd === "/model") {
      const next = arg && MODELS.find((m) => m.includes(arg));
      if (next) {
        agent.setModel(next);
        print(`Now using ${next}, in a new conversation.`);
      } else print(`Current: ${agent.model}\nAvailable: ${MODELS.join(", ")}`);
    } else print(cmd === "/help" ? AGENT_HELP : `Unknown command ${cmd}. /help lists them.`);
    draw();
  }

  // --- nano ---

  function edit(path) {
    if (!path) return print("Usage: nano FILE", "error");
    const file = path.replace(/^(["'])(.*)\1$/, "$2").replace(/^~(?=\/)/, sh.env.HOME);
    let text = "";
    try {
      text = sh.read(file);
    } catch (e) {
      if (!/No such file/.test(e.message)) return print(`nano: ${e.message}`, "error");
    }
    const area = h("textarea", { spellcheck: "false", autocapitalize: "none", autocomplete: "off", "aria-label": `Contents of ${file}` });
    area.value = text;
    const problem = h("p.error", { role: "alert" });
    const save = () => {
      try {
        sh.write(file, area.value && !area.value.endsWith("\n") ? `${area.value}\n` : area.value);
        box.close();
        print(`Saved ${file}`, "note");
      } catch (e) {
        problem.textContent = `Not saved: ${e.message}`;
      }
    };
    const box = sheet(`nano ${path}`, area, problem, h("div.actions", h("button.primary", { onclick: save }, "Save"), h("button", { onclick: () => box.close() }, "Cancel")));
    box.classList.add("editor");
    box.addEventListener("close", focus);
    area.focus();
    area.setSelectionRange(0, 0);
  }

  // --- Input ---

  function reset() {
    sh = boot();
    agent = null;
    at = 0;
    screen.replaceChildren();
    print("Fresh machine.", "note");
  }

  async function command(text) {
    const [name, ...rest] = text.trim().split(/\s+/);
    const tail = text.trim().slice(name.length).trim();
    if (name === "submit" || /^FLAG\{.*\}$/.test(text.trim())) {
      const flag = name === "submit" ? rest[0] : text.trim();
      if (!flag) return print("Usage: submit FLAG{...}", "error");
      mode = "busy";
      line.hidden = true;
      try {
        const { ok, text: said } = await submit(flag);
        print(said, ok ? "win" : "error");
      } catch (e) {
        print(e.message, "error");
      }
      mode = "shell";
    } else if (name === "hint") print(hint(), "note");
    else if (name === "reset") reset();
    else if (name === "clear") screen.replaceChildren();
    else if (/^(nano|vi|vim|emacs|code)$/.test(name)) edit(tail);
    else if (name === "claude") return claude(tail.replace(/^(-p|--print)\s+/, ""));
    else if (text.trim()) {
      const { out, exit } = sh.run(text);
      if (out) print(out);
      if (exit) print("You can't leave the machine this way. Use the arrow at the top.", "note");
    }
  }

  async function enter() {
    const text = input.value;
    if (mode === "answer") return answer(text);
    if (mode === "busy") return;
    echo(text);
    input.value = "";
    draft = "";
    if (mode === "agent") {
      if (text.trim()) {
        agentHistory.push(text);
        at = agentHistory.length;
        await toAgent(text);
      }
    } else {
      if (text.trim()) sh.history.push(text);
      at = sh.history.length;
      await command(text);
      if (mode === "shell") at = sh.history.length;
    }
    draw();
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      recall(e.key === "ArrowUp" ? -1 : 1);
    } else if (e.key === "Tab" && !e.shiftKey && mode === "shell" && input.value) {
      e.preventDefault(); // with an empty line, Tab still moves the focus out
      complete();
    } else if (e.key === "Escape" && mode === "answer") answer(null);
    else if (e.ctrlKey && e.key === "l") {
      e.preventDefault();
      screen.replaceChildren();
    }
  });
  el.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key === "c" && !String(getSelection()) && input.selectionStart === input.selectionEnd) {
      e.preventDefault();
      interrupt();
    }
  });

  // Many lines pasted at once run as one script, so that loops and here-documents stay whole.
  // Only a paste that starts a line with one of the game's own commands goes line by line.
  input.addEventListener("paste", async (e) => {
    const text = e.clipboardData.getData("text").replace(/\r\n?/g, "\n");
    if (mode !== "shell" || !text.trim().includes("\n")) return;
    e.preventDefault();
    const whole = (input.value + text).trimEnd();
    if (whole.includes("<<") || !/^\s*(submit|hint|reset|clear|nano|vi|vim|emacs|code|claude)\b/m.test(whole)) {
      echo(whole);
      input.value = "";
      await command(whole);
      return draw();
    }
    for (const l of whole.split("\n")) {
      if (mode !== "shell") break;
      input.value = l;
      await enter();
    }
  });

  print("Type help for the commands, hint if you are stuck, claude for an agent.", "note");
  draw();
  return { el, focus, bottom, run: (text) => ((input.value = text), enter()) };
}
