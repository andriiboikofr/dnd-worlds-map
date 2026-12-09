// Paste into the browser console of an open Miro board. Needs no Miro app or token:
// Miro loads its Web SDK (`miro.board`) on every board page.
// Reads the board, writes nothing to it, sends nothing anywhere: the result is one
// downloaded file that the app's "Import from Miro" opens.
// Items are reshaped to the layout of Miro's REST API, which src/miro.ts converts.
(async () => {
  if (typeof miro === 'undefined' || !miro.board) {
    console.error('Тут немає Miro. Відкрийте саму дошку (не список дошок), оновіть сторінку і вставте код ще раз.')
    return
  }
  const say = (text) => console.log('%c' + text, 'font-weight: bold; color: #5b4bd6')
  say('Читаю дошку…')
  const all = await miro.board.get()

  const percent = (v) => `${v * 100}%`
  const SNAP = { top: [0.5, 0], bottom: [0.5, 1], left: [0, 0.5], right: [1, 0.5] }
  const end = (e) => {
    if (!e || !e.item) return undefined
    const p = e.position ? [e.position.x, e.position.y] : SNAP[e.snapTo]
    return { id: e.item, position: p ? { x: percent(p[0]), y: percent(p[1]) } : undefined }
  }

  const items = []
  const connectors = []
  for (const it of all) {
    if (it.type === 'connector') {
      connectors.push({ id: it.id, startItem: end(it.start), endItem: end(it.end), captions: it.captions, style: it.style })
    } else if (it.type !== 'tag' && it.type !== 'group') {
      items.push({
        id: it.id,
        type: it.type,
        // an image's own `url` can be the whole picture; its bytes are collected separately below
        data: { content: it.content, title: it.title, description: it.description, shape: it.shape, url: it.type === 'image' ? undefined : it.url },
        style: it.style,
        position: { x: it.x, y: it.y, relativeTo: it.relativeTo },
        geometry: { width: it.width, height: it.height, rotation: it.rotation },
        parent: it.parentId ? { id: it.parentId } : null,
        createdAt: it.createdAt,
      })
    }
  }

  // The file is assembled from parts, never as one giant string, so boards with many pictures still fit.
  // shortcut: all pictures are held in memory at once; fine up to a few hundred MB, beyond that export frame by frame.
  const parts = [`{"items":${JSON.stringify(items)},"connectors":${JSON.stringify(connectors)},"images":{`]
  const pictures = all.filter((it) => it.type === 'image')
  let done = 0
  let failed = 0
  for (const picture of pictures) {
    try {
      const dataUrl = await picture.getDataUrl('original').catch(() => picture.getDataUrl())
      parts.push(`${done - failed ? ',' : ''}${JSON.stringify(picture.id)}:${JSON.stringify(dataUrl)}`)
    } catch {
      failed++
    }
    done++
    if (done % 5 === 0 || done === pictures.length) say(`Зображення: ${done}/${pictures.length}`)
  }
  parts.push('}}')

  const name = await miro.board.getInfo().then((info) => String(info.id).replace(/[^\w-]/g, ''), () => 'board')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(parts, { type: 'application/json' }))
  link.download = `miro-${name}.json`
  link.click()
  say(`Готово: елементів ${items.length}, з'єднань ${connectors.length}, зображень ${done - failed}.` +
    (failed ? ` Не вдалося прочитати зображень: ${failed} (на дошці будуть заглушки).` : '') +
    ` Файл ${link.download} у теці завантажень. Виберіть його в застосунку.`)
})()
