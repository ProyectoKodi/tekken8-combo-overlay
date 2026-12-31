/**
 * Pruebas de interfaz del editor de perfil (ProfileEditor).
 *
 * El componente se carga con el servidor de Vite en modo SSR (para transformar TSX
 * con la misma configuración del renderer) y se monta en un DOM simulado con jsdom.
 * Solo se usan dependencias de desarrollo: jsdom y @testing-library/react.
 */
import { describe, it, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { JSDOM } from 'jsdom'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEKKEN_ID = '5475-5435-9657'
const NEW_ID = '1111-2222-3333'

const GLOBAL_KEYS = [
  'window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement',
  'HTMLButtonElement', 'Element', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle',
  'localStorage', 'MutationObserver',
] as const

describe('ProfileEditor (interfaz)', () => {
  let dom: JSDOM
  let server: { close: () => Promise<void>; ssrLoadModule: (id: string) => Promise<any> }
  let store: any
  let editor: any
  let rtl: any
  const previous = new Map<string, PropertyDescriptor | undefined>()

  before(async () => {
    dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
    const win = dom.window as unknown as Record<string, unknown>
    const globals: Record<string, unknown> = {
      window: dom.window,
      document: dom.window.document,
      navigator: dom.window.navigator,
      HTMLElement: dom.window.HTMLElement,
      HTMLInputElement: dom.window.HTMLInputElement,
      HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
      HTMLButtonElement: dom.window.HTMLButtonElement,
      Element: dom.window.Element,
      Node: dom.window.Node,
      Event: dom.window.Event,
      MouseEvent: dom.window.MouseEvent,
      KeyboardEvent: dom.window.KeyboardEvent,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      localStorage: dom.window.localStorage,
      MutationObserver: dom.window.MutationObserver,
    }
    for (const key of GLOBAL_KEYS) {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
      Object.defineProperty(globalThis, key, { value: globals[key], configurable: true, writable: true })
    }
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
    // El editor llama a window.electronAPI; aquí solo se devuelven respuestas vacías.
    ;(win as Record<string, unknown>).electronAPI = {
      getDiscordIdentity: async () => null,
      fetchEwgfBattles: async () => null,
    }

    const vite = await import('vite')
    const react = (await import('@vitejs/plugin-react')).default
    server = (await vite.createServer({
      root: path.join(ROOT, 'src', 'renderer'),
      configFile: false,
      plugins: [react()],
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null },
    })) as unknown as typeof server
    store = await server.ssrLoadModule('/store/overlayStore.ts')
    editor = await server.ssrLoadModule('/components/ProfileEditor.tsx')
    rtl = await import('@testing-library/react')
  })

  after(async () => {
    await server?.close()
    for (const key of GLOBAL_KEYS) {
      const desc = previous.get(key)
      if (desc) Object.defineProperty(globalThis, key, desc)
      else delete (globalThis as Record<string, unknown>)[key]
    }
    dom.window.close()
  })

  afterEach(() => {
    rtl.cleanup()
  })

  /** Monta el editor con un perfil de prueba y devuelve el espía de setRankData. */
  async function mountEditor(onClose = () => {}) {
    const setRankData = { calls: [] as unknown[] }
    const spy = (data: unknown) => { setRankData.calls.push(data) }
    store.useOverlayStore.setState({
      rankData: {
        playerName: 'Tester',
        tekkenIdCode: TEKKEN_ID,
        steamId: '',
        steamUser: '',
        profileUrl: '',
        ewgfApiKey: '',
        mainChar: 'Lee',
        background: '',
        rank: '',
        message: '',
      },
      setRankData: spy,
    })
    const onCloseSpy = { count: 0 }
    // act async: el editor carga la identidad de Discord al abrirse
    await rtl.act(async () => {
      rtl.render(React.createElement(editor.default, { open: true, onClose: () => { onCloseSpy.count += 1; onClose() } }))
    })
    return { setRankData, onCloseSpy }
  }

  const label = (path: string) => store.useOverlayStore.getState().t(path)
  const bodyText = () => document.body.textContent ?? ''

  it('la vista previa muestra el ID Tekken guardado en el perfil', async () => {
    await mountEditor()
    assert.ok(bodyText().includes(`ID Tekken: ${TEKKEN_ID}`), 'el ID debe aparecer en la vista previa')
  })

  it('cambiar el ID actualiza la vista previa sin guardar nada', async () => {
    const { setRankData } = await mountEditor()
    const input = rtl.screen.getByDisplayValue(TEKKEN_ID)
    rtl.fireEvent.change(input, { target: { value: NEW_ID } })
    assert.ok(bodyText().includes(`ID Tekken: ${NEW_ID}`), 'la vista previa debe usar el borrador')
    assert.equal(setRankData.calls.length, 0, 'editar no debe persistir el perfil')
  })

  it('Cancelar descarta el borrador y no persiste nada', async () => {
    const { setRankData, onCloseSpy } = await mountEditor()
    rtl.fireEvent.change(rtl.screen.getByDisplayValue(TEKKEN_ID), { target: { value: NEW_ID } })
    const cancelButtons = rtl.screen.getAllByText(label('profile.cancel'))
    rtl.fireEvent.click(cancelButtons[cancelButtons.length - 1])
    assert.equal(onCloseSpy.count, 1, 'Cancelar debe cerrar el editor')
    assert.equal(setRankData.calls.length, 0, 'Cancelar no debe guardar el perfil')
  })

  it('Guardar persiste el borrador con el ID nuevo', async () => {
    const { setRankData, onCloseSpy } = await mountEditor()
    rtl.fireEvent.change(rtl.screen.getByDisplayValue(TEKKEN_ID), { target: { value: NEW_ID } })
    const saveButtons = rtl.screen.getAllByText(label('profile.save'))
    rtl.fireEvent.click(saveButtons[saveButtons.length - 1])
    assert.equal(setRankData.calls.length, 1, 'Guardar debe persistir una vez')
    assert.equal((setRankData.calls[0] as { tekkenIdCode: string }).tekkenIdCode, NEW_ID)
    assert.equal(onCloseSpy.count, 1, 'Guardar debe cerrar el editor')
  })
})
