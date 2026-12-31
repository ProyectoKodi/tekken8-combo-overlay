import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createPackLoader, type PackImporter } from '../src/renderer/framedata/packLoader.ts'
import {
  FRAME_DATA_PACK_METADATA,
  charactersWithData,
  hasPackForCharacter,
  loadAllFrameDataPacks,
  loadPackForCharacter,
  metadataForCharacter,
  packForCharacter,
  totalMoves,
  totalPunisherRelations,
} from '../src/renderer/framedata/registry.ts'
import { CHARACTER_NAMES } from '../src/renderer/types/combo.ts'
import type { FrameDataPack } from '../src/renderer/framedata/types.ts'

const fakePack = (character: string): FrameDataPack => ({
  character,
  gameVersion: 'Tekken 8 test',
  sources: [],
  moves: [],
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('createPackLoader deduplica cargas concurrentes y cachea el pack', async () => {
  let calls = 0
  const gate = deferred<FrameDataPack>()
  const importer: PackImporter = () => {
    calls++
    return gate.promise
  }
  const loader = createPackLoader([['Alpha', importer]])

  assert.equal(loader.hasPack('Alpha'), true)
  assert.equal(loader.hasPack('Beta'), false)
  assert.equal(loader.loadedPack('Alpha'), undefined)

  const first = loader.loadPack('Alpha')
  const second = loader.loadPack('Alpha')
  assert.equal(first, second, 'dos cargas concurrentes del mismo personaje comparten promesa')

  const pack = fakePack('Alpha')
  gate.resolve(pack)
  assert.equal(await first, pack)
  assert.equal(await second, pack)
  assert.equal(calls, 1, 'el importador se invoca una sola vez')
  assert.equal(loader.loadedPack('Alpha'), pack)

  // Volver a pedir el mismo personaje reutiliza la caché sin reimportar.
  assert.equal(await loader.loadPack('Alpha'), pack)
  assert.equal(calls, 1)
})

test('un personaje distinto dispara su propio importador y ambos quedan cacheados', async () => {
  const calls = { Alpha: 0, Beta: 0 }
  const loader = createPackLoader([
    ['Alpha', async () => { calls.Alpha++; return fakePack('Alpha') }],
    ['Beta', async () => { calls.Beta++; return fakePack('Beta') }],
  ])
  const alpha = await loader.loadPack('Alpha')
  const beta = await loader.loadPack('Beta')
  assert.equal(alpha?.character, 'Alpha')
  assert.equal(beta?.character, 'Beta')
  assert.deepEqual(calls, { Alpha: 1, Beta: 1 })
  assert.equal(await loader.loadPack('Alpha'), alpha)
  assert.equal(await loader.loadPack('Beta'), beta)
  assert.deepEqual(calls, { Alpha: 1, Beta: 1 })
})

test('personaje sin pack registrado devuelve undefined sin invocar importadores', async () => {
  let calls = 0
  const loader = createPackLoader([['Alpha', async () => { calls++; return fakePack('Alpha') }]])
  assert.equal(await loader.loadPack('Yujiro Hanma'), undefined)
  assert.equal(calls, 0)
  assert.equal(loader.loadedPack('Yujiro Hanma'), undefined)
})

test('un error de importación no queda cacheado y permite reintentar', async () => {
  let calls = 0
  const loader = createPackLoader([['Beta', async () => {
    calls++
    if (calls === 1) throw new Error('fallo simulado')
    return fakePack('Beta')
  }]])
  await assert.rejects(loader.loadPack('Beta'), /fallo simulado/)
  assert.equal(loader.loadedPack('Beta'), undefined)
  const pack = await loader.loadPack('Beta')
  assert.equal(pack?.character, 'Beta')
  assert.equal(calls, 2)
  assert.equal(await loader.loadPack('Beta'), pack)
  assert.equal(calls, 2)
})

test('rechaza un pack con forma inválida o personaje incorrecto y no lo cachea', async () => {
  let calls = 0
  const loader = createPackLoader([['Gamma', async () => {
    calls++
    if (calls === 1) return { character: 'Gamma' } as unknown as FrameDataPack
    return fakePack('Otro')
  }]])
  await assert.rejects(loader.loadPack('Gamma'))
  assert.equal(loader.loadedPack('Gamma'), undefined)
  await assert.rejects(loader.loadPack('Gamma'))
  assert.equal(loader.loadedPack('Gamma'), undefined)
  assert.equal(calls, 2)
})

test('el registro expone metadatos ligeros sin movimientos y conserva los totales M2', () => {
  assert.equal(FRAME_DATA_PACK_METADATA.length, 43)
  assert.equal(totalMoves(), 6018)
  assert.equal(totalPunisherRelations(), 541)
  assert.equal(CHARACTER_NAMES.length, 44)
  const esperados = CHARACTER_NAMES.filter((name) => name !== 'Yujiro Hanma').sort()
  assert.deepEqual(FRAME_DATA_PACK_METADATA.map((meta) => meta.character).sort(), esperados)
  assert.deepEqual(charactersWithData().sort(), esperados)
  assert.equal('moves' in FRAME_DATA_PACK_METADATA[0], false)

  const jin = metadataForCharacter('Jin')
  assert.ok(jin)
  assert.equal(jin.moveCount, 123)
  assert.equal(jin.punisherRelationCount, 10)
  assert.equal(jin.gameVersion, 'Tekken 8 (parche no declarado en la fuente)')
  assert.equal(jin.updatedAt, '2026-12-22')
  assert.equal(jin.sources[0].id, 'wavu-t8')
  assert.equal(metadataForCharacter('Yujiro Hanma'), undefined)
  assert.equal(hasPackForCharacter('Jin'), true)
  assert.equal(hasPackForCharacter('Yujiro Hanma'), false)
})

test('loadPackForCharacter carga el pack real bajo demanda y lo cachea', async () => {
  const pack = await loadPackForCharacter('Jin')
  assert.ok(pack)
  assert.equal(pack.character, 'Jin')
  assert.equal(pack.moves.length, 123)
  assert.equal(pack.punisherRelations?.length, 10)
  assert.equal(packForCharacter('Jin'), pack)
  assert.equal(await loadPackForCharacter('Jin'), pack)
  assert.equal(await loadPackForCharacter('Yujiro Hanma'), undefined)
  assert.equal(packForCharacter('Yujiro Hanma'), undefined)
})

test('cambiar de personaje carga el nuevo pack y volver al anterior reutiliza la caché', async () => {
  const jin = await loadPackForCharacter('Jin')
  const kazuya = await loadPackForCharacter('Kazuya')
  assert.ok(jin)
  assert.ok(kazuya)
  assert.notEqual(jin, kazuya)
  assert.equal(packForCharacter('Jin'), jin)
  assert.equal(packForCharacter('Kazuya'), kazuya)
  // Volver a Jin no reimporta: mismo objeto cacheado.
  assert.equal(await loadPackForCharacter('Jin'), jin)
  assert.equal(await loadPackForCharacter('Kazuya'), kazuya)
})

test('los metadatos declarados coinciden exactamente con los 43 packs reales', async () => {
  const packs = await loadAllFrameDataPacks()
  assert.equal(packs.length, FRAME_DATA_PACK_METADATA.length)
  for (const meta of FRAME_DATA_PACK_METADATA) {
    const pack = packs.find((p) => p.character === meta.character)
    assert.ok(pack, `falta pack real para ${meta.character}`)
    assert.equal(pack.moves.length, meta.moveCount, `moveCount de ${meta.character}`)
    assert.equal(pack.punisherRelations?.length ?? 0, meta.punisherRelationCount, `relaciones de ${meta.character}`)
    assert.equal(pack.gameVersion, meta.gameVersion)
    assert.equal(pack.updatedAt, meta.updatedAt)
    assert.deepEqual(pack.sources, meta.sources)
  }
})

test('ningún módulo del renderer importa estáticamente los packs de frame data', () => {
  const root = resolve('src/renderer')
  const registryPath = resolve('src/renderer/framedata/registry.ts')
  const registrySource = readFileSync(registryPath, 'utf8')
  const lines = registrySource.split(/\r?\n/)
  const staticDataImports = lines.filter((line) => /^\s*import\s.+from\s+['"][^'"]*data\//.test(line))
  assert.deepEqual(staticDataImports, [], 'registry.ts no debe tener imports estáticos de data/')
  const dynamicImports = registrySource.match(/import\(['"]\.\/data\/[^'"]+['"]\)/g) ?? []
  assert.equal(dynamicImports.length, 43, 'debe haber un import dinámico por cada pack')

  const offenders: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'data') continue
        walk(full)
        continue
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue
      const source = readFileSync(full, 'utf8')
      const lineList = source.split(/\r?\n/)
      if (lineList.some((line) => /^\s*import\s.+from\s+['"](?:[^'"]*framedata\/data\/|\.\/data\/)[^'"]*['"]/.test(line))) {
        offenders.push(full)
      }
    }
  }
  walk(root)
  assert.deepEqual(offenders, [])
})
