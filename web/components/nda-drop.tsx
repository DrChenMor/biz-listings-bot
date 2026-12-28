"use client";

import { FileSignature } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { beginSigned, readySigned, sendSigned } from "@/lib/nda-actions";
import { sendFile } from "@/lib/send-file";

type Ready = { draft: number; to: string; file: string };
type Step = { at: "drop" } | { at: "saving"; share: number } | { at: "counting"; left: number; mail: Ready } | { at: "sending"; mail: Ready } | { at: "sent"; mail: Ready };
const SECONDS = 8;

/**
 * Drop the signed NDA: it's saved in the deal's Drive folder and goes back to the broker, attached. The countdown is
 * the moment to catch a wrong file. Leaving the page during it sends nothing: the email waits on the list.
 */
export function NdaDrop({ business, action, small = false }: { business: string; action: number; small?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const picker = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ at: "drop" });
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const open = (draft: number) => router.replace(`${path}?compose=${draft}${window.location.hash}`, { scroll: false });

  useEffect(() => {
    if (step.at !== "counting") return;
    const { left, mail } = step;
    const timer = setTimeout(() => {
      if (left > 1) { setStep({ at: "counting", left: left - 1, mail }); return; }
      setStep({ at: "sending", mail });
      void sendSigned(mail.draft).catch(() => ({ ok: false, problem: "I lost the connection. Look in Gmail's Sent folder before you drop it again." })).then((r) => {
        if (r.ok) { setStep({ at: "sent", mail }); router.replace(`${path}?sent=now${window.location.hash}`, { scroll: false }); router.refresh(); }
        else { setStep({ at: "drop" }); setProblem(r.problem ?? "It didn't go."); router.refresh(); }
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [step, path, router]);

  async function take(files: File[]) {
    if (step.at !== "drop" || !files.length) return;
    if (files.length > 1) { setProblem("One file at a time: the signed NDA."); return; }
    const file = files[0];
    setProblem(null);
    setStep({ at: "saving", share: 0 });
    try {
      const { address, type, problem: no } = await beginSigned(business, action, file.name, file.size);
      if (!address) { setStep({ at: "drop" }); setProblem(no ?? "It didn't save. Try again."); return; }
      const id = await sendFile(address, file.slice(0, file.size, type), (share) => setStep({ at: "saving", share }));
      const ready = id ? await readySigned(business, action, id) : { problem: "Google Drive didn't say it saved. Try again." };
      if (!("draft" in ready) || !ready.draft) { setStep({ at: "drop" }); setProblem(ready.problem ?? "It didn't save. Try again."); return; }
      if (!ready.to) { setStep({ at: "drop" }); open(ready.draft); return; }
      setStep({ at: "counting", left: SECONDS, mail: { draft: ready.draft, to: ready.to, file: ready.file ?? file.name } });
    } catch {
      setStep({ at: "drop" });
      setProblem("The file didn't upload. Check your connection and try again.");
    }
  }

  return (
    <div className="nd" aria-live="polite">
      {step.at === "drop" ? (
        <button type="button" className={`nd-drop${over ? " over" : ""}${small ? " small" : ""}`} onClick={() => picker.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void take(Array.from(e.dataTransfer.files)); }}>
          <FileSignature aria-hidden="true" />
          <span><b>Drop the signed NDA here</b><small>I save it in Drive and email it back to the broker</small></span>
        </button>
      ) : step.at === "saving" ? (
        <p className="nd-line">{step.share < 1 ? `Saving it in Drive, ${Math.round(step.share * 100)}%` : "Getting the email ready"}</p>
      ) : (
        <div className="nd-go">
          <span className="nd-what">
            <b>{step.at === "counting" ? `Sending in ${step.left}` : step.at === "sending" ? "Sending" : "Sent"}</b>
            <span>To {step.mail.to}</span><small>{step.mail.file}</small>
          </span>
          {step.at === "counting" ? <button type="button" className="btn" onClick={() => { const { draft } = step.mail; setStep({ at: "drop" }); open(draft); }}>Stop</button> : null}
        </div>
      )}
      {problem ? <p className="note warn" role="alert">{problem}</p> : null}
      <input ref={picker} type="file" hidden accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.heic" aria-label="Choose the signed NDA"
        onChange={(e) => { void take(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
    </div>
  );
}
