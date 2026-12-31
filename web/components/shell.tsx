import { FeedbackGiven } from "./feedback";
import { saidBefore } from "@/lib/feedback-load";
import { Bot, Brain, Database, KanbanSquare, LayoutDashboard, LogOut, Mail, ScrollText, Search, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { BusyBar } from "./busy-bar";
import { SavedToast } from "./saved-toast";
import { SendNow } from "./send-now";
import { Celebrate } from "./celebrate";
import { AgentsNow } from "./agents-now";
import { ComingUp } from "./coming-up";
import { Logo } from "./logo";
import { MaiaCorner } from "./maia-corner";
import { HappenedToast } from "./happened";
import { PlannedToast } from "./later";
import { signOut } from "@/lib/actions";
import { brokenSince } from "@/lib/google";

const SCREENS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/find", label: "Find", icon: Search },
  { href: "/pipeline", label: "Pipeline", icon: KanbanSquare },
  { href: "/templates", label: "Templates", icon: Mail },
  { href: "/agent", label: "Agent", icon: Bot },
  { href: "/lessons", label: "Lessons", icon: Brain },
  { href: "/ai", label: "AI spend", icon: Wallet },
  { href: "/sources", label: "Sources", icon: Database },
  { href: "/log", label: "Log", icon: ScrollText },
];

/** The Drive warning. It streams in, so the page doesn't wait for one more database question. */
async function DriveWarning() {
  const driveDown = await brokenSince().catch(() => null);
  return driveDown ? (
    <p className="note warn noprint" role="alert">
      Google Drive is disconnected, so files can&apos;t be added and folders can&apos;t be made. <Link href="/sources">Reconnect it on Sources</Link>, signed in as contacttomharari@gmail.com.
    </p>
  ) : null;
}

/** about: the business this page is for, so Maia knows what "this one" is. */
export function Shell({ user, active, about, children }: { user: string; active: string; about?: { id: string; name: string }; children: ReactNode }) {
  return (
    <div className="app">
      <aside className="side noprint">
        <div className="brand"><Logo />Deal desk<span className="brandsub">WA businesses to approach</span></div>
        <nav className="navlist" aria-label="Main">
          {SCREENS.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={href === active ? "nav on" : "nav"} aria-current={href === active ? "page" : undefined}>
              <Icon className="navicon" aria-hidden="true" />{label}
            </Link>
          ))}
        </nav>
        <form action={signOut} className="who">
          <span className="avatar" aria-hidden="true">{user.slice(0, 1)}</span>
          <span className="whoname">{user}</span>
          <button type="submit" className="iconbtn" aria-label="Sign out" title="Sign out"><LogOut aria-hidden="true" /></button>
        </form>
      </aside>
      <main className="main">
        <Suspense fallback={null}><DriveWarning /></Suspense>
        <FeedbackGiven said={saidBefore()}>{children}
        <Suspense fallback={null}><SavedToast /><PlannedToast /><HappenedToast /><Celebrate /><SendNow /><BusyBar stamp={Date.now()} /></Suspense>
        <div className="corner">
          {active === "/" ? null : <Suspense fallback={null}><ComingUp /></Suspense>}
          <Suspense fallback={null}><AgentsNow /></Suspense>
          <Suspense fallback={null}><MaiaCorner user={user} page={active} about={about} /></Suspense>
        </div></FeedbackGiven>
      </main>
    </div>
  );
}
