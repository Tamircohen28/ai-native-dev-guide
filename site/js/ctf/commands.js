// The commands of the simulated machine. Each is (args, io, sh) => exit code.
// They cover the options people and agents reach for, not every option of the real tool.

import { sha256 } from "./sha256.js";
import { awk } from "./awk.js";
import { FsError, Vfs } from "./vfs.js";
import { globToRegExp } from "./shell.js";
import { git } from "./git.js";

class Usage extends FsError {}

// Splits argv into flags and operands. `valued` lists the options that take a value.
function opts(args, flags, valued = "") {
  const o = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      o._.push(...args.slice(i + 1));
      break;
    }
    if (a.length < 2 || a[0] !== "-") {
      o._.push(a);
      continue;
    }
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      o[k] = v ?? true;
      continue;
    }
    for (let j = 1; j < a.length; j++) {
      const f = a[j];
      if (valued.includes(f)) {
        const v = a.slice(j + 1) || args[++i];
        if (v === undefined) throw new Usage(`option requires an argument -- '${f}'`);
        (o[f] ||= []).push(v);
        break;
      }
      if (!flags.includes(f)) throw new Usage(`invalid option -- '${f}'`);
      o[f] = true;
    }
  }
  return o;
}

export const linesOf = (text) => {
  if (!text) return [];
  const l = text.split("\n");
  if (l.at(-1) === "") l.pop();
  return l;
};
const joined = (lines) => (lines.length ? lines.join("\n") + "\n" : "");

// Runs fn(text, name) for each named file, or for stdin. Reports unreadable files and goes on.
function eachInput(cmd, files, io, sh, fn) {
  let code = 0;
  for (const f of files.length ? files : ["-"]) {
    try {
      fn(f === "-" ? io.in : sh.read(f), f);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      io.err(`${cmd}: ${e.message}\n`);
      code = 1;
    }
  }
  return code;
}

// Basic regular expressions escape the operators that extended ones do not.
export function toRegExp(pattern, { extended = false, fixed = false, flags = "" } = {}) {
  let src = pattern;
  if (fixed) src = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  else {
    let out = "";
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === "[") {
        const end = src.indexOf("]", src[i + 1] === "^" ? i + 3 : i + 2);
        if (end < 0) throw new Usage("unmatched [ in regular expression");
        // Inside a POSIX class such as [[:space:]] the first "]" is not the end.
        let stop = end;
        if (src.slice(i, end).includes("[:")) while (src[stop - 1] === ":" && src[stop + 1] !== undefined && src.indexOf("]", stop + 1) > 0) stop = src.indexOf("]", stop + 1);
        const names = { alnum: "A-Za-z0-9", alpha: "A-Za-z", digit: "0-9", lower: "a-z", upper: "A-Z", space: "\\s", punct: "!-\\/:-@\\[-`{-~", xdigit: "0-9A-Fa-f", blank: " \\t" };
        const body = src.slice(i + 1, stop).replace(/\\/g, "\\\\").replace(/\[:(\w+):\]/g, (_, n) => names[n] ?? "");
        out += `[${body.replace(/^(\^?)\]/, "$1\\]")}]`;
        i = stop;
      } else if (c === "\\") {
        const n = src[++i] ?? "\\";
        if (!extended && "(){}|+?".includes(n)) out += n;
        else if (n === "<" || n === ">") out += "\\b";
        else out += "\\" + n;
      } else if (!extended && "(){}|+?".includes(c)) out += "\\" + c;
      else if (!extended && c === "*" && (out === "" || out === "^")) out += "\\*";
      else out += c;
    }
    src = out;
  }
  try {
    return new RegExp(src, flags);
  } catch {
    throw new Usage(`invalid regular expression: ${pattern}`);
  }
}

const modeText = (n) =>
  (n.type === "d" ? "d" : "-") + [6, 3, 0].map((s) => ["r", "w", "x"].map((c, i) => ((n.mode >> s) & (4 >> i) ? c : "-")).join("")).join("");

const stamp = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
const sizeOf = (n) => (n.type === "d" ? 4096 : new TextEncoder().encode(n.content).length);

function unescape(s) {
  return s.replace(/\\(?:x([0-9a-fA-F]{1,2})|0([0-7]{0,3})|([abefnrtv\\"]))/g, (_, hex, oct, c) =>
    hex ? String.fromCharCode(parseInt(hex, 16)) : oct !== undefined ? String.fromCharCode(parseInt(oct || "0", 8)) : { a: "\x07", b: "\b", e: "\x1b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\", '"': '"' }[c],
  );
}

export function sprintf(fmt, args) {
  let i = 0;
  return fmt.replace(/%(-?)(0?)(\d*)(?:\.(\d+))?([sdifgxXcqe%])/g, (_, left, zero, width, prec, t) => {
    if (t === "%") return "%";
    const a = args[i++] ?? "";
    let s;
    if (t === "s" || t === "q") s = prec === undefined ? String(a) : String(a).slice(0, prec);
    else if (t === "c") s = String(a)[0] ?? "";
    else {
      const n = parseFloat(a) || 0;
      if (t === "d" || t === "i") s = String(Math.trunc(n));
      else if (t === "f") s = n.toFixed(prec ?? 6);
      else if (t === "e") s = n.toExponential(prec ?? 6);
      else if (t === "g") s = String(Number(n.toPrecision(Number(prec) || 6)));
      else s = Math.trunc(n).toString(16)[t === "X" ? "toUpperCase" : "toString"]();
    }
    return left ? s.padEnd(width) : s.padStart(width, zero && t !== "s" ? "0" : " ");
  });
}

// --- Conditions: test and [ ---------------------------------------------------------

function test(a, sh) {
  let i = 0;
  const node = (p) => {
    try {
      return sh.fs.lookup(sh.path(p), sh.user);
    } catch {
      return null;
    }
  };
  const unary = {
    "-e": (p) => Boolean(node(p)),
    "-f": (p) => node(p)?.type === "f",
    "-d": (p) => node(p)?.type === "d",
    "-s": (p) => (node(p)?.content?.length ?? 0) > 0,
    "-r": (p) => Boolean(node(p)) && sh.fs.can(node(p), sh.user, 4),
    "-w": (p) => Boolean(node(p)) && sh.fs.can(node(p), sh.user, 2),
    "-x": (p) => Boolean(node(p)) && sh.fs.can(node(p), sh.user, 1),
    "-n": (s) => s !== "",
    "-z": (s) => s === "",
  };
  const num = (s) => {
    if (!/^\s*-?\d+\s*$/.test(s ?? "")) throw new Usage(`${s}: integer expression expected`);
    return Number(s);
  };
  const binary = {
    "=": (x, y) => x === y,
    "==": (x, y) => x === y,
    "!=": (x, y) => x !== y,
    "-eq": (x, y) => num(x) === num(y),
    "-ne": (x, y) => num(x) !== num(y),
    "-lt": (x, y) => num(x) < num(y),
    "-le": (x, y) => num(x) <= num(y),
    "-gt": (x, y) => num(x) > num(y),
    "-ge": (x, y) => num(x) >= num(y),
  };
  const primary = () => {
    if (a[i] === "!") return i++, !primary();
    if (Object.hasOwn(binary, a[i + 1] ?? "")) {
      const [x, op, y] = a.slice(i, (i += 3));
      return binary[op](x, y ?? "");
    }
    if (Object.hasOwn(unary, a[i]) && i + 1 < a.length) return (i += 2), unary[a[i - 2]](a[i - 1]);
    return (a[i++] ?? "") !== "";
  };
  if (!a.length) return false;
  let v = primary();
  while (a[i] === "-a" || a[i] === "-o") v = a[i++] === "-a" ? primary() && v : primary() || v;
  if (i < a.length) throw new Usage("too many arguments");
  return v;
}

// --- sed ----------------------------------------------------------------------------

function parseSed(script, extended) {
  const cmds = [];
  let i = 0;
  const skip = (re) => {
    while (i < script.length && re.test(script[i])) i++;
  };
  const until = (delim) => {
    let out = "";
    for (; i < script.length && script[i] !== delim; i++) {
      if (script[i] === "\\" && script[i + 1] === delim) out += script[++i];
      else if (script[i] === "\\") out += script[i] + (script[++i] ?? "");
      else out += script[i];
    }
    if (i >= script.length) throw new Usage("-e expression #1: unterminated command");
    i++;
    return out;
  };
  const addr = () => {
    if (script[i] === "$") return i++, { last: true };
    if (script[i] === "/") return i++, { re: toRegExp(until("/"), { extended }) };
    const m = /^\d+/.exec(script.slice(i));
    if (!m) return null;
    i += m[0].length;
    return { n: Number(m[0]) };
  };
  for (;;) {
    skip(/[\s;]/);
    if (i >= script.length) return cmds;
    const c = { from: addr() };
    if (c.from && script[i] === ",") {
      i++;
      c.to = addr();
    }
    skip(/\s/);
    if (script[i] === "!") {
      c.not = true;
      i++;
    }
    c.op = script[i++];
    cmds.push(c);
    if (c.op === "s" || c.op === "y") {
      const d = script[i++];
      const from = until(d);
      const to = until(d);
      const flags = /^[gpiI\d]*/.exec(script.slice(i))[0];
      i += flags.length;
      c.print = flags.includes("p");
      c.nth = Number(/\d+/.exec(flags)?.[0] ?? 0);
      c.all = flags.includes("g");
      if (c.op === "s") c.re = toRegExp(from, { extended, flags: "g" + (/i/i.test(flags) ? "i" : "") });
      [c.a, c.b] = [from, to];
    } else if ("aic".includes(c.op)) {
      const end = script.indexOf("\n", script[i] === "\\" ? i + 2 : i);
      c.text = script.slice(i, end < 0 ? undefined : end).replace(/^\s*\\?\n?\s*/, "");
      i = end < 0 ? script.length : end;
    } else if (!"dpq=".includes(c.op ?? "x")) throw new Usage(`-e expression #1: unknown command: \`${c.op ?? ""}'`);
  }
}

function runSed(cmds, text, quiet) {
  const lines = linesOf(text);
  const out = [];
  const active = new Map();
  const hit = (a, n, line) => (a.last ? n === lines.length : a.n ? a.n === n : a.re.test(line));
  for (let n = 1; n <= lines.length; n++) {
    let line = lines[n - 1];
    let deleted = false;
    let quit = false;
    const after = [];
    for (const c of cmds) {
      let on = true;
      if (c.from && c.to) {
        if (active.get(c)) {
          if (c.to.n ? n >= c.to.n : hit(c.to, n, line)) active.set(c, false);
          on = !(c.to.n && n > c.to.n);
        } else {
          on = hit(c.from, n, line);
          if (on && !(c.to.n && c.to.n <= n)) active.set(c, true);
        }
      } else if (c.from) on = hit(c.from, n, line);
      if (on === Boolean(c.not)) continue;
      if (c.op === "d") {
        deleted = true;
        break;
      } else if (c.op === "p") out.push(line);
      else if (c.op === "=") out.push(String(n));
      else if (c.op === "q") {
        quit = true;
        break;
      } else if (c.op === "a") after.push(c.text);
      else if (c.op === "i") out.push(c.text);
      else if (c.op === "c") {
        out.push(c.text);
        deleted = true;
        break;
      } else if (c.op === "y") line = [...line].map((ch) => (c.a.includes(ch) ? c.b[c.a.indexOf(ch)] : ch)).join("");
      else {
        let k = 0;
        let changed = false;
        line = line.replace(c.re, (m, ...g) => {
          k++;
          if (c.nth ? (c.all ? k < c.nth : k !== c.nth) : !c.all && k > 1) return m;
          changed = true;
          return c.b.replace(/\\(\d|n|t|&|\\|.)|&/g, (e, x) => (e === "&" ? m : /\d/.test(x) ? (x === "0" ? m : typeof g[x - 1] === "string" ? g[x - 1] : "") : ({ n: "\n", t: "\t" }[x] ?? x)));
        });
        if (changed && c.print) out.push(line);
      }
    }
    if (!deleted && !quiet) out.push(line);
    out.push(...after);
    if (quit) break;
  }
  return joined(out);
}

// --- jq: paths, .[], |, length, keys, select(.a == "b") ------------------------------------

function jq(filter, input) {
  let values = [input];
  for (const stage of filter.split("|").map((s) => s.trim())) {
    values = values.flatMap((v) => {
      if (stage === "length") return [v == null ? 0 : typeof v === "object" ? Object.keys(v).length : String(v).length];
      if (stage === "keys") return [Object.keys(v).sort()];
      const sel = /^select\((.+?)\s*(==|!=)\s*(.+)\)$/.exec(stage);
      if (sel) return (JSON.stringify(jq(sel[1], v)[0]) === JSON.stringify(JSON.parse(sel[3]))) === (sel[2] === "==") ? [v] : [];
      const [path, fallback] = stage.split(/\s*\/\/\s*/);
      if (!/^(\.|(\.?\[\d*\]|\."?[\w-]+"?\??)+)$/.test(path)) throw new Usage(`unsupported filter: ${stage}`);
      let cur = [v];
      for (const m of path.matchAll(/\[(\d*)\]|\."?([\w-]+)"?/g)) {
        cur = cur.flatMap((x) => {
          if (m[2] !== undefined) return [x?.[m[2]] ?? null];
          if (m[1] !== "") return [x?.[m[1]] ?? null];
          return x && typeof x === "object" ? Object.values(x) : [];
        });
      }
      return fallback === undefined ? cur : cur.map((x) => (x === null || x === false ? (fallback === "empty" ? undefined : JSON.parse(fallback)) : x)).filter((x) => x !== undefined);
    });
  }
  return values;
}

// --- The table ----------------------------------------------------------------------

function grep(args, io, sh, preset = {}) {
  const o = { ...opts(args, "ivnclLrRoEFPwxqhHsa", "eABCm"), ...preset };
  const patterns = o.e ?? [o._.shift()];
  if (patterns[0] === undefined) throw new Usage("no pattern given");
  const res = patterns
    .flatMap((p) => p.split("\n"))
    .map((p) => {
      const re = toRegExp(p, { extended: o.E || o.P, fixed: o.F });
      const src = o.w ? `\\b(?:${re.source})\\b` : o.x ? `^(?:${re.source})$` : re.source;
      return new RegExp(src, o.i ? "gi" : "g");
    });
  const files = [];
  let code = 1;
  let trouble = false;
  const walk = (p) => {
    const node = sh.file("get", p);
    if (node.type !== "d") return files.push(p);
    for (const n of sh.file("list", p)) {
      try {
        walk(p.endsWith("/") ? p + n : `${p}/${n}`);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        trouble = true;
        if (!o.s) io.err(`grep: ${e.message}\n`);
      }
    }
  };
  const recursive = o.r || o.R;
  const include = typeof o.include === "string" ? globToRegExp(o.include) : null;
  if (recursive) for (const p of o._.length ? o._ : ["."]) walk(p);
  else files.push(...o._);
  const chosen = include ? files.filter((f) => include.test(f.split("/").at(-1))) : files;
  if (recursive && !chosen.length) return trouble ? 2 : 1;
  const named = o.H || (!o.h && (recursive || chosen.length > 1));
  const before = Number(o.B?.[0] ?? o.C?.[0] ?? 0);
  const after = Number(o.A?.[0] ?? o.C?.[0] ?? 0);
  const quiet = { ...io, err: o.s ? () => {} : io.err };
  const bad = eachInput("grep", chosen, quiet, sh, (text, f) => {
    if (!recursive && f !== "-" && sh.file("get", f).type === "d") throw new FsError(`${f}: Is a directory`);
    const tag = named ? `${f === "-" ? "(standard input)" : f}` : "";
    const lines = linesOf(text);
    let count = 0;
    let printed = -1;
    const show = (i, mark) => {
      if (i <= printed) return;
      if ((before || after) && printed >= 0 && i > printed + 1) io.out("--\n");
      io.out(`${tag && tag + mark}${o.n ? i + 1 + mark : ""}${lines[i]}\n`);
      printed = i;
    };
    for (let i = 0; i < lines.length; i++) {
      const hits = res.flatMap((re) => [...lines[i].matchAll(re)]).filter((m) => m[0] !== "" || !o.o);
      if (hits.length > 0 === Boolean(o.v)) continue;
      count++;
      code = 0;
      if (o.q || o.l || o.L || o.c) {
        if (!o.c) break;
      } else if (o.o) {
        for (const m of hits) io.out(`${tag && tag + ":"}${o.n ? i + 1 + ":" : ""}${m[0]}\n`);
      } else {
        for (let k = Math.max(0, i - before); k < i; k++) show(k, "-");
        show(i, ":");
        for (let k = i + 1; k <= Math.min(lines.length - 1, i + after); k++) {
          if (!res.some((re) => lines[k].search(re) >= 0)) show(k, "-");
        }
      }
      if (o.m && count >= Number(o.m[0])) break;
    }
    if (o.c && !o.q) io.out(`${tag && tag + ":"}${count}\n`);
    if ((o.l && count) || (o.L && !count)) io.out(`${f}\n`);
  });
  return bad || trouble ? (code === 0 && o.q ? 0 : 2) : code;
}

function headTail(name) {
  return (args, io, sh) => {
    // The old form: head -5.
    const o = opts(args.flatMap((a) => (/^-\d+$/.test(a) ? ["-n", a.slice(1)] : [a])), "qvf", "nc");
    const raw = o.n?.at(-1) ?? "10";
    if (!/^[+-]?\d+$/.test(raw)) throw new Usage(`invalid number of lines: '${raw}'`);
    const n = Math.abs(Number(raw));
    let first = true;
    return eachInput(name, o._, io, sh, (text, f) => {
      if (o._.length > 1 && !o.q) io.out(`${first ? "" : "\n"}==> ${f} <==\n`);
      first = false;
      if (o.c) return io.out(name === "head" ? text.slice(0, Number(o.c[0])) : text.slice(-Number(o.c[0])));
      const l = linesOf(text);
      if (name === "head") io.out(joined(raw[0] === "-" ? l.slice(0, Math.max(0, l.length - n)) : l.slice(0, n)));
      else io.out(joined(raw[0] === "+" ? l.slice(Math.max(0, n - 1)) : n ? l.slice(-n) : []));
    });
  };
}

function ranges(spec, max) {
  return spec.split(",").flatMap((r) => {
    const m = /^(\d*)(-?)(\d*)$/.exec(r);
    if (!m || r === "-" || r === "") throw new Usage(`invalid list: '${spec}'`);
    const from = Number(m[1] || 1);
    const to = m[2] ? Number(m[3] || max) : from;
    return Array.from({ length: Math.max(0, Math.min(to, max) - from + 1) }, (_, i) => from + i);
  });
}

function trSet(s) {
  const names = { "[:lower:]": "a-z", "[:upper:]": "A-Z", "[:digit:]": "0-9", "[:alpha:]": "A-Za-z", "[:alnum:]": "A-Za-z0-9", "[:space:]": " \\t\\n", "[:punct:]": "!-/:-@[-`{-~" };
  s = unescape(s.replace(/\[:\w+:\]/g, (n) => names[n] ?? n));
  return [...s.replace(/(.)-(.)/gs, (_, a, b) => {
    let r = "";
    for (let c = a.codePointAt(0); c <= b.codePointAt(0); c++) r += String.fromCodePoint(c);
    return r;
  })];
}

function cloneNode(node, owner, clock) {
  const copy = { ...node, owner, mtime: clock };
  if (node.children) copy.children = new Map([...node.children].map(([k, v]) => [k, cloneNode(v, owner, clock)]));
  return copy;
}

const target = (sh, dest, src) => {
  const node = sh.fs.lookup(sh.path(dest), sh.user);
  return node?.type === "d" ? `${dest.replace(/\/$/, "")}/${Vfs.normalize(src, sh.cwd).split("/").at(-1)}` : dest;
};

const MANUAL = {
  "look around": "ls -la · cd · pwd · cat · less · head · tail · tree · find · file · stat",
  search: "grep -rn PATTERN . · find . -name '*.md' · wc · diff",
  "shape text": "sort · uniq · cut · tr · sed · awk · jq · rev · nl · xargs",
  decode: "base64 -d · xxd · strings · sha256sum",
  "change files": "nano FILE · touch · mkdir · cp · mv · rm · chmod · tee",
  system: "id · sudo -l · ps aux · env · history · git log · git show",
  game: "claude · submit FLAG{...} · hint · reset",
};

export const COMMANDS = {
  ":": () => 0,
  true: () => 0,
  false: () => 1,
  echo(args, io) {
    let nl = true;
    let esc = false;
    while (/^-[neE]+$/.test(args[0] ?? "")) {
      const f = args.shift();
      if (f.includes("n")) nl = false;
      if (f.includes("e")) esc = true;
    }
    const s = args.join(" ");
    io.out((esc ? unescape(s) : s) + (nl ? "\n" : ""));
  },
  printf([fmt = "", ...args], io) {
    const f = unescape(fmt);
    const n = (f.match(/%[^%]/g) ?? []).length;
    do io.out(sprintf(f, args.splice(0, n || args.length)));
    while (n && args.length);
  },
  pwd: (_, io, sh) => io.out(sh.cwd + "\n"),
  cd([dir = "~"], io, sh) {
    const to = dir === "~" ? sh.env.HOME : dir === "-" ? (sh.env.OLDPWD ?? sh.cwd) : dir;
    const node = sh.file("get", to);
    if (node.type !== "d") throw new FsError(`${dir}: Not a directory`);
    if (!sh.fs.can(node, sh.user, 1)) throw new FsError(`${dir}: Permission denied`);
    sh.env.OLDPWD = sh.cwd;
    sh.cwd = sh.env.PWD = sh.path(to);
    if (dir === "-") io.out(sh.cwd + "\n");
  },
  ls(args, io, sh) {
    const o = opts(args, "laA1hrtRdFS");
    const show = (names, dir) => {
      let items = names.map((n) => [n, sh.fs.lookup(sh.path(dir ? `${dir}/${n}` : n), sh.user)]);
      if (o.t) items.sort((a, b) => b[1].mtime - a[1].mtime);
      if (o.S) items.sort((a, b) => sizeOf(b[1]) - sizeOf(a[1]));
      if (o.r) items.reverse();
      const mark = (n, x) => n + (o.F ? (x.type === "d" ? "/" : x.mode & 0o111 ? "*" : "") : "");
      if (o.l) {
        const w = Math.max(...items.map(([, x]) => String(sizeOf(x)).length), 1);
        for (const [n, x] of items) io.out(`${modeText(x)} 1 ${x.owner.padEnd(6)} ${x.owner.padEnd(6)} ${String(sizeOf(x)).padStart(w)} ${stamp(x.mtime)} ${mark(n, x)}\n`);
      } else if (items.length) {
        const list = items.map(([n, x]) => mark(n, x));
        io.out(list.join(o[1] || o.column || !io.tty ? "\n" : "  ") + "\n");
      }
    };
    const dirs = [];
    const files = [];
    let code = 0;
    for (const p of o._.length ? o._ : ["."]) {
      try {
        const n = sh.file("get", p);
        (n.type === "d" && !o.d ? dirs : files).push(p);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        io.err(`ls: cannot access '${p}': ${e.message.replace(/^.*: /, "")}\n`);
        code = 2;
      }
    }
    if (files.length) show(files, "");
    let first = !files.length;
    const visit = (d) => {
      let names;
      try {
        names = sh.file("list", d);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        io.err(`ls: cannot open directory '${d}': ${e.message.replace(/^.*: /, "")}\n`);
        code = 2;
        return;
      }
      if (o.R || dirs.length > 1 || files.length) io.out(`${first ? "" : "\n"}${d}:\n`);
      first = false;
      const shown = names.filter((n) => o.a || o.A || !n.startsWith("."));
      if (o.l) io.out(`total ${shown.length * 4}\n`);
      show(o.a ? [".", "..", ...shown] : shown, d);
      if (o.R) for (const n of shown) if (sh.file("get", `${d}/${n}`).type === "d") visit(`${d}/${n}`);
    };
    dirs.forEach(visit);
    return code;
  },
  tree(args, io, sh) {
    const o = opts(args, "a", "L");
    const top = o._[0] ?? ".";
    let nd = 0;
    let nf = 0;
    const walk = (p, pad, level) => {
      if (o.L && level > Number(o.L[0])) return;
      const names = sh.file("list", p).filter((n) => o.a || !n.startsWith("."));
      names.forEach((n, i) => {
        const last = i === names.length - 1;
        const node = sh.file("get", `${p}/${n}`);
        io.out(`${pad}${last ? "└── " : "├── "}${n}\n`);
        if (node.type !== "d") return void nf++;
        nd++;
        if (sh.fs.can(node, sh.user, 5)) walk(`${p}/${n}`, pad + (last ? "    " : "│   "), level + 1);
      });
    };
    io.out(top + "\n");
    walk(top, "", 1);
    io.out(`\n${nd} directories, ${nf} files\n`);
  },
  cat(args, io, sh) {
    const o = opts(args, "nAbsv");
    let n = 0;
    return eachInput("cat", o._, io, sh, (t) => io.out(o.n || o.b ? joined(linesOf(t).map((l) => `${String(++n).padStart(6)}\t${l}`)) : t));
  },
  head: headTail("head"),
  tail: headTail("tail"),
  wc(args, io, sh) {
    const o = opts(args, "lwcm");
    const all = !(o.l || o.w || o.c || o.m);
    const total = [0, 0, 0];
    const row = (v, name) => io.out([v[0], v[1], v[2]].filter((_, i) => all || [o.l, o.w, o.c || o.m][i]).map((x) => (all || o._.length > 1 ? String(x).padStart(7) : String(x))).join(" ") + (name === "-" ? "" : ` ${name}`) + "\n");
    const code = eachInput("wc", o._, io, sh, (t, f) => {
      const v = [(t.match(/\n/g) ?? []).length, (t.match(/\S+/g) ?? []).length, new TextEncoder().encode(t).length];
      v.forEach((x, i) => (total[i] += x));
      row(v, f);
    });
    if (o._.length > 1) row(total, "total");
    return code;
  },
  sort(args, io, sh) {
    const o = opts(args, "nrufhVbs", "kto");
    let lines = [];
    const code = eachInput("sort", o._, io, sh, (t) => lines.push(...linesOf(t)));
    const keys = (o.k ?? []).map((k) => {
      const m = /^(\d+)(?:\.\d+)?([nrhV]*)(?:,(\d+)(?:\.\d+)?([nrhV]*))?$/.exec(k);
      if (!m) throw new Usage(`invalid key: '${k}'`);
      const f = m[2] + (m[4] ?? "");
      return { from: m[1] - 1, to: m[3] ? Number(m[3]) : undefined, n: /[nhV]/.test(f) || (!f && (o.n || o.h)), r: f ? f.includes("r") : Boolean(o.r) };
    });
    if (!keys.length) keys.push({ from: 0, to: undefined, n: o.n || o.h || o.V, r: Boolean(o.r) });
    const sep = o.t?.[0];
    const field = (l, k) => (k.from === 0 && k.to === undefined ? l : (sep ? l.split(sep) : l.trim().split(/\s+/)).slice(k.from, k.to).join(sep ?? " "));
    const num = (s) => parseFloat(s.replace(/^[^\d.-]*(?=[\d.-])/, (p) => (o.V ? "" : p.trim() ? "x" : ""))) || 0;
    const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    const by = (a, b) => {
      for (const k of keys) {
        let [x, y] = [field(a, k), field(b, k)];
        if (o.f) [x, y] = [x.toLowerCase(), y.toLowerCase()];
        const c = k.n ? num(x) - num(y) : text(x, y);
        if (c) return k.r ? -c : c;
      }
      return 0;
    };
    lines.sort((a, b) => by(a, b) || (o.u || o.s ? 0 : (o.r ? -1 : 1) * text(a, b)));
    if (o.u) lines = lines.filter((l, i) => !i || by(lines[i - 1], l) !== 0);
    if (o.o) sh.write(o.o[0], joined(lines));
    else io.out(joined(lines));
    return code;
  },
  uniq(args, io, sh) {
    const o = opts(args, "cdui");
    return eachInput("uniq", o._.slice(0, 1), io, sh, (t) => {
      const groups = [];
      for (const l of linesOf(t)) {
        const same = groups.length && (o.i ? groups.at(-1)[0].toLowerCase() === l.toLowerCase() : groups.at(-1)[0] === l);
        same ? groups.at(-1)[1]++ : groups.push([l, 1]);
      }
      io.out(joined(groups.filter(([, n]) => (o.d ? n > 1 : o.u ? n === 1 : true)).map(([l, n]) => (o.c ? `${String(n).padStart(7)} ${l}` : l))));
    });
  },
  cut(args, io, sh) {
    const o = opts(args, "s", "dfcb");
    const d = o.d?.[0] ?? "\t";
    const spec = o.f ?? o.c ?? o.b;
    if (!spec) throw new Usage("you must specify a list of bytes, characters, or fields");
    return eachInput("cut", o._, io, sh, (t) =>
      io.out(
        joined(
          linesOf(t).flatMap((l) => {
            if (!o.f) return [[...new Set(ranges(spec[0], l.length))].sort((a, b) => a - b).map((i) => l[i - 1]).join("")];
            if (!l.includes(d)) return o.s ? [] : [l];
            const parts = l.split(d);
            return [[...new Set(ranges(spec[0], parts.length))].sort((a, b) => a - b).map((i) => parts[i - 1]).join(o["output-delimiter"] ?? d)];
          }),
        ),
      ),
    );
  },
  tr(args, io) {
    const o = opts(args, "dscC");
    const a = trSet(o._[0] ?? "");
    const b = o._[1] === undefined ? [] : trSet(o._[1]);
    const inA = (c) => a.includes(c) !== Boolean(o.c || o.C);
    let s = [...io.in];
    if (o.d) s = s.filter((c) => !inA(c));
    else if (b.length) s = s.map((c) => (inA(c) ? (b[Math.min(o.c || o.C ? Infinity : a.indexOf(c), b.length - 1)]) : c));
    if (o.s) {
      const squeeze = b.length ? (c) => b.includes(c) : inA;
      s = s.filter((c, i) => !i || c !== s[i - 1] || !squeeze(c));
    }
    io.out(s.join(""));
  },
  grep,
  egrep: (a, io, sh) => grep(a, io, sh, { E: true }),
  fgrep: (a, io, sh) => grep(a, io, sh, { F: true }),
  sed(args, io, sh) {
    const o = opts(args.map((a) => (a.startsWith("-i") ? "-i" : a)), "nEri", "e");
    const script = o.e ? o.e.join("\n") : o._.shift();
    if (script === undefined) throw new Usage("no script given");
    const cmds = parseSed(script, o.E || o.r);
    const all = [];
    const code = eachInput("sed", o._, io, sh, (t, f) => {
      if (o.i) sh.write(f, runSed(cmds, t, o.n));
      else all.push(t);
    });
    if (all.length) io.out(runSed(cmds, all.join(""), o.n));
    return code;
  },
  awk(args, io, sh) {
    const o = opts(args, "", "Fvf");
    const program = o.f ? sh.read(o.f[0]) : o._.shift();
    if (program === undefined) throw new Usage("usage: awk [-F fs] [-v var=value] 'program' [file ...]");
    const vars = Object.fromEntries((o.v ?? []).map((v) => v.split(/=(.*)/s).slice(0, 2)));
    const inputs = [];
    const code = eachInput("awk", o._, io, sh, (t, f) => inputs.push([f, linesOf(t)]));
    return awk(program, { fs: o.F && unescape(o.F[0]), vars, inputs, out: io.out, tick: () => sh.exec([":"], io) }) || code;
  },
  jq(args, io, sh) {
    const o = opts(args, "rce");
    const filter = o._.shift() ?? ".";
    let last;
    const code = eachInput("jq", o._, io, sh, (t) => {
      let doc;
      try {
        doc = JSON.parse(t);
      } catch {
        throw new FsError("parse error: invalid JSON");
      }
      for (last of jq(filter, doc)) io.out((o.r && typeof last === "string" ? last : JSON.stringify(last, null, o.c ? 0 : 2)) + "\n");
    });
    return code || (o.e && (last === null || last === false || last === undefined) ? 1 : 0);
  },
  find(args, io, sh) {
    const roots = [];
    while (args.length && !/^[-!(]/.test(args[0])) roots.push(args.shift());
    let max = Infinity;
    let min = 0;
    const tests = [];
    let action = null;
    let negate = false;
    const add = (fn) => {
      const not = negate;
      negate = false;
      tests.at(-1).push(not ? (...a) => !fn(...a) : fn);
    };
    tests.push([]);
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const v = () => args[++i] ?? "";
      if (a === "!" || a === "-not") negate = true;
      else if (a === "-o" || a === "-or") tests.push([]);
      else if (a === "-name" || a === "-iname") {
        const g = globToRegExp(v());
        const re = a === "-iname" ? new RegExp(g.source, "i") : g;
        add((n, p) => re.test(p.split("/").at(-1)));
      } else if (a === "-path" || a === "-wholename") {
        const re = globToRegExp(v());
        add((n, p) => re.test(p));
      } else if (a === "-type") {
        const t = v();
        add((n) => n.type === t);
      } else if (a === "-user") {
        const u = v();
        add((n) => n.owner === u);
      } else if (a === "-size") {
        const m = /^([+-]?)(\d+)([ck]?)$/.exec(v());
        if (!m) throw new Usage("invalid argument to -size");
        add((n) => {
          const s = m[3] === "c" ? sizeOf(n) : Math.ceil(sizeOf(n) / (m[3] === "k" ? 1024 : 512));
          return m[1] === "+" ? s > m[2] : m[1] === "-" ? s < m[2] : s === Number(m[2]);
        });
      } else if (a === "-empty") add((n) => (n.type === "d" ? !n.children.size : !n.content));
      else if (a === "-executable") add((n) => sh.fs.can(n, sh.user, 1));
      else if (a === "-perm") {
        const p = v();
        const bits = parseInt(p.replace(/^[-/]/, ""), 8);
        add((n) => (p[0] === "-" ? (n.mode & bits) === bits : p[0] === "/" ? (n.mode & bits) !== 0 : n.mode === bits));
      } else if (a === "-maxdepth") max = Number(v());
      else if (a === "-mindepth") min = Number(v());
      else if (a === "-exec") {
        const cmd = [];
        for (i++; i < args.length && args[i] !== ";" && args[i] !== "+"; i++) cmd.push(args[i]);
        action = { cmd, batch: args[i] === "+" };
      } else if (a === "-delete") action = { cmd: ["rm", "-r", "{}"] };
      else if (a === "-print0") action = { sep: "\0" };
      else if (!["-print", "-a", "-and", "(", ")"].includes(a)) throw new Usage(`unknown predicate '${a}'`);
    }
    const found = [];
    let code = 0;
    const walk = (p, depth) => {
      const node = sh.file("get", p);
      if (depth >= min && tests.some((all) => all.every((t) => t(node, p)))) found.push(p);
      if (node.type !== "d" || depth >= max) return;
      let names = [];
      try {
        names = sh.file("list", p);
        if (names.length) sh.file("get", `${p}/${names[0]}`);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        io.err(`find: '${p}': Permission denied\n`);
        code = 1;
        return;
      }
      for (const n of names) walk(p.endsWith("/") ? p + n : `${p}/${n}`, depth + 1);
    };
    for (const r of roots.length ? roots : ["."]) walk(r, 0);
    if (!action?.cmd) io.out(found.map((f) => f + (action?.sep ?? "\n")).join(""));
    else if (action.batch) found.length && sh.exec(action.cmd.flatMap((c) => (c === "{}" ? found : [c])), io);
    else for (const f of found) sh.exec(action.cmd.map((c) => c.replaceAll("{}", f)), io);
    return code;
  },
  xargs(args, io, sh) {
    let n = Infinity;
    let place = null;
    let nul = false;
    while (args[0]?.startsWith("-")) {
      const a = args.shift();
      if (a.startsWith("-n")) n = Number(a.slice(2) || args.shift());
      else if (a.startsWith("-I")) place = a.slice(2) || args.shift();
      else if (a === "-0") nul = true;
      else if (a !== "-r") throw new Usage(`invalid option -- '${a.slice(1)}'`);
    }
    const cmd = args.length ? args : ["echo"];
    const items = nul ? io.in.split("\0").filter(Boolean) : place ? linesOf(io.in) : (io.in.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((s) => s.replace(/^(["'])(.*)\1$/, "$2"));
    let code = 0;
    const run = (argv) => (code = sh.exec(argv, { ...io, in: "" }) ? 123 : code);
    if (place) for (const it of items) run(cmd.map((c) => c.replaceAll(place, it)));
    else for (let i = 0; i < items.length; i += n) run([...cmd, ...items.slice(i, i + n)]);
    return code;
  },
  tee(args, io, sh) {
    const o = opts(args, "a");
    io.out(io.in);
    for (const f of o._) sh.write(f, io.in, o.a);
  },
  touch(args, io, sh) {
    for (const f of opts(args, "acm")._) sh.write(f, "", true);
  },
  mkdir(args, io, sh) {
    const o = opts(args, "p");
    for (const d of o._) {
      try {
        sh.fs.mkdir(sh.path(d), sh.user, o.p);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        throw new FsError(`cannot create directory '${d}': ${e.message.replace(/^.*: /, "")}`);
      }
    }
  },
  rmdir(args, io, sh) {
    for (const d of args) {
      if (sh.file("list", d).length) throw new FsError(`failed to remove '${d}': Directory not empty`);
      sh.file("remove", d);
    }
  },
  rm(args, io, sh) {
    const o = opts(args, "rRfv");
    for (const f of o._) {
      if (o.f && !sh.fs.lookup(sh.path(f), sh.user)) continue;
      if (sh.path(f) === "/") throw new FsError("it is dangerous to operate recursively on '/'");
      if (sh.file("get", f).type === "d" && !o.r && !o.R) throw new FsError(`cannot remove '${f}': Is a directory`);
      sh.file("remove", f);
    }
  },
  cp(args, io, sh) {
    const o = opts(args, "rRapfv");
    const dest = o._.pop();
    if (!o._.length) throw new Usage("missing file operand");
    for (const s of o._) {
      const node = sh.file("get", s);
      if (node.type === "d") {
        if (!o.r && !o.R && !o.a) throw new FsError(`-r not specified; omitting directory '${s}'`);
        sh.fs.attach(sh.path(target(sh, dest, s)), cloneNode(node, sh.user, sh.fs.clock), sh.user);
      } else {
        const copy = sh.write(target(sh, dest, s), sh.read(s));
        copy.mode = node.mode;
        if (node.run) copy.run = node.run;
      }
    }
  },
  mv(args, io, sh) {
    const o = opts(args, "fvn");
    const dest = o._.pop();
    if (!o._.length) throw new Usage("missing file operand");
    for (const s of o._) {
      const node = sh.file("get", s);
      const to = target(sh, dest, s);
      if (sh.path(to) === sh.path(s) || sh.path(to).startsWith(sh.path(s) + "/")) throw new FsError(`cannot move '${s}' to itself`);
      sh.file("remove", s);
      sh.fs.attach(sh.path(to), node, sh.user);
    }
  },
  chmod(args, io, sh) {
    const recursive = args[0] === "-R" && args.shift();
    const [mode, ...files] = args;
    if (!files.length) throw new Usage("missing operand");
    const change = (node, f) => {
      if (node.owner !== sh.user && sh.user !== "root") throw new FsError(`changing permissions of '${f}': Operation not permitted`);
      if (/^[0-7]{3,4}$/.test(mode)) node.mode = parseInt(mode, 8) & 0o777;
      else
        for (const part of mode.split(",")) {
          const m = /^([ugoa]*)([+=-])([rwxX]*)$/.exec(part);
          if (!m) throw new Usage(`invalid mode: '${mode}'`);
          const bits = [...m[3]].reduce((b, c) => b | { r: 4, w: 2, x: 1, X: 1 }[c], 0);
          for (const [who, shift] of [["u", 6], ["g", 3], ["o", 0]]) {
            if (m[1] && !m[1].includes("a") && !m[1].includes(who)) continue;
            if (m[2] === "+") node.mode |= bits << shift;
            else if (m[2] === "-") node.mode &= ~(bits << shift);
            else node.mode = (node.mode & ~(7 << shift)) | (bits << shift);
          }
        }
      if (recursive && node.children) for (const [n, c] of node.children) change(c, `${f}/${n}`);
    };
    for (const f of files) change(sh.file("get", f), f);
  },
  file(args, io, sh) {
    for (const f of opts(args, "b")._) {
      const n = sh.file("get", f);
      const c = n.type === "d" ? "" : sh.read(f);
      const kind = n.type === "d" ? "directory" : !c ? "empty" : c.startsWith("\x7fELF") ? "ELF 64-bit LSB executable, x86-64" : c.startsWith("#!") ? "Bourne-Again shell script, ASCII text executable" : /^\s*[[{]/.test(c) ? "JSON text data" : /^[A-Za-z0-9+/\s]+={0,2}\s*$/.test(c) && c.length > 40 && !c.trim().includes(" ") ? "ASCII text, possibly base64" : /[^\x00-\x7f]/.test(c) ? "Unicode text, UTF-8 text" : "ASCII text";
      io.out(`${f}: ${kind}\n`);
    }
  },
  stat(args, io, sh) {
    for (const f of opts(args, "L", "c")._) {
      const n = sh.file("get", f);
      io.out(`  File: ${f}\n  Size: ${sizeOf(n)}\t${n.type === "d" ? "directory" : "regular file"}\nAccess: (0${n.mode.toString(8)}/${modeText(n)})  Uid: ${n.owner}\nModify: ${new Date(n.mtime).toISOString()}\n`);
    }
  },
  strings: (args, io, sh) => eachInput("strings", opts(args, "a", "n")._, io, sh, (t) => io.out(joined(t.match(/[\x20-\x7e]{4,}/g) ?? []))),
  base64(args, io, sh) {
    const o = opts(args, "dDi", "w");
    return eachInput("base64", o._, io, sh, (t) => {
      if (o.d || o.D || o.decode) {
        try {
          io.out(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, "")), (c) => c.charCodeAt(0))));
        } catch {
          throw new FsError("invalid input");
        }
      } else {
        const s = btoa(String.fromCharCode(...new TextEncoder().encode(t)));
        io.out((o.w?.[0] === "0" ? s : s.replace(/.{76}(?=.)/g, "$&\n")) + (o.w?.[0] === "0" ? "" : "\n"));
      }
    });
  },
  xxd(args, io, sh) {
    const o = opts(args, "pr");
    return eachInput("xxd", o._, io, sh, (t) => {
      if (o.r) {
        const hex = o.p ? t.replace(/\s/g, "") : linesOf(t).map((l) => l.replace(/^[0-9a-f]+: /, "").slice(0, 40).replace(/\s/g, "")).join("");
        return io.out(new TextDecoder().decode(Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16))));
      }
      const b = [...new TextEncoder().encode(t)].map((x) => x.toString(16).padStart(2, "0"));
      if (o.p) return io.out(b.join("").replace(/.{60}(?=.)/g, "$&\n") + "\n");
      for (let i = 0; i < b.length; i += 16) {
        const row = b.slice(i, i + 16);
        io.out(`${i.toString(16).padStart(8, "0")}: ${row.join("").replace(/(....)/g, "$1 ").trim().padEnd(39)}  ${row.map((h) => (h >= "20" && h < "7f" ? String.fromCharCode(parseInt(h, 16)) : ".")).join("")}\n`);
      }
    });
  },
  rev: (args, io, sh) => eachInput("rev", args, io, sh, (t) => io.out(joined(linesOf(t).map((l) => [...l].reverse().join(""))))),
  tac: (args, io, sh) => eachInput("tac", args, io, sh, (t) => io.out(joined(linesOf(t).reverse()))),
  nl: (args, io, sh) => eachInput("nl", opts(args, "", "b")._, io, sh, (t) => io.out(joined(linesOf(t).map((l, i) => `${String(i + 1).padStart(6)}\t${l}`)))),
  paste(args, io, sh) {
    const o = opts(args, "s", "d");
    const d = unescape(o.d?.[0] ?? "\t");
    const cols = [];
    const code = eachInput("paste", o._, io, sh, (t) => cols.push(linesOf(t)));
    if (o.s) io.out(joined(cols.map((c) => c.join(d))));
    else io.out(joined(Array.from({ length: Math.max(0, ...cols.map((c) => c.length)) }, (_, i) => cols.map((c) => c[i] ?? "").join(d))));
    return code;
  },
  seq(args, io) {
    const n = args.map(Number);
    if (!n.length || n.some(Number.isNaN)) throw new Usage("invalid argument");
    const [from, step, to] = n.length === 1 ? [1, 1, n[0]] : n.length === 2 ? [n[0], 1, n[1]] : n;
    if (!step || Math.abs((to - from) / step) > 10_000) throw new Usage("range is too large");
    for (let i = from; step > 0 ? i <= to : i >= to; i += step) io.out(i + "\n");
  },
  sha256sum: (args, io, sh) => eachInput("sha256sum", args, io, sh, (t, f) => io.out(`${sha256(t)}  ${f}\n`)),
  diff(args, io, sh) {
    const o = opts(args, "uqrw");
    const [a, b] = o._.map((f) => linesOf(f === "-" ? io.in : sh.read(f)));
    if (!b) throw new Usage("missing operand");
    // Longest common subsequence, after trimming the common ends.
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let e = 0;
    while (e < a.length - s && e < b.length - s && a.at(-1 - e) === b.at(-1 - e)) e++;
    const x = a.slice(s, a.length - e);
    const y = b.slice(s, b.length - e);
    if (!x.length && !y.length) return 0;
    if (o.q) return io.out(`Files ${o._[0]} and ${o._[1]} differ\n`), 1;
    if (x.length * y.length > 4_000_000) throw new FsError("files are too different");
    const L = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    if (o.u) io.out(`--- ${o._[0]}\n+++ ${o._[1]}\n`);
    for (let i = 0, j = 0; i < x.length || j < y.length; ) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        i++;
        j++;
        continue;
      }
      const [i0, j0] = [i, j];
      while ((i < x.length || j < y.length) && !(i < x.length && j < y.length && x[i] === y[j])) j >= y.length || (i < x.length && L[i + 1][j] >= L[i][j + 1]) ? i++ : j++;
      const r = (from, to) => (to - from <= 1 ? `${s + to}` : `${s + from + 1},${s + to}`);
      const [del, ins] = [x.slice(i0, i), y.slice(j0, j)];
      if (o.u) io.out(`@@ -${s + i0 + 1},${del.length} +${s + j0 + 1},${ins.length} @@\n${joined([...del.map((l) => "-" + l), ...ins.map((l) => "+" + l)])}`);
      else io.out(`${r(i0, i)}${del.length && ins.length ? "c" : del.length ? "d" : "a"}${r(j0, j)}\n${joined(del.map((l) => "< " + l))}${del.length && ins.length ? "---\n" : ""}${joined(ins.map((l) => "> " + l))}`);
    }
    return 1;
  },
  basename: ([p = "", ext = ""], io) => io.out((p.replace(/\/+$/, "").split("/").at(-1) || "/").replace(new RegExp(ext.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"), "") + "\n"),
  dirname: ([p = ""], io) => io.out((p.includes("/") ? p.replace(/\/+[^/]*\/*$/, "") || "/" : ".") + "\n"),
  realpath: (args, io, sh) => args.forEach((p) => (sh.file("get", p), io.out(sh.path(p) + "\n"))),
  env: (args, io, sh) => io.out(joined(Object.entries(sh.env).map(([k, v]) => `${k}=${v}`))),
  printenv: ([k], io, sh) => (k ? (sh.env[k] === undefined ? 1 : io.out(sh.env[k] + "\n")) : COMMANDS.env([], io, sh)),
  export(args, io, sh) {
    for (const a of args) {
      const [k, v] = a.split(/=(.*)/s);
      if (v !== undefined) sh.env[k] = v;
    }
  },
  unset: (args, io, sh) => args.forEach((k) => delete sh.env[k]),
  set: () => 0,
  shift(args, io, sh) {
    sh.args.splice(1, Number(args[0] ?? 1));
  },
  read(args, io, sh) {
    const names = opts(args, "rs", "p")._;
    const src = io.lines ?? { text: io.in };
    if (!src.text) return 1;
    const cut = src.text.indexOf("\n");
    const line = cut < 0 ? src.text : src.text.slice(0, cut);
    src.text = cut < 0 ? "" : src.text.slice(cut + 1);
    const sep = sh.env.IFS;
    const parts = sep === "" ? [line] : sep ? line.split(sep) : line.trim().split(/\s+/);
    const vars = names.length ? names : ["REPLY"];
    vars.forEach((n, i) => (sh.env[n] = i === vars.length - 1 ? parts.slice(i).join(sep || " ") : (parts[i] ?? "")));
  },
  test: (args, io, sh) => (test(args, sh) ? 0 : 1),
  "[": (args, io, sh) => {
    if (args.pop() !== "]") throw new Usage("missing `]'");
    return test(args, sh) ? 0 : 1;
  },
  "[[": (args, io, sh) => {
    if (args.pop() !== "]]") throw new Usage("missing `]]'");
    const at = args.indexOf("=~");
    if (at > 0) return toRegExp(args.slice(at + 1).join(" "), { extended: true }).test(args[at - 1]) ? 0 : 1;
    const eq = args.findIndex((a) => a === "==" || a === "!=" || a === "=");
    if (eq > 0) return globToRegExp(args[eq + 1] ?? "").test(args[eq - 1]) === (args[eq] !== "!=") ? 0 : 1;
    return test(args, sh) ? 0 : 1;
  },
  whoami: (_, io, sh) => io.out(sh.user + "\n"),
  id: (_, io, sh) => io.out(sh.user === "root" ? "uid=0(root) gid=0(root) groups=0(root)\n" : `uid=1000(${sh.user}) gid=1000(${sh.user}) groups=1000(${sh.user})\n`),
  hostname: (_, io, sh) => io.out(sh.host + "\n"),
  uname: ([a], io, sh) => io.out(a ? `Linux ${sh.host} 6.6.0-guide #1 SMP x86_64 GNU/Linux\n` : "Linux\n"),
  date: (_, io, sh) => io.out(new Date(sh.fs.clock).toUTCString() + "\n"),
  uptime: (_, io) => io.out(" 09:00:00 up 3 days,  1 user,  load average: 0.08, 0.03, 0.01\n"),
  sleep: () => 0,
  clear: () => 0,
  ps(args, io, sh) {
    const list = [["root", 1, "/sbin/init"], ...(sh.world.processes ?? []).map((p) => [p.user, p.pid, p.cmd]), [sh.user, 4242, "bash"]];
    io.out("USER       PID COMMAND\n" + joined(list.map(([u, p, c]) => `${u.padEnd(8)} ${String(p).padStart(5)} ${c}`)));
  },
  sudo(args, io, sh) {
    const allowed = sh.world.sudoers ?? [];
    if (args[0] === "-l") {
      if (!allowed.length) return io.err(`Sorry, user ${sh.user} may not run sudo on ${sh.host}.\n`), 1;
      return io.out(`User ${sh.user} may run the following commands on ${sh.host}:\n${allowed.map((c) => `    (root) NOPASSWD: ${c}\n`).join("")}`);
    }
    if (!args.length) throw new Usage("usage: sudo -l | sudo command [arg ...]");
    const full = args[0].includes("/") ? sh.path(args[0]) : sh.env.PATH.split(":").map((d) => `${d}/${args[0]}`).find((p) => allowed.includes(p)) ?? args[0];
    if (!allowed.includes(full)) return io.err(`Sorry, user ${sh.user} is not allowed to execute '${args.join(" ")}' as root on ${sh.host}.\n`), 1;
    const root = sh.fork();
    root.user = "root";
    try {
      return root.exec([full, ...args.slice(1)], io);
    } finally {
      sh.steps = root.steps;
    }
  },
  git,
  source: ([f, ...rest], io, sh) => sh.script(sh.read(f), [f, ...rest], io),
  bash(args, io, sh) {
    if (args[0] === "-c") return sh.script(args[1] ?? "", ["bash", ...args.slice(3)], io);
    while (/^-[ex]+$/.test(args[0] ?? "")) args.shift();
    return args.length ? sh.script(sh.read(args[0]), args, io) : sh.script(io.in, ["bash"], io);
  },
  history: (_, io, sh) => io.out(joined(sh.history.map((h, i) => `${String(i + 1).padStart(5)}  ${h}`))),
  which(args, io, sh) {
    let code = 0;
    for (const a of args) {
      const p = Object.hasOwn(COMMANDS, a) ? `/usr/bin/${a}` : sh.env.PATH.split(":").map((d) => `${d}/${a}`).find((f) => sh.fs.lookup(f, sh.user));
      p ? io.out(p + "\n") : (code = 1);
    }
    return code;
  },
  man: ([c], io) => (c && !Object.hasOwn(COMMANDS, c) ? (io.err(`No manual entry for ${c}\n`), 16) : COMMANDS.help([], io)),
  help: (_, io) => io.out(joined(Object.entries(MANUAL).map(([k, v]) => `${k.padEnd(13)} ${v}`))),
};
COMMANDS.less = COMMANDS.more = COMMANDS.cat;
COMMANDS["."] = COMMANDS.source;
COMMANDS.sh = COMMANDS.bash;
COMMANDS.type = COMMANDS.which;
COMMANDS.command = ([f, ...a], io, sh) => (f === "-v" ? COMMANDS.which(a, io, sh) : sh.exec([f, ...a], io));
