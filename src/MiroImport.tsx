import { CaptureUpdateAction, convertToExcalidrawElements } from '@excalidraw/excalidraw'
import { useState } from 'react'
import { type API, assetFile, linkElements, resolveVariant, showElements } from './characters'
import { sniffMime } from './merge'
import { type Candidate, type MiroConnector, type MiroItem, bindLoose, convertMiro } from './miro'
import consoleCode from './miro-console.js?raw'
import { fileIdFor, saveAsset } from './store'

// What was imported, in words (keys come from convertMiro's report; unknown Miro types are shown as-is).
const LABELS: Record<string, string> = {
  frame: 'рамка', sticky_note: 'стікер', text: 'текст', image: 'зображення', shape: 'фігура', card: 'картка',
  app_card: 'картка застосунку', connector: "з'єднання", placeholder: 'заглушка',
  loose_connector: "з'єднання з вільним кінцем (пропущено)",
  curve: 'малюнок від руки (пропущено)', unsupported: 'документ Miro (лише заглушка)',
}

type Found = Candidate & { on: boolean; elementIds: string[] }
/** A Miro board as read from either source; pictures by Miro item id. */
type Dump = { items: MiroItem[]; connectors: MiroConnector[]; images: Map<string, Blob> }

/** The single file downloaded by the console code (src/miro-console.js). */
async function fromFile(file: File): Promise<Dump> {
  const d = JSON.parse(await file.text())
  if (!Array.isArray(d?.items)) throw new Error('Це не файл експорту з Miro.')
  const images = new Map<string, Blob>()
  for (const [id, url] of Object.entries(d.images ?? {})) {
    // Only pictures embedded in the file itself: never fetch an address a file tells us to.
    if (typeof url === 'string' && url.startsWith('data:image/')) images.set(id, await (await fetch(url)).blob())
  }
  return { items: d.items, connectors: Array.isArray(d.connectors) ? d.connectors : [], images }
}

/** The folder written by scripts/miro-export.mjs. */
async function fromFolder(list: FileList): Promise<Dump> {
  const files = [...list]
  const read = async (name: string) => {
    const f = files.find((x) => x.name === name)
    if (!f) throw new Error(`У цій теці немає ${name}. Виберіть теку, яку вивів скрипт експорту.`)
    return JSON.parse(await f.text())
  }
  const pictures = files.filter((f) => f.webkitRelativePath.includes('/images/'))
  return {
    items: await read('items.json'),
    connectors: await read('connectors.json'),
    images: new Map(pictures.map((f) => [f.name.replace(/\.[^.]+$/, ''), f])),
  }
}
type Props = { api: API; dimensionId: string; dimensionName: string; onClose: () => void }

/** Takes a Miro board (console-code file, or script folder), adds it to the open board, then offers to create the characters it spotted. */
export function MiroImport({ api, dimensionId, dimensionName, onClose }: Props) {
  const [status, setStatus] = useState('')
  const [report, setReport] = useState<Record<string, number>>()
  const [found, setFound] = useState<Found[]>([])

  const [copied, setCopied] = useState(false)

  async function run(load: Promise<Dump>) {
    setStatus('Читання файлів…')
    const { items, connectors, images } = await load

    const fileIds: Record<string, string> = {}
    const binaries = []
    let n = 0
    for (const [itemId, raw] of images) {
      setStatus(`Читання зображень ${++n}/${images.size}…`)
      const bytes = new Uint8Array(await raw.arrayBuffer())
      const blob = new Blob([bytes], { type: sniffMime(bytes) })
      const id = await fileIdFor(blob)
      await saveAsset(id, blob)
      fileIds[itemId] = id
      binaries.push((await assetFile(id, blob))!)
    }

    setStatus('Розміщення елементів на дошці…')
    const { skeletons, links, report, candidates } = convertMiro(items, connectors, fileIds)
    // Text is measured while it is placed, and the font comes in pieces per alphabet: without the
    // board's own letters (Cyrillic, say) loaded first, labels are measured too narrow and get cut off.
    await document.fonts.load('20px Nunito', [...new Set(JSON.stringify(skeletons))].join('')).catch(() => {})
    const elements = bindLoose(convertToExcalidrawElements(skeletons), links)
    api.addFiles(binaries)
    api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...elements], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    showElements(api, elements, false)

    const idOf = new Map(elements.filter((e) => e.customData?.miroId).map((e) => [e.customData!.miroId as string, e.id]))
    setFound(candidates.flatMap((c) => {
      const ids = [idOf.get(c.imageId), idOf.get(c.textId)]
      return ids.every(Boolean) ? [{ ...c, on: true, elementIds: ids as string[] }] : []
    }))
    setReport(report)
    setStatus('')
  }

  const edit = (i: number, patch: Partial<Found>) => setFound(found.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const chosen = found.filter((f) => f.on && f.name.trim())

  return (
    <div className="overlay">
      <div className="modal wide">
        <h2>Імпорт із Miro у вимір «{dimensionName}»</h2>
        {!report ? (
          <>
            <ol className="steps">
              <li>
                <button type="button" onClick={async () => { await navigator.clipboard.writeText(consoleCode); setCopied(true) }}>
                  {copied ? 'Скопійовано ✓' : 'Скопіювати код'}
                </button>
              </li>
              <li>
                Відкрийте свою дошку в Miro (у Chrome або Edge) і відкрийте консоль: <b>F12</b> → вкладка <b>Console</b>{' '}
                (на Mac: <b>Cmd + Option + J</b>). Вставте код і натисніть Enter.
                <span className="hint"> Якщо браузер не дає вставити, наберіть <code>allow pasting</code>, натисніть Enter і вставте ще раз.</span>
              </li>
              <li>
                Коли завантажиться файл <code>miro-….json</code>, виберіть його тут:
                <input type="file" accept=".json,application/json" disabled={!!status}
                  onChange={(e) => e.target.files?.[0] && run(fromFile(e.target.files[0])).catch((err) => setStatus(`Помилка імпорту: ${err.message}`))} />
              </li>
            </ol>
            <p className="hint">Код лише читає дошку й зберігає файл на вашому комп'ютері. У Miro нічого не змінюється.</p>
            <details>
              <summary>Інший спосіб: тека від скрипта (потрібен токен Miro)</summary>
              <p>Виберіть теку, створену скриптом <code>scripts/miro-export.mjs</code> (у ній є <code>items.json</code>).</p>
              <input type="file" multiple {...{ webkitdirectory: '' }} disabled={!!status}
                onChange={(e) => e.target.files?.length && run(fromFolder(e.target.files)).catch((err) => setStatus(`Помилка імпорту: ${err.message}`))} />
            </details>
            <p className="hint">{status}</p>
          </>
        ) : (
          <>
            <p>Імпортовано: {Object.entries(report).map(([k, n]) => `${n} × ${LABELS[k] ?? k}`).join(', ')}.</p>
            <h3>Імовірних персонажів_ок: {found.length} (зображення з іменем під ним)</h3>
            <p className="hint">Зніміть позначки з усього, що не є персонажем_кою. Ім'я, яке вже є в іншому вимірі, буде пов'язане з тим_тією персонажем_кою.</p>
            <ul className="found">
              {found.map((f, i) => (
                <li key={f.imageId} className="row">
                  <input type="checkbox" checked={f.on} onChange={(e) => edit(i, { on: e.target.checked })} aria-label={`Додати ${f.name}`} />
                  <input className="grow" value={f.name} onChange={(e) => edit(i, { name: e.target.value })} />
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="row end">
          <button onClick={onClose}>{report ? 'Пропустити' : 'Скасувати'}</button>
          {report && (
            <button className="primary" disabled={!chosen.length} onClick={() => {
              for (const f of chosen) linkElements(api, resolveVariant(dimensionId, f.name), f.elementIds)
              onClose()
            }}>
              Створити персонажів_ок: {chosen.length}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
