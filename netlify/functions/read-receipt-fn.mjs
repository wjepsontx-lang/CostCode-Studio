// Reads one receipt photo with Claude and returns what is on it (merchant, date, card, total, items)
// plus a coding suggestion picked only from the company's own cost-code list.
// The API key lives in the Netlify environment variable ANTHROPIC_API_KEY and never reaches the browser.
// The response is streamed (a few spaces while Claude works, then the JSON) so a slow read is not cut off.
import Anthropic from "@anthropic-ai/sdk";

export const config = { path: "/api/read-receipt-fn" }; // backup route; the app tries the edge function first

const MAX_IMAGE_BASE64 = 5_000_000; // the app shrinks photos first; this is a safety cap

const RECEIPT_TOOL = {
  name: "record_receipt",
  description: "Record everything that can be read from the receipt photo, and a coding suggestion.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["readable", "merchant", "merchant_type", "date", "card_last4", "total", "subtotal", "tax", "payment_method", "fuel_kind", "fuel_gallons", "items", "summary", "job_text", "coding"],
    properties: {
      readable: { type: "boolean", description: "false if the photo is not a receipt or is too blurry to read the total" },
      merchant: { type: "string", description: "Store or business name as printed, e.g. 'AutoZone #3543'. Empty if unreadable." },
      merchant_type: { type: "string", description: "One or two words: fuel station, restaurant, hardware store, auto parts, office supply, hotel, equipment rental, other" },
      date: { type: "string", description: "Purchase date as YYYY-MM-DD, empty if not readable" },
      card_last4: { type: "string", description: "Last four digits of the card used, from a masked number like XXXX1070. Empty if not shown." },
      total: { type: "number", description: "The final amount charged to the card, including tax and tip. 0 if not readable." },
      subtotal: { type: "number", description: "0 if not shown" },
      tax: { type: "number", description: "0 if not shown" },
      payment_method: { type: "string", description: "e.g. 'Visa', 'Mastercard', 'cash'; empty if not shown" },
      fuel_kind: { type: "string", enum: ["", "Gasoline", "Diesel", "DEF"], description: "Only if the receipt is for fuel or DEF" },
      fuel_gallons: { type: "number", description: "0 if not fuel" },
      items: {
        type: "array",
        description: "Each purchased line item",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["description", "amount"],
          properties: { description: { type: "string" }, amount: { type: "number" } },
        },
      },
      summary: { type: "string", description: "One short sentence: what was bought" },
      job_text: { type: "string", description: "Any job name, job number or P.O. printed on the receipt (e.g. 'CROWLEY ISD 11'); empty if none" },
      coding: {
        type: "object",
        additionalProperties: false,
        required: ["gl", "cost_code", "class", "confidence", "reason"],
        properties: {
          gl: { type: "string" },
          cost_code: { type: "string", description: "Empty for GL-only accounts" },
          class: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          reason: { type: "string" },
        },
      },
    },
  },
};

function systemPrompt(company, codes, glOnly, patterns) {
  return `You read construction-company credit card receipts for ${company}. Read the photo carefully, even if it is crumpled, rotated or faded. Report only what is printed on the receipt; leave a field empty (or 0) rather than guess.

Then suggest accounting coding, choosing only from the lists below.
- "high" confidence only when the items clearly fit exactly one code (for example a fuel receipt, or every item is the same kind of material).
- Mixed or unclear purchases, or anything you are not sure about: "medium" or "low". A blank, unsure answer is better than a wrong one.
- Meals and food: use the GL-only meals account listed below, with an empty cost code and class.
- The company's own habits below come first: when the receipt fits one of them, use it with "high" confidence.

How ${company} usually codes these purchases:
${patterns || "(none provided)"}

${company} cost codes (G/L | cost code | description | class):
${codes || "(none provided)"}

GL-only accounts (no cost code or class):
${glOnly || "(none provided)"}

Always answer by calling the record_receipt tool.`;
}

// The key is normally ANTHROPIC_API_KEY; if it was saved under another name, use any variable holding an Anthropic key.
function findKey() {
  const fromNetlify = (name) => { try { return globalThis.Netlify?.env?.get(name) || ""; } catch { return ""; } };
  const direct = process.env.ANTHROPIC_API_KEY || fromNetlify("ANTHROPIC_API_KEY");
  if (direct) return direct;
  for (const [, v] of Object.entries(process.env)) if (typeof v === "string" && v.trim().startsWith("sk-ant-")) return v.trim();
  try { const all = globalThis.Netlify?.env?.toObject?.() || {}; for (const v of Object.values(all)) if (typeof v === "string" && v.trim().startsWith("sk-ant-")) return v.trim(); } catch {}
  return "";
}

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  const apiKey = findKey();
  if (!apiKey) return json({ error: "no_key", message: "ANTHROPIC_API_KEY is not set in Netlify" }, 501);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const { image, media_type, company = "", codes = "", gl_only = "", patterns = "", note = "" } = body || {};
  if (typeof image !== "string" || !image || image.length > MAX_IMAGE_BASE64) return json({ error: "Missing or too-large image" }, 400);
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(media_type)) return json({ error: "Unsupported image type" }, 400);

  const client = new Anthropic({ apiKey });
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const beat = setInterval(() => controller.enqueue(encoder.encode(" ")), 3000);
      const finish = (obj) => { clearInterval(beat); controller.enqueue(encoder.encode(JSON.stringify(obj))); controller.close(); };
      try {
        const t0 = Date.now();
        const call = client.beta.messages.stream({
            model: "claude-opus-5-5",
            max_tokens: 16000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: "low" }, // keeps each read well inside Netlify's time limit
            system: systemPrompt(String(company).slice(0, 40), String(codes).slice(0, 40000), String(gl_only).slice(0, 8000), String(patterns).slice(0, 4000)),
            tools: [RECEIPT_TOOL],
            messages: [
              {
                role: "user",
                content: [
                  { type: "image", source: { type: "base64", media_type, data: image } },
                  { type: "text", text: `Read this receipt and call record_receipt.${note ? ` Note from the person who turned it in: "${String(note).slice(0, 300)}"` : ""}` },
                ],
              },
            ],
          });
        // Netlify ends a function after about 30 seconds; stop at 26 so the app gets a clear answer instead of nothing.
        let timer;
        const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve("timeout"), 26000); });
        const message = await Promise.race([call.finalMessage(), timeout]);
        clearTimeout(timer);
        console.log("read-receipt", message === "timeout" ? "timeout" : `done in ${Date.now() - t0} ms, stop ${message.stop_reason}`);
        if (message === "timeout") { try { call.abort(); } catch {} return finish({ error: "timeout" }); }

        if (message.stop_reason === "refusal") return finish({ error: "refused" });
        const used = message.content.find((b) => b.type === "tool_use" && b.name === "record_receipt");
        if (!used) return finish({ error: "no_result" });
        finish({ ok: true, receipt: used.input, model: message.model });
      } catch (err) {
        let kind = "error";
        if (err instanceof Anthropic.AuthenticationError) kind = "bad_key";
        else if (err instanceof Anthropic.RateLimitError) kind = "rate_limited";
        else if (err instanceof Anthropic.BadRequestError) kind = "bad_request";
        else if (err instanceof Anthropic.APIConnectionError) kind = "connection";
        finish({ error: kind, message: String(err?.message || err).slice(0, 300) });
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
};
