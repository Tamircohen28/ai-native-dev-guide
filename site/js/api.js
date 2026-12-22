// Talks to the backend: GitHub sign-in through Supabase Auth (the PKCE flow) and the guide_*
// functions of site/backend/migrations. Two endpoints and a refresh, so no client library.

import { SUPABASE_KEY, SUPABASE_URL } from "./config.js";
import { h, sheet, store, toast } from "./ui.js";

export const enabled = Boolean(SUPABASE_URL);
const listeners = new Set();
let session = store.get("session", null); // {access, refresh, expires}
let profile = null;

export const me = () => profile;
export const onUser = (fn) => listeners.add(fn);
const announce = () => listeners.forEach((fn) => fn(profile));

async function request(path, { body, token, method = body ? "POST" : "GET" } = {}) {
  if (!enabled) throw new Error("This copy of the site has no backend.");
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, {
      method,
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Check your connection.");
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* an HTML error page */
  }
  if (!res.ok) throw Object.assign(new Error(data?.message || data?.msg || data?.error_description || `The server answered ${res.status}.`), { status: res.status });
  return data;
}

function keep(data) {
  session = data && { access: data.access_token, refresh: data.refresh_token, expires: Date.now() + data.expires_in * 1000 };
  store.set("session", session);
}

async function token() {
  if (!session) return null;
  if (session.expires - Date.now() > 60_000) return session.access;
  const refresh = async () => {
    // Another tab may have refreshed while this one waited: a refresh token works once.
    session = store.get("session", null);
    if (!session || session.expires - Date.now() > 60_000) return;
    try {
      keep(await request("/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: session.refresh } }));
    } catch (e) {
      if (!(e.status >= 400 && e.status < 500)) throw e;
      keep(null);
      profile = null;
      announce();
    }
  };
  await (navigator.locks ? navigator.locks.request("guide-refresh", refresh) : refresh());
  return session?.access ?? null;
}

export async function rpc(name, args = {}) {
  return request(`/rest/v1/rpc/guide_${name}`, { body: args, token: await token() });
}

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function startSignIn() {
  const settings = await request("/auth/v1/settings");
  if (!settings?.external?.github) throw new Error("Sign-in is not switched on yet. Come back soon.");
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  store.set("signin", { verifier, hash: location.hash });
  const q = new URLSearchParams({ provider: "github", redirect_to: location.origin + location.pathname, code_challenge: challenge, code_challenge_method: "s256" });
  location.assign(`${SUPABASE_URL}/auth/v1/authorize?${q}`);
}

// Resolves true when signed in. Otherwise explains and offers the button, and resolves false.
export function needUser(why) {
  if (profile) return true;
  if (!enabled) {
    toast("This copy of the site has no accounts.");
    return false;
  }
  const button = h("button.primary", {
    async onclick() {
      button.disabled = true;
      try {
        await startSignIn();
      } catch (e) {
        toast(e.message);
        button.disabled = false;
      }
    },
  }, "Continue with GitHub");
  sheet(
    "Sign in",
    h("p", why),
    button,
    h("p.small", "Your GitHub username and avatar will be public next to your comments and scores. Your email is stored by the sign-in service and never shown. You can delete your data from the account menu."),
  );
  return false;
}

export function signOut() {
  const access = session?.access;
  keep(null);
  profile = null;
  announce();
  if (access) request("/auth/v1/logout?scope=local", { method: "POST", token: access }).catch(() => {});
}

export async function deleteMyData() {
  await rpc("delete_me");
  signOut();
}

export async function refreshUser() {
  if (!session) return;
  try {
    profile = await rpc("me");
  } catch (e) {
    // Keep the session through a network failure; drop it when the server says no.
    if (e.status >= 400 && e.status < 500) {
      toast(e.message);
      signOut();
    }
    return;
  }
  announce();
}

// Finishes a sign-in when the page was opened by the redirect back from GitHub.
export async function init() {
  const url = new URL(location.href);
  const pending = store.get("signin", null);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error_description");
  if (code || error) {
    store.set("signin", null);
    history.replaceState(null, "", url.pathname + (pending?.hash || "#home"));
    if (error) toast(error);
    else if (pending) {
      try {
        keep(await request("/auth/v1/token?grant_type=pkce", { body: { auth_code: code, code_verifier: pending.verifier } }));
      } catch (e) {
        toast(`Sign-in failed: ${e.message}`);
      }
    }
  }
  if (enabled) await refreshUser();
}
