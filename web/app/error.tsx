"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Shown when a page or a save fails on the server, so a failed save never looks like it worked. Nothing typed is
 * lost by going back: the browser keeps the form as it was.
 */
export default function Problem({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="problem" role="alert">
      <h1>That didn&apos;t work</h1>
      <p className="lede">If you were saving something, it <strong>didn&apos;t save</strong>. Go back, check it, and try again.</p>
      {error.message && !error.digest ? <p className="note">{error.message}</p> : null}
      <div className="actions">
        <button type="button" className="btn primary" onClick={() => window.history.back()}>Go back</button>
        <button type="button" className="btn" onClick={() => reset()}>Try again</button>
        <Link href="/" className="btn">Dashboard</Link>
      </div>
      {error.digest ? <p className="lsub">Reference for Chen: {error.digest}</p> : null}
    </div>
  );
}
