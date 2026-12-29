// Cuadrícula del roster en modo completo: el retrato se ajusta para que todo quepa sin scroll (node:test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fitRosterGrid } from '../src/renderer/utils/rosterFit.ts'

test('todas las celdas caben dentro del ancho y alto disponibles', () => {
  for (const [w, h, n] of [[700, 420, 60], [420, 340, 60], [1100, 600, 60], [360, 420, 60]] as const) {
    const { cols, size } = fitRosterGrid(w, h, n, 6)
    const rows = Math.ceil(n / cols)
    assert.ok(cols * size + (cols - 1) * 6 <= w, `ancho ${w}: ${cols} columnas de ${size}px`)
    assert.ok(rows * size + (rows - 1) * 6 <= h, `alto ${h}: ${rows} filas de ${size}px`)
  }
})

test('con mucho espacio el retrato no supera el tamaño máximo', () => {
  assert.equal(fitRosterGrid(2000, 2000, 10, 6).size, 110)
})

test('nunca baja del tamaño mínimo aunque no quepa', () => {
  assert.equal(fitRosterGrid(100, 50, 60, 6).size, 24)
})

test('una altura pequeña (ventana baja) sigue cabiendo con celdas más pequeñas', () => {
  const { cols, size } = fitRosterGrid(426, 300, 61, 6)
  assert.ok(Math.ceil(61 / cols) * size + (Math.ceil(61 / cols) - 1) * 6 <= 300)
})
