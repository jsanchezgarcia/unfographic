export type RouteName = "free" | "link" | "unlink" | "extract" | "charts" | "saveChart" | "chart" | "check" | "share" | "unshare" | "preview" | "result" | "image" | "card" | "home" | "page" | "file" | "other";
export type Route = { name: RouteName; id: string; shareable: boolean };
export type Who = "owner" | "visitor" | "anyone";
export type Decision =
  | { verdict: "allow"; who: Who }
  | { verdict: "setup" }
  | { verdict: "refuse" }
  | { verdict: "missing" }
  | { verdict: "enter"; location: string; cookie: string }
  | { verdict: "wall"; status: number };

type Rule = { name: RouteName; on: string[]; path: RegExp; visitor: "yes" | "no" | "if shared"; owner: "yes" | "if shared" | "with a key"; wall?: number };

const reading = ["GET", "HEAD"];
const id = "([0-9a-f]{20})";
const media = /^\/api\/charts\/([\w-]{1,64})$/;
const sharing = new RegExp("^/(?:api/)?r/" + id + "/share$");

const rules: Rule[] = [
  { name: "free", on: ["POST"], path: /^\/api\/free$/, visitor: "yes", owner: "yes" },
  { name: "link", on: ["POST"], path: /^\/api\/links$/, visitor: "yes", owner: "yes" },
  { name: "unlink", on: ["DELETE"], path: new RegExp("^/api/links/" + id + "$"), visitor: "yes", owner: "yes" },
  { name: "extract", on: ["POST"], path: /^\/api\/extract$/, visitor: "no", owner: "yes" },
  { name: "charts", on: ["GET"], path: /^\/api\/charts$/, visitor: "no", owner: "yes" },
  { name: "saveChart", on: ["POST"], path: media, visitor: "no", owner: "yes" },
  { name: "chart", on: ["GET"], path: media, visitor: "no", owner: "yes" },
  { name: "check", on: ["POST"], path: /^\/api\/check$/, visitor: "no", owner: "yes" },
  { name: "share", on: ["POST"], path: sharing, visitor: "no", owner: "yes" },
  { name: "unshare", on: ["DELETE"], path: sharing, visitor: "no", owner: "with a key" },
  { name: "preview", on: reading, path: new RegExp("^/(?:api/)?r/" + id + "/preview\\.png$"), visitor: "if shared", owner: "if shared" },
  { name: "result", on: reading, path: new RegExp("^/api/r/" + id + "$"), visitor: "if shared", owner: "yes" },
  { name: "image", on: reading, path: new RegExp("^/api/r/" + id + "/image$"), visitor: "if shared", owner: "yes" },
  { name: "card", on: reading, path: new RegExp("^/api/r/" + id + "/card$"), visitor: "if shared", owner: "yes" },
  { name: "home", on: reading, path: /^\/$/, visitor: "no", owner: "yes", wall: 200 },
  { name: "page", on: reading, path: new RegExp("^/r/" + id + "$"), visitor: "if shared", owner: "yes", wall: 401 },
  { name: "file", on: reading, path: /^\/(?:assets\/|(?:robots\.txt|favicon\.svg|privacy|preview\.jpg)$)/, visitor: "yes", owner: "yes" },
  { name: "file", on: reading, path: new RegExp("^/r/" + id + "/(?:image|card)$"), visitor: "if shared", owner: "yes" },
];
const other: Rule = { name: "other", on: [], path: /^/, visitor: "no", owner: "yes" };

const ruleOf = (method: string, pathname: string) => rules.find(({ on, path }) => on.includes(method) && path.test(pathname)) ?? other;

export function routeOf(method: string, pathname: string): Route {
  const { name, path, visitor } = ruleOf(method, pathname);
  return { name, id: path.exec(pathname)?.[1] ?? "", shareable: visitor === "if shared" };
}

const accessCookie = "skim_key";

async function sameKey(given: string, key: string): Promise<boolean> {
  const [a, b] = await Promise.all([given, key].map(async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))));
  let difference = 0;
  for (let index = 0; index < a!.length; index++) difference |= a![index]! ^ b![index]!;
  return difference === 0;
}

async function shown(request: Request, key: string): Promise<boolean> {
  const cookie = (request.headers.get("cookie") ?? "").split(/;\s*/).find((part) => part.startsWith(accessCookie + "="))?.slice(accessCookie.length + 1);
  const bearer = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  for (const given of [cookie, bearer]) if (given && (await sameKey(given, key))) return true;
  return false;
}

export async function access(request: Request, { key, open, shared, pages }: { key?: string; open: boolean; shared: boolean; pages: boolean }): Promise<Decision> {
  if (!key && !open) return { verdict: "setup" };
  const url = new URL(request.url);
  const rule = ruleOf(request.method, url.pathname);
  const offered = url.searchParams.get("key");
  if (key && offered !== null && request.method === "GET" && (await sameKey(offered, key))) {
    url.searchParams.delete("key");
    return { verdict: "enter", location: url.pathname + url.search, cookie: `${accessCookie}=${key}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` };
  }
  const who = !key ? "anyone" : (await shown(request, key)) ? "owner" : "visitor";
  if (who === "visitor") {
    if (rule.visitor === "yes" || (rule.visitor === "if shared" && shared)) return { verdict: "allow", who };
    return rule.wall && pages ? { verdict: "wall", status: rule.wall } : { verdict: "refuse" };
  }
  if ((rule.owner === "with a key" && !key) || (rule.owner === "if shared" && !shared)) return { verdict: "missing" };
  return { verdict: "allow", who };
}
