// An in-memory Unix filesystem: directories, files, owners and permission bits.
// Errors are thrown as FsError with the text a Unix tool would print.

export class FsError extends Error {}

const fail = (path, why) => {
  throw new FsError(`${path}: ${why}`);
};

export class Vfs {
  constructor() {
    this.root = this.#dir("root", 0o755);
    this.clock = Date.UTC(2026, 10, 25, 9, 0);
  }

  #dir(owner, mode) {
    return { type: "d", owner, mode, mtime: this.clock ?? 0, children: new Map() };
  }

  static normalize(path, cwd = "/") {
    const out = [];
    for (const part of (path.startsWith("/") ? path : `${cwd}/${path}`).split("/")) {
      if (part === "..") out.pop();
      else if (part && part !== ".") out.push(part);
    }
    return "/" + out.join("/");
  }

  // want: 4 read, 2 write, 1 execute or enter. Root passes, except for running a file that
  // nobody may execute.
  can(node, user, want) {
    if (user === "root") return want !== 1 || node.type === "d" || (node.mode & 0o111) !== 0;
    const bits = node.owner === user ? node.mode >> 6 : node.mode;
    return (bits & want) === want;
  }

  // The node at an absolute path, or null when missing. Throws if a parent may not be entered.
  lookup(path, user) {
    let node = this.root;
    for (const part of Vfs.normalize(path).split("/").filter(Boolean)) {
      if (node.type !== "d") return null;
      if (!this.can(node, user, 1)) fail(path, "Permission denied");
      node = node.children.get(part);
      if (!node) return null;
    }
    return node;
  }

  get(path, user) {
    return this.lookup(path, user) ?? fail(path, "No such file or directory");
  }

  read(path, user) {
    const node = this.get(path, user);
    if (node.type === "d") fail(path, "Is a directory");
    if (!this.can(node, user, 4)) fail(path, "Permission denied");
    return node.content;
  }

  list(path, user) {
    const node = this.get(path, user);
    if (node.type !== "d") fail(path, "Not a directory");
    if (!this.can(node, user, 4)) fail(path, "Permission denied");
    return [...node.children.keys()].sort();
  }

  #parent(path, user) {
    const full = Vfs.normalize(path);
    const cut = full.lastIndexOf("/");
    const name = full.slice(cut + 1);
    const dir = this.get(full.slice(0, cut) || "/", user);
    if (dir.type !== "d") fail(path, "Not a directory");
    if (!name) fail(path, "Is a directory");
    if (!this.can(dir, user, 3)) fail(path, "Permission denied");
    return [dir, name];
  }

  write(path, content, user, append = false) {
    const node = this.lookup(path, user);
    if (node) {
      if (node.type === "d") fail(path, "Is a directory");
      if (!this.can(node, user, 2)) fail(path, "Permission denied");
      if (node.content.length + content.length > 2_000_000) fail(path, "No space left on device");
      node.content = append ? node.content + content : content;
      node.mtime = this.clock;
      return node;
    }
    const [dir, name] = this.#parent(path, user);
    const file = { type: "f", owner: user, mode: 0o644, mtime: this.clock, content };
    dir.children.set(name, file);
    return file;
  }

  mkdir(path, user, parents = false) {
    if (this.lookup(path, user)) {
      if (parents) return;
      fail(path, "File exists");
    }
    if (parents) {
      const up = Vfs.normalize(path + "/..");
      if (!this.lookup(up, user)) this.mkdir(up, user, true);
    }
    const [dir, name] = this.#parent(path, user);
    dir.children.set(name, this.#dir(user, 0o755));
  }

  remove(path, user) {
    this.get(path, user);
    const [dir, name] = this.#parent(path, user);
    dir.children.delete(name);
  }

  attach(path, node, user) {
    const [dir, name] = this.#parent(path, user);
    dir.children.set(name, node);
  }

  // Used by the challenge builders: create a file as root, with any missing directories, owned by `owner`.
  put(path, content, { owner = "player", mode = 0o644, dirOwner = owner } = {}) {
    const parts = Vfs.normalize(path).split("/").filter(Boolean);
    let node = this.root;
    for (const part of parts.slice(0, -1)) {
      if (!node.children.has(part)) node.children.set(part, this.#dir(dirOwner, 0o755));
      node = node.children.get(part);
    }
    const file = { type: "f", owner, mode, mtime: this.clock, content: typeof content === "string" ? content : "" };
    // A function is a "binary": it runs when executed and cannot be read as text.
    if (typeof content === "function") {
      file.run = content;
      file.content = "\x7fELF\x02\x01\x01 (binary)\n";
    }
    node.children.set(parts.at(-1), file);
    return file;
  }
}
