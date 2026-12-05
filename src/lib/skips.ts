import type { Skip, Swap } from './training'

/** Skipped workouts are kept on this phone, per account. Only the last 4 weeks are kept. */
const key = (owner: string) => `evo-stats.skips.${owner}`

export function loadSkips(owner: string): Skip[] {
  try {
    const list = JSON.parse(localStorage.getItem(key(owner)) ?? '[]') as Skip[]
    const cutoff = Date.now() - 28 * 86_400_000
    return Array.isArray(list) ? list.filter(s => s && typeof s.routine_id === 'string' && new Date(s.at).getTime() > cutoff) : []
  } catch { return [] }
}

function save(owner: string, list: Skip[]) {
  try { localStorage.setItem(key(owner), JSON.stringify(list)) } catch { /* private mode: skips just aren't remembered */ }
}

export function addSkip(owner: string, routineId: string) {
  save(owner, [...loadSkips(owner), { routine_id: routineId, at: new Date().toISOString() }])
}

export function undoSkip(owner: string) {
  save(owner, loadSkips(owner).slice(0, -1))
}

/** Swaps ("train Push instead of Legs") are kept the same way. */
const swapKey = (owner: string) => `evo-stats.swaps.${owner}`

export function loadSwaps(owner: string): Swap[] {
  try {
    const list = JSON.parse(localStorage.getItem(swapKey(owner)) ?? '[]') as Swap[]
    const cutoff = Date.now() - 28 * 86_400_000
    return Array.isArray(list) ? list.filter(s => s && typeof s.routine_id === 'string' && typeof s.planned_id === 'string' && new Date(s.at).getTime() > cutoff) : []
  } catch { return [] }
}

export function addSwap(owner: string, routineId: string, plannedId: string, index: number) {
  try {
    localStorage.setItem(swapKey(owner), JSON.stringify([...loadSwaps(owner), { routine_id: routineId, planned_id: plannedId, index, at: new Date().toISOString() }]))
  } catch { /* private mode: the plan just won't swap */ }
}
