import test from 'node:test'
import assert from 'node:assert/strict'
import { loadLibraryOnStartup } from '../src/shared/startupLibrary.ts'

test('el arranque consulta el estado local y no inicia sincronización', async () => {
  let refreshes = 0
  let syncs = 0

  const services = {
    refreshSyncStatus: async () => {
      refreshes += 1
    },
    // Presente a propósito: si el arranque lo llamara, el test fallaría.
    syncLibrary: async () => {
      syncs += 1
    },
  }

  await loadLibraryOnStartup(services)

  assert.equal(refreshes, 1)
  assert.equal(syncs, 0)
})
