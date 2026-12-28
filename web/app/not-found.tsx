import Link from "next/link";
import { Logo } from "@/components/logo";

/** A link that leads nowhere: an old address, or a business that was removed. */
export default function NotFound() {
  return (
    <div className="problem">
      <Logo size={40} />
      <h1>There&apos;s nothing here</h1>
      <p className="lede">The link may be old, or the business may have been removed.</p>
      <div className="actions"><Link href="/" className="btn primary">Dashboard</Link><Link href="/pipeline" className="btn">Pipeline</Link></div>
    </div>
  );
}
