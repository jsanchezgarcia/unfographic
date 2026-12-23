import { describe, expect, it } from "vitest";
import { empty } from "../src/core/lines";
import { cardOf, chartOf, chartsOf, current, dropLink, imageOf, isShared, keepChart, keepLink, keepNothing, keepResult, linkOf, postOf, resultOf, share, storedFrom, textOf, unshare, type Store } from "./results";

type Kept = { value: string | ArrayBuffer; metadata?: object; seconds?: number };

function fakeStore(pageSize = 1000) {
  const values = new Map<string, Kept>();
  const store: Store = {
    get: async (key) => (values.get(key)?.value as string | undefined) ?? null,
    getWithMetadata: async (key) => ({ value: (values.get(key)?.value as ArrayBuffer | undefined) ?? null, metadata: (values.get(key)?.metadata as { contentType?: string } | undefined) ?? null }),
    put: async (key, value, options) => void values.set(key, { value, metadata: options?.metadata, seconds: options?.expirationTtl }),
    delete: async (key) => void values.delete(key),
    list: async ({ prefix, cursor }) => {
      const names = [...values.keys()].filter((name) => name.startsWith(prefix));
      const from = Number(cursor ?? 0);
      const keys = names.slice(from, from + pageSize).map((name) => ({ name, metadata: values.get(name)!.metadata as never }));
      return from + pageSize < names.length ? { keys, list_complete: false, cursor: String(from + pageSize) } : { keys, list_complete: true };
    },
  };
  return { store, values };
}

const id = "0123456789abcdef0123";
const extraction = { ...empty, kind: "list" as const, title: "Places", items: [{ id: "i1", label: "Dog park", position: null }], takeaways: ["One place."] };
const bytes = (...values: number[]) => new Uint8Array(values).buffer;
const image = { bytes: bytes(1, 2), contentType: "image/png" };
const post = "https://x.com/juan/status/12";

describe("results", () => {
  it("keeps a read under its id, after the image it came from", async () => {
    const { store, values } = fakeStore();
    const text = await keepResult(store, id, { extraction, partial: false, image });
    expect([...values]).toEqual([
      ["image:" + id, { value: bytes(1, 2), metadata: { contentType: "image/png" }, seconds: undefined }],
      [id, { value: JSON.stringify({ ...extraction, version: 7 }), metadata: undefined, seconds: undefined }],
    ]);
    expect(text).toBe(values.get(id)!.value);
    expect(await resultOf(store, id)).toEqual({ ...extraction, version: 7 });
    expect(await imageOf(store, id)).toEqual(image);
  });

  it("marks a read that missed parts, so that it is read again", async () => {
    const { store, values } = fakeStore();
    await keepResult(store, id, { extraction, partial: true, image });
    expect(values.get(id)!.value).toBe(JSON.stringify({ ...extraction, version: 7, partial: true }));
    expect(current((await resultOf(store, id))!)).toBe(false);
  });

  it("keeps the fact that there was nothing to list for an hour, without an image", async () => {
    const { store, values } = fakeStore();
    const text = await keepNothing(store, id);
    expect([...values]).toEqual([[id, { value: '{"nothing":true,"version":7}', metadata: undefined, seconds: 3600 }]]);
    expect(text).toBe('{"nothing":true,"version":7}');
    expect(await resultOf(store, id)).toEqual({ nothing: true, version: 7 });
    expect(current((await resultOf(store, id))!)).toBe(true);
  });

  it.each([
    ["this version", { ...extraction, version: 7 }, true],
    ["an older version", { ...extraction, version: 6 }, false],
    ["no version", extraction, false],
    ["this version with parts missed", { ...extraction, version: 7, partial: true as const }, false],
  ])("says whether a read of %s still stands", (_name, stored, stands) => {
    expect(current(stored)).toBe(stands);
  });

  it("gives back a kept read as it was written, with fields it does not know", async () => {
    const { store, values } = fakeStore();
    const older = { ...extraction, version: 2, legend: { deep: [1] } };
    values.set(id, { value: JSON.stringify(older) });
    const stored = await resultOf(store, id);
    expect(JSON.stringify(stored)).toBe(JSON.stringify(older));
    expect(textOf(stored!)).toBe(JSON.stringify(older));
    expect(storedFrom(textOf(stored!))).toEqual(older);
  });

  it.each([
    ["nothing", null],
    ["the old mark for nothing to list", "none"],
    ["text that is not JSON", '{"title":'],
    ["an empty value", ""],
    ["a list", "[]"],
    ["a number", "7"],
    ["null", "null"],
    ["a version that is not a number", '{"version":"7","items":[]}'],
    ["items that are not a list", '{"version":7,"items":{}}'],
    ["a nothing mark that is not true", '{"version":7,"nothing":"yes"}'],
    ["a partial mark that is not true", '{"version":7,"items":[],"partial":1}'],
  ])("treats %s as no result", async (_name, value) => {
    const { store, values } = fakeStore();
    if (value !== null) values.set(id, { value });
    expect(await resultOf(store, id)).toBeNull();
    expect(storedFrom(value)).toBeNull();
  });

  it("serves pictures with the type they were kept with", async () => {
    const { store, values } = fakeStore();
    values.set("image:" + id, { value: bytes(1) });
    values.set("card:" + id, { value: bytes(2), metadata: { contentType: "image/jpeg" } });
    values.set("chart:" + id, { value: bytes(3), metadata: { contentType: "image/gif", post, seenAt: "2026-01-01T00:00:00.000Z" } });
    expect(await imageOf(store, id)).toEqual({ bytes: bytes(1), contentType: "application/octet-stream" });
    expect(await cardOf(store, id)).toEqual({ bytes: bytes(2), contentType: "image/jpeg" });
    expect(await chartOf(store, id)).toEqual({ bytes: bytes(3), contentType: "image/gif" });
    for (const pictureOf of [imageOf, cardOf, chartOf]) expect(await pictureOf(store, "f".repeat(20))).toBeNull();
  });

  it("shares a result with its post and preview, and keeps the post when shared again", async () => {
    const { store, values } = fakeStore();
    expect(await isShared(store, id)).toBe(false);
    expect(await postOf(store, id)).toBeNull();

    await share(store, id, { post: null, card: null });
    expect([...values]).toEqual([["shared:" + id, { value: '{"post":null}', metadata: undefined, seconds: undefined }]]);
    expect(await isShared(store, id)).toBe(true);

    await share(store, id, { post, card: bytes(7) });
    expect(values.get("shared:" + id)!.value).toBe('{"post":"' + post + '"}');
    expect(values.get("card:" + id)).toEqual({ value: bytes(7), metadata: { contentType: "image/jpeg" }, seconds: undefined });
    await share(store, id, { post: null, card: null });
    expect(await postOf(store, id)).toBe(post);
    expect(await cardOf(store, id)).toEqual({ bytes: bytes(7), contentType: "image/jpeg" });

    await unshare(store, id);
    expect(values.size).toBe(0);
    expect(await isShared(store, id)).toBe(false);
  });

  it.each([
    ["the old mark", "1"],
    ["a mark it cannot read", "{"],
    ["a post that is not text", '{"post":12}'],
    ["an empty mark", ""],
  ])("counts a result marked with %s as shared, with no post", async (_name, value) => {
    const { store, values } = fakeStore();
    values.set("shared:" + id, { value });
    expect(await isShared(store, id)).toBe(true);
    expect(await postOf(store, id)).toBeNull();
    await share(store, id, { post: null, card: null });
    expect(values.get("shared:" + id)!.value).toBe('{"post":null}');
  });

  it("keeps charts under their media id and lists every page of them", async () => {
    const { store, values } = fakeStore(2);
    const seen = (number: number) => ({ contentType: "image/png", post: number === 1 ? post : null, seenAt: "2026-01-0" + number + "T00:00:00.000Z" });
    for (const number of [1, 2, 3]) await keepChart(store, "media-" + number, bytes(number), seen(number));
    values.set("chart:older", { value: bytes(4), metadata: { contentType: "image/webp" } });
    values.set("image:" + id, { value: bytes(5), metadata: { contentType: "image/png" } });
    expect(values.get("chart:media-1")).toEqual({ value: bytes(1), metadata: seen(1), seconds: undefined });
    expect(JSON.stringify(await chartsOf(store))).toBe(JSON.stringify([...[1, 2, 3].map((number) => ({ id: "media-" + number, ...seen(number) })), { id: "older", contentType: "image/webp" }]));
    expect(await chartsOf(fakeStore().store)).toEqual([]);
  });

  it("keeps a link for 90 days and forgets it when asked", async () => {
    const { store, values } = fakeStore();
    const link = { extraction, image: "https://pbs.twimg.com/media/HaE6a7QaIAAMXsw?format=jpg&name=large", post };
    await keepLink(store, id, link);
    expect([...values]).toEqual([["link:" + id, { value: JSON.stringify(link), metadata: undefined, seconds: 90 * 86_400 }]]);
    expect(JSON.stringify(await linkOf(store, id))).toBe(JSON.stringify(link));
    await dropLink(store, id);
    expect(values.size).toBe(0);
    expect(await linkOf(store, id)).toBeNull();
  });

  it.each([
    ["text that is not JSON", "{"],
    ["a link without a list", JSON.stringify({ image: "https://pbs.twimg.com/media/a", post: null })],
    ["a link whose list has no items", JSON.stringify({ extraction: { title: "Places" }, image: "https://pbs.twimg.com/media/a", post: null })],
    ["a link without an image", JSON.stringify({ extraction, post: null })],
    ["a kept read", JSON.stringify({ ...extraction, version: 7 })],
  ])("treats %s as no link", async (_name, value) => {
    const { store, values } = fakeStore();
    values.set("link:" + id, { value });
    expect(await linkOf(store, id)).toBeNull();
  });

  it("keeps results, links and what is shared apart", async () => {
    const { store } = fakeStore();
    await keepResult(store, id, { extraction, partial: false, image });
    expect(await linkOf(store, id)).toBeNull();
    expect(await isShared(store, id)).toBe(false);
    expect(await cardOf(store, id)).toBeNull();
    expect(await chartOf(store, id)).toBeNull();
    await unshare(store, id);
    expect(await resultOf(store, id)).not.toBeNull();
    expect(await imageOf(store, id)).toEqual(image);
  });
});
