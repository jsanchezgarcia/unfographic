import { expect, it } from "vitest";
import { shortcutTarget, statusId } from "./shortcut";

const post = { image: "chart", postId: "123", inViewer: false, distance: 310 };
const reply = { image: "reply", postId: "456", inViewer: false, distance: 10 };
const path = "/author/status/123";

it("prefers the main post over a centred reply, even when handles differ", () => {
  expect(shortcutTarget(path, [reply, post], null, null)).toBe("chart");
  expect(statusId("/i/web/status/123/photo/1")).toBe("123");
  expect(statusId("/i/status/123")).toBe("123");
  expect(statusId("/author/status/1234")).not.toBe(post.postId);
});
it("does not silently read a reply when the post has no eligible image", () => {
  expect(shortcutTarget(path, [reply], null, null)).toBeNull();
  expect(shortcutTarget(path, [], "stale", null)).toBeNull();
});
it("honours an explicitly hovered or keyboard-focused reply", () => {
  expect(shortcutTarget(path, [post, reply], "reply", "chart")).toBe("reply");
  expect(shortcutTarget(path, [post, reply], null, "reply")).toBe("reply");
});
it("keeps a photo viewer ahead of the underlying feed", () => {
  expect(shortcutTarget(path, [reply, { ...post, inViewer: true }], "reply", null)).toBe("chart");
});
it("keeps nearest-image selection on timelines and within a post", () => {
  expect(shortcutTarget("/home", [post, reply], null, null)).toBe("reply");
  expect(shortcutTarget(path, [post, { ...reply, postId: "123" }], null, null)).toBe("reply");
});
