// Pictures straight from the clipboard, so nobody has to save a file first.

/** The first picture in a paste (Ctrl+V / Cmd+V), if there is one. */
export const pastedImage = (e: { clipboardData: DataTransfer | null }) =>
  [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))

/** Read a picture from the clipboard on a button press. The browser may ask for permission first. */
export async function clipboardImage(): Promise<File | undefined> {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => t.startsWith('image/'))
    if (type) return new File([await item.getType(type)], 'вставлене зображення', { type })
  }
}

/** Ask for a clipboard picture; say so when there is none, or the browser refused. */
export async function askClipboardImage(): Promise<File | undefined> {
  const file = await clipboardImage().catch(() => undefined)
  if (!file) alert('У буфері обміну немає зображення (або браузер не дав його прочитати). Скопіюйте зображення й спробуйте ще раз, або натисніть Ctrl+V (на Mac Cmd+V).')
  return file
}

export const isWritable = (el: Element | null) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)

/**
 * The picture in a drag and drop: a file (from Finder, Explorer or the desktop), or failing that an
 * image address dragged from another web page, fetched if that site allows it.
 */
export async function droppedImage(dt: DataTransfer): Promise<File | undefined> {
  const file = [...dt.files].find((f) => f.type.startsWith('image/'))
  if (file) return file
  const url = dt.getData('text/uri-list').split('\n').find((l) => /^https?:/.test(l.trim()))?.trim()
  if (!url) return
  const blob = await fetch(url).then((r) => r.blob()).catch(() => undefined)
  return blob?.type.startsWith('image/') ? new File([blob], 'перетягнуте зображення', { type: blob.type }) : undefined
}

/** Is something being dragged that could be a picture? (Its contents can only be read on drop.) */
export const draggingImage = (dt: DataTransfer | null) => !!dt && (dt.types.includes('Files') || dt.types.includes('text/uri-list'))
