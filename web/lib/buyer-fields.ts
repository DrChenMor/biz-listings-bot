/** The answers the agent gives on broker forms, in the desk's settings (not in the public repository). */
export const BUYER_FIELDS = [
  ["name", "Full name"], ["first_name", "First name"], ["last_name", "Last name"], ["email", "Email for brokers"], ["phone", "Phone"],
  ["street", "Street address"], ["city", "Suburb or city"], ["state", "State"], ["postcode", "Postcode"],
  ["company", "Company buying (if any)"], ["abn", "Its ABN"], ["employment", "Employment status (e.g. Self employed)"],
  ["generation", "Year of birth or generation (e.g. Gen X)"], ["experience", "Business experience (e.g. Experienced operator: runs clinics)"],
  ["bought_before", "Have you bought a business before? (Yes / No, and what)"],
  ["funding", "Can you fund a purchase? (e.g. Yes, cash and finance pre-approved up to $1.5m)"],
  ["why", "Why are you buying a business?"], ["looking_for", "Business types you're looking for"],
] as const;

/** The saved details, read from the settings row (blank when none were saved). */
export function buyerDetails(raw: string | undefined): Record<string, string> {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}
