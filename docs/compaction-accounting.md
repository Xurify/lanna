# Long chats and what they cost

## When a chat gets too long

Every model call sends the whole chat, so a long one costs more and in the end does not fit. When the next request would pass the limit, Lanna writes notes on the start of the chat and sends those notes in its place (`src/core/compaction.ts` decides, `src/server/compaction.ts` runs it).

- **The limit** is 150,000 tokens, or the number set in Settings → AI models. It never exceeds the model's own context window less 16,000 tokens kept free for the reply.
- **How the request is counted.** The provider's count for the last finished reply, plus an estimate for anything written since. Before the first reply everything is estimated: four characters to a token, and 1,200 tokens for a picture. The estimate decides when to act; nothing shows it to the learner as a measurement.
- **Where the chat is cut.** The last 20,000 tokens or so stay word for word. The cut falls on the first question of the learner's that fits in that space. If one exchange alone is longer, it falls on a reply inside it; a tool's result never loses the call that asked for it.
- **What the notes hold.** What the learner can and cannot do yet (with their own sentences), what was explained and what made it click, and what is still open. A second round carries over what still holds in the first.
- **What the learner sees.** One line at the cut. Nothing is deleted: every message stays in the record, on the page and in an export. If the notes fail or come back empty, the chat goes on in full.

`tests/chat-summary.test.ts` covers all of this.

## Spending

Settings → Spending adds up the cost of every model call. `src/server/pricing.ts` prices a call with pi-ai's model catalog and its `calculateCost`; the browser is sent dollars and does no sums of its own.

- **These are estimates, not invoices.** They use the prices in the catalog Lanna ships with today, so updating the catalog changes the price of past calls too.
- **The four counts do not overlap.** Input is fresh input only. Cache reads, cache writes and output are counted beside it, and reasoning is part of output.
- **An unknown price stays unknown.** A call has no price when its model has left the catalog, when a count is missing, or when an old record lacks a detail the price depends on (how long a cache write was kept, or the size of each call for a model that charges more for long ones). A missing price is never shown as $0.
- **A plan is not dollars.** Calls made through a ChatGPT, GitHub Copilot or Grok subscription show the plan's name and add nothing to the total.
- **Notes on a long chat are calls too** and count toward the total.

`tests/spending.test.ts` covers the prices.
