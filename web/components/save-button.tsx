"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

/** A form's Save button that says Saving… while the form is being saved, so nobody waits wondering. */
export function SaveButton({ children = "Save", className = "btn primary", busy = "Saving…" }: { children?: ReactNode; className?: string; busy?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending ? busy : children}
    </button>
  );
}
