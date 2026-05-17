/**
 * opencode-markitdown — OpenCode plugin
 *
 * Automatically converts document attachments (PDF, Word, Excel, etc.) to Markdown.
 * Converted files are saved to .uploads/ and only file paths are sent to the model.
 * Image files are passed through to the model as-is.
 *
 * Install: bash install.sh
 */

import { execSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync, statSync, unlinkSync, renameSync } from "node:fs"
import { join, basename, extname, relative } from "node:path"

const CONVERTIBLE = new Set([
  ".pdf", ".docx", ".xlsx", ".xls", ".pptx", ".ppt", ".doc",
  ".html", ".htm", ".csv", ".epub",
])

const IMAGE_EXTENSIONS = new Set([
  ".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp", ".ico",
])

export const MarkitdownPlugin: Plugin = async ({ directory, worktree }) => {
  // Structure:
  //   plugins/MarkitdownPlugin.ts              ← this file (import.meta.dir = plugins/)
  //   plugins/MarkitdownPlugin/python/         ← convert.py + pyproject.toml + .venv
  //   plugins/MarkitdownPlugin/logs/           ← rotated log files
  const PLUGIN_DIR = import.meta.dir
  const PYTHON_DIR = join(PLUGIN_DIR, "MarkitdownPlugin", "python")
  const VENV_BIN = join(PYTHON_DIR, ".venv", "bin", "python")
  const CONVERT_SCRIPT = join(PYTHON_DIR, "convert.py")
  const LOG_DIR = join(PLUGIN_DIR, "MarkitdownPlugin", "logs")
  const LOG = join(LOG_DIR, "markitdown.log")
  const MAX_LOG_AGE_MS = 3 * 24 * 60 * 60 * 1000
  const MAX_LOG_SIZE = 2 * 1024 * 1024
  const UPLOADS_DIR = ".uploads"
  const saveDir = directory || worktree || "/tmp"

  function rotateLog() {
    try {
      mkdirSync(LOG_DIR, { recursive: true })
      const now = Date.now()
      for (const f of readdirSync(LOG_DIR)) {
        const fp = join(LOG_DIR, f)
        try {
          if (now - statSync(fp).mtimeMs > MAX_LOG_AGE_MS && f.endsWith(".log")) {
            unlinkSync(fp)
          }
        } catch {}
      }
      if (existsSync(LOG)) {
        if (statSync(LOG).size > MAX_LOG_SIZE) {
          renameSync(LOG, join(LOG_DIR, `markitdown-${new Date().toISOString().replace(/[:.]/g, "-")}.log`))
        }
      }
    } catch {}
  }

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
    try { rotateLog(); appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`) } catch {}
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

    const filesDir = join(saveDir, UPLOADS_DIR)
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
      const indicesToRemove: number[] = []
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]
        if (!part || part.type !== "file") continue
        const ext = extname(part.filename || "").toLowerCase()

        // Images: pass through to model as-is
        if (IMAGE_EXTENSIONS.has(ext)) continue

        // Only process convertible document types
        if (!CONVERTIBLE.has(ext) || !part.url?.startsWith("data:")) continue

        log(`DETECTED ${part.filename} (${ext})`)
        const result = convertFile(part)

        if (result) {
          convertedFiles.set(part.id, result)
          log(`${result.error ? "FAILED" : "OK"} ${part.filename} -> ${result.error || result.markdown}`)
          indicesToRemove.push(i)
        }
      }
      // Remove processed file parts (both success and failure)
      for (let i = indicesToRemove.length - 1; i >= 0; i--) {
        parts.splice(indicesToRemove[i], 1)
      }
    },

    "experimental.chat.messages.transform": async (_input: any, output: { messages: { parts: any[] }[] }) => {
      if (convertedFiles.size === 0) return
      const messages = output.messages || []

      for (const msg of messages) {
        const parts = msg.parts || []
        let hasConverted = false
        for (const part of parts) {
          if (part.type === "file" && convertedFiles.has(part.id)) {
            hasConverted = true
            break
          }
        }
        if (!hasConverted) continue

        const newParts: any[] = []
        const notifications: string[] = []

        for (const part of parts) {
          if (part.type === "file" && convertedFiles.has(part.id)) {
            const info = convertedFiles.get(part.id)!
            if (!info.error) {
              notifications.push(
                `<attachment>\n  filename: ${info.filename}\n  original: ./${relative(saveDir, info.original!)}\n  markdown: ./${relative(saveDir, info.markdown!)}\n  status: converted\n</attachment>`
              )
            } else {
              notifications.push(
                `<attachment>\n  filename: ${info.filename}\n  original: ./${relative(saveDir, info.original!)}\n  status: conversion_failed\n  error: ${info.error.split("\n")[0]}\n  hint: try reading the original file directly\n</attachment>`
              )
            }
          } else {
            newParts.push(part)
          }
        }

        if (notifications.length > 0) {
          const text = `<attachments>\n${notifications.join("\n")}\n</attachments>\n\nUse the Read tool to open the file paths above. For converted files, prefer reading the markdown version.`
          newParts.push({ type: "text", text })
          log(`REPLACED ${notifications.length} attachment(s)`)
        }
        msg.parts = newParts
      }
      convertedFiles.clear()
    },
  }
}

export default MarkitdownPlugin
