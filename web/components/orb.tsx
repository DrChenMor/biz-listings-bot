/**
 * Maia's face: a soft, glassy orb whose colours drift slowly, and swirl faster while she works on something
 * (Chen, 17 Dec: "like Gemini has"). Pure CSS; it holds still for people who turn motion off.
 */
export function Orb({ size = 40, busy = false, label }: { size?: number; busy?: boolean; label?: string }) {
  return (
    <span className={`orb${busy ? " busy" : ""}`} style={{ width: size, height: size, ["--s" as string]: `${size}px` }} role={label ? "img" : undefined}
      aria-label={label} aria-hidden={label ? undefined : true}>
      <span className="orb-swirl" />
      <span className="orb-glass" />
    </span>
  );
}
