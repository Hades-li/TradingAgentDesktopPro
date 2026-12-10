/**
 * Saving a report: Markdown as written, PDF printed by Chromium from the rendered page, so Chinese text
 * prints with the system's fonts (the command line's PDF has none and prints empty boxes).
 */

import { writeFile } from 'node:fs/promises'
import { BrowserWindow, dialog } from 'electron'
import type { ExportRequest } from '@shared/protocol'

const PAGE_STYLE = `
  body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: #111; line-height: 1.7; font-size: 13px; padding: 0 8px; }
  h1 { font-size: 22px; border-bottom: 1px solid #ddd; padding-bottom: 8px; }
  h2 { font-size: 17px; margin-top: 24px; } h3 { font-size: 15px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 12px; }
  th, td { border: 1px solid #ddd; padding: 4px 8px; text-align: left; }
  th { background: #f5f5f5; }
  code { background: #f3f3f3; padding: 1px 4px; border-radius: 3px; }
  blockquote { color: #555; border-left: 3px solid #ddd; margin: 0; padding-left: 12px; }
  .meta { color: #888; font-size: 11px; }
`

function safeName(title: string): string {
  return title.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 60) || '分析报告'
}

export async function exportReport(parent: BrowserWindow | null, request: ExportRequest): Promise<string | null> {
  const extension = request.format
  const options = {
    defaultPath: `${safeName(request.title)}.${extension}`,
    filters: [{ name: extension === 'pdf' ? 'PDF' : 'Markdown', extensions: [extension] }]
  }
  const { canceled, filePath } = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  if (canceled || !filePath) return null

  if (extension === 'md') {
    await writeFile(filePath, request.markdown, 'utf8')
    return filePath
  }

  const page = `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_STYLE}</style></head><body>${request.html ?? ''}</body></html>`
  const printer = new BrowserWindow({ show: false, webPreferences: { javascript: false } })
  try {
    await printer.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)
    const pdf = await printer.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 }
    })
    await writeFile(filePath, pdf)
    return filePath
  } finally {
    printer.destroy()
  }
}
