import type { ReactNode } from "react";
import { appName } from "../core/brand";
import { Mark } from "./Mark";

export function Top({ title, byline, home, onHome, children }: { title?: string; byline?: ReactNode; home: string; onHome?: () => void; children?: ReactNode }) {
  return (
    <header className="top">
      <a className="mark" href={home} title={appName} {...(onHome ? { onClick: (event) => { event.preventDefault(); onHome(); } } : { target: "_blank", rel: "noreferrer" })}><Mark /></a>
      <div className="name">
        {title ? <h1 title={title}>{title}</h1> : <p>{appName}</p>}
        {byline && <p className="byline">{byline}</p>}
      </div>
      <div className="tools">{children}</div>
    </header>
  );
}

export const CloseButton = ({ onClick }: { onClick: () => void }) => (
  <button className="button icon" onClick={onClick} aria-label="Close" title="Close (Esc)">
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
  </button>
);
