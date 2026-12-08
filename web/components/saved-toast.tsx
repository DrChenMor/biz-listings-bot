"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** "Saved ✓" for a few seconds after a save brings the page back; then the address is tidied so a reload won't repeat it. */
export function SavedToast() {
  const params = useSearchParams();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (params.get("saved") !== "1") return;
    setShow(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("saved");
    window.history.replaceState(null, "", url.toString());
    const timer = setTimeout(() => setShow(false), 3000);
    return () => clearTimeout(timer);
  }, [params]);
  return show ? <div className="savedtoast" role="status">Saved ✓</div> : null;
}
