import type { DataSourceRef, FrameDataPack } from './types'
import { createPackLoader } from './packLoader.ts'

/**
 * F4.24 / M1-B / M2 / M3.1 — Registro de frame data por personaje.
 *
 * Cada pack declara fuente, licencia, versión del juego y fecha de obtención.
 * Este proyecto no inventa ni deduce valores faltantes: los textos originales
 * se conservan en campos `*Text` y los números solo existen si la fuente los
 * da exactos.
 *
 * M3.1 — Los 43 packs YA NO se importan estáticamente: el registro inicial solo
 * contiene metadatos ligeros (`FRAME_DATA_PACK_METADATA`) y un importador
 * dinámico por personaje. Los packs se cargan bajo demanda con
 * `loadPackForCharacter()` y se cachean en memoria durante la sesión. Las
 * funciones síncronas (`packForCharacter`, `movesForCharacter`) solo ven packs
 * ya cargados; los componentes esperan al hook `useFrameDataPack`.
 *
 * Para añadir datos:
 * 1. Crear `framedata/data/<personaje>.ts` exportando un `FrameDataPack`.
 * 2. Declarar en `sources` el nombre, URL, licencia, versión del juego y fecha.
 * 3. Añadir su metadato en `FRAME_DATA_PACK_METADATA` y su importador dinámico
 *    en `PACK_IMPORTERS`.
 *
 * Nunca se mezclan datos de Tekken 7 con Tekken 8: `gameVersion` es obligatorio
 * en cada fuente y en cada pack.
 */

/** Metadatos ligeros de un pack: permiten mostrar totales y procedencia sin cargar movimientos. */
export interface FrameDataPackMetadata {
  character: string
  gameVersion: string
  updatedAt?: string
  sources: DataSourceRef[]
  moveCount: number
  punisherRelationCount: number
}

const PACK_GAME_VERSION = 'Tekken 8 (parche no declarado en la fuente)'
const PACK_UPDATED_AT = '2026-12-22'

// Los 43 packs comparten la misma fuente y licencia (Wavu Wiki, CC0).
const WAVU_SOURCES: DataSourceRef[] = [
  {
    id: 'wavu-t8',
    name: 'Wavu Wiki — Tekken 8 movelists',
    url: 'https://wavu.wiki/',
    license: 'CC0 1.0 Universal (Public Domain Dedication)',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    gameVersion: PACK_GAME_VERSION,
    retrievedAt: PACK_UPDATED_AT,
  },
]

const meta = (character: string, moveCount: number, punisherRelationCount: number): FrameDataPackMetadata => ({
  character,
  gameVersion: PACK_GAME_VERSION,
  updatedAt: PACK_UPDATED_AT,
  sources: WAVU_SOURCES,
  moveCount,
  punisherRelationCount,
})

/** Metadatos de los 43 packs, en el orden del catálogo. Sin movimientos. */
export const FRAME_DATA_PACK_METADATA: readonly FrameDataPackMetadata[] = [
  meta('Jin', 123, 10),
  meta('Kazuya', 112, 14),
  meta('Shaheen', 84, 14),
  meta('Alisa', 178, 18),
  meta('Anna', 150, 12),
  meta('Armor King', 160, 23),
  meta('Asuka', 142, 14),
  meta('Azucena', 142, 18),
  meta('Bryan', 152, 14),
  meta('Claudio', 88, 10),
  meta('Clive', 109, 12),
  meta('Devil Jin', 119, 16),
  meta('Dragunov', 129, 17),
  meta('Eddy', 140, 10),
  meta('Fahkumram', 103, 14),
  meta('Feng', 135, 10),
  meta('Heihachi', 127, 20),
  meta('Hwoarang', 191, 0),
  meta('Jack-8', 197, 0),
  meta('Jun', 138, 15),
  meta('King', 206, 15),
  meta('Kuma', 131, 9),
  meta('Lars', 111, 11),
  meta('Law', 147, 15),
  meta('Lee', 139, 30),
  meta('Leo', 129, 16),
  meta('Leroy', 118, 9),
  meta('Lidia', 151, 15),
  meta('Lili', 133, 15),
  meta('Miary-Zo', 113, 14),
  meta('Nina', 163, 17),
  meta('Panda', 74, 4),
  meta('Paul', 138, 5),
  meta('Raven', 175, 12),
  meta('Reina', 135, 18),
  meta('Steve', 149, 14),
  meta('Victor', 112, 12),
  meta('Xiaoyu', 150, 18),
  meta('Yoshimitsu', 271, 0),
  meta('Zafina', 139, 12),
  meta('Kunimitsu', 153, 10),
  meta('Bob', 143, 9),
  meta('Roger Jr.', 119, 0),
]

/** Un importador dinámico por personaje: Vite los separa en chunks independientes. */
const PACK_IMPORTERS: ReadonlyArray<readonly [string, () => Promise<FrameDataPack>]> = [
  ['Jin', () => import('./data/jin.ts').then((module) => module.JIN_PACK)],
  ['Kazuya', () => import('./data/kazuya.ts').then((module) => module.KAZUYA_PACK)],
  ['Shaheen', () => import('./data/shaheen.ts').then((module) => module.SHAHEEN_PACK)],
  ['Alisa', () => import('./data/alisa.ts').then((module) => module.ALISA_PACK)],
  ['Anna', () => import('./data/anna.ts').then((module) => module.ANNA_PACK)],
  ['Armor King', () => import('./data/armor-king.ts').then((module) => module.ARMOR_KING_PACK)],
  ['Asuka', () => import('./data/asuka.ts').then((module) => module.ASUKA_PACK)],
  ['Azucena', () => import('./data/azucena.ts').then((module) => module.AZUCENA_PACK)],
  ['Bryan', () => import('./data/bryan.ts').then((module) => module.BRYAN_PACK)],
  ['Claudio', () => import('./data/claudio.ts').then((module) => module.CLAUDIO_PACK)],
  ['Clive', () => import('./data/clive.ts').then((module) => module.CLIVE_PACK)],
  ['Devil Jin', () => import('./data/devil-jin.ts').then((module) => module.DEVIL_JIN_PACK)],
  ['Dragunov', () => import('./data/dragunov.ts').then((module) => module.DRAGUNOV_PACK)],
  ['Eddy', () => import('./data/eddy.ts').then((module) => module.EDDY_PACK)],
  ['Fahkumram', () => import('./data/fahkumram.ts').then((module) => module.FAHKUMRAM_PACK)],
  ['Feng', () => import('./data/feng.ts').then((module) => module.FENG_PACK)],
  ['Heihachi', () => import('./data/heihachi.ts').then((module) => module.HEIHACHI_PACK)],
  ['Hwoarang', () => import('./data/hwoarang.ts').then((module) => module.HWOARANG_PACK)],
  ['Jack-8', () => import('./data/jack8.ts').then((module) => module.JACK_8_PACK)],
  ['Jun', () => import('./data/jun.ts').then((module) => module.JUN_PACK)],
  ['King', () => import('./data/king.ts').then((module) => module.KING_PACK)],
  ['Kuma', () => import('./data/kuma.ts').then((module) => module.KUMA_PACK)],
  ['Lars', () => import('./data/lars.ts').then((module) => module.LARS_PACK)],
  ['Law', () => import('./data/law.ts').then((module) => module.LAW_PACK)],
  ['Lee', () => import('./data/lee.ts').then((module) => module.LEE_PACK)],
  ['Leo', () => import('./data/leo.ts').then((module) => module.LEO_PACK)],
  ['Leroy', () => import('./data/leroy.ts').then((module) => module.LEROY_PACK)],
  ['Lidia', () => import('./data/lidia.ts').then((module) => module.LIDIA_PACK)],
  ['Lili', () => import('./data/lili.ts').then((module) => module.LILI_PACK)],
  ['Miary-Zo', () => import('./data/miary-zo.ts').then((module) => module.MIARY_ZO_PACK)],
  ['Nina', () => import('./data/nina.ts').then((module) => module.NINA_PACK)],
  ['Panda', () => import('./data/panda.ts').then((module) => module.PANDA_PACK)],
  ['Paul', () => import('./data/paul.ts').then((module) => module.PAUL_PACK)],
  ['Raven', () => import('./data/raven.ts').then((module) => module.RAVEN_PACK)],
  ['Reina', () => import('./data/reina.ts').then((module) => module.REINA_PACK)],
  ['Steve', () => import('./data/steve.ts').then((module) => module.STEVE_PACK)],
  ['Victor', () => import('./data/victor.ts').then((module) => module.VICTOR_PACK)],
  ['Xiaoyu', () => import('./data/xiaoyu.ts').then((module) => module.XIAOYU_PACK)],
  ['Yoshimitsu', () => import('./data/yoshimitsu.ts').then((module) => module.YOSHIMITSU_PACK)],
  ['Zafina', () => import('./data/zafina.ts').then((module) => module.ZAFINA_PACK)],
  ['Kunimitsu', () => import('./data/kunimitsu.ts').then((module) => module.KUNIMITSU_PACK)],
  ['Bob', () => import('./data/bob.ts').then((module) => module.BOB_PACK)],
  ['Roger Jr.', () => import('./data/roger-jr.ts').then((module) => module.ROGER_JR_PACK)],
]

const packLoader = createPackLoader(PACK_IMPORTERS)

/** Nombre comercial del juego que muestra la interfaz. */
export const GAME_VERSION_LABEL = 'Tekken 8'

/** Metadatos ligeros del pack de un personaje, si existe. */
export function metadataForCharacter(character: string): FrameDataPackMetadata | undefined {
  return FRAME_DATA_PACK_METADATA.find((metadata) => metadata.character === character)
}

/** ¿El personaje tiene un pack local registrado (aunque aún no esté cargado)? */
export function hasPackForCharacter(character: string): boolean {
  return packLoader.hasPack(character)
}

/** Pack ya cargado en memoria, si existe. No dispara carga. */
export function packForCharacter(character: string): FrameDataPack | undefined {
  return packLoader.loadedPack(character)
}

/** Carga bajo demanda el pack del personaje (con caché y deduplicación). */
export function loadPackForCharacter(character: string): Promise<FrameDataPack | undefined> {
  return packLoader.loadPack(character)
}

/** Carga diferida de todos los packs; solo para pruebas, auditoría o herramientas. */
export async function loadAllFrameDataPacks(): Promise<FrameDataPack[]> {
  const packs = await Promise.all(
    FRAME_DATA_PACK_METADATA.map((metadata) => loadPackForCharacter(metadata.character)),
  )
  return packs.filter((pack): pack is FrameDataPack => pack !== undefined)
}

/** Total real de movimientos técnicos registrados en los packs (desde metadatos). */
export function totalMoves(): number {
  return FRAME_DATA_PACK_METADATA.reduce((sum, metadata) => sum + metadata.moveCount, 0)
}

/** Total de relaciones explícitas de castigo registradas (desde metadatos). */
export function totalPunisherRelations(): number {
  return FRAME_DATA_PACK_METADATA.reduce((sum, metadata) => sum + metadata.punisherRelationCount, 0)
}

/** Personajes que tienen al menos un movimiento real en el registro. */
export function charactersWithData(): string[] {
  return FRAME_DATA_PACK_METADATA
    .filter((metadata) => metadata.moveCount > 0)
    .map((metadata) => metadata.character)
}
