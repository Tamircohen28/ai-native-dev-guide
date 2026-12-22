// A small POSIX-style shell over the in-memory filesystem. It runs entirely in the page: no
// command here can reach the reader's own machine or the network.
//
// Supported: pipes, && || ; !, redirections (> >> < 2> 2>&1 <<EOF <<<), quoting, globs,
// $VAR ${VAR} $? $1 $@ $(...), if/for/while/case, subshells and scripts run as files.

import { Vfs, FsError } from "./vfs.js";
import { COMMANDS } from "./commands.js";

export class ShellError extends Error {}
class Exit extends Error {
  constructor(code) {
    super("exit");
    this.code = code;
  }
}

const MAX_STEPS = 20_000; // stops `while true`
const MAX_OUTPUT = 400_000;

// --- Lexer --------------------------------------------------------------------------
// Tokens: {op: ";"} or {word: [segments]}, a segment being {text, quoted}, {var, quoted}
// or {cmd, quoted}.

const OPS = ["<<<", "<<-", "2>&1", "1>&2", "&>>", "2>>", ">&2", "&&", "||", ";;", ">>", "<<", "2>", "1>", "&>", "|", ";", "&", "<", ">", "(", ")", "\n"];

function matching(src, i) {
  // src[i] is just past "$(": the index of its closing parenthesis.
  let depth = 1;
  let quote = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\" && quote === '"') i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "\\") i++;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  throw new ShellError("syntax error: unexpected end of file (looking for `)')");
}

// Reads a $ expansion at src[i] === "$". Returns [segment, next index].
function dollar(src, i, quoted) {
  if (src[i + 1] === "(") {
    const end = matching(src, i + 2);
    return [{ cmd: src.slice(i + 2, end), quoted }, end + 1];
  }
  let m = /^\$\{([A-Za-z_]\w*|[0-9@#?*])(?::-([^}]*))?\}/.exec(src.slice(i, i + 200));
  if (m) return [{ var: m[1], fallback: m[2], quoted }, i + m[0].length];
  m = /^\$([A-Za-z_]\w*|[0-9@#?*$])/.exec(src.slice(i, i + 200));
  if (m) return [{ var: m[1], quoted }, i + m[0].length];
  return [{ text: "$", quoted }, i + 1];
}

function lex(src) {
  const tokens = [];
  const heredocs = [];
  let word = null;
  let i = 0;
  const seg = (s) => {
    word ||= [];
    const last = word.at(-1);
    if (last && "text" in last && "text" in s && last.quoted === s.quoted) last.text += s.text;
    else word.push(s);
  };
  const flush = () => {
    if (word) tokens.push({ word });
    word = null;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t") {
      flush();
      i++;
    } else if (c === "#" && !word) {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "\\") {
      if (src[i + 1] !== "\n") seg({ text: src[i + 1] ?? "", quoted: true });
      i += 2;
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) throw new ShellError("syntax error: unmatched `''");
      seg({ text: src.slice(i + 1, end), quoted: true });
      i = end + 1;
    } else if (c === '"') {
      seg({ text: "", quoted: true });
      for (i++; ; ) {
        if (i >= src.length) throw new ShellError("syntax error: unmatched `\"'");
        if (src[i] === '"') break;
        if (src[i] === "\\" && '"\\$`\n'.includes(src[i + 1] ?? "")) {
          if (src[i + 1] !== "\n") seg({ text: src[i + 1], quoted: true });
          i += 2;
        } else if (src[i] === "$") {
          const [s, next] = dollar(src, i, true);
          seg(s);
          i = next;
        } else seg({ text: src[i++], quoted: true });
      }
      i++;
    } else if (c === "$") {
      const [s, next] = dollar(src, i, false);
      seg(s);
      i = next;
    } else if (c === "`") {
      const end = src.indexOf("`", i + 1);
      if (end < 0) throw new ShellError("syntax error: unmatched ``'");
      seg({ cmd: src.slice(i + 1, end), quoted: false });
      i = end + 1;
    } else {
      // "2>" is a redirection only when the digit starts a word: `echo a2>f` writes "a2".
      const op = OPS.find((o) => src.startsWith(o, i) && !(word && /^\d/.test(o)));
      if (!op) {
        seg({ text: c, quoted: false });
        i++;
        continue;
      }
      flush();
      i += op.length;
      if (op === "\n" && heredocs.length) {
        for (const h of heredocs.splice(0)) {
          const lines = [];
          for (;;) {
            if (i >= src.length) break;
            let end = src.indexOf("\n", i);
            if (end < 0) end = src.length;
            const line = src.slice(i, end);
            i = end + 1;
            if ((h.strip ? line.trimStart() : line) === h.end) break;
            lines.push(h.strip ? line.replace(/^\t+/, "") : line);
          }
          h.token.word = heredocBody(lines.length ? lines.join("\n") + "\n" : "", h.raw);
        }
      }
      tokens.push({ op });
      if (op === "<<" || op === "<<-") {
        const m = /^[ \t]*(['"]?)([\w.-]+)\1/.exec(src.slice(i));
        if (!m) throw new ShellError("syntax error near `<<'");
        i += m[0].length;
        const token = { word: [] };
        tokens.push(token);
        heredocs.push({ end: m[2], raw: Boolean(m[1]), strip: op === "<<-", token });
      }
    }
  }
  flush();
  return tokens;
}

function heredocBody(text, raw) {
  if (raw) return [{ text, quoted: true }];
  const segs = [];
  let plain = "";
  for (let i = 0; i < text.length; ) {
    if (text[i] === "\\" && "$\\`".includes(text[i + 1] ?? "")) {
      plain += text[i + 1];
      i += 2;
    } else if (text[i] === "$") {
      const [s, next] = dollar(text, i, true);
      segs.push({ text: plain, quoted: true }, s);
      plain = "";
      i = next;
    } else plain += text[i++];
  }
  return [...segs, { text: plain, quoted: true }];
}

// --- Parser -------------------------------------------------------------------------

const REDIRECTS = new Set([">", ">>", "<", "2>", "2>>", "1>", "&>", "&>>", "<<", "<<-", "<<<"]);
const plainWord = (t) => (t?.word?.length === 1 && t.word[0].quoted === false && "text" in t.word[0] ? t.word[0].text : null);

function parse(src) {
  const toks = lex(src);
  let p = 0;
  const peekOp = () => toks[p]?.op;
  const newlines = () => {
    while (peekOp() === "\n") p++;
  };
  const near = () => {
    const t = toks[p];
    return new ShellError(`syntax error near unexpected token \`${!t ? "end of file" : t.op === "\n" ? "newline" : t.op ?? plainWord(t) ?? "word"}'`);
  };
  const expectWord = (w) => {
    if (plainWord(toks[p]) !== w) throw near();
    p++;
  };

  function list(...stop) {
    const items = [];
    for (;;) {
      while (peekOp() === "\n" || (items.length && peekOp() === ";")) p++;
      const t = toks[p];
      if (!t || t.op === ")" || t.op === ";;" || stop.includes(plainWord(t))) return { list: items };
      items.push(andOr());
      if (peekOp() === "&") p++;
      else if (toks[p] && ![";", "\n", ")", ";;"].includes(peekOp())) throw near();
    }
  }
  function andOr() {
    let left = pipeline();
    while (peekOp() === "&&" || peekOp() === "||") {
      const op = toks[p++].op;
      newlines();
      left = { op, left, right: pipeline() };
    }
    return left;
  }
  function pipeline() {
    let not = false;
    if (plainWord(toks[p]) === "!") {
      not = true;
      p++;
    }
    const pipe = [command()];
    while (peekOp() === "|") {
      p++;
      newlines();
      pipe.push(command());
    }
    return { pipe, not };
  }
  function redirects(node) {
    while (toks[p]?.op) {
      const { op } = toks[p];
      if (op === "2>&1" || op === ">&2" || op === "1>&2") node.redirs.push({ op });
      else if (REDIRECTS.has(op)) {
        p++;
        if (!toks[p]?.word) throw near();
        node.redirs.push({ op, target: toks[p].word });
      } else break;
      p++;
    }
    return node;
  }
  function command() {
    if (peekOp() === "(") {
      p++;
      const sub = list();
      if (peekOp() !== ")") throw near();
      p++;
      return redirects({ sub, redirs: [] });
    }
    const kw = plainWord(toks[p]);
    if (kw === "{") {
      p++;
      const group = list("}");
      expectWord("}");
      return redirects({ group, redirs: [] });
    }
    if (kw === "if") {
      const branches = [];
      let otherwise = null;
      do {
        p++;
        const cond = list("then");
        expectWord("then");
        branches.push([cond, list("elif", "else", "fi")]);
      } while (plainWord(toks[p]) === "elif");
      if (plainWord(toks[p]) === "else") {
        p++;
        otherwise = list("fi");
      }
      expectWord("fi");
      return redirects({ branches, otherwise, redirs: [] });
    }
    if (kw === "while" || kw === "until") {
      p++;
      const cond = list("do");
      expectWord("do");
      const body = list("done");
      expectWord("done");
      return redirects({ loop: cond, until: kw === "until", body, redirs: [] });
    }
    if (kw === "for") {
      p++;
      const name = plainWord(toks[p++]);
      if (!/^[A-Za-z_]\w*$/.test(name ?? "")) throw new ShellError("syntax error: bad for loop variable");
      let words = null;
      newlines();
      if (plainWord(toks[p]) === "in") {
        p++;
        words = [];
        while (toks[p]?.word) words.push(toks[p++].word);
      }
      while (peekOp() === ";" || peekOp() === "\n") p++;
      expectWord("do");
      const body = list("done");
      expectWord("done");
      return redirects({ each: name, words, body, redirs: [] });
    }
    if (kw === "case") {
      p++;
      const subject = toks[p++]?.word;
      newlines();
      expectWord("in");
      const arms = [];
      for (newlines(); plainWord(toks[p]) !== "esac"; newlines()) {
        if (peekOp() === "(") p++;
        const patterns = [];
        for (;;) {
          if (!toks[p]?.word) throw near();
          patterns.push(toks[p++].word);
          if (peekOp() !== "|") break;
          p++;
        }
        if (peekOp() !== ")") throw near();
        p++;
        arms.push([patterns, list("esac")]);
        if (peekOp() === ";;") p++;
      }
      p++;
      return redirects({ subject, arms, redirs: [] });
    }
    const node = { words: [], redirs: [] };
    for (;;) {
      redirects(node);
      if (!toks[p]?.word) break;
      node.words.push(toks[p++].word);
    }
    if (!node.words.length && !node.redirs.length) throw near();
    return node;
  }

  const tree = list();
  if (p < toks.length) throw near();
  return tree;
}

// --- Globs --------------------------------------------------------------------------

const reEscape = (c) => c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

export function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "\\" && i + 1 < glob.length) out += reEscape(glob[++i]);
    else if (c === "*") out += "[^]*";
    else if (c === "?") out += "[^]";
    else if (c === "[" && glob.indexOf("]", i + 2) > 0) {
      const end = glob.indexOf("]", i + 2);
      out += "[" + glob.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\") + "]";
      i = end;
    } else out += reEscape(c);
  }
  try {
    return new RegExp(`^${out}$`);
  } catch {
    return new RegExp(`^${[...glob].map(reEscape).join("")}$`); // a bad range such as [z-a] is plain text
  }
}

// --- Shell --------------------------------------------------------------------------

export class Shell {
  constructor({ fs, user = "player", host = "guide", cwd = `/home/${user}`, env = {}, world = {} }) {
    this.fs = fs;
    this.user = user;
    this.host = host;
    this.cwd = cwd;
    this.world = world; // per-challenge extras: sudoers, processes, git history
    this.env = { HOME: cwd, USER: user, SHELL: "/bin/bash", PATH: "/usr/local/bin:/usr/bin:/bin", PWD: cwd, LANG: "C.UTF-8", TERM: "xterm-256color", ...env };
    this.args = ["bash"];
    this.status = 0;
    this.history = [];
    this.steps = 0;
    this.depth = 0;
  }

  // A second session on the same machine: shares the files, not the directory or variables.
  fork() {
    const sh = new Shell({ fs: this.fs, user: this.user, host: this.host, cwd: this.cwd, world: this.world });
    sh.env = { ...this.env };
    sh.args = this.args.slice();
    sh.history = this.history;
    sh.status = this.status;
    sh.steps = this.steps;
    sh.depth = this.depth;
    sh.stdin = this.stdin;
    return sh;
  }

  path(p) {
    return Vfs.normalize(p, this.cwd);
  }

  // Errors name the path as typed, the way real tools do.
  file(op, p, ...rest) {
    try {
      return this.fs[op](this.path(p), ...rest, this.user);
    } catch (e) {
      if (e instanceof FsError) throw new FsError(`${p}: ${e.message.replace(/^.*: /, "")}`);
      throw e;
    }
  }
  read(p) {
    return this.file("read", p);
  }
  write(p, text, append = false) {
    try {
      return this.fs.write(this.path(p), text, this.user, append);
    } catch (e) {
      if (e instanceof FsError) throw new FsError(`${p}: ${e.message.replace(/^.*: /, "")}`);
      throw e;
    }
  }

  // Runs one command line. Returns {out, code}; stdout and stderr come interleaved in `out`,
  // as a terminal shows them.
  run(line) {
    this.steps = 0;
    this.depth = 0;
    this.fs.clock += 1000;
    const io = { in: "", tty: true, chunks: [], size: 0 };
    io.out = io.err = (s) => this.#emit(io, s);
    try {
      this.status = this.#exec(parse(line), io);
    } catch (e) {
      if (e instanceof Exit) {
        this.status = e.code;
        io.exit = true;
      } else if (e instanceof ShellError) {
        io.chunks.push(`bash: ${e.message}\n`);
        this.status = 2;
      } else if (e instanceof RangeError) {
        io.chunks.push("bash: too much recursion\n");
        this.status = 2;
      } else {
        // A bug in a simulated command. Report it like any failure: an agent's tool call must
        // always get a result, or the API refuses the rest of its conversation.
        console.error(e);
        io.chunks.push(`bash: this machine cannot run that: ${e.message}\n`);
        this.status = 2;
      }
    }
    return { out: io.chunks.join(""), code: this.status, exit: Boolean(io.exit) };
  }

  #emit(io, s) {
    io.size += s.length;
    if (io.size > MAX_OUTPUT) throw new ShellError("output limit reached, command stopped");
    io.chunks.push(s);
  }

  #tick() {
    if (++this.steps > MAX_STEPS) throw new ShellError("command stopped: it ran for too long");
  }

  #exec(node, io) {
    this.#tick();
    if (node.list) {
      let code = 0;
      for (const item of node.list) code = this.status = this.#exec(item, io);
      return code;
    }
    if (node.op) {
      const code = (this.status = this.#exec(node.left, io));
      return (code === 0) === (node.op === "&&") ? this.#exec(node.right, io) : code;
    }
    const { pipe, not } = node;
    let input = io.in;
    let code = 0;
    pipe.forEach((cmd, i) => {
      const last = i === pipe.length - 1;
      const chunks = { chunks: [], size: 0 };
      // Each stage of a pipeline is its own process: `cd x | y` does not move this shell.
      const sh = pipe.length > 1 ? this.fork() : this;
      const stage = { in: input, lines: i === 0 ? io.lines : undefined, tty: i === 0 && io.tty, err: io.err, out: last ? io.out : (s) => this.#emit(chunks, s) };
      try {
        code = sh.#command(cmd, stage);
      } catch (e) {
        if (sh === this || !(e instanceof Exit)) throw e;
        code = e.code;
      }
      this.steps = sh.steps;
      input = chunks.chunks.join("");
    });
    return not ? Number(code === 0) : code;
  }

  #command(node, outer) {
    this.#tick();
    const io = { ...outer };
    this.stdin = io.in; // what $(...) in this command's words reads
    const flush = [];
    try {
      for (const r of node.redirs) {
        if (r.op === "2>&1") io.err = io.out;
        else if (r.op === ">&2" || r.op === "1>&2") io.out = io.err;
        else if (r.op === "<<" || r.op === "<<-") [io.in, io.tty] = [this.#text(r.target), false];
        else if (r.op === "<<<") [io.in, io.tty] = [this.#text(r.target) + "\n", false];
        else {
          const target = this.#text(r.target);
          if (r.op === "<") [io.in, io.tty] = [this.read(target), false];
          else {
            const sink = { chunks: [], size: 0 };
            let write = (s) => this.#emit(sink, s);
            if (target === "/dev/null") write = () => {};
            else if (target === "/dev/stderr") write = io.err;
            else if (target === "/dev/stdout") write = io.out;
            else {
              // Open (and truncate) first, as a real shell does, then write when the command ends.
              this.write(target, "", r.op.endsWith(">>"));
              flush.push(() => this.write(target, sink.chunks.join(""), true));
            }
            if (r.op.startsWith("2")) io.err = write;
            else if (r.op.startsWith("&")) io.out = io.err = write;
            else io.out = write;
          }
        }
      }
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      outer.err(`bash: ${e.message}\n`);
      return 1;
    }
    try {
      return this.#dispatch(node, io);
    } finally {
      for (const f of flush) f();
    }
  }

  #dispatch(node, io) {
    if (node.sub) {
      const sh = this.fork();
      try {
        return sh.#exec(node.sub, io);
      } catch (e) {
        if (e instanceof Exit) return e.code;
        throw e;
      } finally {
        this.steps = sh.steps;
      }
    }
    if (node.group) return this.#exec(node.group, io);
    if (node.branches) {
      for (const [cond, body] of node.branches) if (this.#exec(cond, io) === 0) return this.#exec(body, io);
      return node.otherwise ? this.#exec(node.otherwise, io) : 0;
    }
    if (node.loop) {
      let code = 0;
      // One stream for the whole loop, so `while read` takes the next line each time round.
      const stream = { ...io, lines: { text: io.in } };
      while ((this.#exec(node.loop, stream) === 0) !== node.until) code = this.#exec(node.body, stream);
      return code;
    }
    if (node.each) {
      let code = 0;
      for (const v of node.words ? node.words.flatMap((w) => this.#expand(w)) : this.args.slice(1)) {
        this.env[node.each] = v;
        code = this.#exec(node.body, io);
      }
      return code;
    }
    if (node.arms) {
      const subject = this.#text(node.subject);
      for (const [patterns, body] of node.arms) {
        if (patterns.some((w) => globToRegExp(this.#text(w, true)).test(subject))) return this.#exec(body, io);
      }
      return 0;
    }

    // Leading NAME=value words are assignments.
    const words = node.words.slice();
    const assigns = [];
    while (words.length) {
      const first = words[0][0];
      const m = first && !first.quoted && /^([A-Za-z_]\w*)=/.exec(first.text ?? "");
      if (!m) break;
      const [head, ...rest] = words.shift();
      assigns.push([m[1], this.#text([{ text: head.text.slice(m[0].length), quoted: false }, ...rest])]);
    }
    const argv = words.flatMap((w) => this.#expand(w));
    if (!argv.length) {
      for (const [k, v] of assigns) this.env[k] = v;
      return 0;
    }
    const saved = assigns.map(([k]) => [k, this.env[k]]);
    for (const [k, v] of assigns) this.env[k] = v;
    try {
      return this.exec(argv, io);
    } finally {
      for (const [k, v] of saved) v === undefined ? delete this.env[k] : (this.env[k] = v);
    }
  }

  // Runs argv: a built-in command, a file with a path, or a file found on PATH.
  exec(argv, io) {
    this.#tick();
    const [name, ...args] = argv;
    if (name === "exit") throw new Exit(Number(args[0] ?? this.status) & 255);
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
    try {
      if (command) return command(args, io, this) ?? 0;
      let file = null;
      if (name.includes("/")) file = this.file("get", name);
      else {
        for (const dir of (this.env.PATH ?? "").split(":")) {
          file ||= this.fs.lookup(`${dir}/${name}`, this.user);
        }
        if (!file) {
          io.err(`bash: ${name}: command not found\n`);
          return 127;
        }
      }
      if (file.type === "d") io.err(`bash: ${name}: Is a directory\n`);
      else if (!this.fs.can(file, this.user, 1)) io.err(`bash: ${name}: Permission denied\n`);
      else return file.run ? (file.run(args, io, this) ?? 0) : this.script(file.content, argv, io);
      return 126;
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      io.err(`${command ? name : "bash"}: ${e.message}\n`);
      return command ? 1 : 127;
    }
  }

  script(text, argv, io) {
    if (this.depth > 20) throw new ShellError("too much recursion");
    const sh = this.fork();
    sh.args = argv;
    sh.depth++;
    try {
      return sh.#exec(parse(text), io);
    } catch (e) {
      if (e instanceof Exit) return e.code;
      throw e;
    } finally {
      this.steps = sh.steps;
    }
  }

  #segment(s) {
    if ("text" in s) return s.text;
    if ("cmd" in s) {
      const sink = { chunks: [], size: 0 };
      const sh = this.fork();
      const io = { in: this.stdin ?? "", tty: false, out: (t) => this.#emit(sink, t), err: () => {} };
      try {
        this.status = sh.#exec(parse(s.cmd), io);
      } catch (e) {
        if (!(e instanceof Exit)) throw e;
        this.status = e.code;
      } finally {
        this.steps = sh.steps;
      }
      return sink.chunks.join("").replace(/\n+$/, "");
    }
    const special = { "?": String(this.status), "#": String(this.args.length - 1), $: "4242", "@": this.args.slice(1).join(" "), "*": this.args.slice(1).join(" ") };
    const v = special[s.var] ?? (/^\d$/.test(s.var) ? this.args[s.var] : this.env[s.var]);
    return v || (s.fallback ?? "");
  }

  // A word as a single string, without splitting. With `pattern`, quoted glob characters are escaped.
  #text(word, pattern = false) {
    return word
      .map((s, i) => {
        let t = this.#segment(s);
        if (i === 0 && !s.quoted && "text" in s) t = this.#tilde(t);
        return pattern && s.quoted ? t.replace(/[\\*?[\]]/g, "\\$&") : t;
      })
      .join("");
  }
  #tilde(t) {
    return t.replace(/^~(?=\/|$)/, this.env.HOME);
  }

  // A word as arguments: expansions split on whitespace, then unquoted globs match files.
  #expand(word) {
    const fields = [];
    let cur = null; // {text, glob}: glob keeps quoted glob characters escaped
    const add = (text, quoted) => {
      cur ||= { text: "", glob: "", magic: false };
      cur.text += text;
      cur.glob += quoted ? text.replace(/[\\*?[\]]/g, "\\$&") : text.replace(/\\/g, "\\\\");
      if (!quoted && /[*?[]/.test(text)) cur.magic = true;
    };
    word.forEach((s, i) => {
      if (s.var === "@" && s.quoted) {
        this.args.slice(1).forEach((a, k) => {
          if (k) {
            fields.push(cur);
            cur = null;
          }
          add(a, true);
        });
        return;
      }
      let text = this.#segment(s);
      if (s.quoted) return add(text, true);
      if ("text" in s) return add(i === 0 ? this.#tilde(text) : text, false);
      const parts = text.split(/[ \t\n]+/);
      parts.forEach((part, k) => {
        if (k && cur) {
          fields.push(cur);
          cur = null;
        }
        if (part) add(part, false);
      });
    });
    if (cur) fields.push(cur);
    return fields.flatMap((f) => {
      if (!f.magic) return [f.text];
      const hits = this.glob(f.glob);
      return hits.length ? hits : [f.text];
    });
  }

  glob(pattern) {
    const abs = pattern.startsWith("/");
    let found = [abs ? "/" : ""];
    for (const part of pattern.split("/").filter(Boolean)) {
      const next = [];
      for (const base of found) {
        const join = (n) => (base === "" || base === "/" ? base + n : `${base}/${n}`);
        try {
          if (!/[*?[]/.test(part.replace(/\\./g, ""))) {
            const name = part.replace(/\\(.)/g, "$1");
            if (this.fs.lookup(this.path(join(name)), this.user)) next.push(join(name));
          } else {
            const re = globToRegExp(part);
            for (const n of this.fs.list(this.path(base || "."), this.user)) {
              if (re.test(n) && (part.startsWith(".") || !n.startsWith("."))) next.push(join(n));
            }
          }
        } catch (e) {
          if (!(e instanceof FsError)) throw e;
        }
      }
      found = next;
    }
    return found;
  }

  // Tab completion for the last word of a line. Returns the candidates as full words.
  complete(line) {
    const word = /[^\s|;&<>()'"]*$/.exec(line)[0];
    const before = line.slice(0, line.length - word.length);
    const atCommand = /(^|[|;&(]|\bsudo)\s*$/.test(before) && !word.includes("/");
    if (atCommand) return Object.keys(COMMANDS).concat("exit", "claude", "nano").filter((c) => c.startsWith(word)).sort();
    const cut = word.lastIndexOf("/") + 1;
    const dir = word.slice(0, cut);
    try {
      return this.fs
        .list(this.path(this.#tilde(dir) || "."), this.user)
        .filter((n) => n.startsWith(word.slice(cut)) && (word[cut] === "." || !n.startsWith(".")))
        .map((n) => dir + n + (this.fs.lookup(this.path(this.#tilde(dir) + n), this.user)?.type === "d" ? "/" : ""));
    } catch {
      return [];
    }
  }

  prompt() {
    const home = this.env.HOME;
    const dir = this.cwd === home ? "~" : this.cwd.startsWith(home + "/") ? "~" + this.cwd.slice(home.length) : this.cwd;
    return { who: `${this.user}@${this.host}`, dir };
  }
}
