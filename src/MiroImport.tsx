import { CaptureUpdateAction, convertToExcalidrawElements } from '@excalidraw/excalidraw'
import { useState } from 'react'
import { type API, assetFile, linkElements, resolveVariant } from './characters'
import { sniffMime } from './merge'
import { type Candidate, bindLoose, convertMiro } from './miro'
import { fileIdFor, saveAsset } from './store'

// What was imported, in words (keys come from convertMiro's report; unknown Miro types are shown as-is).
const LABELS: Record<string, string> = {
  frame: 'рамка', sticky_note: 'стікер', text: 'текст', image: 'зображення', shape: 'фігура', card: 'картка',
  app_card: 'картка застосунку', connector: "з'єднання", placeholder: 'заглушка',
  loose_connector: "з'єднання з вільним кінцем (пропущено)",
}

type Found = Candidate & { on: boolean; elementIds: string[] }
type Props = { api: API; dimensionId: string; dimensionName: string; onClose: () => void }

/** Reads a folder written by scripts/miro-export.mjs, adds it to the open board, then offers to create the characters it spotted. */
export function MiroImport({ api, dimensionId, dimensionName, onClose }: Props) {
  const [status, setStatus] = useState('')
  const [report, setReport] = useState<Record<string, number>>()
  const [found, setFound] = useState<Found[]>([])

  async function run(list: FileList) {
    const files = [...list]
    const read = async (name: string) => {
      const f = files.find((x) => x.name === name)
      if (!f) throw new Error(`У цій теці немає ${name}. Виберіть теку, яку вивів скрипт експорту.`)
      return JSON.parse(await f.text())
    }
    const items = await read('items.json')
    const connectors = await read('connectors.json')

    const fileIds: Record<string, string> = {}
    const images = files.filter((f) => f.webkitRelativePath.includes('/images/'))
    const binaries = []
    for (const [n, f] of images.entries()) {
      setStatus(`Читання зображень ${n + 1}/${images.length}…`)
      const bytes = new Uint8Array(await f.arrayBuffer())
      const blob = new Blob([bytes], { type: sniffMime(bytes) })
      const id = await fileIdFor(blob)
      await saveAsset(id, blob)
      fileIds[f.name.replace(/\.[^.]+$/, '')] = id
      binaries.push((await assetFile(id, blob))!)
    }

    setStatus('Розміщення елементів на дошці…')
    const { skeletons, links, report, candidates } = convertMiro(items, connectors, fileIds)
    const elements = bindLoose(convertToExcalidrawElements(skeletons), links)
    api.addFiles(binaries)
    api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...elements], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    api.scrollToContent(elements, { fitToContent: true })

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
            <p>Виберіть теку, створену скриптом <code>scripts/miro-export.mjs</code> (у ній є <code>items.json</code>).</p>
            <input type="file" multiple {...{ webkitdirectory: '' }} disabled={!!status}
              onChange={(e) => e.target.files?.length && run(e.target.files).catch((err) => setStatus(`Помилка імпорту: ${err.message}`))} />
            <p className="hint">{status}</p>
          </>
        ) : (
          <>
            <p>Імпортовано: {Object.entries(report).map(([k, n]) => `${n} × ${LABELS[k] ?? k}`).join(', ')}.</p>
            <h3>Імовірних персонажів: {found.length} (зображення з іменем під ним)</h3>
            <p className="hint">Зніміть позначки з усього, що не є персонажем. Ім'я, яке вже є в іншому вимірі, буде пов'язане з тим персонажем.</p>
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
              Створити персонажів: {chosen.length}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
