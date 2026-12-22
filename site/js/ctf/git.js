// A read-only git over a history the challenge supplies: world.git = {dir, branch, commits},
// newest first, each commit {id, author, date, message, diff}.

export function git(args, io, sh) {
  const repo = sh.world.git;
  if (!repo || (sh.cwd !== repo.dir && !sh.cwd.startsWith(repo.dir + "/"))) {
    io.err("fatal: not a git repository (or any of the parent directories): .git\n");
    return 128;
  }
  args = args.filter((a) => a !== "--no-pager");
  const [cmd = "help", ...rest] = args;
  const { commits, branch } = repo;
  const find = (ref) => {
    const m = /^(HEAD|main)?(?:~(\d+)|(\^+))?$/.exec(ref);
    if (m && ref) return commits[Number(m[2] ?? m[3]?.length ?? 0)];
    return ref.length >= 4 ? commits.find((c) => c.id.startsWith(ref)) : undefined;
  };
  const header = (c) => `commit ${c.id}\nAuthor: ${c.author}\nDate:   ${c.date}\n\n    ${c.message}\n`;
  const touched = (c) => [...c.diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]);
  const stat = (c) => touched(c).map((f) => ` ${f}\n`).join("");
  const bad = (what) => {
    io.err(`fatal: ${what}\n`);
    return 128;
  };

  if (cmd === "log") {
    let list = commits;
    let limit = Infinity;
    let search = null;
    const paths = [];
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (/^-\d+$/.test(a)) limit = Number(a.slice(1));
      else if (a === "-n") limit = Number(rest[++i]);
      else if (a === "-S" || a === "-G") search = rest[++i];
      else if (/^-[SG]/.test(a)) search = a.slice(2);
      else if (!a.startsWith("-") && !find(a)) paths.push(a);
    }
    if (search) list = list.filter((c) => c.diff.split("\n").some((l) => /^[+-]/.test(l) && l.includes(search)));
    if (paths.length) list = list.filter((c) => touched(c).some((f) => paths.some((p) => f === p || f.startsWith(p + "/"))));
    const patch = rest.includes("-p") || rest.includes("--patch");
    for (const c of list.slice(0, limit)) {
      if (rest.includes("--oneline")) io.out(`${c.id.slice(0, 7)} ${c.message}\n${patch ? c.diff : rest.includes("--stat") ? stat(c) : ""}`);
      else io.out(`${header(c)}\n${patch ? c.diff + "\n" : rest.includes("--stat") ? stat(c) + "\n" : ""}`);
    }
    return 0;
  }
  if (cmd === "show") {
    const ref = rest.find((a) => !a.startsWith("-")) ?? "HEAD";
    const [rev, file] = ref.split(":");
    const c = find(rev);
    if (!c) return bad(`ambiguous argument '${ref}': unknown revision or path not in the working tree.`);
    if (file) {
      const text = c.files?.[file];
      if (text === undefined) return bad(`path '${file}' does not exist in '${rev}'`);
      io.out(text);
    } else io.out(`${header(c)}\n${rest.includes("--stat") ? stat(c) : c.diff}`);
    return 0;
  }
  if (cmd === "status") return void io.out(`On branch ${branch}\nnothing to commit, working tree clean\n`);
  if (cmd === "branch") return void io.out(`* ${branch}\n`);
  if (cmd === "diff") {
    const [a, b] = rest.filter((x) => !x.startsWith("-")).flatMap((x) => x.split("..")).map(find);
    if (!a) return 0;
    const [from, to] = [commits.indexOf(a), b ? commits.indexOf(b) : 0].sort((x, y) => y - x);
    for (const c of commits.slice(to, from).reverse()) io.out(c.diff);
    return 0;
  }
  io.err(`git: '${cmd}' is not available on this machine. Try: git log, git show, git diff, git status, git branch\n`);
  return 1;
}
