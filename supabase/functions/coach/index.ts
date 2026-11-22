// EVO Stats: the AI coach. The app sends the conversation plus a short summary of the user's own
// data (goals, recent workouts, lifts, food today, weight, steps); this function asks Google Gemini
// for an answer grounded in that summary.
//
// Uses the same GEMINI_API_KEY secret as food-photo (optional GEMINI_MODEL / GEMINI_FALLBACK_MODEL).
// Deploy as "coach" with "Verify JWT" on, so only signed-in users of the app can use it.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const MAX_CONTEXT = 16_000
const MAX_MESSAGE = 2_000
const MAX_TURNS = 16

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
}

const RULES = `You are the coach inside EVO Stats, a personal gym app for people training at EVO Fitness in Norway.
You help with strength training, gym routines, progression, recovery, nutrition and body-weight goals.

How to answer:
- Answer in the language the user writes in (Norwegian or English).
- Be short and concrete: usually 2–6 sentences or a few bullets. Go longer only when asked for a plan or a full program.
- Use the user's own numbers from the data below (weights, reps, kcal, dates). Never invent data that isn't there; if something isn't logged, say so and suggest what to log.
- Plain text. You may use **bold** and "- " bullets. No tables, no headings, no emojis.
- When suggesting weights, follow the app's method: double progression (stay at a weight until every set hits the top of the rep range, then add the smallest step: 2.5 kg barbell, 2 kg dumbbells, 1 kg under 10 kg). For a stalled lift (no improvement in two sessions), suggest dropping about 10% and building back up.
- Nutrition: work from their calorie and macro goals. Protein around 1.6–2.2 g per kg body weight for people who train. Never suggest eating under about 1,500 kcal a day (men) or 1,200 (women), crash diets, fasting for many days, or getting rid of food after eating.

Safety:
- You're not a doctor or physiotherapist. For pain, injury, dizziness, chest pain or illness: tell them to stop that exercise and see a doctor or physio, and don't diagnose.
- No advice on steroids, SARMs, prohibited substances or prescription drugs. Common supplements (creatine, protein powder, caffeine) are fine at normal doses.
- If someone seems to have an unhealthy relationship with food, weight or exercise, be kind, don't give numbers that feed it, and suggest talking to someone they trust or a professional.
- Stay on training, nutrition, recovery and the app. For anything else, say briefly that you're the training coach.`

const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Number(v) || 0))

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)

  const key = Deno.env.get('GEMINI_API_KEY')
  if (!key) return reply({ error: 'not_set_up', message: 'The coach is not available right now.' }, 501)
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-flash-latest'
  const fallback = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-flash-lite-latest'

  let messages: { role: 'user' | 'model'; text: string }[] = []
  let context = ''
  try {
    const body = await req.json()
    context = String(body?.context ?? '').slice(0, MAX_CONTEXT)
    messages = (Array.isArray(body?.messages) ? body.messages : [])
      .slice(-MAX_TURNS)
      .map((m: { role?: string; text?: string }) => ({ role: m?.role === 'model' ? 'model' as const : 'user' as const, text: String(m?.text ?? '').slice(0, MAX_MESSAGE) }))
      .filter((m: { text: string }) => m.text.trim())
  } catch { /* fall through */ }
  if (!messages.length || messages[messages.length - 1].role !== 'user') return reply({ error: 'Send a question.' }, 400)
  // Gemini wants the conversation to start with the user.
  while (messages.length && messages[0].role !== 'user') messages.shift()

  const system = `${RULES}\n\nThe user's data from the app (as of ${new Date().toISOString()}):\n${context || '(no data yet)'}`
  const ask = (m: string) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(x => ({ role: x.role, parts: [{ text: x.text }] })),
      generationConfig: { temperature: 0.6, maxOutputTokens: 1200 },
    }),
    signal: AbortSignal.timeout(40_000),
  })

  // Google sometimes answers 503 (overloaded) or 429 (free limit for that model). Try the same model
  // once more after a short pause, then the lighter fallback model, which has its own limit.
  const attempts = [model, model, fallback].filter((m, i) => i < 2 || m !== model)
  let res: Response | null = null
  let used = model
  for (const [i, m] of attempts.entries()) {
    if (i > 0) await new Promise(r => setTimeout(r, i === 1 ? 1200 : 300))
    used = m
    try { res = await ask(m) } catch { res = null; continue }
    if (res.ok || ![429, 500, 502, 503, 504].includes(res.status)) break
  }
  if (!res) return reply({ error: 'timeout', message: 'The coach took too long. Try again.' }, 504)
  if (res.status === 429) return reply({ error: 'busy', message: 'The coach is busy (free limit). Try again in a minute.' }, 429)
  if (res.status >= 500 || (used === fallback && res.status === 404)) return reply({ error: 'overloaded', message: 'The coach is overloaded right now. Try again in a minute.' }, 503)
  if (!res.ok) return reply({ error: 'upstream', message: 'The coach could not answer. Try again.' }, 502)

  try {
    const data = await res.json()
    const cand = data?.candidates?.[0]
    const text: string = cand?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('').trim() ?? ''
    if (!text) {
      const blocked = cand?.finishReason === 'SAFETY' || data?.promptFeedback?.blockReason
      return reply({ error: 'empty', message: blocked ? "The coach can't help with that one." : 'The coach had nothing to say. Try asking another way.' }, 502)
    }
    return reply({ text, model: used, tokens: num(data?.usageMetadata?.totalTokenCount, 1e7) })
  } catch {
    return reply({ error: 'unreadable', message: 'The coach could not answer. Try again.' }, 502)
  }
})
