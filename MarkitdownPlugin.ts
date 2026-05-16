/**
 * opencode-markitdown — OpenCode plugin
 *
 * 自动将 PDF/Word/Excel 等附件转换为 Markdown。
 *
 * 安装：把本文件放到 ~/.config/opencode/plugins/MarkitdownPlugin.ts
 *       同级 MarkitdownPlugin/python/ 子目录（含 convert.py + pyproject.toml）
 * 依赖：首次运行自动在 python/ 下创建 .venv 并安装 markitdown（需要 uv）
 */

import { execSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs"
import { join, basename, extname, relative } from "node:path"

const CONVERTIBLE = new Set([
  ".pdf", ".docx", ".xlsx", ".xls", ".pptx", ".ppt", ".doc",
  ".html", ".htm", ".csv", ".epub",
])

export const MarkitdownPlugin: Plugin = async ({ directory, worktree }) => {
  const PLUGIN_DIR = import.meta.dir
  const PYTHON_DIR = join(PLUGIN_DIR, "MarkitdownPlugin", "python")
  const VENV_BIN = join(PYTHON_DIR, ".venv", "bin", "python")
  const CONVERT_SCRIPT = join(PYTHON_DIR, "convert.py")
  const LOG = "/tmp/opencode-markitdown.log"
  const saveDir = directory || worktree || "/tmp"

  const convertedFiles = new Map<string, {
    filename: string
    savedAs?: string
    original?: string
    markdown?: string
    size?: number
    error?: string
  }>()

  let venvReady = false
  let venvChecked = false

  function log(msg: string) {
    try { appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`) } catch {}
  }

  function ensureVenv(): boolean {
    if (venvChecked) return venvReady
    venvChecked = true
    if (existsSync(VENV_BIN) && existsSync(CONVERT_SCRIPT)) { venvReady = true; return true }
    log("VENV not found, attempting auto-init...")
    try { execSync("which uv", { encoding: "utf-8", timeout: 5000 }) } catch { log("VENV INIT FAILED: uv not found"); return false }
    if (!existsSync(join(PYTHON_DIR, "pyproject.toml"))) { log("VENV INIT FAILED: no pyproject.toml"); return false }
    try {
      execSync(`cd "${PYTHON_DIR}" && uv sync`, { encoding: "utf-8", timeout: 120000, stdio: "pipe" })
      venvReady = existsSync(VENV_BIN)
      log(`VENV INIT ${venvReady ? "OK" : "FAILED"}`)
      return venvReady
    } catch (e: any) { log(`VENV INIT FAILED: ${e.message}`); return false }
  }

  // 文件名 sanitize：防止路径注入（../../etc/passwd 之类）
  function sanitize(name: string): string {
    return name.replace(/[\/\\:*?"<>|]/g, "_")
  }

  let lastTs = ""
  let tsCounter = 0
  function uniqueName(originalName: string): string {
    const safe = sanitize(originalName)
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
    if (ts === lastTs) { tsCounter++; return `${ts}-${tsCounter}-${safe}` }
    lastTs = ts; tsCounter = 0
    return `${ts}-${safe}`
  }

  function convertFile(filePart: { filename?: string; url: string }) {
    const ext = extname(filePart.filename || "").toLowerCase()
    if (!CONVERTIBLE.has(ext)) return null
    if (!filePart.url?.startsWith("data:")) return null
    const match = filePart.url.match(/^data:[^;]+;base64,(.+)$/)
    if (!match) return null
    if (!ensureVenv()) return { filename: filePart.filename!, error: "Python venv not available" }

    const filesDir = join(saveDir, ".files")
    mkdirSync(filesDir, { recursive: true })
    const safeName = uniqueName(filePart.filename || "unknown")
    const tmpFile = join(filesDir, safeName)
    writeFileSync(tmpFile, Buffer.from(match[1], "base64"))
    const baseName = basename(safeName, ext)
    const mdPath = join(filesDir, `${baseName}.md`)

    try {
      const result = execSync(`"${VENV_BIN}" "${CONVERT_SCRIPT}" "${tmpFile}" "${mdPath}"`, {
        encoding: "utf-8", maxBuffer: 50 * 1024 * 1024, timeout: 60000, stdio: ["pipe", "pipe", "pipe"],
      })
      const parsed = JSON.parse(result)
      if (!parsed.ok) throw new Error(parsed.error)
      const md = readFileSync(mdPath, "utf-8")
      log(`CONVERTED ${safeName} -> ${baseName}.md (${md.length} chars)`)
      return { filename: filePart.filename, savedAs: safeName, original: tmpFile, markdown: mdPath, size: md.length }
    } catch (e: any) {
      log(`CONVERT FAILED ${safeName}: ${e.message}`)
      return { filename: filePart.filename!, savedAs: safeName, original: tmpFile, error: e.message }
    }
  }

  return {
    "chat.message": async (_input: any, output: { parts: any[] }) => {
      const parts = output.parts || []
      log(`chat.message parts=${parts.length}`)
      for (const part of parts) {
        if (!part || part.type !== "file") continue
        const ext = extname(part.filename || "").toLowerCase()
        if (!CONVERTIBLE.has(ext) || !part.url?.startsWith("data:")) continue
        log(`DETECTED ${part.filename} id=${part.id}`)
        const result = convertFile(part)
        if (result) { convertedFiles.set(part.id, result); log(`STORED part=${part.id} ok=${!result.error}`) }
      }
    },

    "experimental.chat.messages.transform": async (_input: any, output: { messages: { parts: any[] }[] }) => {
      const messages = output.messages || []
      log(`messages.transform messages=${messages.length}`)
      for (const msg of messages) {
        const parts = msg.parts || []
        const successIds = new Set<string>()
        for (const part of parts) {
          if (part.type === "file" && convertedFiles.has(part.id) && !convertedFiles.get(part.id)!.error) {
            successIds.add(part.id)
          }
        }
        if (successIds.size === 0) continue

        const newParts: any[] = []
        const notifications: string[] = []
        for (const part of parts) {
          if (part.type === "file" && successIds.has(part.id)) {
            const info = convertedFiles.get(part.id)!
            log(`REPLACING part=${part.id} (${info.filename})`)
            notifications.push(`[markitdown] files:\n  parsed-markdown: ./${relative(saveDir, info.markdown!)}\n  original-file: ./${relative(saveDir, info.original!)}`)
          } else if (part.type === "file" && convertedFiles.has(part.id)) {
            const info = convertedFiles.get(part.id)!
            log(`KEEP failed part=${part.id} (${info.filename})`)
            newParts.push(part)
            notifications.push(`[markitdown] ${info.filename}: conversion failed (${info.error})`)
          } else {
            newParts.push(part)
          }
        }
        if (notifications.length > 0) {
          newParts.push({ type: "text", text: notifications.join("\n") })
          log(`REPLACED ${successIds.size} file parts, ${notifications.length} notifications`)
        }
        msg.parts = newParts
      }
      convertedFiles.clear()
    },
  }
}

export default MarkitdownPlugin
