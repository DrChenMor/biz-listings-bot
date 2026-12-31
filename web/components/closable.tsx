"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

/** Good news he can put away: once closed, this one doesn't come back in this browser. */
export function Closable({ id, children }: { id: string; children: ReactNode }) {
  const [shut, setShut] = useState(false);
  useEffect(() => { setShut(localStorage.getItem("closed") === id); }, [id]);
  if (shut) return null;
  return <div className="cl">{children}<button type="button" className="cl-x" aria-label="Close" onClick={() => { localStorage.setItem("closed", id); setShut(true); }}><X aria-hidden="true" /></button></div>;
}
