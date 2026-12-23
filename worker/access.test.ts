import { describe, expect, it } from "vitest";
import { access, routeOf, type Decision } from "./access";

const site = "https://unfographic.test";
const id = "0123456789abcdef0123";
const result = "/api/r/" + id;
const cookie = "skim_key=secret; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax";

const people = {
  visitor: { key: "secret", headers: {} },
  wrong: { key: "secret", headers: { authorization: "Bearer wrong", cookie: "skim_key=wrong" } },
  owner: { key: "secret", headers: { authorization: "Bearer secret" } },
  cookie: { key: "secret", headers: { cookie: "theme=dark; skim_key=secret" } },
  anyone: { key: undefined, headers: {} },
};
type Person = keyof typeof people;

const allow = (who: Person): Decision => ({ verdict: "allow", who: who === "cookie" ? "owner" : who === "wrong" ? "visitor" : who });
const refuse: Decision = { verdict: "refuse" };
const missing: Decision = { verdict: "missing" };
const ask = (who: Person, method: string, path: string, { shared = false, pages = true, open = who === "anyone" } = {}) =>
  access(new Request(site + path, { method, headers: people[who].headers }), { key: people[who].key, open, shared, pages });

describe("access", () => {
  it.each([
    ["POST", "/api/free", "free", "", false],
    ["POST", "/api/links", "link", "", false],
    ["DELETE", "/api/links/" + id, "unlink", id, false],
    ["POST", "/api/extract", "extract", "", false],
    ["GET", "/api/charts", "charts", "", false],
    ["POST", "/api/charts/GabC_1-x", "saveChart", "GabC_1-x", false],
    ["GET", "/api/charts/GabC_1-x", "chart", "GabC_1-x", false],
    ["POST", "/api/check", "check", "", false],
    ["POST", result + "/share", "share", id, false],
    ["POST", "/r/" + id + "/share", "share", id, false],
    ["DELETE", result + "/share", "unshare", id, false],
    ["GET", result + "/preview.png", "preview", id, true],
    ["HEAD", "/r/" + id + "/preview.png", "preview", id, true],
    ["GET", result, "result", id, true],
    ["HEAD", result, "result", id, true],
    ["GET", result + "/image", "image", id, true],
    ["GET", result + "/card", "card", id, true],
    ["GET", "/", "home", "", false],
    ["HEAD", "/", "home", "", false],
    ["GET", "/r/" + id, "page", id, true],
    ["GET", "/assets/app.js", "file", "", false],
    ["GET", "/robots.txt", "file", "", false],
    ["GET", "/favicon.svg", "file", "", false],
    ["GET", "/privacy", "file", "", false],
    ["GET", "/preview.jpg", "file", "", false],
    ["GET", "/r/" + id + "/image", "file", id, true],
    ["GET", "/r/" + id + "/card", "file", id, true],
    ["GET", result + "/share", "other", "", false],
    ["GET", "/r/" + id + "/share", "other", "", false],
    ["POST", result, "other", "", false],
    ["PUT", result + "/image", "other", "", false],
    ["GET", "/api/free", "other", "", false],
    ["GET", "/api/links/" + id, "other", "", false],
    ["HEAD", "/api/charts", "other", "", false],
    ["GET", "/api/charts/" + "a".repeat(65), "other", "", false],
    ["GET", "/api/r/" + id.toUpperCase(), "other", "", false],
    ["GET", "/api/r/" + id + "0", "other", "", false],
    ["GET", "/r/" + id + "/", "other", "", false],
    ["POST", "/", "other", "", false],
    ["POST", "/assets/app.js", "other", "", false],
    ["GET", "/privacy/more", "other", "", false],
    ["GET", "/robots.txt.bak", "other", "", false],
    ["GET", "/fixtures", "other", "", false],
  ])("names %s %s as %s", (method, path, name, found, shareable) => {
    expect(routeOf(method, path)).toEqual({ name, id: found, shareable });
  });

  const everyone: Person[] = ["visitor", "wrong", "owner", "cookie", "anyone"];
  const locked: Person[] = ["visitor", "wrong"];
  const trusted: Person[] = ["owner", "cookie", "anyone"];
  const forAll = (people: Person[], method: string, path: string, decision: (who: Person) => Decision, facts = {}) => people.map((who) => [who, method, path, facts, decision(who)] as const);

  it.each([
    ...forAll(everyone, "POST", "/api/free", allow),
    ...forAll(everyone, "POST", "/api/links", allow),
    ...forAll(everyone, "DELETE", "/api/links/" + id, allow),
    ...[["POST", "/api/extract"], ["GET", "/api/charts"], ["POST", "/api/charts/abc"], ["GET", "/api/charts/abc"], ["POST", "/api/check"], ["POST", result + "/share"], ["GET", "/fixtures"], ["GET", "/api/unknown"], ["POST", "/"], ["POST", "/assets/app.js"], ["GET", result + "/share"]].flatMap(([method, path]) => [
      ...forAll(locked, method!, path!, () => refuse),
      ...forAll(locked, method!, path!, () => refuse, { shared: true }),
      ...forAll(trusted, method!, path!, allow),
    ]),
    ...forAll(locked, "DELETE", result + "/share", () => refuse, { shared: true }),
    ...forAll(["owner", "cookie"], "DELETE", result + "/share", allow),
    ...forAll(["anyone"], "DELETE", result + "/share", () => missing, { shared: true }),
    ...[result, result + "/image", result + "/card", "/r/" + id + "/image", "/r/" + id + "/card"].flatMap((path) => [
      ...forAll(locked, "GET", path, () => refuse),
      ...forAll(locked, "HEAD", path, allow, { shared: true }),
      ...forAll(trusted, "GET", path, allow),
      ...forAll(trusted, "GET", path, allow, { shared: true }),
    ]),
    ...[result + "/preview.png", "/r/" + id + "/preview.png"].flatMap((path) => [
      ...forAll(locked, "GET", path, () => refuse),
      ...forAll(trusted, "GET", path, () => missing),
      ...forAll(everyone, "GET", path, allow, { shared: true }),
    ]),
    ...forAll(locked, "GET", "/r/" + id, (): Decision => ({ verdict: "wall", status: 401 })),
    ...forAll(locked, "GET", "/r/" + id, () => refuse, { pages: false }),
    ...forAll(everyone, "GET", "/r/" + id, allow, { shared: true }),
    ...forAll(everyone, "GET", "/r/" + id, allow, { shared: true, pages: false }),
    ...forAll(trusted, "GET", "/r/" + id, allow),
    ...forAll(locked, "GET", "/", (): Decision => ({ verdict: "wall", status: 200 })),
    ...forAll(locked, "HEAD", "/", (): Decision => ({ verdict: "wall", status: 200 })),
    ...forAll(locked, "GET", "/", () => refuse, { pages: false }),
    ...forAll(trusted, "GET", "/", allow),
    ...["/assets/app.js", "/robots.txt", "/favicon.svg", "/privacy", "/preview.jpg"].flatMap((path) => [...forAll(everyone, "GET", path, allow), ...forAll(everyone, "HEAD", path, allow, { pages: false })]),
  ])("%s asking to %s %s with %o", async (who, method, path, facts, decision) => {
    expect(await ask(who, method, path, facts)).toEqual(decision);
  });

  it.each([
    ["/r/abc?key=secret", "/r/abc"],
    ["/api/extract?width=1&key=secret&height=2", "/api/extract?width=1&height=2"],
    ["/robots.txt?key=secret", "/robots.txt"],
    [result + "?key=secret", result],
  ])("lets the key in the address of %s in", async (path, location) => {
    for (const who of ["visitor", "wrong", "owner"] as const) expect(await ask(who, "GET", path, { shared: true })).toEqual({ verdict: "enter", location, cookie });
  });

  it.each([
    ["a wrong key in the address", "visitor", "GET", "/?key=wrong", { verdict: "wall", status: 200 }],
    ["an empty key in the address", "visitor", "GET", result + "?key=", refuse],
    ["the key in the address of a request that is not a GET", "visitor", "HEAD", "/?key=secret", { verdict: "wall", status: 200 }],
    ["the key in the address of a POST", "visitor", "POST", "/api/extract?key=secret", refuse],
    ["the key in the address of a deployment without one", "anyone", "GET", "/?key=secret", allow("anyone")],
  ] as const)("does not take %s", async (_name, who, method, path, decision) => {
    expect(await ask(who, method, path)).toEqual(decision);
  });

  it.each([
    ["a cookie with another name", { cookie: "key=secret; skim_key_old=secret" }],
    ["a key that only starts the same", { authorization: "Bearer secrets" }],
    ["a key sent without Bearer", { authorization: "secret" }],
    ["no key", {}],
  ])("counts someone with %s as a visitor", async (_name, headers) => {
    const decide = (path: string) => access(new Request(site + path, { headers }), { key: "secret", open: false, shared: false, pages: true });
    expect(await decide(result)).toEqual(refuse);
    expect(await decide("/robots.txt")).toEqual({ verdict: "allow", who: "visitor" });
  });

  it("stays shut until it has a key or is made public on purpose", async () => {
    for (const [method, path] of [["GET", "/"], ["POST", "/api/free"], ["GET", "/robots.txt"], ["GET", result + "?key="]]) {
      expect(await ask("anyone", method!, path!, { open: false, shared: true })).toEqual({ verdict: "setup" });
      expect(await access(new Request(site + path, { method }), { key: "", open: false, shared: true, pages: true })).toEqual({ verdict: "setup" });
    }
    expect(await ask("visitor", "GET", "/", { open: true })).toEqual({ verdict: "wall", status: 200 });
  });
});
