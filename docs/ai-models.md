# AI models for the Deal desk agents: what to use, what it costs, how to spend fewer tokens

Read on 9 December 2026 from Google's own Gemini API pages (pricing, models, caching, documents, thinking, terms,
deprecations, media resolution), plus a few independent sources. Prices are US dollars per million tokens. Prices and
model names change every few months: check the pricing page again before changing a model, and update the Prices table
on the AI spend page.

## 1. The Gemini models that matter for us

| Model id | Status | Input | Output (thinking included) | Cached input | Good for |
|---|---|---|---|---|---|
| `gemini-3.5-flash-lite` | Stable, no end date announced | $0.30 | $2.50 | $0.03 | Sorting and reading every email: cheapest current model |
| `gemini-3.1-flash-lite` | Stable, **shuts down 7 May 2027** | $0.25 | $1.50 | $0.025 | Same job, but ends in five months |
| `gemini-3.8-flash` | Stable | $0.75 until 31 Dec 2026, **$1.50 from 1 Jan 2027** | $3.75, then **$7.50** | $0.075, then $0.15 | Writing replies in Tom's voice; reading IMs and P&Ls |
| `gemini-3.6-flash` | Stable | Same as 3.8 Flash | Same | Same | The same, one step older |
| `gemini-3.1-pro-preview` | Preview | $2 (up to 200K), $4 above | $12, $18 above | $0.20 | Not needed yet |
| `gemini-4-hydrogen` / `neon` / `carbon` | New (Nov to Dec 2026) | $1.50 / $3 / $4 | $7.50 / $15 / $20 | 95% off, implicit only | Deep analysis and the deal maker, later |

Avoid: `gemini-2.5-flash` and `gemini-2.5-pro` (shut down 1 Dec 2026), `gemini-4-argon` (deprecated, routes to Carbon
from 15 Dec 2026), and any model with "preview" in its name for anything that must keep working.

**Thinking is billed as output.** Every current model "thinks" before answering, and those tokens cost the output
price. Flash-Lite models default to "minimal" thinking (near off), which is what sorting emails needs. 3.8 Flash can't
go below "low". Set the level on every call; don't leave the default.

## 2. Our choice for the inbox agent

Two steps, so the expensive model only runs when there's something to write:

1. **Every new broker email → `gemini-3.5-flash-lite`, thinking "minimal".** What is it (NDA, IM, P&L, questions,
   meeting request, decline, other)? What does it ask for? Any dates? Does it need a reply? Output is a short JSON
   answer. Roughly 2,000 tokens in and 300 out: **about $0.0014 an email**.
2. **Only when a reply is needed → `gemini-3.8-flash`, thinking "low"**, with Tom's style guide and the thread. Roughly
   5,000 in and 1,500 out (thinking included): **about $0.02 a draft at the 2027 price**.
3. **Documents:** an IM or P&L PDF is read once, when it arrives, at "low" resolution (280 tokens a page plus its text).
   A 30-page IM is about 10,000 to 17,000 tokens: about $0.02 on 3.8 Flash. The summary is saved, so the PDF is never
   sent again.

At today's volume (10 to 20 broker emails a day, a few drafts) that's **about 5 to 15 cents a day, $2 to $5 a month**,
well inside the $20 cap. The Gemini 4 models are kept for the analysis agent and deal maker.

**Prices to add on the AI spend page** before it runs (enter the 2027 price for 3.8 Flash now, so the cap never
under-counts):

| Model | Provider | Input | Output | Cache read |
|---|---|---|---|---|
| gemini-3.5-flash-lite | google | 0.30 | 2.50 | 0.03 |
| gemini-3.8-flash | google | 1.50 | 7.50 | 0.15 |

The budget code already counts Gemini's usage correctly: thinking tokens as output, cached tokens at the cache price.

## 3. Privacy (documents under NDA)

- With billing on the Google Cloud project, Google's terms (effective 23 March 2026) say it **doesn't use prompts,
  files or responses to improve its products**. The free tier without billing does. Our project has billing, so we're
  on the paid terms.
- Google keeps prompts and responses "for a limited period" only to detect abuse.
- **Logging:** projects created on or after 26 Oct 2026 keep developer logs of every call by default, for up to 55
  days. Check Logs in the Gemini platform for listings-bot and turn it off (or set 7 days) so NDA text isn't kept
  longer than needed.
- Don't join the "Contributor Tier" discount: it lets Google train on the data.

## 4. Spending fewer tokens: what works, in order

What the research and the tools agree on, ranked by how much it saves for us:

1. **Don't call the AI when a rule will do.** The desk already skips automatic emails (enquiry copies, calendar
   replies) and knows replies, documents and dates without AI. The agent only runs on emails a person wrote.
2. **Cheap model first, stronger one only when needed** (the two steps above). The common advice from people running
   email classifiers is a small model for sorting and extraction, escalating only the hard or important cases.
3. **Send only the new part of an email.** Quoted history and Tom's six-line signature are cut before anything goes to
   the model (the desk already has `newPart` for this).
4. **Keep thinking low** and **cap the output** (max tokens on every call).
5. **Read each document once** at low resolution, keep its summary, and use the summary afterwards.
6. **Short, fixed instructions first, the changing part last.** Gemini caches a repeated start automatically (90 to 95%
   off), but only from 4,096 tokens. Our prompts are smaller, so the cache will rarely kick in: don't pad prompts to
   reach it.
7. **Batch (50% off)** is for work that can wait up to a day, like nightly analysis. It isn't for the inbox agent, which
   needs to answer within the hour.

What we're **not** doing: prompt-compression libraries (Microsoft's LLMLingua and the wrappers on GitHub such as
leanctx, prompt-compressor and token-compressor). They claim 20 to 60% fewer tokens, but they're built for long
chat histories and big documents, and a July 2026 study found that cutting tokens doesn't reliably cut the bill:
in its tests a 38% token cut cost 6.8% more, because it broke caching. Its advice is to judge by **billed cost per
task done right**, which is what the AI spend page's ledger measures.

## 5. Writing like Tom

Every draft follows Tom's style guide (built from his 41 sent emails, kept privately outside this repository because
it quotes them). In short: "Hi {name}," then short lines, a thank-you that names what they sent, numbered questions,
a soft question at the end, "Cheers," and his signature. **No em dashes.** Nothing invented: unknown details are left
as blanks for Tom. Drafts only; Tom presses Send.

## 6. Which brain for which job (decided 14 December 2026)

The rule: **think only where the answer has to be weighed.** Sorting and pulling facts out of text needs no thinking:
the answer is in the text. Writing in Tom's voice needs a strong model but little thinking: it's style, not reasoning.
Weighing what an owner claimed against the numbers, or building a deal, is where thinking pays for itself.

| Brain | Model | Thinking | Agents | Cost each time |
|---|---|---|---|---|
| No AI | rules and code | - | Link fetcher, flipbook bot, follow-ups; the mail sorter when the email names the deal | $0 |
| Cheap | `gemini-3.5-flash-lite` | minimal | Mail sorter, reply reader, deal tracker, send check | about $0.001 |
| Strong | `gemini-3.8-flash` | low | Reply writer, NDA check, document reader, deal analyst, coach | about $0.01 to $0.05 (documents up to $0.25) |
| Strong, thinks harder | `gemini-3.8-flash` | medium | After-meeting agent (Meeting analyst) | about $0.02 to $0.06 a meeting |
| Deep | `claude-opus-5-5` | adaptive | Deal maker (three bundle options, term-sheet draft), when Tom's strategy document arrives | about $0.50 to $1 a deal |
| Your Claude plan | Claude, in the Claude app | - | Chat about one deal through a Deal desk connector (plan section 5) | $0 extra |

**Why Gemini first.** It's already set up (Vertex key, billing on, paid terms that don't train on our data), every
agent runs on it, and at today's volume the whole team costs about $1 to $5 a month. 3.8 Flash doubles in price on 1
January 2027; the budget already counts the 2027 price.

**Where Claude comes in.**
1. **The deal maker** runs on Claude Opus 5.5 with adaptive thinking: few runs, long strategy material, and the answer
   is advice Tom acts on, so quality matters more than cost. It needs an Anthropic API key, which Chen adds as a GitHub
   secret (never in chat or the repository). The AI budget already has Claude's prices and caps every provider.
2. **Chat about a deal** comes through a Deal desk connector in the Claude app: tools to read a deal and propose an
   Action. It uses the Claude plan, not the API.
3. **If an agent's work isn't good enough**, try the next brain up on a few past deals and compare before switching
   (for example the analyst on Claude Sonnet 5.5). Judge by cost per task done right, not by price per token.

Every agent reads Tom's rules and lessons from the Lessons page, so a better brain isn't the only way to fix a mistake:
correcting a lesson or adding a rule is free.

## Sources

- Google: [Pricing](https://ai.google.dev/gemini-api/docs/pricing), [Models](https://ai.google.dev/gemini-api/docs/models),
  [Caching](https://ai.google.dev/gemini-api/docs/caching), [Documents](https://ai.google.dev/gemini-api/docs/document-processing),
  [Thinking](https://ai.google.dev/gemini-api/docs/thinking), [Terms](https://ai.google.dev/gemini-api/terms)
  (these now redirect to aistudio.google.com/docs/...)
- [Batch inference with Gemini](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/batch-inference)
- [Token Reduction Is Not Cost Reduction (arXiv 2607.12161)](https://arxiv.org/abs/2607.12161)
- [GitHub topic: token-reduction](https://github.com/topics/token-reduction), [leanctx](https://github.com/jia-gao/leanctx),
  [prompt-compressor](https://github.com/kettertom/prompt-compressor), [token-compressor](https://github.com/base76-research-lab/token-compressor)
- Routing practice: [LLM model routing in 2026](https://www.digitalapplied.com/blog/llm-model-routing-2026-cost-quality-optimization-engineering-guide),
  [Email classification with LLMs](https://llmversus.com/use-case/email-classification)
