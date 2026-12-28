"use client";

import { Check, TriangleAlert, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { beginUpload, uploaded } from "@/lib/actions";
import { sendFile } from "@/lib/send-file";

type Item = { key: number; name: string; done: number; status: "sending" | "done" | "failed"; problem?: string };
let lastKey = 0;

/**
 * Drop files here, or choose them, and they're saved in the business's Drive folder, which is made when there isn't one.
 * wholePage: a file dropped anywhere on the page counts, unless something else on the page takes it (the signed NDA).
 */
export function DriveUpload({ id, wholePage = false, small = false, isNew = false }: {
  id: string; wholePage?: boolean; small?: boolean;
  /** Not in the pipeline yet: the first file puts it on the Shortlist, and the box says so. */
  isNew?: boolean;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(false);

  const upload = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setReading(false);
    const batch = files.map((file) => ({ file, key: ++lastKey }));
    const update = (key: number, change: Partial<Item>) => setItems((all) => all.map((item) => (item.key === key ? { ...item, ...change } : item)));
    setItems((all) => [...all.filter((i) => i.status === "sending"), ...batch.map(({ file, key }) => ({ key, name: file.name, done: 0, status: "sending" as const }))]);
    const send = async ({ file, key }: (typeof batch)[number]) => {
      try {
        const { address, problem } = await beginUpload(id, file.name, file.type, file.size);
        if (!address) { update(key, { status: "failed", problem }); return null; }
        await sendFile(address, file, (share) => update(key, { done: share }));
        update(key, { done: 1, status: "done" });
        return file.name;
      } catch {
        update(key, { status: "failed" });
        return null;
      }
    };
    // One at a time until one is saved: that one makes the folder when there isn't one, and two at once would make two.
    const saved: string[] = [];
    let next = 0;
    while (next < batch.length && !saved.length) { const name = await send(batch[next++]); if (name) saved.push(name); }
    for (const name of await Promise.all(batch.slice(next).map(send))) if (name) saved.push(name);
    if (saved.length) setReading((await uploaded(id, saved).catch(() => ({ reading: false }))).reading);
    router.refresh();
  }, [id, router]);

  useEffect(() => {
    if (!wholePage) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const files = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes("Files"));
    const drag = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      setOver(true);
      clearTimeout(timer);
      timer = setTimeout(() => setOver(false), 250); // dragover repeats while the file is over the page
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      setOver(false);
      if (e.defaultPrevented) return; // the signed NDA's own box took it
      e.preventDefault();
      void upload(Array.from(e.dataTransfer!.files));
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("drop", drop);
    return () => { clearTimeout(timer); window.removeEventListener("dragover", drag); window.removeEventListener("drop", drop); };
  }, [wholePage, upload]);

  const sending = items.filter((i) => i.status === "sending").length;
  const done = items.filter((i) => i.status === "done").length;
  return (
    <div className="fd">
      <button type="button" className={`fd-drop${over ? " over" : ""}${small ? " small" : ""}`} onClick={() => picker.current?.click()}
        onDragOver={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes("Files")) setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); void upload(Array.from(e.dataTransfer.files)); }}>
        <Upload aria-hidden="true" />
        <span><b>{over ? "Let go to save it" : "Drop files here"}</b><small>{isNew ? "Saved in Drive, and it goes on your Shortlist" : "Or tap to choose. Saved in Drive"}</small></span>
      </button>
      <input ref={picker} type="file" multiple hidden aria-label="Choose files to save in the Drive folder"
        onChange={(e) => { void upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      {items.length ? (
        <ul className="fd-list" aria-live="polite">
          {items.map((item) => (
            <li key={item.key} className={item.status}>
              {item.status === "done" ? <Check aria-hidden="true" /> : item.status === "failed" ? <TriangleAlert aria-hidden="true" /> : <i aria-hidden="true" style={{ "--p": item.done } as React.CSSProperties} />}
              <span><b>{item.name}</b>{item.status === "failed" ? <small>{item.problem ?? "It didn't upload. Try again."}</small> : null}</span>
              {item.status === "sending" ? <em>{Math.round(item.done * 100)}%</em> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {done && !sending ? <p className="fd-note">{reading ? "Saved in Drive. The agents have been asked to read it." : "Saved in Drive."}</p> : null}
    </div>
  );
}
