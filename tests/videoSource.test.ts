// F9.5 — Fuentes de vídeo del combo (node:test; lógica pura, sin red ni reproductor).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { videoSourceFor } from '../src/renderer/utils/videoSource.ts'

const ID = 'dQw4w9WgXcQ'
const EMBED = `https://www.youtube.com/embed/${ID}?autoplay=1&rel=0&playsinline=1&iv_load_policy=3`

test('F9.5: formatos de YouTube habituales se convierten al embed', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
  ]) {
    assert.deepEqual(videoSourceFor(url), { kind: 'youtube', embedUrl: EMBED }, url)
  }
})

test('F9.5: sin fuente no hay nada que reproducir', () => {
  assert.equal(videoSourceFor(null), null)
  assert.equal(videoSourceFor(''), null)
})

test('F9.5: enlaces que no son de YouTube se marcan como no compatibles, sin cargar la página', () => {
  assert.deepEqual(videoSourceFor('https://www.twitch.tv/videos/123'), { kind: 'unsupported', reason: 'not_youtube' })
  assert.deepEqual(videoSourceFor('https://example.com/video.mp4'), { kind: 'unsupported', reason: 'not_youtube' })
  assert.deepEqual(videoSourceFor('https://music.youtube.com/watch?v=' + ID), { kind: 'unsupported', reason: 'not_youtube' })
})

test('F9.5: enlaces de YouTube sin identificador de vídeo se informan', () => {
  assert.deepEqual(videoSourceFor('https://www.youtube.com/@canal'), { kind: 'unsupported', reason: 'no_id' })
  assert.deepEqual(videoSourceFor('https://www.youtube.com/watch?v=corto'), { kind: 'unsupported', reason: 'no_id' })
  assert.deepEqual(videoSourceFor('https://youtu.be/'), { kind: 'unsupported', reason: 'no_id' })
})

test('F9.5: URLs no válidas o sin protocolo http(s) se rechazan', () => {
  assert.deepEqual(videoSourceFor('no es una url'), { kind: 'unsupported', reason: 'invalid' })
  assert.deepEqual(videoSourceFor(`javascript:alert(${ID})`), { kind: 'unsupported', reason: 'invalid' })
})
