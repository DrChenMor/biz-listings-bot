"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

const SAY: Record<string, { text: string; show: "plane" | "confetti" }> = {
  now: { text: "Sent from your Gmail", show: "plane" },
  soon: { text: "Approved. It goes from your Gmail within 5 minutes", show: "plane" },
  meet: { text: "Great call! Your email asking to meet is ready", show: "confetti" },
  bundle: { text: "Exciting! On to the deal bundle", show: "confetti" },
  more: { text: "Your email asking for what's missing is ready", show: "plane" },
  pass: { text: "Passed. One less thing on your plate. Your note to them is ready", show: "confetti" },
  passed: { text: "Passed. It's off your list", show: "confetti" },
  tidied: { text: "All tidied. The emails to brokers wait for your yes", show: "confetti" },
  review: { text: "All reviewed for today. Nice work!", show: "confetti" },
};

/**
 * A little celebration after Tom's big taps: a paper plane when an email goes, confetti when he decides. Shown once,
 * then the address is tidied so a reload doesn't repeat it. Off for people who prefer less motion.
 */
export function Celebrate() {
  const params = useSearchParams();
  const [what, setWhat] = useState<string | null>(null);
  useEffect(() => {
    const key = params.get("sent") ?? params.get("cheer");
    if (!key || !SAY[key]) return;
    setWhat(key);
    const url = new URL(window.location.href);
    url.searchParams.delete("sent");
    url.searchParams.delete("cheer");
    window.history.replaceState(null, "", url.toString());
    const timer = setTimeout(() => setWhat(null), 4200);
    return () => clearTimeout(timer);
  }, [params]);
  if (!what) return null;
  const s = SAY[what];
  return (
    <div className="cheer" role="status">
      {s.show === "plane" ? (
        <svg className="cheer-plane" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 11l19-8-6 18-4-7-9-3z M11 14l10-11" /></svg>
      ) : (
        <span className="cheer-confetti" aria-hidden="true">{Array.from({ length: 28 }, (_, k) => <i key={k} style={{ "--k": k } as React.CSSProperties} />)}</span>
      )}
      <span className="cheer-text">{s.text}</span>
    </div>
  );
}
