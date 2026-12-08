"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page's figures every so often while something is on its way, for up to half an hour. */
export function RefreshWhile({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const until = Date.now() + 30 * 60_000;
    const timer = setInterval(() => {
      if (Date.now() > until) clearInterval(timer);
      else if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
