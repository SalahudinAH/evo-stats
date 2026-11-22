import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Sparkles } from 'lucide-react'
import type { Nav } from '../App'
import type { CoachMessage } from '../lib/types'
import { buildCoachContext } from '../lib/coachContext'

const SUGGESTIONS = [
  'How is my training going?',
  'What should I eat for the rest of today?',
  'Which lift should I focus on, and why?',
  'Am I on track with my weight goal?',
]
const KEEP = 40 // messages kept on the phone

const storeKey = (owner: string) => `evo-stats.coach.${owner}`
function load(owner: string): CoachMessage[] {
  try { return JSON.parse(localStorage.getItem(storeKey(owner)) ?? '[]') as CoachMessage[] } catch { return [] }
}
function save(owner: string, m: CoachMessage[]) {
  try { localStorage.setItem(storeKey(owner), JSON.stringify(m.slice(-KEEP))) } catch { /* storage full or blocked */ }
}

/** **bold** inside a line. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : <Fragment key={i}>{part}</Fragment>)
}

/** The coach writes plain text with **bold** and "- " bullets. */
function Formatted({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let bullets: string[] = []
  const flush = () => {
    if (bullets.length) blocks.push(<ul key={`u${blocks.length}`}>{bullets.map((b, i) => <li key={i}>{inline(b)}</li>)}</ul>)
    bullets = []
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const m = line.match(/^[-*•]\s+(.*)$/) ?? line.match(/^\d+[.)]\s+(.*)$/)
    if (m) { bullets.push(m[1]); continue }
    flush()
    if (line) blocks.push(<p key={`p${blocks.length}`}>{inline(line.replace(/^#+\s*/, ''))}</p>)
  }
  flush()
  return <>{blocks}</>
}

/** How much of the screen the iPhone keyboard covers. */
function useKeyboard(): number {
  const [kb, setKb] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setKb(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update) }
  }, [])
  return kb
}

/** Chat with an AI coach that sees a summary of your own training, food and weight. */
export function Coach({ nav }: { nav: Nav }) {
  const [messages, setMessages] = useState<CoachMessage[]>(() => load(nav.owner))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const context = useRef<{ at: number; text: string } | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const kb = useKeyboard()

  useEffect(() => { save(nav.owner, messages) }, [nav.owner, messages])
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) }, [messages.length, busy, kb])

  async function send(question: string) {
    const q = question.trim()
    if (!q || busy) return
    const next = [...messages, { role: 'user' as const, text: q }]
    setMessages(next)
    setText('')
    setError(null)
    setBusy(true)
    try {
      // The data summary is rebuilt at most once a minute, so follow-ups are quick.
      if (!context.current || Date.now() - context.current.at > 60_000) {
        context.current = { at: Date.now(), text: await buildCoachContext(nav.api, nav.owner) }
      }
      const answer = await nav.api.askCoach(next.slice(-16), context.current.text)
      setMessages(m => [...m, { role: 'model', text: answer }])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The coach could not answer. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function retry() {
    const last = messages[messages.length - 1]
    if (last?.role !== 'user') return
    setMessages(m => m.slice(0, -1))
    send(last.text)
  }

  return (
    <div className="screen coach">
      <header className="screen-head coach-head">
        <h1>Coach</h1>
        {messages.length > 0 && !busy && (
          <button className="btn-text" onClick={() => { if (confirm('Start a new chat? This one is deleted.')) { setMessages([]); setError(null) } }}>New chat</button>
        )}
      </header>

      {messages.length === 0 && (
        <div className="coach-empty">
          <span className="coach-badge"><Sparkles size={22} strokeWidth={2} /></span>
          <p>Ask about your training, progress or food. The coach looks at your workouts, lifts, goals, weight and what you've eaten today.</p>
          <div className="coach-chips">
            {SUGGESTIONS.map(s => <button key={s} className="coach-chip" onClick={() => send(s)}>{s}</button>)}
          </div>
        </div>
      )}

      <div className="coach-list">
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role === 'user' ? 'me' : 'ai'}`}>
            {m.role === 'user' ? m.text : <Formatted text={m.text} />}
          </div>
        ))}
        {busy && <div className="bubble ai typing" aria-label="The coach is writing"><span /><span /><span /></div>}
        {error && (
          <div className="coach-error">
            <span>{error}</span>
            <button className="btn-text" onClick={retry}>Try again</button>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <p className="tiny muted coach-note">AI coach: it can get things wrong. Not medical advice; for pain or injury, see a doctor or physio.</p>

      <form className={`coach-compose ${kb > 0 ? 'kb' : ''}`} style={kb > 0 ? { bottom: kb } : undefined}
        onSubmit={e => { e.preventDefault(); send(text) }}>
        <textarea ref={inputRef} rows={1} value={text} placeholder="Ask your coach…" aria-label="Message to the coach" maxLength={2000}
          onChange={e => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px` }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); send(text) } }} />
        <button type="submit" className="coach-send" aria-label="Send" disabled={busy || !text.trim()}><ArrowUp size={20} strokeWidth={2.6} /></button>
      </form>
    </div>
  )
}
