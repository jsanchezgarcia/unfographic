// Types only. The page script is one file with no imports at run time, so nothing here may hold a value it needs.
export type Verdict = "chart" | "not-a-chart" | "unknown";

export type CheckRequest = { check: string; image: string; post: string | null };
export type Permit = { permit: string; clicked: boolean };
export type Shortcut = { shortcut: "read" };

export type FromReader = "skim-ready" | "skim-broken" | "skim-start" | "skim-done" | "skim-nothing" | "skim-close";
export type ToReader = "skim-open";
