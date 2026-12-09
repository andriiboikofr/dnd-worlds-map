import { useEffect, useRef, useState } from 'react'
import { Board, flushBoard } from './Board'
import { CharacterDialog } from './CharacterDialog'
import { CharacterList } from './CharacterList'
import { MiroImport } from './MiroImport'
import { ProfilePanel } from './ProfilePanel'
import { ObjectComments, selectedObject } from './ObjectComments'
import { RelationGraph } from './RelationGraph'
import { type Place, placesOf, rosterElements } from './roster'
import { StickyTool } from './stickies'
import { Settings } from './Settings'
import { isWritable, pastedImage } from './clipboard'
import { type API, addPicture, createOnCanvas, isRoster, jumpTo, linkElements, resolveVariant, showElements, suggestName, unlinkVariant, variantOf } from './characters'
import { getConfig, isConfigured, sync } from './github'
import { flushCampaign, getCampaign, loadCampaign, newId, put, remove, useCampaign, useDirty } from './store'
import { displayName, live } from './types'
import { exportZip, importZip } from './zip'

type Modal = null | 'new' | 'fromSelection' | 'settings' | 'miro' | 'graph'

export function App({ invited }: { invited: boolean }) {
  const c = useCampaign()
  const dirty = useDirty()
  const dimensions = live(c.dimensions).sort((a, b) => a.created - b.created)
  const [activeId, setActiveId] = useState(() => localStorage.getItem('dimension') ?? '')
  const active = dimensions.find((d) => d.id === activeId) ?? dimensions[0]

  const [api, setApi] = useState<API | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [modal, setModal] = useState<Modal>(invited || !getConfig().user ? 'settings' : null)
  const [busy, setBusy] = useState('')
  const [places, setPlaces] = useState<{ variantId: string; list: Place[] } | null>(null)
  const [notice, setNotice] = useState('')
  const [rev, setRev] = useState(0) // bumped to reload the board from storage
  const focus = useRef<string | undefined>(undefined)
  // Collapsed sidebars leave the whole width to the board; remembered per browser.
  const [hidden, setHidden] = useState<{ left?: boolean; right?: boolean }>(() => JSON.parse(localStorage.getItem('hidden') ?? '{}'))
  const toggle = (side: 'left' | 'right') => setHidden((h) => ({ ...h, [side]: !h[side] }))
  useEffect(() => localStorage.setItem('hidden', JSON.stringify(hidden)), [hidden])
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') ?? '')
  useEffect(() => {
    document.documentElement.dataset.theme = theme // styles.css keys each theme's look off this
    localStorage.setItem('theme', theme)
  }, [theme])
  const zipInput = useRef<HTMLInputElement>(null)

  const selectedVariant = api?.getSceneElements().find((e) => selected.includes(e.id) && variantOf(e))
  const variantId = selectedVariant && variantOf(selectedVariant)

  function open(dimensionId: string, focusVariant?: string) {
    focus.current = focusVariant
    localStorage.setItem('dimension', dimensionId)
    setSelected([])
    setActiveId(dimensionId)
  }

  /** Go to a character (from the list, a profile, the scheme): its dimension, then its place on the board. */
  function jump(id: string) {
    const v = getCampaign().variants[id]
    if (!v) return
    if (v.dimensionId === active?.id && api) goTo(id)
    else open(v.dimensionId, id) // the board opens at its first place
  }

  /** On the open board: straight to the character's place, or a choice when it has several. */
  function goTo(variantId: string) {
    if (!api) return
    const list = placesOf(api, variantId)
    if (list.length > 1) return setPlaces({ variantId, list })
    if (list.length === 1) return showElements(api, api.getSceneElements().filter((e) => list[0].ids.includes(e.id)))
    // nowhere else: open the profile from the card itself
    showElements(api, api.getSceneElements().filter((e) => isRoster(e) && variantOf(e) === variantId))
    setNotice(`«${displayName(getCampaign(), getCampaign().variants[variantId])}» є на дошці лише в розділі персонажів_ок.`)
  }

  /** A 💬 badge was clicked: select its object, which shows the thread in the right panel. */
  function openComments(elementId: string) {
    if (!api) return
    const el = api.getSceneElements().find((e) => e.id === elementId)
    const group = el?.groupIds.at(-1)
    const ids = group ? api.getSceneElements().filter((e) => e.groupIds.includes(group)).map((e) => e.id) : [elementId]
    api.updateScene({ appState: { selectedElementIds: Object.fromEntries(ids.map((id) => [id, true as const])), selectedGroupIds: group ? { [group]: true } : {} } })
    setHidden((h) => ({ ...h, right: false }))
  }

  function addDimension() {
    const name = prompt('Назва нового виміру:')?.trim()
    if (!name) return
    const id = newId()
    put('dimensions', { id, name, created: Date.now() })
    open(id)
  }

  /** Run something that rewrites stored files, with the canvas locked so nothing drawn meanwhile is lost. */
  async function locked(label: string, work: (progress: (m: string) => void) => Promise<string>) {
    ;(document.activeElement as HTMLElement | null)?.blur()
    setBusy(label)
    try {
      setNotice(await work(setBusy))
    } catch (e) {
      setNotice(`Помилка (${label.replace('…', '').toLowerCase()}): ${e instanceof Error ? e.message : e}`)
    }
    await loadCampaign()
    setRev((r) => r + 1)
    setBusy('')
  }

  const runSync = () =>
    locked('Синхронізація…', async (progress) => {
      const r = await sync(progress)
      return r.pulled || r.pushed ? `Синхронізовано: отримано ${r.pulled}, надіслано ${r.pushed}.` : 'Усе вже актуальне.'
    })

  useEffect(() => {
    if (isConfigured() && !invited) void runSync()
    const flushAll = () => { void flushBoard(); void flushCampaign() }
    addEventListener('pagehide', flushAll)
    return () => removeEventListener('pagehide', flushAll)
  }, [])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 8000)
    return () => clearTimeout(t)
  }, [notice])

  // Excalidraw pastes a picture itself only while the board has focus and the pointer is over it.
  // Anywhere else (after a click on a top-bar button, say) the picture would be lost: put it on the board here.
  useEffect(() => {
    let pointer = { x: 0, y: 0 }
    const move = (e: PointerEvent) => (pointer = { x: e.clientX, y: e.clientY })
    const paste = (e: ClipboardEvent) => {
      const file = pastedImage(e)
      if (!file || !api || modal || places || isWritable(document.activeElement)) return
      const boardHasIt = document.querySelector('.board .excalidraw')?.contains(document.activeElement)
        && document.elementFromPoint(pointer.x, pointer.y) instanceof HTMLCanvasElement
      if (!boardHasIt) void addPicture(api, file)
    }
    addEventListener('pointermove', move)
    document.addEventListener('paste', paste)
    return () => {
      removeEventListener('pointermove', move)
      document.removeEventListener('paste', paste)
    }
  }, [api, modal, places])

  const closeModal = () => setModal(null)

  return (
    <div className="app">
      <header>
        <nav className="tabs">
          {dimensions.map((d) => (
            <button key={d.id} className={d.id === active?.id ? 'tab on' : 'tab'} onClick={() => open(d.id)} title="Двічі клацніть, щоб перейменувати"
              onDoubleClick={() => { const name = prompt('Нова назва виміру:', d.name)?.trim(); if (name) put('dimensions', { ...d, name }) }}>
              {d.name}
            </button>
          ))}
          <button className="tab" onClick={addDimension} title="Додати вимір">＋</button>
        </nav>
        <span className="notice" role="status">{notice}</span>
        {active && (
          <>
            <button disabled={!api} onClick={() => api && showElements(api, rosterElements(api), false)}
              title="Перейти до розділу дошки з усіма персонажами_ками цього виміру">👥 Персонажі_ки виміру</button>
            <button onClick={() => setModal('graph')} title="Показати лише персонажів_ок цього виміру та зв'язки між ними">Схема зв'язків</button>
          </>
        )}
        {isConfigured() ? (
          <button className="primary" onClick={runSync} title={dirty ? 'Є зміни, які ще не синхронізовано' : 'Усе синхронізовано'}>
            Синхронізувати{dirty ? ' •' : ''}
          </button>
        ) : (
          <button onClick={() => setModal('settings')}>Налаштувати синхронізацію</button>
        )}
        <details className="menu">
          <summary aria-label="Меню">☰</summary>
          <div onClick={(e) => (e.currentTarget.parentElement as HTMLDetailsElement).open = false}>
            <button onClick={() => exportZip()}>Експортувати кампанію (.zip)</button>
            <button onClick={() => zipInput.current?.click()}>Імпортувати кампанію (.zip)</button>
            <button disabled={!api} onClick={() => setModal('miro')}>Імпорт із Miro…</button>
            <button onClick={() => setModal('settings')}>Налаштування / запрошення</button>
            <span className="menu-label">Тема</span>
            {[['', 'Стандартна'], ['kristina', 'Кристина'], ['kvitochka', 'Квіточка']].map(([id, name]) => (
              <button key={id} aria-pressed={theme === id} onClick={() => setTheme(id)}>{theme === id ? '✓ ' : '\u2003 '}{name}</button>
            ))}
            {active && (
              <button className="danger" onClick={() => {
                if (confirm(`Видалити вимір «${active.name}» і його дошку для всіх?`)) { remove('dimensions', active.id); setActiveId('') }
              }}>Видалити цей вимір</button>
            )}
          </div>
        </details>
        <input ref={zipInput} type="file" accept=".zip" hidden onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void locked('Імпорт…', async () => `Імпортовано файлів: ${await importZip(file)}.`)
        }} />
      </header>

      {active ? (
        <main>
          {!hidden.left && <CharacterList activeDimension={active.id} onJump={jump} />}
          <section className="canvas">
            <Board key={`${active.id}:${rev}`} dimensionId={active.id} focus={focus.current} onApi={setApi} onSelect={setSelected} onRoster={goTo} onPin={openComments}
              topRight={<>
                <StickyTool api={api} />
                <button className="primary" onClick={() => setModal('new')}>＋ Персонаж_ка</button>
              </>} />
            <button className="handle left" aria-expanded={!hidden.left} onClick={() => toggle('left')}
              title={hidden.left ? 'Показати список персонажів_ок' : 'Сховати список персонажів_ок'}
              aria-label={hidden.left ? 'Показати список персонажів_ок' : 'Сховати список персонажів_ок'}>
              {hidden.left ? '›' : '‹'}
            </button>
            {/* Highlighted while a character is selected but its profile is tucked away. */}
            <button className={`handle right ${hidden.right && variantId ? 'has' : ''}`} aria-expanded={!hidden.right} onClick={() => toggle('right')}
              title={hidden.right ? 'Показати профіль персонажа_ки' : 'Сховати профіль персонажа_ки'}
              aria-label={hidden.right ? 'Показати профіль персонажа_ки' : 'Сховати профіль персонажа_ки'}>
              {hidden.right ? '‹' : '›'}
            </button>
          </section>
          {hidden.right ? null : variantId && api ? (
            <ProfilePanel key={variantId} variantId={variantId} onJump={jump} onUnlink={() => unlinkVariant(api, variantId)} />
          ) : (
            <aside className="side right">
              {selected.length ? (
                <>
                  <p>Вибрано елементів: {selected.length}.</p>
                  <button className="primary" onClick={() => setModal('fromSelection')}>Зробити персонажем_кою</button>
                  <p className="hint">Порада: виберіть зображення разом із текстом імені.</p>
                  {api && (() => {
                    const obj = selectedObject(api, selected)
                    return obj ? <ObjectComments key={obj} elementId={obj} /> : <p className="hint">Щоб прокоментувати, виберіть один об'єкт.</p>
                  })()}
                </>
              ) : (
                <p className="hint">Виберіть персонажа_ку на дошці, щоб побачити його_її профіль.</p>
              )}
            </aside>
          )}
        </main>
      ) : (
        <main className="empty">
          <h1>Мапа світів DnD</h1>
          <p>Кожен вимір вашого світу має власну дошку. Почніть зі створення першого.</p>
          <button className="primary" onClick={addDimension}>＋ Створити вимір</button>
        </main>
      )}

      {active && api && (modal === 'new' || modal === 'fromSelection') && (
        <CharacterDialog dimensionId={active.id} dimensionName={active.name} fromSelection={modal === 'fromSelection'} onClose={closeModal}
          initialName={modal === 'fromSelection' ? suggestName(api, selected) : ''}
          onSubmit={async (name, sameAs, portrait) => {
            const ids = modal === 'new' ? await createOnCanvas(api, name, portrait) : selected
            const id = resolveVariant(active.id, name, sameAs)
            linkElements(api, id, ids)
            closeModal()
            jumpTo(api, id)
          }} />
      )}
      {modal === 'settings' && (
        <Settings invited={invited} onClose={() => { closeModal(); if (invited && isConfigured()) void runSync() }} />
      )}
      {modal === 'miro' && active && api && (
        <MiroImport api={api} dimensionId={active.id} dimensionName={active.name} onClose={closeModal} />
      )}
      {modal === 'graph' && active && <RelationGraph dimensionId={active.id} onClose={closeModal} onPick={(id) => { closeModal(); jump(id) }} />}
      {places && api && (
        <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && setPlaces(null)}>
          <div className="modal" role="dialog" aria-label="Де цей_ця персонаж_ка на дошці">
            <h2>{displayName(c, c.variants[places.variantId])}: {places.list.length} місця на дошці</h2>
            <p className="hint">Від найпершого до найновішого.</p>
            {places.list.map((p, i) => (
              <div className="row place" key={i}>
                <div className="grow">
                  <div>{i + 1}. {p.about}</div>
                  <small>{p.when}{p.first && <b> · перше</b>}</small>
                  {p.near.length > 0 && <small>Поруч: {p.near.join(', ')}</small>}
                </div>
                <button className="primary" onClick={() => { setPlaces(null); showElements(api, api.getSceneElements().filter((e) => p.ids.includes(e.id))) }}>Перейти</button>
              </div>
            ))}
            <div className="row end"><button onClick={() => setPlaces(null)}>Скасувати</button></div>
          </div>
        </div>
      )}
      {busy && <div className="overlay busy" role="alert">{busy}</div>}
    </div>
  )
}
