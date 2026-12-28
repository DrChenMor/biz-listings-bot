import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { calendarEvents, grantedScopes } from "@/lib/google";
import { DAY } from "@/lib/schedule";

export const dynamic = "force-dynamic";

/** Tom's Google Calendar for the days on screen. state: on, off (not connected), api_off, or broken (couldn't be read now). */
export async function GET(request: Request) {
  await requireUser();
  const q = new URL(request.url).searchParams;
  const from = q.get("from") ?? "";
  const days = Number(q.get("days"));
  if (!DAY.test(from) || !Number.isInteger(days) || days < 1 || days > 62) return NextResponse.json({ error: "Which days?" }, { status: 400 });
  const none = (state: string) => NextResponse.json({ state, events: [] });
  if (!(await grantedScopes()).includes("calendar")) return none("off");
  try {
    return NextResponse.json({ state: "on", events: await calendarEvents(from, days) });
  } catch (e) {
    return none(/has not been used|is disabled|SERVICE_DISABLED/i.test(String(e)) ? "api_off" : "broken");
  }
}
