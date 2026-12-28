export function statusId(path: string): string | undefined {
  return /^\/(?:\w+|i\/web)\/status\/(\d+)(?:\/|$)/.exec(path)?.[1];
}

type Candidate<T> = { image: T; postId?: string; inViewer: boolean; distance: number };

// A reply can sit closer to the viewport centre than the post the user opened.
// Never spend a read on that reply unless the user targets it explicitly.
export function shortcutTarget<T>(path: string, candidates: Candidate<T>[], hovered: T | null, focused: T | null): T | null {
  const post = statusId(path);
  const viewer = candidates.filter(c => c.inViewer);
  const scope = viewer.length ? viewer : candidates;
  for (const target of [hovered, focused]) {
    if (target && scope.some(c => c.image === target)) return target;
  }
  const eligible = viewer.length || !post ? scope : scope.filter(c => c.postId === post);
  return eligible.sort((a, b) => a.distance - b.distance)[0]?.image ?? null;
}
