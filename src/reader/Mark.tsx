import { appName } from "../core/brand";

export const Mark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label={appName}>
    <rect width="32" height="32" rx="7" fill="#ffd43b" />
    <g fill="#161616"><circle cx="8" cy="9.5" r="2.5" /><circle cx="12.5" cy="16" r="2.5" /><circle cx="7" cy="22.5" r="2.5" /></g>
    <path d="M14 9.5h11M18.5 16H25M13 22.5h12" stroke="#161616" strokeWidth="3" strokeLinecap="round" />
  </svg>
);
