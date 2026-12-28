import { Mail, Phone } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, Suspense } from "react";
import { driveReady, type DriveFile, filesIn, folderLink } from "@/lib/drive";
import { type Business, dealCard, money, type Tracking } from "@/lib/db";
import { connection } from "@/lib/google";
import { dial, phones } from "@/lib/phone";
import { daysBetween, shortDay, type Span } from "@/lib/schedule";
import { tone } from "@/lib/stage-look";
import { DriveUpload } from "./drive-upload";

const SHOWN = 4;

async function Latest({ folder }: { folder: string }) {
  let files: DriveFile[] = [];
  try { files = await filesIn(folder); } catch { return <p className="fd-note">Drive didn&apos;t answer, so the files can&apos;t be listed just now.</p>; }
  if (!files.length) return <p className="fd-note">No files in its folder yet.</p>;
  const latest = [...files].sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, SHOWN);
  return (
    <ul className="side-files">
      {latest.map((f) => <li key={f.id}><a href={f.webViewLink} target="_blank" rel="noreferrer" title={f.name}>{f.name}</a><time>{shortDay(new Date(Date.parse(f.modifiedTime) + 8 * 3600e3).toISOString().slice(0, 10))}</time></li>)}
      {files.length > SHOWN ? <li><a href="#files">All {files.length} files</a></li> : null}
    </ul>
  );
}

/** Files, always in sight on a business's page: drop them on the box or anywhere on the page. */
export async function FilesBox({ id, tracking }: { id: string; tracking: Tracking | null }) {
  const connected = Boolean(await connection());
  const folder = tracking?.drive_folder_id ?? null;
  return (
    <section className="card side-card">
      <header><h2>Files</h2>{folder ? <a href={folderLink(folder)} target="_blank" rel="noreferrer">Open in Drive</a> : null}</header>
      {connected ? <DriveUpload id={id} wholePage isNew={!tracking} /> : <p className="fd-note">Google Drive isn&apos;t connected. <Link href="/sources">Connect it</Link> to drop files here.</p>}
      {folder && driveReady() ? <Suspense fallback={<p className="fd-note">Reading the folder</p>}><Latest folder={folder} /></Suspense> : null}
    </section>
  );
}

/** The few facts that matter, on one small card. What isn't known says so. */
export function GlanceBox({ business, tracking, person, spans, today, where }: {
  business: Business; tracking: Tracking | null; person: { name: string | null; email: string | null; phone: string | null } | null; spans: Span[]; today: string; where: string | null;
}) {
  const card = dealCard(business, tracking);
  const phone = phones(person?.phone ?? null)[0] ?? phones(business.phone)[0];
  const total = spans.reduce((n, s) => n + daysBetween(s.from, s.to), 0);
  const now = spans[spans.length - 1];
  const here = now && !now.fades ? daysBetween(now.from, today) : null;
  return (
    <section className="card side-card">
      <h2>At a glance</h2>
      <dl className="gl">
        <div><dt>Asking</dt><dd>{card.asking ? money(card.asking) : <span>Not known</span>}</dd></div>
        <div><dt>Profit</dt><dd>{card.profit ? money(card.profit) : <span>Not known</span>}</dd></div>
      </dl>
      {spans.length && tracking ? (
        <div className="gl-time">
          <span className="gl-bar" aria-hidden="true">{spans.map((s) => <i key={s.stage + s.from} style={{ "--tone": tone(s.stage), flexGrow: Math.max(daysBetween(s.from, s.to), total / 30, .5) } as CSSProperties} title={`${s.stage}: ${shortDay(s.from)} to ${s.to === today ? "today" : shortDay(s.to)}`} />)}</span>
          <small>{here !== null ? `${tracking.stage} for ${here} ${here === 1 ? "day" : "days"}` : `At ${tracking.stage}`}{total && spans.length > 1 ? `, ${total} days in all` : ""}</small>
        </div>
      ) : null}
      {person || phone ? (
        <div className="gl-who">
          <span><b>{person?.name || person?.email || "Contact"}</b><a href="#people">Contacts</a></span>
          {phone ? <a className="cal-x" href={`tel:${dial(phone)}`} aria-label={`Call ${phone}`} title={phone}><Phone aria-hidden="true" /></a> : null}
          {person?.email ? <a className="cal-x" href={`mailto:${person.email}`} aria-label={`Email ${person.email}`} title={person.email}><Mail aria-hidden="true" /></a> : null}
        </div>
      ) : null}
      {where ? <details className="gl-where"><summary>Where it stands</summary><p>{where}</p></details> : null}
    </section>
  );
}
