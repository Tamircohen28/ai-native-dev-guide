// A compact awk: patterns and ranges of one, BEGIN/END, fields, arrays, print/printf,
// if/while/for, and the common string functions. Interpreted, not compiled: the page's
// content security policy forbids eval.

import { FsError } from "./vfs.js";
import { sprintf, toRegExp } from "./commands.js";

const TOKEN = /\s*(?:(#[^\n]*)|(\n|;)|("(?:[^"\\]|\\.)*")|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_]\w*)|(\+\+|--|\+=|-=|\*=|\/=|%=|==|!=|<=|>=|&&|\|\||!~|[-+*/%^!<>=~?:,(){}[\]$]))/y;

function lex(src) {
  const toks = [];
  let i = 0;
  while (/\S/.test(src.slice(i)) || src.slice(i).includes("\n")) {
    const prev = toks.at(-1);
    const m0 = /^[ \t]*\//.exec(src.slice(i));
    // A slash starts a regex unless the previous token was a value.
    if (m0 && !(prev && (["num", "str", "name"].includes(prev.t) || prev.v === ")" || prev.v === "]" || prev.v === "$"))) {
      const m = /^[ \t]*\/((?:[^/\\\n]|\\.)*)\//.exec(src.slice(i));
      if (!m) throw new FsError("syntax error: unterminated regular expression");
      toks.push({ t: "re", v: toRegExp(m[1].replace(/\\\//g, "/"), { extended: true }) });
      i += m[0].length;
      continue;
    }
    TOKEN.lastIndex = i;
    // Newlines matter, so \s* must not swallow them.
    const ws = /^[ \t\r]*(?:\\\n[ \t]*)*/.exec(src.slice(i))[0].length;
    if (src[i + ws] === "\n") {
      toks.push({ t: "sep", v: "\n" });
      i += ws + 1;
      continue;
    }
    TOKEN.lastIndex = i + ws;
    const m = TOKEN.exec(src);
    if (!m) {
      if (i + ws >= src.length) break;
      throw new FsError(`syntax error at ${src.slice(i + ws, i + ws + 10)}`);
    }
    i = TOKEN.lastIndex;
    if (m[1]) continue;
    if (m[2]) toks.push({ t: "sep", v: m[2] });
    else if (m[3]) toks.push({ t: "str", v: m[3].slice(1, -1).replace(/\\(.)/g, (_, c) => ({ n: "\n", t: "\t", "\\": "\\", '"': '"', "/": "/" })[c] ?? "\\" + c) });
    else if (m[4]) toks.push({ t: "num", v: Number(m[4]) });
    else if (m[5]) toks.push({ t: "name", v: m[5], call: src[i] === "(" });
    else toks.push({ t: "op", v: m[6] });
  }
  return toks;
}

const KEYWORDS = new Set(["in", "if", "else", "while", "for", "do", "print", "printf", "next", "exit", "break", "continue", "delete"]);

function parse(src) {
  const toks = lex(src);
  let p = 0;
  const is = (v) => toks[p] && toks[p].t !== "str" && toks[p].v === v;
  const eat = (v) => is(v) && (p++, true);
  const need = (v) => {
    if (!eat(v)) throw new FsError(`syntax error near ${toks[p] ? JSON.stringify(String(toks[p].v)) : "end of program"}`);
  };
  const seps = () => {
    while (toks[p]?.t === "sep") p++;
  };
  const nl = () => {
    while (is("\n")) p++;
  };
  let noIn = false;
  let noGt = false;

  const expr = () => {
    const c = or();
    if (eat("?")) {
      const a = expr();
      need(":");
      return ["cond", c, a, expr()];
    }
    if (["var", "index", "field"].includes(c[0])) for (const op of ["=", "+=", "-=", "*=", "/=", "%="]) if (eat(op)) return ["set", op[0], c, expr()];
    return c;
  };
  const chain = (next, ...ops) => () => {
    let l = next();
    for (let op; (op = ops.find(is)); ) {
      p++;
      nl();
      l = ["bin", op, l, next()];
    }
    return l;
  };
  const unary = () => {
    if (eat("!")) return ["not", unary()];
    if (eat("-")) return ["bin", "-", ["num", 0], unary()];
    if (eat("+")) return ["bin", "+", ["num", 0], unary()];
    return power();
  };
  const power = () => {
    const l = postfix();
    return eat("^") ? ["bin", "^", l, unary()] : l;
  };
  const postfix = () => {
    for (const op of ["++", "--"]) if (eat(op)) return ["inc", op, postfix(), true];
    const e = primary();
    for (const op of ["++", "--"]) if (["var", "index", "field"].includes(e[0]) && eat(op)) return ["inc", op, e, false];
    return e;
  };
  const args = (end) => {
    const list = [];
    nl();
    while (!is(end)) {
      list.push(expr());
      nl();
      if (!eat(",")) break;
      nl();
    }
    need(end);
    return list;
  };
  const primary = () => {
    const t = toks[p++];
    if (!t) throw new FsError("syntax error: unexpected end of program");
    if (t.t === "num" || t.t === "str" || t.t === "re") return [t.t, t.v];
    if (t.v === "$") return ["field", eat("++") ? ["inc", "++", primary(), true] : primary()];
    if (t.v === "(") {
      const [a, b] = [noIn, noGt];
      noIn = noGt = false;
      const list = args(")");
      [noIn, noGt] = [a, b];
      return list.length === 1 ? list[0] : ["group", list];
    }
    if (t.t === "name" && !KEYWORDS.has(t.v)) {
      if (t.call || (t.v !== "length" && Object.hasOwn(FUNCTIONS, t.v) && is("("))) {
        need("(");
        const [a, b] = [noIn, noGt];
        noIn = noGt = false;
        const list = args(")");
        [noIn, noGt] = [a, b];
        if (!Object.hasOwn(FUNCTIONS, t.v)) throw new FsError(`function ${t.v} is not defined`);
        return ["call", t.v, list];
      }
      if (t.v === "length") return ["call", "length", []];
      if (eat("[")) return ["index", t.v, args("]")];
      return ["var", t.v];
    }
    p--;
    return need("an expression");
  };
  const mul = chain(unary, "*", "/", "%");
  const add = chain(mul, "+", "-");
  const startsValue = () => {
    const t = toks[p];
    return t && (["num", "str"].includes(t.t) || (t.t === "name" && !KEYWORDS.has(t.v)) || ["$", "(", "!", "++", "--"].includes(t.v)) && !(t.t === "op" && t.v === "!");
  };
  const concat = () => {
    let l = add();
    while (startsValue()) l = ["cat", l, add()];
    return l;
  };
  const compare = () => {
    const l = concat();
    for (const op of ["<=", ">=", "==", "!=", "<", ">"]) if (!(op === ">" && noGt) && eat(op)) return ["bin", op, l, concat()];
    return l;
  };
  const match = () => {
    let l = compare();
    for (;;) {
      if (eat("~")) l = ["match", l, compare(), true];
      else if (eat("!~")) l = ["match", l, compare(), false];
      else if (!noIn && is("in")) {
        p++;
        l = ["in", l[0] === "group" ? l[1] : [l], toks[p++].v];
      } else return l;
    }
  };
  const and = chain(match, "&&");
  const or = chain(and, "||");

  const simple = () => {
    if (is("print") || is("printf")) {
      const kind = toks[p++].v;
      noGt = true;
      let list = [];
      if (toks[p] && toks[p].t !== "sep" && !is("}")) {
        do list.push(expr());
        while (eat(","));
        if (list.length === 1 && list[0][0] === "group") list = list[0][1];
      }
      noGt = false;
      return [kind, list];
    }
    if (eat("delete")) {
      const name = toks[p++].v;
      return ["delete", name, eat("[") ? args("]") : null];
    }
    return ["expr", expr()];
  };
  const statement = () => {
    nl();
    if (is("{")) return block();
    if (eat(";")) return ["block", []];
    if (eat("if")) {
      need("(");
      const c = expr();
      need(")");
      const a = statement();
      const back = p;
      seps();
      if (eat("else")) return ["if", c, a, statement()];
      p = back;
      return ["if", c, a, null];
    }
    if (eat("while")) {
      need("(");
      const c = expr();
      need(")");
      return ["for", null, c, null, statement()];
    }
    if (eat("for")) {
      need("(");
      if (toks[p]?.t === "name" && toks[p + 1]?.v === "in" && toks[p + 3]?.v === ")") {
        const [v, , arr] = toks.slice(p, p + 3);
        p += 4;
        return ["forin", v.v, arr.v, statement()];
      }
      const init = is(";") ? null : simple();
      need(";");
      const c = is(";") ? null : expr();
      need(";");
      const step = is(")") ? null : simple();
      need(")");
      return ["for", init, c, step, statement()];
    }
    let s;
    if (is("next") || is("break") || is("continue")) s = [toks[p++].v];
    else if (eat("exit")) s = ["exit", toks[p] && toks[p].t !== "sep" && !is("}") ? expr() : null];
    else s = simple();
    if (!is("}") && toks[p] && toks[p].t !== "sep") need("; or a new line");
    if (toks[p]?.t === "sep") p++;
    return s;
  };
  const block = () => {
    need("{");
    const list = [];
    for (seps(); !is("}"); seps()) {
      if (!toks[p]) need("}");
      list.push(statement());
    }
    p++;
    return ["block", list];
  };

  const rules = [];
  for (seps(); toks[p]; seps()) {
    const r = { when: null, body: null };
    if (is("BEGIN") || is("END")) r.when = toks[p++].v;
    else if (!is("{")) {
      r.when = expr();
      if (eat(",")) r.until = expr();
    }
    r.body = is("{") ? block() : ["block", [["print", []]]];
    rules.push(r);
  }
  return rules;
}

const str = (v) => (typeof v === "number" ? (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(6)))) : (v ?? ""));
const num = (v) => (typeof v === "number" ? v : parseFloat(/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(v ?? "")?.[0] ?? 0));
const numeric = (v) => typeof v === "number" || v === undefined || (v instanceof Field && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(v));
class Field extends String {} // input text: compares as a number when it looks like one

const splitter = (s, fs) => {
  if (s === "") return [];
  if (fs === " ") return s.trim() ? s.trim().split(/\s+/) : [];
  return s.split(fs.length === 1 ? fs : toRegExp(fs, { extended: true }));
};

const FUNCTIONS = {
  length: (e, a) => (a.length ? (a[0][0] === "var" && e.arrays.has(a[0][1]) ? e.arrays.get(a[0][1]).size : str(e.val(a[0])).toString().length) : e.line().length),
  substr(e, a) {
    const s = String(str(e.val(a[0])));
    const from = Math.round(num(e.val(a[1])));
    const to = a[2] ? from + Math.round(num(e.val(a[2]))) : Infinity;
    return s.slice(Math.max(0, from - 1), Math.max(0, to - 1));
  },
  index: (e, a) => String(str(e.val(a[0]))).indexOf(String(str(e.val(a[1])))) + 1,
  split(e, a) {
    const parts = splitter(String(str(e.val(a[0]))), a[2] ? (a[2][0] === "re" ? a[2][1].source : String(str(e.val(a[2])))) : e.vars.FS);
    e.arrays.set(a[1][1], new Map(parts.map((x, i) => [String(i + 1), new Field(x)])));
    return parts.length;
  },
  tolower: (e, a) => String(str(e.val(a[0]))).toLowerCase(),
  toupper: (e, a) => String(str(e.val(a[0]))).toUpperCase(),
  int: (e, a) => Math.trunc(num(e.val(a[0]))),
  sqrt: (e, a) => Math.sqrt(num(e.val(a[0]))),
  sprintf: (e, a) => sprintf(String(str(e.val(a[0]))), a.slice(1).map((x) => str(e.val(x)))),
  match(e, a) {
    const m = e.regex(a[1]).exec(String(str(e.val(a[0]))));
    e.vars.RSTART = m ? m.index + 1 : 0;
    e.vars.RLENGTH = m ? m[0].length : -1;
    return e.vars.RSTART;
  },
  sub: (e, a) => e.replace(a, ""),
  gsub: (e, a) => e.replace(a, "g"),
};

export function awk(program, { fs, vars, inputs, out, tick }) {
  const rules = parse(program);
  const signal = (kind, code) => Object.assign(new Error(kind), { awk: kind, code });
  let record = [""];
  const e = {
    vars: { FS: fs ?? " ", OFS: " ", ORS: "\n", NR: 0, FNR: 0, FILENAME: "", ...Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, new Field(v)])) },
    arrays: new Map(),
    line: () => record[0],
    regex: (n) => (n[0] === "re" ? n[1] : toRegExp(String(str(e.val(n))), { extended: true })),
    array(name) {
      if (!e.arrays.has(name)) e.arrays.set(name, new Map());
      return e.arrays.get(name);
    },
    key: (list) => list.map((x) => String(str(e.val(x)))).join("\x1c"),
    replace(a, flag) {
      const where = a[2] ?? ["field", ["num", 0]];
      let n = 0;
      const re = new RegExp(e.regex(a[0]).source, flag);
      const to = String(str(e.val(a[1])));
      const res = String(str(e.val(where))).replace(re, (m) => {
        n++;
        return to.replace(/\\&|&/g, (x) => (x === "&" ? m : "&"));
      });
      if (n) e.assign(where, res);
      return n;
    },
    assign(to, v) {
      if (to[0] === "var") {
        if (to[1] === "NF") {
          record.length = num(v) + 1;
          for (let i = 1; i < record.length; i++) record[i] ??= "";
          record[0] = record.slice(1).join(e.vars.OFS);
        } else e.vars[to[1]] = v;
      } else if (to[0] === "index") e.array(to[1]).set(e.key(to[2]), v);
      else {
        const i = num(e.val(to[1]));
        if (i === 0) setRecord(String(str(v)));
        else {
          for (let k = record.length; k < i; k++) record[k] = "";
          record[i] = String(str(v));
          record[0] = record.slice(1).join(e.vars.OFS);
        }
      }
      return v;
    },
    val(n) {
      switch (n[0]) {
        case "num":
        case "str":
          return n[1];
        case "re":
          return Number(n[1].test(record[0]));
        case "var":
          return n[1] === "NF" ? record.length - 1 : e.vars[n[1]];
        case "field": {
          const v = record[num(e.val(n[1]))];
          return v === undefined ? undefined : new Field(v);
        }
        case "index": {
          const [arr, k] = [e.array(n[1]), e.key(n[2])];
          if (!arr.has(k)) arr.set(k, undefined);
          return arr.get(k);
        }
        case "group":
          return e.key(n[1]);
        case "in":
          return Number(e.array(n[2]).has(e.key(n[1])));
        case "not":
          return Number(!truth(e.val(n[1])));
        case "cat":
          return String(str(e.val(n[1]))) + String(str(e.val(n[2])));
        case "cond":
          return e.val(truth(e.val(n[1])) ? n[2] : n[3]);
        case "match":
          return Number(e.regex(n[2]).test(String(str(e.val(n[1])))) === n[3]);
        case "call":
          return FUNCTIONS[n[1]](e, n[2]);
        case "set":
          return e.assign(n[2], n[1] === "=" ? e.val(n[3]) : arith(n[1], num(e.val(n[2])), num(e.val(n[3]))));
        case "inc": {
          const old = num(e.val(n[2]));
          const now = old + (n[1] === "++" ? 1 : -1);
          e.assign(n[2], now);
          return n[3] ? now : old;
        }
        case "bin": {
          const [, op, l, r] = n;
          if (op === "&&") return Number(truth(e.val(l)) && truth(e.val(r)));
          if (op === "||") return Number(truth(e.val(l)) || truth(e.val(r)));
          const [a, b] = [e.val(l), e.val(r)];
          if (/[<>=!]/.test(op)) {
            const [x, y] = numeric(a) && numeric(b) ? [num(a), num(b)] : [String(str(a)), String(str(b))];
            return Number(op === "<" ? x < y : op === ">" ? x > y : op === "<=" ? x <= y : op === ">=" ? x >= y : op === "==" ? x === y : x !== y);
          }
          return arith(op, num(a), num(b));
        }
      }
    },
  };
  const truth = (v) => (numeric(v) ? num(v) !== 0 : String(v) !== "");
  const arith = (op, a, b) => {
    if ((op === "/" || op === "%") && b === 0) throw new FsError("division by zero");
    return op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "/" ? a / b : op === "%" ? a % b : a ** b;
  };
  const setRecord = (line) => (record = [line, ...splitter(line, String(e.vars.FS))]);

  const loop = (body) => {
    tick();
    try {
      run(body);
    } catch (x) {
      if (x.awk === "break") return false;
      if (x.awk !== "continue") throw x;
    }
    return true;
  };
  const run = (s) => {
    switch (s[0]) {
      case "block":
        return s[1].forEach(run);
      case "expr":
        return void e.val(s[1]);
      case "print":
        return out((s[1].length ? s[1].map((x) => String(str(e.val(x)))).join(e.vars.OFS) : record[0]) + e.vars.ORS);
      case "printf":
        return out(sprintf(String(str(e.val(s[1][0] ?? ["str", ""]))), s[1].slice(1).map((x) => str(e.val(x)))));
      case "delete":
        return void (s[2] ? e.array(s[1]).delete(e.key(s[2])) : e.array(s[1]).clear());
      case "if":
        return truth(e.val(s[1])) ? run(s[2]) : s[3] && run(s[3]);
      case "for":
        if (s[1]) run(s[1]);
        while ((!s[2] || truth(e.val(s[2]))) && loop(s[4])) if (s[3]) run(s[3]);
        return;
      case "forin":
        for (const k of [...e.array(s[2]).keys()]) {
          e.vars[s[1]] = new Field(k);
          if (!loop(s[3])) break;
        }
        return;
      case "exit":
        throw signal("exit", s[1] ? num(e.val(s[1])) : 0);
      default:
        throw signal(s[0]);
    }
  };

  let code = 0;
  const phase = (fn) => {
    try {
      fn();
      return true;
    } catch (x) {
      if (x.awk !== "exit") throw x;
      code = x.code;
      return false;
    }
  };
  let going = phase(() => rules.filter((r) => r.when === "BEGIN").forEach((r) => run(r.body)));
  const main = rules.filter((r) => typeof r.when !== "string");
  if (going && rules.some((r) => r.when !== "BEGIN")) {
    going = phase(() => {
      for (const [name, lines] of inputs) {
        e.vars.FILENAME = name;
        e.vars.FNR = 0;
        for (const line of lines) {
          e.vars.NR++;
          e.vars.FNR++;
          setRecord(line);
          try {
            for (const r of main) {
              let on = r.active || !r.when || truth(e.val(r.when));
              if (r.until && on) r.active = !truth(e.val(r.until));
              if (on) run(r.body);
            }
          } catch (x) {
            if (x.awk !== "next") throw x;
          }
        }
      }
    });
    phase(() => rules.filter((r) => r.when === "END").forEach((r) => run(r.body)));
  }
  return code;
}
