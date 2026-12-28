/** The desk's mark: two Ds, Deal and Desk, one in front of the other (DESIGN.md, "Logo"). app/icon.svg is the same drawing. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M2.5 5a3 3 0 0 1 3-3h6a14 14 0 0 1 0 28h-6a3 3 0 0 1-3-3Z" fill="#ffd02f" />
      <path d="M13.3 12.5a2.1 2.1 0 0 1 2.1-2.1h4.2a9.8 9.8 0 0 1 0 19.6h-4.2a2.1 2.1 0 0 1-2.1-2.1Z" fill="#4262ff" />
    </svg>
  );
}
