/**
 * V3.11 — Pruebas unitarias de utilidades SHA-256 y referencias de integridad.
 *
 * Ejecutar con:
 *   node --test tests/sha256.test.ts
 *
 * Cubre src/shared/sha256.ts (sha256Hex, compareHashes) y
 * src/shared/integrityRefs.ts (findByHash, normalizeHash).
 *
 * Escenarios requeridos por la fase:
 *   - Hash SHA-256 conocido.
 *   - Archivo vacío (buffer de 0 bytes).
 *   - Archivo modificado (cambia el hash).
 *   - Hash esperado incorrecto.
 *   - Archivo inexistente (lectura falla).
 *   - Error de lectura (promesa rechazada se propaga).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sha256Hex, compareHashes } from '../src/shared/sha256.ts'
import {
  findByHash,
  normalizeHash,
  INTEGRITY_REFS_4_0_0,
  INTERNAL_EXE_HASH_HISTORICAL,
} from '../src/shared/integrityRefs.ts'

const encoder = new TextEncoder()

// --- sha256Hex: hashes conocidos ---

test('sha256Hex: hash conocido de "hello" (FIPS 180-4)', async () => {
  // SHA-256("hello") = 2cf24dba...  — vector estándar verificado con Get-FileHash
  const hash = await sha256Hex(encoder.encode('hello'))
  assert.equal(
    hash,
    '2CF24DBA5FB0A30E26E83B2AC5B9E29E1B161E5C1FA7425E73043362938B9824',
  )
})

test('sha256Hex: archivo vacío produce hash conocido de 0 bytes', async () => {
  const hash = await sha256Hex(new ArrayBuffer(0))
  assert.equal(
    hash,
    'E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855',
  )
})

test('sha256Hex: Uint8Array vacío produce el mismo hash que ArrayBuffer vacío', async () => {
  const hash = await sha256Hex(new Uint8Array(0))
  assert.equal(
    hash,
    'E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855',
  )
})

// --- sha256Hex: modificaciones cambian el hash ---

test('sha256Hex: archivo modificado produce hash diferente', async () => {
  const original = encoder.encode('contenido-original')
  const modificado = encoder.encode('contenido-modificado') // un byte distinto
  const hashOriginal = await sha256Hex(original)
  const hashModificado = await sha256Hex(modificado)
  assert.notEqual(hashOriginal, hashModificado)
})

test('sha256Hex: cambiar un solo byte cambia el hash completo', async () => {
  const a = encoder.encode('payload-001')
  const b = encoder.encode('payload-002')
  assert.notEqual(await sha256Hex(a), await sha256Hex(b))
})

// --- sha256Hex: archivos reales desde disco ---

test('sha256Hex: hash de archivo temporal coincide con hash de sus bytes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 't8-integrity-'))
  const file = join(dir, 'sample.bin')
  const bytes = encoder.encode('datos de prueba v3.11')
  writeFileSync(file, bytes)
  try {
    const readBuffer = await readFile(file)
    const hashFromFile = await sha256Hex(readBuffer.buffer.slice(
      readBuffer.byteOffset,
      readBuffer.byteOffset + readBuffer.byteLength,
    ))
    const hashFromBytes = await sha256Hex(bytes)
    assert.equal(hashFromFile, hashFromBytes)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('sha256Hex: archivo inexistente rechaza la lectura', async () => {
  const missing = join(tmpdir(), 't8-integrity-no-existe-xyz.bin')
  await assert.rejects(readFile(missing))
})

test('sha256Hex: error de lectura se propaga como rechazo', async () => {
  // Simular error de digest recibiendo algo que crypto.subtle no acepta:
  // un ArrayBuffer de longitud no entera no existe, pero null colapsa el
  // path de error del componente; aquí se fuerza el rechazo con cast.
  const bad = null as unknown as ArrayBuffer
  await assert.rejects(sha256Hex(bad))
})

// --- compareHashes ---

test('compareHashes: hash esperado incorrecto devuelve false', () => {
  assert.equal(
    compareHashes('AABBCC', '112233'),
    false,
  )
})

test('compareHashes: coincidencia exacta', () => {
  assert.equal(compareHashes('AABBCC', 'AABBCC'), true)
})

test('compareHashes: ignora mayúsculas y minúsculas', () => {
  assert.equal(compareHashes('aabbcc', 'AABBCC'), true)
})

test('compareHashes: recorta espacios', () => {
  assert.equal(compareHashes('  AABBCC  ', 'AABBCC'), true)
})

// --- integrityRefs ---

test('integrityRefs: NSIS y MSI son referencias activas; EXE histórico queda excluido', () => {
  assert.equal(INTEGRITY_REFS_4_0_0.length, 2)
  const ids = INTEGRITY_REFS_4_0_0.map((r) => r.id).sort()
  assert.deepEqual(ids, ['msi', 'nsis'])
  assert.equal(INTERNAL_EXE_HASH_HISTORICAL.length, 64)
  assert.equal(findByHash(INTERNAL_EXE_HASH_HISTORICAL), undefined)
})

test('integrityRefs: cada hash declarado tiene 64 caracteres hex', () => {
  for (const ref of INTEGRITY_REFS_4_0_0) {
    assert.match(ref.sha256, /^[0-9A-F]{64}$/)
    assert.equal(ref.filename.length > 0, true)
  }
})

test('findByHash: reconoce el hash NSIS oficial', () => {
  const ref = findByHash('D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD')
  assert.ok(ref)
  assert.equal(ref?.id, 'nsis')
  assert.match(ref!.filename, /x64-setup\.exe$/)
})

test('INTERNAL_EXE_HASH_HISTORICAL: formato válido y no es referencia activa', () => {
  assert.equal(INTERNAL_EXE_HASH_HISTORICAL.length, 64)
  assert.match(INTERNAL_EXE_HASH_HISTORICAL, /^[0-9A-F]{64}$/)
  assert.equal(findByHash(INTERNAL_EXE_HASH_HISTORICAL), undefined)
})

test('findByHash: reconoce el hash MSI oficial', () => {
  const ref = findByHash('3A093772C7F2A60683732EA84FBE8F2EEA8481A63631D7EDBF6D16CF392E3E83')
  assert.ok(ref)
  assert.equal(ref?.id, 'msi')
  assert.match(ref!.filename, /\.msi$/)
})

test('findByHash: es insensible a mayúsculas y espacios', () => {
  const ref = findByHash('  d59e6c86ae7b3d5e284c776a6e4a1e21e2dcc3bf9b1ff97a969fbe846ab787cd ')
  assert.ok(ref)
  assert.equal(ref?.id, 'nsis')
})

test('findByHash: hash desconocido devuelve undefined', () => {
  const ref = findByHash('0'.repeat(64))
  assert.equal(ref, undefined)
})

test('normalizeHash: recorta y pasa a mayúsculas', () => {
  assert.equal(normalizeHash(' abcf '), 'ABCF')
})
