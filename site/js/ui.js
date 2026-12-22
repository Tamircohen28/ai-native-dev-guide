// Small helpers shared by the tabs.

// h("button.big", {onclick, "aria-label": "Like"}, child, "text"). Strings become text nodes,
// never HTML, so what people write in comments cannot run.
export function h(spec, props, ...children) {
  if (props === null || typeof props !== "object" || props instanceof Node || Array.isArray(props)) {
    children.unshift(props);
    props = {};
  }
  const [tag, ...classes] = spec.split(".");
  const el = document.createElement(tag || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && !k.includes("-") && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== undefined && c !== null && c !== false));
  return el;
}

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

let toastTimer;
export function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 3500);
}

// A bottom sheet on phones, a dialog on wide screens. Returns the <dialog>.
export function sheet(title, ...body) {
  const dialog = h(
    "dialog.sheet",
    { "aria-label": title, onclick: (e) => e.target === dialog && dialog.close(), onclose: () => dialog.remove() },
    h("div.sheet-box", h("header", h("h2", title), h("button.plain", { "aria-label": "Close", onclick: () => dialog.close() }, icon("close"))), ...body),
  );
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

// Runs an action and shows a failure as a toast. Returns undefined when it failed.
export async function attempt(fn) {
  try {
    return await fn();
  } catch (e) {
    toast(e.message);
  }
}

export async function share(title, text, hash) {
  const url = `${location.origin}${location.pathname}${hash}`;
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast("Copied. Paste it to a friend.");
  } catch {
    sheet("Share", h("textarea.copy", { readonly: true, rows: 5 }, `${text}\n${url}`));
  }
}

export function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  for (const [n, u] of [[604800, "w"], [86400, "d"], [3600, "h"], [60, "m"]]) if (s >= n) return `${Math.floor(s / n)}${u}`;
  return "now";
}

export const compact = (n) => new Intl.NumberFormat("en", { notation: "compact" }).format(n);

export function avatar(person) {
  return person.avatar ? h("img.avatar", { src: person.avatar, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : h("span.avatar", { "aria-hidden": "true" }, person.handle[0].toUpperCase());
}

// localStorage that never throws (private windows, full disks).
export const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`guide.${key}`)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`guide.${key}`, JSON.stringify(value));
    } catch {
      /* the page still works, it just forgets */
    }
  },
};
