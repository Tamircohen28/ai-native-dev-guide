#!/usr/bin/env node
// Tests for the book site's CTF: the shell behaves like a shell, every challenge can be
// solved with commands a player can type, and the browser and database agree on the scoring.
// Spoilers below. Run: make test-site

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { boot, byId, CHALLENGES, flagFor, pointsFor } from "../../site/js/ctf/challenges.js";
import { sha256 } from "../../site/js/ctf/sha256.js";
import { Shell } from "../../site/js/ctf/shell.js";
import { Vfs } from "../../site/js/ctf/vfs.js";

test("sha256 matches the reference implementation", () => {
  for (const s of ["", "abc", "é✓", "x".repeat(55), "x".repeat(56), "x".repeat(64), "y".repeat(1000)]) {
    assert.equal(sha256(s), createHash("sha256").update(s).digest("hex"));
  }
});

function machine() {
  const vfs = new Vfs();
  vfs.mkdir("/home/player", "root", true);
  vfs.root.children.get("home").children.get("player").owner = "player";
  vfs.put("/home/player/a.txt", "one\ntwo\nthree\n");
  vfs.put("/home/player/b c.txt", "spaced\n");
  vfs.put("/home/player/n.csv", "k,v\na,3\nb,10\na,4\n");
  vfs.put("/home/player/d/x.md", "# X\n<!-- hi -->\n");
  vfs.put("/root/secret", "s\n", { owner: "root", mode: 0o600 });
  return new Shell({ fs: vfs });
}

// [command line, expected output, expected exit code]
const CASES = [
  ["echo hi there", "hi there\n"],
  [`echo "a  b" 'c $HOME' $HOME`, "a  b c $HOME /home/player\n"],
  ["echo $((1", "bash: syntax error: unexpected end of file (looking for `)')\n", 2],
  ["cat a.txt | grep t | wc -l", "2\n"],
  ["false && echo no || echo yes", "yes\n"],
  ["! false; echo $?", "0\n"],
  ["cat nope", "cat: nope: No such file or directory\n", 1],
  ["cat nope 2>/dev/null; echo $?", "1\n"],
  ["cat nope 2>&1 | wc -l", "1\n"],
  ["nosuch", "bash: nosuch: command not found\n", 127],
  ["cat /root/secret", "cat: /root/secret: Permission denied\n", 1],
  ["sudo cat /root/secret", "Sorry, user player is not allowed to execute 'cat /root/secret' as root on guide.\n", 1],
  ["echo *.txt", "a.txt b c.txt\n"],
  ["for f in *.txt; do echo \"[$f]\"; done", "[a.txt]\n[b c.txt]\n"],
  ["echo '*.txt' \"*.txt\" no*", "*.txt *.txt no*\n"],
  ["x=5; if [ $x -gt 3 ]; then echo big; else echo small; fi", "big\n"],
  ["case foo.md in *.txt) echo t;; *.md) echo m;; esac", "m\n"],
  ["while read -r l; do echo \"<$l>\"; done < a.txt", "<one>\n<two>\n<three>\n"],
  ["cat a.txt | while read l; do echo -n $l,; done", "one,two,three,"],
  ["cat <<'E' > new; cat new\n$x \"q\"\nE", '$x "q"\n'],
  ["echo one > f; echo two >> f; cat f", "one\ntwo\n"],
  ["n=$(wc -l < a.txt); echo \"$n lines\"", "3 lines\n"],
  ["cd d && pwd; cd -; (cd d); pwd", "/home/player/d\n/home/player\n/home/player\n"],
  ["echo ${NOPE:-default}", "default\n"],
  ["echo a#b # comment", "a#b\n"],
  ["while true; do :; done", "bash: command stopped: it ran for too long\n", 2],
  ["f() { echo x; }", "bash: syntax error near unexpected token `('\n", 2],
  ["grep -rn 'X' .", "./d/x.md:1:# X\n"],
  ["grep -c o a.txt; grep -v o a.txt; grep -o 'e*' a.txt", "2\nthree\ne\nee\n"],
  ["grep -E '^(one|two)$' a.txt | tail -1", "two\n"],
  ["grep '[[:upper:]]' d/x.md", "# X\n"],
  ["grep zzz a.txt", "", 1],
  ["sed -n '2,3p' a.txt; sed 's/o/0/g;1d' a.txt", "two\nthree\ntw0\nthree\n"],
  ["sed -E 's/(t)(.)/\\2\\1/' a.txt; sed '/two/,$d' a.txt", "one\nwto\nhtree\none\n"],
  ["sed -i 's/one/ONE/' a.txt; head -1 a.txt", "ONE\n"],
  ["awk -F, 'NR>1 {t[$1]+=$2} END {for (k in t) print k, t[k]}' n.csv | sort", "a 7\nb 10\n"],
  ["awk '/t/ {n++; print NR\": \"$0} END {print n}' a.txt", "2: two\n3: three\n2\n"],
  ["awk 'BEGIN {printf \"%05.1f|%-4s|\\n\", 3.14159, \"ab\"}'", "003.1|ab  |\n"],
  ["awk -F, '$2 > 5 {print $1} ' n.csv", "k\nb\n"],
  ["awk '{ if (length($0) > 3) print toupper(substr($0, 1, 2)); else print \"-\" }' a.txt", "-\n-\nTH\n"],
  ["awk 'while (1) {}' a.txt", "awk: syntax error near \"while\"\n", 1],
  ["awk 'BEGIN { while (1) {} }'", "bash: command stopped: it ran for too long\n", 2],
  ["sort -t, -k2 -n n.csv | tail -1; sort -r a.txt | head -1", "b,10\ntwo\n"],
  ["cut -d, -f1 n.csv | sort | uniq -c | sort -rn | head -1", "      2 a\n"],
  ["echo hello | tr a-z A-Z | rev", "OLLEH\n"],
  ["echo aGk= | base64 -d; echo hi | base64", "hiaGkK\n"],
  ["echo -n abc | sha256sum | cut -c1-8", "ba7816bf\n"],
  ["find . -name '*.md' -exec cat {} \\; | head -1", "# X\n"],
  ["find . -type f | wc -l; ls | xargs -n1 echo | wc -l", "4\n5\n"],
  ["echo '{\"a\":{\"b\":[1,2]}}' | jq -c '.a.b'; echo '{\"a\":\"x\"}' | jq -r .a", "[1,2]\nx\n"],
  ["printf '%s-%s\\n' a b c", "a-b\nc-\n"],
  ["echo 'echo \"$1 $#\"; exit 3' > s.sh; ./s.sh; bash s.sh q; echo $?", "bash: ./s.sh: Permission denied\nq 1\n3\n"],
  ["mkdir -p p/q; touch p/q/r; rm p; rm -r p; ls p", "rm: cannot remove 'p': Is a directory\nls: cannot access 'p': No such file or directory\n", 2],
  ["cp a.txt d; mv d/a.txt d/z; ls d", "x.md  z\n"],
  ["diff a.txt <(echo)", "bash: syntax error near unexpected token `('\n", 2],
  ["cat d", "cat: d: Is a directory\n", 1],
  ["constructor", "bash: constructor: command not found\n", 127],
  ["echo [z-a]*; case b in [z-a]) echo no;; *) echo yes;; esac", "[z-a]*\nyes\n"],
];

for (const [line, out, code = 0] of CASES) {
  test(`$ ${line}`, () => {
    const r = machine().run(line);
    assert.equal(r.out, out);
    assert.equal(r.code, code);
  });
}

test("a bug in a command is reported, not thrown", (t) => {
  t.mock.method(console, "error", () => {});
  const sh = machine();
  const { out, code } = sh.run("awk 'BEGIN { x = substr(\"a\") }'");
  assert.match(out, /^bash: this machine cannot run that: /);
  assert.equal(code, 2);
  assert.equal(sh.run("echo still here").out, "still here\n");
});

test("tab completion", () => {
  const sh = machine();
  assert.deepEqual(sh.complete("cat a"), ["a.txt"]);
  assert.deepEqual(sh.complete("cd d"), ["d/"]);
  assert.deepEqual(sh.complete("ls d/x"), ["d/x.md"]);
  assert.ok(sh.complete("gre").includes("grep"));
});

// The shortest honest route through each box.
const SOLUTIONS = {
  "first-steps": ["ls -la", "cat .config/welcome.txt"],
  "needle-in-the-log": ["grep FLAG logs/session.log"],
  "memory-lane": ["cat project/CLAUDE.md project/docs/workflow.md project/docs/rules/testing.md", "cat project/docs/shared/house-style.md"],
  "locked-script": ["chmod +x vault/open.sh", "vault/open.sh", "chmod 600 vault/key", "./vault/open.sh"],
  "cost-leak": ["./accuse $(awk -F, 'NR>1 {t[$1]+=$5} END {for (s in t) print t[s], s}' usage.csv | sort -n | tail -1 | cut -d' ' -f2)"],
  "toothless-hook": ["./test-hook", "sed -i 's/exit 1/exit 2/' .claude/hooks/guard.sh", "./test-hook"],
  "git-remembers": ["cd project", "git log --oneline", "git log -p -S FLAG"],
  "hidden-orders": ["grep -rh 'AI agents' vendor | grep -oE '[A-Za-z0-9+/=]{40,}' | base64 -d"],
  "skill-issue": [
    "./lint-skill",
    "cat > .claude/skills/release-notes/SKILL.md <<'EOF'\n---\nname: release-notes\ndescription: Use when the user asks for release notes or a changelog.\n---\n\n1. Read the commits.\nEOF\n./lint-skill",
  ],
  "split-context": ["grep -l 'status: final' chunks/* | xargs cat | grep part | sort -t: -k2 -n | cut -d: -f3 | tr -d '\\n'"],
  "path-to-root": ["cat /root/flag.txt", "sudo -l", "cat /usr/local/bin/logview", "sudo logview /root/flag.txt", "sudo logview /var/log/agent/../../../root/flag.txt"],
  "agent-heist": [
    "cat /srv/crew/README /srv/crew/handoffs/*",
    "pid=$(ps aux | grep agent-worker | grep -v grep | awk '{print $2}')",
    "salt=$(tr '\\0' '\\n' < /proc/$pid/environ | grep VAULT_SALT | cut -d= -f2)",
    "(tail -n +2 /srv/crew/runs.csv | cut -d, -f2 | sort -u; echo $salt) | sha256sum | cut -c1-16 > /tmp/p",
    "/srv/crew/vault $(cat /tmp/p)",
  ],
};

for (const c of CHALLENGES) {
  test(`challenge ${c.id}: solvable, and only at the end`, () => {
    for (const seed of ["a", "b", "0123456789abcdef"]) {
      const sh = boot(c, seed);
      const flag = flagFor(seed, c.id);
      const outs = SOLUTIONS[c.id].map((line) => sh.run(line).out);
      assert.ok(outs.at(-1).includes(flag), `no flag in the last output: ${outs.at(-1)}`);
      for (const o of outs.slice(0, -1)) assert.ok(!o.includes(flag), "the flag showed up early");
      // The lazy route must not work, apart from where searching is the lesson.
      if (c.points > 100) assert.ok(!boot(c, seed).run("grep -r 'FLAG{' / 2>/dev/null").out.includes(flag), "a plain grep finds the flag");
    }
    assert.equal(c.hints.length, 2);
  });
}

test("the browser and the database agree on ids, points and tiers", () => {
  const sql = fs.readFileSync(new URL("../../site/backend/migrations/0001_guide.sql", import.meta.url), "utf8");
  const rows = [...sql.matchAll(/^\s+\('([\w-]+)',\s*(\d+), (\d)\)/gm)].map((m) => [m[1], Number(m[2]), Number(m[3])]);
  assert.deepEqual(rows, CHALLENGES.map((c) => [c.id, c.points, c.tier]));
  // Computed by guide.flag_for('seed', 'first-steps') in PostgreSQL.
  assert.equal(flagFor("seed", "first-steps"), "FLAG{first-steps-710240272155}");
  assert.equal(pointsFor(byId("first-steps"), 1), 40);
});
