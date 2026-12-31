import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PRACTICE_PROGRESS_KEY,
  PRACTICE_PROGRESS_VERSION,
  abandonPracticeSession,
  activePracticeSession,
  beginPracticeSession,
  completePracticeSession,
  emptyPracticeProgress,
  hitRate,
  loadPracticeProgress,
  parsePracticeProgress,
  practiceExerciseKey,
  practiceStatsByCharacter,
  practiceTotals,
  recordPracticeAttempt,
  savePracticeProgress,
  serializePracticeProgress,
  totalsForCharacter,
  totalsForExercise,
} from '../src/renderer/practice/practiceProgress.ts'

interface FakeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  snapshot(): Record<string, string>
}

function memoryStorage(seed: Record<string, string> = {}): FakeStorage {
  const data = new Map<string, string>(Object.entries(seed))
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => { data.set(key, value) },
    snapshot: () => Object.fromEntries(data),
  }
}

const base = { character: 'Jin', exerciseId: 'combo-jin-1', notation: '1,2,3' }

function started(now = 1000) {
  const result = beginPracticeSession(emptyPracticeProgress(), base, { now, id: 'ses-jin-1' })
  assert.ok(result.ok)
  return result
}

// 1. Inicio de sesión y ejercicio
test('1. inicio: abre una sesión activa reutilizable para el mismo personaje y ejercicio', () => {
  const first = started()
  assert.equal(first.created, true)
  assert.equal(first.session.status, 'active')
  assert.equal(first.session.character, 'Jin')
  assert.equal(first.session.exerciseId, 'combo-jin-1')
  assert.equal(first.session.startedAt, 1000)
  assert.equal(first.session.attempts, 0)
  assert.equal(first.session.hits, 0)
  assert.equal(activePracticeSession(first.progress, 'Jin', 'combo-jin-1')?.id, 'ses-jin-1')

  // Volver a iniciar exactamente lo mismo no duplica la sesión activa.
  const again = beginPracticeSession(first.progress, base, { now: 2000, id: 'ses-jin-2' })
  assert.ok(again.ok)
  assert.equal(again.created, false)
  assert.equal(again.session.id, 'ses-jin-1')
  assert.equal(again.progress.sessions.length, 1)
})

// 2. Acierto
test('2. acierto: suma intento y acierto en sesión y estadística del ejercicio', () => {
  const session = started()
  const result = recordPracticeAttempt(session.progress, session.session.id, 'att-1', true, 1500)
  assert.ok(result.ok)
  assert.equal(result.duplicate, false)
  assert.equal(result.session.attempts, 1)
  assert.equal(result.session.hits, 1)
  assert.deepEqual(result.entry, {
    character: 'Jin',
    exerciseId: 'combo-jin-1',
    notation: '1,2,3',
    attempts: 1,
    hits: 1,
    lastAt: 1500,
  })
  assert.equal(hitRate(result.entry), 100)
})

// 3. Fallo
test('3. fallo: suma intento pero no acierto', () => {
  const session = started()
  const result = recordPracticeAttempt(session.progress, session.session.id, 'att-1', false, 1500)
  assert.ok(result.ok)
  assert.equal(result.session.attempts, 1)
  assert.equal(result.session.hits, 0)
  assert.ok('entry' in result)
  assert.equal(result.entry?.attempts, 1)
  assert.equal(result.entry?.hits, 0)
  assert.equal(hitRate(result.entry), 0)
})

// 4. Cancelación / abandono
test('4. cancelación/abandono: cierra la sesión sin borrar lo ya registrado y bloquea nuevos intentos', () => {
  const session = started()
  const hit = recordPracticeAttempt(session.progress, session.session.id, 'att-1', true, 1500)
  assert.ok(hit.ok)
  const abandoned = abandonPracticeSession(hit.progress, session.session.id, 2000)
  assert.ok(abandoned.ok)
  assert.equal(abandoned.changed, true)
  assert.equal(abandoned.session.status, 'abandoned')
  assert.equal(abandoned.session.endedAt, 2000)
  assert.equal(abandoned.session.attempts, 1)
  assert.equal(abandoned.session.hits, 1)
  assert.deepEqual(totalsForExercise(abandoned.progress, 'Jin', 'combo-jin-1'), { attempts: 1, hits: 1 })
  assert.equal(activePracticeSession(abandoned.progress, 'Jin', 'combo-jin-1'), undefined)

  const late = recordPracticeAttempt(abandoned.progress, session.session.id, 'att-2', true, 2100)
  assert.equal(late.ok, false)
  if (!late.ok) assert.equal(late.error, 'no_active_session')

  // Abandonar otra vez es idempotente y no altera la marca de tiempo.
  const again = abandonPracticeSession(abandoned.progress, session.session.id, 3000)
  assert.ok(again.ok)
  assert.equal(again.changed, false)
  assert.equal(again.session.endedAt, 2000)
})

// 5. Doble registro
test('5. doble registro: el mismo intento no se cuenta dos veces', () => {
  const session = started()
  const first = recordPracticeAttempt(session.progress, session.session.id, 'att-1', true, 1500)
  assert.ok(first.ok)
  const duplicate = recordPracticeAttempt(first.progress, session.session.id, 'att-1', true, 1600)
  assert.ok(duplicate.ok)
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.progress, first.progress)
  assert.equal(duplicate.session.attempts, 1)
  assert.equal(duplicate.session.hits, 1)
  assert.equal(totalsForExercise(duplicate.progress, 'Jin', 'combo-jin-1').attempts, 1)

  const next = recordPracticeAttempt(duplicate.progress, session.session.id, 'att-2', false, 1700)
  assert.ok(next.ok)
  assert.equal(next.duplicate, false)
  assert.equal(next.session.attempts, 2)
  assert.equal(next.session.hits, 1)
})

// 6. Estadísticas
test('6. estadísticas: totales coherentes por ejercicio, personaje y global', () => {
  const s1 = started()
  const jinHit = recordPracticeAttempt(s1.progress, s1.session.id, 'a', true, 1100)
  assert.ok(jinHit.ok)
  const jin = recordPracticeAttempt(jinHit.progress, s1.session.id, 'b', false, 1200)
  assert.ok(jin.ok)
  const finished = completePracticeSession(jin.progress, s1.session.id, 1300)
  assert.ok(finished.ok)
  assert.equal(finished.session.status, 'completed')
  assert.equal(finished.session.endedAt, 1300)

  const s2 = beginPracticeSession(finished.progress, { character: 'Kazuya', exerciseId: 'combo-kaz-1' }, { now: 2000, id: 'ses-kaz-1' })
  assert.ok(s2.ok)
  const kaz = recordPracticeAttempt(s2.progress, s2.session.id, 'c', true, 2100)
  assert.ok(kaz.ok)

  assert.deepEqual(totalsForExercise(kaz.progress, 'Jin', 'combo-jin-1'), { attempts: 2, hits: 1 })
  assert.deepEqual(totalsForCharacter(kaz.progress, 'Jin'), { attempts: 2, hits: 1 })
  assert.deepEqual(totalsForCharacter(kaz.progress, 'Kazuya'), { attempts: 1, hits: 1 })
  assert.deepEqual(practiceTotals(kaz.progress), { attempts: 3, hits: 2 })
  assert.equal(hitRate(totalsForCharacter(kaz.progress, 'Jin')), 50)
})

// 7. Porcentajes con 0 intentos
test('7. porcentajes con 0 intentos: siempre 0 y nunca NaN', () => {
  assert.equal(hitRate(undefined), 0)
  assert.equal(hitRate({ attempts: 0, hits: 0, lastAt: 0 }), 0)
  assert.equal(hitRate({ attempts: 0, hits: 0 }), 0)
  const empty = emptyPracticeProgress()
  assert.deepEqual(totalsForExercise(empty, 'Jin', 'combo-jin-1'), { attempts: 0, hits: 0 })
  assert.deepEqual(totalsForCharacter(empty, 'Jin'), { attempts: 0, hits: 0 })
  assert.deepEqual(practiceTotals(empty), { attempts: 0, hits: 0 })
  assert.equal(hitRate(practiceTotals(empty)), 0)
})

// 8. Persistencia
test('8. persistencia: guarda y recupera solo en la clave versionada de Practice', () => {
  const session = started()
  const result = recordPracticeAttempt(session.progress, session.session.id, 'att-1', true, 1500)
  assert.ok(result.ok)
  const storage = memoryStorage()
  assert.equal(savePracticeProgress(result.progress, storage), true)
  assert.deepEqual(Object.keys(storage.snapshot()), [PRACTICE_PROGRESS_KEY])
  assert.equal(PRACTICE_PROGRESS_KEY, 't8_practice_progress_v1')
  assert.equal(PRACTICE_PROGRESS_VERSION, 1)
  assert.deepEqual(loadPracticeProgress(storage), result.progress)
})

// 9. Recuperación tras reinicializar
test('9. recuperación tras reinicializar: parsea el JSON guardado y retoma la sesión activa', () => {
  const session = started()
  const hit = recordPracticeAttempt(session.progress, session.session.id, 'att-1', true, 1500)
  assert.ok(hit.ok)
  const storage = memoryStorage()
  savePracticeProgress(hit.progress, storage)

  // Simula un proceso nuevo: solo queda el texto persistido.
  const raw = storage.getItem(PRACTICE_PROGRESS_KEY)
  assert.ok(raw)
  const reloaded = parsePracticeProgress(raw)
  assert.deepEqual(reloaded, hit.progress)
  const active = activePracticeSession(reloaded, 'Jin', 'combo-jin-1')
  assert.equal(active?.id, 'ses-jin-1')
  assert.equal(active?.attempts, 1)

  const resumed = recordPracticeAttempt(reloaded, active!.id, 'att-2', false, 2500)
  assert.ok(resumed.ok)
  assert.equal(resumed.session.attempts, 2)
  assert.equal(resumed.session.hits, 1)
})

// 10. Separación por personaje
test('10. separación por personaje: mismo id de ejercicio no mezcla datos entre personajes', () => {
  const jin = beginPracticeSession(emptyPracticeProgress(), { character: 'Jin', exerciseId: 'combo-1' }, { now: 100, id: 's-jin' })
  assert.ok(jin.ok)
  const jinHit = recordPracticeAttempt(jin.progress, jin.session.id, 'j1', true, 110)
  assert.ok(jinHit.ok)

  const kaz = beginPracticeSession(jinHit.progress, { character: 'Kazuya', exerciseId: 'combo-1' }, { now: 200, id: 's-kaz' })
  assert.ok(kaz.ok)
  // Al iniciar otra práctica, la sesión activa anterior queda abandonada sin borrar sus datos.
  assert.equal(kaz.progress.sessions.find((s) => s.id === 's-jin')?.status, 'abandoned')

  const kazMiss = recordPracticeAttempt(kaz.progress, kaz.session.id, 'k1', false, 210)
  assert.ok(kazMiss.ok)
  assert.notEqual(practiceExerciseKey('Jin', 'combo-1'), practiceExerciseKey('Kazuya', 'combo-1'))
  assert.deepEqual(totalsForExercise(kazMiss.progress, 'Jin', 'combo-1'), { attempts: 1, hits: 1 })
  assert.deepEqual(totalsForExercise(kazMiss.progress, 'Kazuya', 'combo-1'), { attempts: 1, hits: 0 })
  assert.deepEqual(totalsForCharacter(kazMiss.progress, 'Jin'), { attempts: 1, hits: 1 })
  assert.deepEqual(totalsForCharacter(kazMiss.progress, 'Kazuya'), { attempts: 1, hits: 0 })
})

// 11. Recuperación al volver al personaje
test('11. recuperación al volver al personaje: conserva estadísticas al alternar y volver', () => {
  let progress = emptyPracticeProgress()
  const a = beginPracticeSession(progress, { character: 'Jin', exerciseId: 'c1' }, { now: 100, id: 's1' })
  assert.ok(a.ok)
  progress = a.progress
  const aHit = recordPracticeAttempt(progress, 's1', 'a1', true, 110)
  assert.ok(aHit.ok)
  progress = aHit.progress

  const b = beginPracticeSession(progress, { character: 'Kazuya', exerciseId: 'c2' }, { now: 200, id: 's2' })
  assert.ok(b.ok)
  progress = b.progress
  assert.equal(progress.sessions.find((s) => s.id === 's1')?.status, 'abandoned')
  const bMiss = recordPracticeAttempt(progress, 's2', 'b1', false, 210)
  assert.ok(bMiss.ok)
  progress = bMiss.progress

  // Al volver a Jin se abre una sesión nueva, pero su progreso anterior sigue ahí.
  const back = beginPracticeSession(progress, { character: 'Jin', exerciseId: 'c1' }, { now: 300, id: 's3' })
  assert.ok(back.ok)
  assert.equal(back.created, true)
  assert.equal(back.session.id, 's3')
  assert.deepEqual(totalsForExercise(back.progress, 'Jin', 'c1'), { attempts: 1, hits: 1 })
  assert.equal(hitRate(totalsForExercise(back.progress, 'Jin', 'c1')), 100)
  assert.deepEqual(totalsForExercise(back.progress, 'Kazuya', 'c2'), { attempts: 1, hits: 0 })
})

// 12. Datos incompletos o corruptos
test('12. datos incompletos/corruptos: descarta lo inválido y conserva lo válido', () => {
  assert.deepEqual(parsePracticeProgress(null), emptyPracticeProgress())
  assert.deepEqual(parsePracticeProgress('{roto'), emptyPracticeProgress())
  assert.deepEqual(parsePracticeProgress(JSON.stringify({ version: 99, exercises: {}, sessions: [] })), emptyPracticeProgress())
  assert.deepEqual(parsePracticeProgress(JSON.stringify({ version: 1 })), emptyPracticeProgress())

  const mixed = JSON.stringify({
    version: PRACTICE_PROGRESS_VERSION,
    exercises: {
      [practiceExerciseKey('Jin', 'ok')]: { character: 'Jin', exerciseId: 'ok', attempts: 2, hits: 1, lastAt: 50, notation: '1,2' },
      badHits: { character: 'Jin', exerciseId: 'badHits', attempts: 1, hits: 2 },
      negative: { character: 'Jin', exerciseId: 'negative', attempts: -1, hits: 0 },
      text: { character: 'Jin', exerciseId: 'text', attempts: '2', hits: 1 },
      noCharacter: { exerciseId: 'x', attempts: 1, hits: 0 },
      incomplete: { character: 'Kazuya', exerciseId: 'zeros', attempts: 0, hits: 0 },
    },
    sessions: [
      { id: 'ok-session', character: 'Jin', exerciseId: 'ok', status: 'abandoned', attempts: 2, hits: 1, startedAt: 10, endedAt: 20, attemptIds: ['a', 'b', 'a', ''] },
      { id: '', character: 'Jin', exerciseId: 'ok', status: 'active', attempts: 0, hits: 0, startedAt: 10 },
      { id: 'bad-status', character: 'Jin', exerciseId: 'ok', status: 'raro', attempts: 0, hits: 0, startedAt: 10 },
      { id: 'bad-counts', character: 'Jin', exerciseId: 'ok', status: 'active', attempts: 1, hits: 2, startedAt: 10 },
      { id: 'missing-fields' },
      'no-es-objeto',
    ],
  })
  const parsed = parsePracticeProgress(mixed)
  assert.deepEqual(Object.keys(parsed.exercises).sort(), [
    practiceExerciseKey('Jin', 'ok'),
    practiceExerciseKey('Kazuya', 'zeros'),
  ])
  assert.equal(parsed.exercises[practiceExerciseKey('Jin', 'ok')].hits, 1)
  assert.equal(parsed.sessions.length, 1)
  assert.equal(parsed.sessions[0].id, 'ok-session')
  assert.deepEqual(parsed.sessions[0].attemptIds, ['a', 'b'])
  // Un ejercicio con 0 intentos sigue siendo porcentaje 0.
  assert.equal(hitRate(parsed.exercises[practiceExerciseKey('Kazuya', 'zeros')]), 0)
})

// 13. No modificación de claves ajenas
test('13. no modificación de claves ajenas: solo escribe la clave propia de Practice', () => {
  const foreign = {
    t8_frame_favorites: '["Jin-1,2"]',
    t8_punishment_progress_v1: '{"version":1,"entries":{}}',
    t8_punishment_exercises_v1: '{"version":1,"exercises":[]}',
    t8_matchup_database_v1: '{"version":1,"sheets":[]}',
    t8_frame_catalog_v1: '{"version":"t8-catalog-v1"}',
    'ajena-cualquiera': 'no tocar',
  }
  const storage = memoryStorage(foreign)
  assert.deepEqual(loadPracticeProgress(storage), emptyPracticeProgress())

  const session = started()
  const hit = recordPracticeAttempt(session.progress, session.session.id, 'att-1', true, 1500)
  assert.ok(hit.ok)
  assert.equal(savePracticeProgress(hit.progress, storage), true)

  const after = storage.snapshot()
  for (const [key, value] of Object.entries(foreign)) {
    assert.equal(after[key], value, `la clave ajena ${key} no debe cambiar`)
    assert.notEqual(key, PRACTICE_PROGRESS_KEY)
  }
  assert.deepEqual(Object.keys(after).sort(), [...Object.keys(foreign), PRACTICE_PROGRESS_KEY].sort())

  // Texto corrupto en la clave propia no lanza ni afecta a claves ajenas.
  const corrupt = memoryStorage({ ...foreign, [PRACTICE_PROGRESS_KEY]: '{roto' })
  assert.deepEqual(loadPracticeProgress(corrupt), emptyPracticeProgress())
  assert.deepEqual(corrupt.snapshot(), { ...foreign, [PRACTICE_PROGRESS_KEY]: '{roto' })

  // Serializar de forma explícita mantiene el formato versionado.
  assert.deepEqual(JSON.parse(serializePracticeProgress(hit.progress)).version, PRACTICE_PROGRESS_VERSION)
})

// 14. estado visible del ejercicio: sin practicar, en curso y practicado
test('14. estado del ejercicio: sin practicar, en curso y practicado', async () => {
  const { practiceExerciseStatus } = await import('../src/renderer/practice/practiceProgress.ts')
  const empty = emptyPracticeProgress()
  assert.equal(practiceExerciseStatus(empty, 'Jin', 'combo-jin-1'), 'new')

  const session = started()
  assert.equal(practiceExerciseStatus(session.progress, 'Jin', 'combo-jin-1'), 'active')

  const hit = recordPracticeAttempt(session.progress, session.session.id, 'att-1', true, 1500)
  assert.ok(hit.ok)
  const abandoned = abandonPracticeSession(hit.progress, session.session.id, 1600)
  assert.ok(abandoned.ok)
  assert.equal(practiceExerciseStatus(abandoned.progress, 'Jin', 'combo-jin-1'), 'practiced')
  assert.equal(practiceExerciseStatus(abandoned.progress, 'Jin', 'otro-combo'), 'new')
})

test('15. estadísticas por personaje: suma ejercicios, calcula % y ordena por intentos', () => {
  const progress = {
    version: PRACTICE_PROGRESS_VERSION,
    sessions: [],
    exercises: {
      a: { character: 'Jin', exerciseId: 'a', attempts: 10, hits: 5, lastAt: 1 },
      b: { character: 'jin', exerciseId: 'b', attempts: 10, hits: 10, lastAt: 1 },
      c: { character: 'Paul', exerciseId: 'c', attempts: 30, hits: 9, lastAt: 1 },
      d: { character: 'Kazuya', exerciseId: 'd', attempts: 0, hits: 0, lastAt: 1 },
    },
  } as unknown as Parameters<typeof practiceStatsByCharacter>[0]
  const rows = practiceStatsByCharacter(progress)
  assert.deepEqual(rows.map((r) => [r.character, r.attempts, r.hits, r.rate]), [['Paul', 30, 9, 30], ['Jin', 20, 15, 75]])
})
