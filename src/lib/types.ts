export type VisitSource = 'manual' | 'arrival' | 'nfc' | 'wallet' | 'shortcut'

export interface Visit {
  id: string
  visited_at: string
  source: VisitSource
  club_name: string | null
}

export interface Club {
  id: string
  name: string
  lat: number
  lng: number
  is_favorite: boolean
}

export interface Weight {
  id: string
  measured_at: string
  kg: number
  source: 'manual' | 'health'
}

export interface BusynessInterval { begin: number; end: number; label: string; percent: number; status: 'historic' | 'current' | 'future' | string }
export interface Busyness { current: number; capacity: number; percent: number; intervals: BusynessInterval[]; fetchedAt: string }
/** Thrown when the evo-visits Edge Function hasn't been deployed yet. */
export class BusynessNotSetUp extends Error {}

export const MUSCLES = [
  'chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes', 'biceps', 'triceps', 'calves', 'core', 'other',
] as const
export type Muscle = typeof MUSCLES[number]

export interface Exercise {
  id: string
  name: string
  /** Main muscle the exercise trains. Null for lifts added before muscles existed. */
  muscle: Muscle | null
  /** Photo path in the exercise library (free-exercise-db), if it came from there. */
  image: string | null
}

export interface WorkoutSet {
  id: string
  exercise_id: string
  performed_at: string
  weight_kg: number
  reps: number
  /** Null for sets logged before workouts existed. */
  workout_id: string | null
  position: number | null
  is_warmup: boolean
}

export interface Routine {
  id: string
  name: string
  position: number
}

export interface RoutineExercise {
  id: string
  routine_id: string
  exercise_id: string
  position: number
  target_sets: number
  rep_min: number
  rep_max: number
}

export interface DailyActivity { day: string; steps: number; active_kcal: number | null; updated_at: string }

export type Schedule = (string | null)[]

export type RoutineItem = Pick<RoutineExercise, 'exercise_id' | 'target_sets' | 'rep_min' | 'rep_max'>

export interface Workout {
  id: string
  routine_id: string | null
  name: string
  started_at: string
  finished_at: string
  feel: string | null
  notes: string | null
}

export interface NewWorkout {
  routine_id: string | null
  name: string
  started_at: string
  finished_at: string
  feel: string | null
  notes: string | null
  sets: { exercise_id: string; weight_kg: number; reps: number; position: number; is_warmup: boolean }[]
}

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack']

export interface Macros {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

/** Grams per serving, as on EU food labels. Null/absent when not known. */
export interface Nutrients {
  fiber?: number | null
  sugar?: number | null
  sat_fat?: number | null
  salt?: number | null
}
export const NUTRIENT_KEYS = ['fiber', 'sugar', 'sat_fat', 'salt'] as const
export type NutrientKey = typeof NUTRIENT_KEYS[number]

export interface Food extends Macros, Nutrients {
  id: string
  name: string
  serving: string
  /** EAN/UPC barcode when the food came from a scan. */
  barcode?: string | null
}

export interface FoodEntry extends Macros, Nutrients {
  id: string
  eaten_at: string
  meal: Meal
  food_id: string | null
  name: string
  serving: string
}

export type NewFoodEntry = Omit<FoodEntry, 'id' | 'eaten_at'> & { eaten_at?: string }

export type Sex = 'male' | 'female'
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active'
export type PlanId = 'aggressive_cut' | 'cut' | 'mild_cut' | 'maintain' | 'lean_bulk' | 'bulk'

/** Daily targets plus the body stats they were worked out from. */
export interface Goals extends Macros {
  workouts_per_week: number
  sex: Sex | null
  birth_year: number | null
  height_cm: number | null
  activity: Activity | null
  goal_weight_kg: number | null
  plan: PlanId | null
  /** The first-sign-in setup has been done (or skipped). */
  onboarded: boolean
}

export const DEFAULT_GOALS: Goals = {
  kcal: 2600, protein: 160, carbs: 300, fat: 80, workouts_per_week: 4,
  sex: null, birth_year: null, height_cm: null, activity: null, goal_weight_kg: null, plan: null, onboarded: false,
}

export interface CheckInResult {
  logged: boolean
  message: string
}

/** Everything the screens need. Implemented by Supabase (real) and Demo (in-memory). */
export interface Api {
  readonly mode: 'supabase' | 'demo'
  listVisits(): Promise<Visit[]>
  checkIn(club: string | null): Promise<CheckInResult>
  deleteVisit(id: string): Promise<void>

  listClubs(): Promise<Club[]>
  addClub(name: string, lat: number, lng: number, favorite: boolean): Promise<void>
  setFavorite(id: string): Promise<void>
  deleteClub(id: string): Promise<void>

  listWeights(): Promise<Weight[]>
  addWeight(kg: number): Promise<void>
  deleteWeight(id: string): Promise<void>

  listExercises(): Promise<Exercise[]>
  addExercise(name: string, muscle: Muscle | null, image?: string | null): Promise<Exercise>
  updateExercise(id: string, patch: Partial<Pick<Exercise, 'name' | 'muscle' | 'image'>>): Promise<void>
  deleteExercise(id: string): Promise<void>
  listSets(): Promise<WorkoutSet[]>
  deleteSet(id: string): Promise<void>

  listRoutines(): Promise<Routine[]>
  listRoutineExercises(): Promise<RoutineExercise[]>
  addRoutine(name: string): Promise<Routine>
  renameRoutine(id: string, name: string): Promise<void>
  deleteRoutine(id: string): Promise<void>
  /** Replaces the routine's exercise list (order = array order). */
  setRoutineExercises(routineId: string, items: RoutineItem[]): Promise<void>
  /** The weekly rotation: routine ids in order, null = rest day. Null when you haven't set one. */
  getSchedule(): Promise<Schedule | null>
  setSchedule(s: Schedule | null): Promise<void>

  listWorkouts(): Promise<Workout[]>
  saveWorkout(w: NewWorkout): Promise<string>
  deleteWorkout(id: string): Promise<void>

  listFoods(): Promise<Food[]>
  addFood(f: Omit<Food, 'id'>): Promise<Food>
  deleteFood(id: string): Promise<void>
  /** Entries with eaten_at in [fromIso, toIso). */
  listFoodEntries(fromIso: string, toIso: string): Promise<FoodEntry[]>
  addFoodEntry(e: NewFoodEntry): Promise<void>
  deleteFoodEntry(id: string): Promise<void>
  moveFoodEntry(id: string, meal: Meal): Promise<void>
  /** Steps (and Apple Watch active energy) for a day, from the Apple Health Shortcut. `day` is YYYY-MM-DD. */
  getActivity(day: string): Promise<DailyActivity | null>
  /** "Add calories burned to my daily goal". */
  getAddBurned(): Promise<boolean>
  setAddBurned(on: boolean): Promise<void>

  getGoals(): Promise<Goals>
  saveGoals(g: Goals): Promise<void>

  getShortcutKey(): Promise<string | null>
  rotateShortcutKey(): Promise<string>

  signOut(): Promise<void>
  /** Deletes the login and all data. */
  deleteAccount(): Promise<void>

  /** Live crowd numbers for an EVO centre (via the evo-visits Edge Function). */
  centreBusyness(visitsId: string): Promise<Busyness>

  /** AI estimate of the foods in a meal photo (via the food-photo Edge Function). */
  estimatePhoto(jpegBase64: string, hint: string): Promise<PhotoEstimate>

  /** The AI coach's answer to the last user message, given a summary of the user's data. */
  askCoach(messages: CoachMessage[], context: string): Promise<string>
}

export interface CoachMessage { role: 'user' | 'model'; text: string }

export interface PhotoItem extends Nutrients { name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number }
export interface PhotoEstimate { items: PhotoItem[]; note: string }
/** The food-photo function or its Gemini key isn't set up yet. */
export class PhotoNotSetUp extends Error {}
