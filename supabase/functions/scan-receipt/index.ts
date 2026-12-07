// supabase/functions/scan-receipt/index.ts
//
// AI Vision receipt extraction. Receives a base64 image from an
// authenticated Supabase user, sends it to Gemini Flash for structured
// Malaysian receipt extraction, and returns strict JSON matching the
// client's shape (src/services/receiptOcr.js).
//
// The GEMINI_API_KEY lives only in a Supabase secret — it is never
// bundled into the frontend. Deploy with:
//   supabase secrets set GEMINI_API_KEY=...
//   supabase functions deploy scan-receipt

const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-2.5-flash'
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`

const MAX_BASE64_BYTES = 8 * 1024 * 1024 // ~6 MB decoded image
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']

const CATEGORIES = [
  'Food & Drinks',
  'Transport',
  'Shopping',
  'Education',
  'Entertainment',
  'Bills',
  'Health',
  'Others',
] as const

const PROMPT = `You are a receipt parser for Malaysian receipts (often bilingual Chinese/English/Bahasa Malaysia thermal POS prints). Extract the following and respond with ONLY a JSON object (no markdown, no code fences):
{
  "merchant": string | null,          // clean shop/brand name (e.g. "RESTORAN MAMAK BAIDURI"); SKIP company registration numbers (like "202301005617 (SA0589)"), SST registration IDs, addresses, and phone numbers
  "total": number | null,             // final total paid AFTER SST/rounding — not subtotal, not cash tendered, not change
  "date": string | null,              // "YYYY-MM-DDTHH:mm" local format. Numeric dates are DAY-FIRST (DD-MM-YYYY): "08-10-2026 20:22:53" is 8 October 2026 → "2026-10-08T20:22". Use the printed time when present; use 12:00 when only a date is printed. Month-name dates (e.g. "05 DEC 2026") use the named month.
  "items": [ { "name": string, "price": number } ],
  "suggestedCategory": string,        // exactly one of: ${CATEGORIES.join(' | ')}
  "confidence": number                // 0-100, how legible and unambiguous the receipt is
}
Item rules:
- Thermal printers often wrap long item names onto a second (or third) indented line — merge them into ONE clean item name.
- Strip printer tags like "(No print)" and leading decimal quantity prefixes ("1.0 ", "2.0 ") from the name; keep the readable product name.
- Ignore trailing tax codes after the price (ST, SR, SV, ZR, ZRL, SST, T, *).
- Use each item's line-total price (for "2X ROTI CANAI ... 3.60" the price is 3.60).
- Omit subtotal/tax/rounding/change/summary lines from items.
Rules: prices are Malaysian Ringgit (RM). If a field cannot be found, use null (items: []). Never invent values.`

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function error(message: string, status: number) {
  return json({ error: message }, status)
}

interface Extraction {
  merchant: string | null
  total: number | null
  date: string | null
  items: { name: string; price: number }[]
  suggestedCategory: string
  confidence: number
}

/** Coerces the model's reply into the strict shape; null on garbage. */
function parseExtraction(raw: string): Extraction | null {
  // Strip markdown fences the model may add despite instructions.
  const text = raw.replace(/```json|```/g, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }

  const num = (v: unknown): number | null => {
    const n = typeof v === 'string' ? Number(v) : v
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null
  }

  const date =
    typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(parsed.date)
      ? parsed.date.slice(0, 16)
      : null

  const items = Array.isArray(parsed.items)
    ? parsed.items
        .filter(
          (it): it is { name: string; price: number } =>
            !!it &&
            typeof it === 'object' &&
            typeof (it as { name?: unknown }).name === 'string' &&
            num((it as { price?: unknown }).price) !== null
        )
        .map((it) => ({ name: it.name.slice(0, 60), price: num(it.price)! }))
        .slice(0, 20)
    : []

  const category = CATEGORIES.includes(parsed.suggestedCategory as (typeof CATEGORIES)[number])
    ? (parsed.suggestedCategory as string)
    : 'Others'

  return {
    merchant: typeof parsed.merchant === 'string' && parsed.merchant.trim() ? parsed.merchant.trim().slice(0, 80) : null,
    total: num(parsed.total),
    date,
    items,
    suggestedCategory: category,
    confidence: typeof parsed.confidence === 'number'
      ? Math.max(0, Math.min(100, Math.round(parsed.confidence)))
      : 60,
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return error('Method not allowed.', 405)
  }

  // Auth: the caller must present a valid Supabase user JWT. This keeps
  // the (metered) Gemini call from being abused anonymously.
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) {
    return error('Missing Authorization header.', 401)
  }
  const { createClient } = await import('npm:@supabase/supabase-js@2')
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    }
  )
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return error('Invalid or expired session.', 401)
  }

  const apiKey = Deno.env.get('GEMINI_API_KEY')
  if (!apiKey) {
    console.error('GEMINI_API_KEY secret is not set.')
    return error('Receipt scanning is not configured.', 503)
  }

  let body: { imageBase64?: unknown; mimeType?: unknown }
  try {
    body = await req.json()
  } catch {
    return error('Body must be JSON: { imageBase64, mimeType }.', 400)
  }
  const { imageBase64, mimeType } = body
  if (typeof imageBase64 !== 'string' || !imageBase64) {
    return error('imageBase64 is required.', 400)
  }
  if (imageBase64.length > MAX_BASE64_BYTES) {
    return error('Image is too large (max ~6 MB).', 413)
  }
  // Strip a data URL prefix if the client sent one.
  const base64 = imageBase64.replace(/^data:[^;]+;base64,/, '')
  const mime = typeof mimeType === 'string' ? mimeType.toLowerCase() : 'image/jpeg'
  if (!ALLOWED_MIME.includes(mime)) {
    return error(`Unsupported image type: ${mime}.`, 415)
  }

  const payload = {
    contents: [
      {
        parts: [
          { text: PROMPT },
          { inline_data: { mime_type: mime, data: base64 } },
        ],
      },
    ],
    generationConfig: { temperature: 0.1, maxOutputTokens: 2048, responseMimeType: 'application/json' },
  }

  let reply: string | null = null
  try {
    const res = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      console.error('Gemini API error', res.status, await res.text())
      return error('Vision model request failed.', 502)
    }
    const data = await res.json()
    reply = data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? '')
      .join('') ?? null
  } catch (err) {
    console.error('Gemini fetch threw', err)
    return error('Vision model request failed.', 502)
  }

  const extraction = reply ? parseExtraction(reply) : null
  if (!extraction) {
    return error('Could not parse the receipt image.', 422)
  }
  return json({ ...extraction, source: 'ai-vision' })
})
