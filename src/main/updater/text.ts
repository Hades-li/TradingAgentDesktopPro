const TEXT: Record<string, string> = {
  updateNotInstallable: '当前运行方式不支持自动安装更新，请手动下载安装包',
  updateBadPackage: '更新包内容不完整',
  updateNotReplaceable: '无法替换当前应用（可能未放在“应用程序”文件夹）。新版本已在访达中显示，请手动拖入替换',
  updateHttpError: '下载失败（HTTP {status}）',
  updateBadManifest: '更新清单无法读取',
  updateChecksumMismatch: '下载文件校验失败'
}

export function mainT() {
  return (key: string, values: Record<string, string> = {}): string =>
    (TEXT[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '')
}
