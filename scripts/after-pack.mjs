/**
 * electron-builder afterPack hook (macOS only): give the main executable its
 * own Mach-O UUID.
 *
 * Local Network privacy identifies an app by its main executable's LC_UUID,
 * not by its bundle id. Our executable is Electron's prebuilt binary renamed,
 * so it carries the same UUID as every other app on that Electron version, and
 * macOS resolves it to com.github.Electron: the Local Network toggle the user
 * flips for TradingAgents is never consulted and LAN connections keep failing
 * with EHOSTUNREACH (see Apple TN3179).
 *
 * The UUID is derived from the appId alone, so it stays the same across
 * releases and a granted permission survives updates. Rewriting the load
 * command invalidates the linker signature, so the executable is ad-hoc
 * re-signed; arm64 refuses to run unsigned code.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MH_MAGIC_64 = 0xfeedfacf
const FAT_MAGIC = 0xcafebabe
const FAT_MAGIC_64 = 0xcafebabf
const LC_UUID = 0x1b

function uuidFor(seed) {
  const bytes = createHash('sha256').update(seed).digest().subarray(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return bytes
}

/** Overwrite LC_UUID in the thin 64-bit slice at `offset`; returns whether one was found. */
function rewriteSlice(buffer, offset, seed) {
  if (buffer.readUInt32LE(offset) !== MH_MAGIC_64) throw new Error('not a 64-bit Mach-O slice')
  const cpuType = buffer.readUInt32LE(offset + 4)
  const commandCount = buffer.readUInt32LE(offset + 16)
  let cursor = offset + 32
  for (let index = 0; index < commandCount; index++) {
    const command = buffer.readUInt32LE(cursor)
    const size = buffer.readUInt32LE(cursor + 4)
    if (command === LC_UUID) {
      uuidFor(`${seed}:${cpuType}`).copy(buffer, cursor + 8)
      return true
    }
    cursor += size
  }
  return false
}

export function rewriteMachOUuid(buffer, seed) {
  const magic = buffer.readUInt32BE(0)
  if (magic === FAT_MAGIC || magic === FAT_MAGIC_64) {
    const count = buffer.readUInt32BE(4)
    const entrySize = magic === FAT_MAGIC ? 20 : 32
    let found = 0
    for (let index = 0; index < count; index++) {
      const entry = 8 + index * entrySize
      const offset = magic === FAT_MAGIC ? buffer.readUInt32BE(entry + 8) : Number(buffer.readBigUInt64BE(entry + 8))
      if (rewriteSlice(buffer, offset, seed)) found++
    }
    return found
  }
  return rewriteSlice(buffer, 0, seed) ? 1 : 0
}

export default async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const { appOutDir, packager } = context
  const productFilename = packager.appInfo.productFilename
  const executable = join(appOutDir, `${productFilename}.app`, 'Contents', 'MacOS', productFilename)
  const buffer = readFileSync(executable)
  if (rewriteMachOUuid(buffer, packager.appInfo.id) === 0) {
    throw new Error(`afterPack: no LC_UUID in ${executable}`)
  }
  writeFileSync(executable, buffer)
  execFileSync('codesign', ['--force', '--sign', '-', executable], { stdio: 'inherit' })
  console.log(`  • rewrote main executable UUID  file=${executable}`)
}
