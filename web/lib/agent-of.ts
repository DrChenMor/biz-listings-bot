/** Which agent made a task, by its kind: "Not right" on the task goes to that agent as a lesson. */
const BY_KIND: Record<string, string> = {
  decide: "Deal analyst", next_step: "Deal tracker", nda: "NDA checker", not_available: "Reply reader", reply: "Reply reader",
  read_send: "Sender", stuck: "Sender", sent_wrong: "Sent check", calendar_add: "Maia", question: "Maia", inbox: "Mail sorter",
  which_deal: "Mail sorter", meeting_notes: "After-meeting agent", no_reply: "Follow-ups", read_failed: "Document reader",
  send_form: "Link fetcher", start_by_hand: "Starter", start_again: "Starter",
};

export function agentOf(kind: string | null | undefined): string {
  return (kind && BY_KIND[kind]) || "Maia";
}
