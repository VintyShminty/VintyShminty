/**
 * The Basta mark (D-071): a solid B built from three pieces, a tall bar and two rounded blocks. The colour comes from
 * the text colour around it. The same drawing lives in packages/design/brand/logo-mark.svg and the website icons.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="22 16 54.5 68"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <rect x="22" y="16" width="16" height="68" rx="3" />
      <path d="M44 16 H57 a14.5 14.5 0 0 1 0 29 H44 Z" />
      <path d="M44 51 H60 a16.5 16.5 0 0 1 0 33 H44 Z" />
    </svg>
  );
}
