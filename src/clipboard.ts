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
