import type { Api, Goals } from './types'
import { MEALS } from './types'
import { planLabel } from './nutrition'
import { burned } from './burn'
import { loadSkips, loadSwaps } from './skips'
import {
  bestE1rm, insights, isStalled, MUSCLE_LABEL, planNext, sessionsByExercise, setsText, suggest, weeklySetsByMuscle, workingSets,
} from './training'

const DAY = 24 * 3600 * 1000
const dayName = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const r0 = (n: number) => Math.round(n)

/**
 * A compact, plain-text summary of the user's own data for the coach. Only what helps answer
 * training and food questions; kept to a few thousand characters.
 */
export async function buildCoachContext(api: Api, owner: string): Promise<string> {
  const now = new Date()
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0)
  const weekAgo = new Date(startToday.getTime() - 6 * DAY)
  const [goals, exercises, sets, routines, items, workouts, schedule, weights, visits, food, activity] = await Promise.all([
    api.getGoals().catch(() => null as Goals | null),
    api.listExercises().catch(() => []),
    api.listSets().catch(() => []),
    api.listRoutines().catch(() => []),
    api.listRoutineExercises().catch(() => []),
    api.listWorkouts().catch(() => []),
    api.getSchedule().catch(() => null),
    api.listWeights().catch(() => []),
    api.listVisits().catch(() => []),
    api.listFoodEntries(weekAgo.toISOString(), new Date(startToday.getTime() + DAY).toISOString()).catch(() => []),
    api.getActivity(isoDay(now)).catch(() => null),
  ])
  const out: string[] = []
  const exName = new Map(exercises.map(e => [e.id, e.name]))
  const kg = weights.length ? weights[weights.length - 1].kg : null

  out.push(`Now: ${now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} (Norway).`)

  // Profile and goals
  if (goals) {
    const age = goals.birth_year ? now.getFullYear() - goals.birth_year : null
    const who = [goals.sex, age ? `${age} years` : null, goals.height_cm ? `${goals.height_cm} cm` : null, kg ? `${kg} kg` : null].filter(Boolean).join(', ')
    out.push(`\nPROFILE: ${who || 'not filled in'}. Activity level: ${goals.activity ?? 'not set'}.`)
    out.push(`Goal: ${goals.plan ? planLabel(goals.plan) : 'not set'}${goals.goal_weight_kg ? `, target weight ${goals.goal_weight_kg} kg` : ''}. Daily targets: ${goals.kcal} kcal, protein ${goals.protein} g, carbs ${goals.carbs} g, fat ${goals.fat} g. Wants to train ${goals.workouts_per_week}× a week.`)
  }

  // Body weight trend
  if (weights.length) {
    const last = weights[weights.length - 1]
    const monthAgo = [...weights].reverse().find(w => new Date(w.measured_at).getTime() <= now.getTime() - 28 * DAY)
    out.push(`\nWEIGHT: latest ${last.kg} kg (${dayName(new Date(last.measured_at))})${monthAgo ? `, ${monthAgo.kg} kg about 4 weeks before (${last.kg - monthAgo.kg >= 0 ? '+' : ''}${(last.kg - monthAgo.kg).toFixed(1)} kg)` : ''}. ${weights.length} weigh-ins logged.`)
  } else out.push('\nWEIGHT: none logged.')

  // Plan
  const routineName = new Map(routines.map(r => [r.id, r.name]))
  if (routines.length) {
    const week = schedule ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => `${d} ${schedule[i] ? routineName.get(schedule[i]!) ?? '?' : 'rest'}`).join(', ') : 'no fixed week (rotates)'
    out.push(`\nPLAN: ${week}.`)
    for (const r of routines) {
      const list = items.filter(i => i.routine_id === r.id).sort((a, b) => a.position - b.position)
        .map(i => `${exName.get(i.exercise_id) ?? '?'} ${i.target_sets}×${i.rep_min}${i.rep_max !== i.rep_min ? `–${i.rep_max}` : ''}`)
      out.push(`- ${r.name}: ${list.join('; ') || 'no exercises'}`)
    }
    const next = planNext(routines, workouts, schedule, loadSkips(owner), loadSwaps(owner))
    if (next) out.push(`Up next: ${next.restToday ? 'rest day today' : next.doneToday ? 'already trained today' : next.routine?.name ?? '—'}${next.skipped ? ` (just skipped ${next.skipped.name})` : ''}.`)
  } else out.push('\nPLAN: no routines yet.')

  // Recent workouts
  const done = [...workouts].sort((a, b) => b.started_at.localeCompare(a.started_at))
  const thisWeek = done.filter(w => new Date(w.started_at).getTime() >= now.getTime() - 7 * DAY).length
  out.push(`\nWORKOUTS: ${done.length} logged, ${thisWeek} in the last 7 days.`)
  for (const w of done.slice(0, 6)) {
    const mins = w.finished_at ? r0((new Date(w.finished_at).getTime() - new Date(w.started_at).getTime()) / 60000) : null
    const n = sets.filter(s => s.workout_id === w.id && !s.is_warmup).length
    out.push(`- ${dayName(new Date(w.started_at))}: ${w.name}${mins ? `, ${mins} min` : ''}, ${n} working sets${w.feel ? `, felt ${w.feel}` : ''}${w.notes ? `, note: "${w.notes.slice(0, 80)}"` : ''}`)
  }

  // Lifts: last few sessions per exercise, most recent first
  const sessions = sessionsByExercise(sets)
  const target = new Map(items.map(i => [i.exercise_id, i]))
  const recent = [...sessions.entries()]
    .filter(([, s]) => s.length)
    .sort((a, b) => b[1][b[1].length - 1].date.getTime() - a[1][a[1].length - 1].date.getTime())
    .slice(0, 14)
  if (recent.length) {
    out.push('\nLIFTS (working sets as kg×reps, newest last; e1RM = estimated 1-rep max):')
    for (const [id, s] of recent) {
      const last3 = s.slice(-3).map(x => `${dayName(x.date)} ${setsText(workingSets(x.sets))}`)
      const tip = suggest(target.get(id) ?? null, s)
      const e = s.slice(-3).map(x => r0(bestE1rm(workingSets(x.sets))))
      out.push(`- ${exName.get(id) ?? '?'}: ${last3.join(' | ')}. e1RM ${e.join(' → ')}${isStalled(s) ? '. STALLED' : ''}${tip ? `. App suggests next: ${tip.text}` : ''}`)
    }
  }

  // Muscle balance
  const loads = weeklySetsByMuscle(sets, exercises, 28).filter(l => l.perWeek > 0 || l.target > 0)
  if (loads.length) {
    out.push(`\nSETS PER MUSCLE PER WEEK (last 4 weeks avg vs target): ${loads.map(l => `${MUSCLE_LABEL[l.muscle]} ${l.perWeek.toFixed(1)}/${l.target}`).join(', ')}.`)
  }
  const tips = insights(sets, exercises, 4)
  if (tips.length) out.push(`App insights: ${tips.map(t => `${t.title} (${t.body})`).join(' ')}`)

  // Gym visits
  const v7 = visits.filter(v => new Date(v.visited_at).getTime() >= now.getTime() - 7 * DAY).length
  const v28 = visits.filter(v => new Date(v.visited_at).getTime() >= now.getTime() - 28 * DAY).length
  out.push(`\nGYM VISITS: ${v7} in the last 7 days, ${v28} in the last 4 weeks.`)

  // Food today and this week
  const today = food.filter(f => new Date(f.eaten_at).getTime() >= startToday.getTime())
  const sum = (xs: typeof food) => xs.reduce((t, f) => ({ kcal: t.kcal + f.kcal, p: t.p + f.protein, c: t.c + f.carbs, f: t.f + f.fat }), { kcal: 0, p: 0, c: 0, f: 0 })
  const t = sum(today)
  out.push(`\nFOOD TODAY: ${r0(t.kcal)} kcal, protein ${r0(t.p)} g, carbs ${r0(t.c)} g, fat ${r0(t.f)} g${goals ? ` (left: ${r0(goals.kcal - t.kcal)} kcal, ${r0(goals.protein - t.p)} g protein)` : ''}.`)
  for (const m of MEALS) {
    const xs = today.filter(f => f.meal === m)
    if (xs.length) out.push(`- ${m}: ${xs.map(f => `${f.name}${f.serving ? ` (${f.serving})` : ''} ${r0(f.kcal)} kcal`).join('; ')}`)
  }
  const earlier = food.filter(f => new Date(f.eaten_at).getTime() < startToday.getTime())
  const days = new Set(earlier.map(f => isoDay(new Date(f.eaten_at)))).size
  if (days) {
    const e = sum(earlier)
    out.push(`Last ${days} logged day(s) before today, average per day: ${r0(e.kcal / days)} kcal, protein ${r0(e.p / days)} g.`)
  }

  // Steps
  if (activity) {
    const b = burned(activity, [], kg ?? 75)
    out.push(`\nSTEPS TODAY: ${activity.steps.toLocaleString('en-GB')} (≈${b.total} kcal${b.fromHealth ? ' active energy from Apple Watch' : ''}).`)
  }

  return out.join('\n').slice(0, 15_000)
}

