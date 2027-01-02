/**
 * The agent team as a brain: where each agent sits and what it hands to which (the Agents tab's map). No agent calls
 * another: each one writes what it did on the desk (a task, a read request, a draft, a note) and the next one picks it
 * up on its run. So every line here passes through the desk, the brain's memory, in the middle.
 */
export type Lobe = "outside" | "manager" | "senses" | "thinking" | "action" | "memory";

export type MapNode = { id: string; label: string; icon: string; x: number; y: number; lobe: Lobe };
export type MapEdge = { from: string; to: string; what: string; route?: boolean };

export const LOBES: Record<Lobe, { name: string; color: string; about: string }> = {
  manager: { name: "Manager", color: "#c99700", about: "Maia watches the whole brain and talks with you" },
  senses: { name: "Senses", color: "#2f7bea", about: "read what comes in: email, sites' copies" },
  thinking: { name: "Thinking", color: "#6c47ff", about: "read documents, weigh the deal, keep track" },
  action: { name: "Action", color: "#e67a22", about: "write, send, follow up, fetch" },
  memory: { name: "Memory", color: "#0fa58a", about: "the desk: every deal, task, email and rule" },
  outside: { name: "Outside", color: "#8a84a3", about: "" },
};

export const DESK = "The desk";

export const NODES: MapNode[] = [
  { id: "Tom", label: "Tom", icon: "🧑‍💼", x: 500, y: 620, lobe: "outside" },
  { id: "Gmail", label: "Gmail", icon: "✉️", x: 60, y: 210, lobe: "outside" },
  { id: "Drive", label: "Drive", icon: "🗂️", x: 60, y: 330, lobe: "outside" },
  { id: "Sites", label: "Listing sites", icon: "🌐", x: 60, y: 450, lobe: "outside" },
  { id: "Maia", label: "Maia", icon: "👑", x: 500, y: 62, lobe: "manager" },
  { id: DESK, label: "The desk", icon: "🧠", x: 500, y: 320, lobe: "memory" },
  { id: "Mail sorter", label: "Mail sorter", icon: "📬", x: 225, y: 215, lobe: "senses" },
  { id: "Margaret", label: "Margaret", icon: "📥", x: 330, y: 135, lobe: "senses" },
  { id: "Reply reader", label: "Reply reader", icon: "👀", x: 255, y: 325, lobe: "senses" },
  { id: "Sent check", label: "Sent check", icon: "🔎", x: 255, y: 440, lobe: "senses" },
  { id: "Deal tracker", label: "Deal tracker", icon: "🧭", x: 650, y: 130, lobe: "thinking" },
  { id: "Document reader", label: "Document reader", icon: "📄", x: 770, y: 210, lobe: "thinking" },
  { id: "Deal analyst", label: "Deal analyst", icon: "🧠", x: 820, y: 320, lobe: "thinking" },
  { id: "After-meeting agent", label: "After-meeting", icon: "🤝", x: 775, y: 430, lobe: "thinking" },
  { id: "Coach", label: "Coach", icon: "🎓", x: 905, y: 540, lobe: "thinking" },
  { id: "Task router", label: "Task router", icon: "🔀", x: 380, y: 445, lobe: "action" },
  { id: "Reply writer", label: "Reply writer", icon: "✍️", x: 655, y: 505, lobe: "action" },
  { id: "NDA checker", label: "NDA checker", icon: "🖊️", x: 640, y: 405, lobe: "action" },
  { id: "Link fetcher", label: "Link fetcher", icon: "🔗", x: 420, y: 215, lobe: "action" },
  { id: "Starter", label: "Starter", icon: "🚀", x: 255, y: 545, lobe: "action" },
  { id: "Follow-ups", label: "Follow-ups", icon: "⏰", x: 390, y: 545, lobe: "action" },
  { id: "Sender", label: "Sender (Mac)", icon: "📨", x: 150, y: 545, lobe: "action" },
];

/** What passes between them. "route" marks a deal's main path, from the broker's email to Tom's decision. */
export const EDGES: MapEdge[] = [
  { from: "Gmail", to: "Mail sorter", what: "new broker emails", route: true },
  { from: "Mail sorter", to: "Reply reader", what: "the email, filed on the right deal", route: true },
  { from: "Mail sorter", to: "Tom", what: "\"which deal is this about?\"" },
  { from: "Reply reader", to: "Margaret", what: "what the email holds", route: true },
  { from: "Reply reader", to: "NDA checker", what: "an NDA to check" },
  { from: "Reply reader", to: "Reply writer", what: "a reply is needed" },
  { from: "Margaret", to: "Link fetcher", what: "links to save" },
  { from: "Margaret", to: "Drive", what: "the deal's own files, once the sorter is sure", route: true },
  { from: "Margaret", to: "Tom", what: "a note, or \"needs you\"" },
  { from: "Link fetcher", to: "Drive", what: "the linked files" },
  { from: "Drive", to: "Document reader", what: "the deal's documents", route: true },
  { from: "Document reader", to: "Deal analyst", what: "the summary", route: true },
  { from: "Deal analyst", to: "Tom", what: "meet, ask for more, or pass? and Bonza's questions, to send or pass", route: true },
  { from: "Tom", to: "Reply writer", what: "your decision", route: true },
  { from: "Reply writer", to: "Tom", what: "an email for your yes", route: true },
  { from: "NDA checker", to: "Tom", what: "an unusual NDA to sign yourself" },
  { from: "Tom", to: "Task router", what: "tasks you give to the agents" },
  { from: "Task router", to: "Reply writer", what: "an email to write" },
  { from: "Task router", to: "Document reader", what: "read the files again" },
  { from: "Task router", to: "Sender", what: "an enquiry or follow-up" },
  { from: "Starter", to: "Sender", what: "a first enquiry" },
  { from: "Follow-ups", to: "Sender", what: "a follow-up, at 5, 12 and 20 days" },
  { from: "Sender", to: "Sites", what: "enquiries on the listing's form" },
  { from: "Sender", to: "Tom", what: "a form only you can finish" },
  { from: "Sites", to: "Sent check", what: "the site's copy of each enquiry" },
  { from: "Sent check", to: "Tom", what: "\"wrong listing text: send a correction?\"" },
  { from: "Deal tracker", to: "Tom", what: "where each deal stands, and your next step: who to call, the number, why" },
  { from: "Deal tracker", to: "After-meeting agent", what: "meetings, with their time, at any stage" },
  { from: "After-meeting agent", to: "Tom", what: "\"how did it go?\" half an hour after, then the debrief" },
  { from: "Tom", to: "Coach", what: "your yes, no and edits" },
  { from: "Coach", to: "Tom", what: "rules to approve" },
  { from: "Tom", to: "Maia", what: "questions, orders, jobs for the agents" },
  { from: "Maia", to: "Task router", what: "a job for an agent on a deal" },
  { from: "Maia", to: "Tom", what: "answers, your next step on your list, and questions in a pop-up" },
];

/** Who hands work to this agent, and whom it hands work to. */
export function connections(id: string): { from: MapEdge[]; to: MapEdge[] } {
  return { from: EDGES.filter((e) => e.to === id), to: EDGES.filter((e) => e.from === id) };
}

/**
 * The curve for a hand-off: bent toward the desk in the middle, since every hand-off goes through it. A quadratic path
 * from edge to edge of the two circles.
 */
export function curve(a: MapNode, b: MapNode, r = 30): string {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const desk = NODES.find((n) => n.id === DESK)!;
  const c = { x: mid.x + (desk.x - mid.x) * 0.35, y: mid.y + (desk.y - mid.y) * 0.35 };
  // A two-way pair (Tom and Maia) bends each way to its own side, so the two lines don't lie on top of each other.
  if (EDGES.some((e) => e.from === b.id && e.to === a.id)) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    c.x += (-dy / d) * 40;
    c.y += (dx / d) * 40;
  }
  const trim = (p: MapNode, toward: { x: number; y: number }) => {
    const dx = toward.x - p.x, dy = toward.y - p.y, d = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / d) * r, y: p.y + (dy / d) * r };
  };
  const s = trim(a, c), e = trim(b, c);
  return `M${s.x.toFixed(1)},${s.y.toFixed(1)} Q${c.x.toFixed(1)},${c.y.toFixed(1)} ${e.x.toFixed(1)},${e.y.toFixed(1)}`;
}
