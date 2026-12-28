/** The signed NDA Tom drops on its task: which files it can be, and what it's called. Pure. */
export const SIGNED_NDA = "nda_signed";
/** Gmail takes 25 MB for the whole email, and a file grows by a third inside one. */
export const MAX_BYTES = 18 * 1024 * 1024;

/** An NDA by its file name: not one of the business's documents. */
export const isNda = (file: string) => /\bnda\b|non[- ]?disclosure|confidential(?:ity)? (?:agreement|deed|undertaking)|confidentiality-deed/i.test(file);

const TYPES: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic",
};

/**
 * The name the broker sees and the type, or why it can't go. "NDA" is always in the name: that's how the document
 * reader knows it isn't one of the business's documents.
 */
export function signedFile(deal: string, name: string, size: number): { name: string; type: string } | { problem: string } {
  const ending = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toLowerCase() ?? "";
  if (!TYPES[ending]) return { problem: "That isn't a PDF, a Word file or a photo. Save the signed NDA as a PDF and drop it again." };
  if (!(size > 0)) return { problem: "That file is empty. Check it opens, then drop it again." };
  if (size > MAX_BYTES) return { problem: "That file is over 18 MB, too big to email. Save a smaller PDF and drop it again." };
  const clean = deal.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return { name: `Signed NDA - ${clean || "confidentiality agreement"}.${ending}`, type: TYPES[ending] };
}

const NOBODY = /no-?reply|do-?not-?reply|mailer-daemon|notifications?@/i;
/** Who it goes to: whoever sent the NDA. An address nobody reads falls back to the deal's contacts. */
export const goesTo = (sender: string | null, contacts: string[]): string[] => (sender && !NOBODY.test(sender) ? [sender] : contacts);
