/**
 * opencode-better-file-upload — OpenCode plugin
 *
 * Fixes the broken "drag a file into chat" experience: most models can't read
 * binary documents (PDF, Word, PowerPoint, Excel, …), so OpenCode sending them
 * raw produces errors like "this model does not support pdf input".
 *
 * Strategy (lazy):
 *   - chat.message intercepts binary file parts before they reach the model.
 *   - New (base64) files are saved to ./uploads/; existing on-disk files are
 *     referenced in place.
 *   - The binary part is replaced with a short, safe path reference.
 *   - A `markitdown` tool is registered. When the model actually needs the
 *     content, it calls the tool, which converts the document to Markdown on
 *     demand via `uvx markitdown` (no bespoke Python env to maintain).
 *
 * Images and plain-text/code files are passed through untouched — OpenCode and
 * the model handle those natively.
 */

import type { Plugin, ToolContext } from "@opencode-ai/plugin"
import { tool } from "@opencode-ai/plugin"
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  existsSync,
  statSync,
} from "node:fs"
import { join, basename, extname, relative, resolve, isAbsolute } from "node:path"

/** Files passed straight to the model — it/OpenCode read these natively. */
const IMAGE_EXTENSIONS = new Set([
  ".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp", ".ico", ".avif",
])

/** Text-ish files the model can already read as plain text; leave them alone. */
const TEXT_EXTENSIONS = new Set([
  ".txt", ".md", ".markdown", ".rst", ".log",
  ".json", ".jsonl", ".ndjson", ".yaml", ".yml", ".toml", ".ini", ".env",
  ".csv", ".tsv", ".xml", ".html", ".htm",
  ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs",
  ".py", ".rb", ".go", ".rs", ".java", ".kt", ".c", ".h", ".cpp", ".hpp",
  ".cs", ".php", ".swift", ".sh", ".bash", ".zsh", ".sql", ".css", ".scss",
])

/** Map an extension to the lightest markitdown extra that supports it. */
const EXT_TO_EXTRA: Record<string, string> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".doc": "docx",
  ".pptx": "pptx",
  ".ppt": "pptx",
  ".xlsx": "xlsx",
  ".xls": "xls",
  ".msg": "outlook",
}

/** Markdown returned to the model is capped; larger output is saved to disk. */
const INLINE_MARKDOWN_LIMIT = 100_000

interface AttachmentEntry {
  filename: string
  refPath: string
  saved: boolean
  error?: string
}

export const BetterFileUploadPlugin: Plugin = async ({ client, directory, worktree, $ }) => {
  const saveDir = directory || worktree || process.cwd()
  const UPLOADS_DIR = join(saveDir, "uploads")
  const DEBUG_ENABLED = process.env.BETTER_FILE_UPLOAD_DEBUG === "1"
  const LOG_FILE = join(UPLOADS_DIR, ".better-file-upload.log")

  async function log(
    level: "debug" | "info" | "warn" | "error",
    message: string,
    extra?: Record<string, unknown>,
  ) {
    if (level === "debug" && !DEBUG_ENABLED) return
    try {
      await client.app.log({
        body: { service: "better-file-upload", level, message, extra: extra ?? {} },
      })
    } catch {}
    if (!DEBUG_ENABLED) return
    try {
      mkdirSync(UPLOADS_DIR, { recursive: true })
      appendFileSync(
        LOG_FILE,
        `${new Date().toISOString()} [${level}] ${message} :: ${safeJson(extra)}\n`,
      )
    } catch {}
  }

  function safeJson(v: unknown): string {
    try {
      return JSON.stringify(v ?? {})
    } catch {
      return '"<unserializable>"'
    }
  }

  async function toast(
    variant: "info" | "success" | "warning" | "error",
    message: string,
  ) {
    try {
      await client.tui.showToast({
        body: { variant, title: "file-upload", message },
      })
    } catch {}
  }

  function sanitize(name: string): string {
    return name.replace(/[\/\\:*?"<>|]/g, "_")
  }

  let lastTs = ""
  let tsCounter = 0
  function uniqueName(originalName: string): string {
    const safe = sanitize(originalName) || "attachment"
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
    if (ts === lastTs) {
      tsCounter++
      return `${ts}-${tsCounter}-${safe}`
    }
    lastTs = ts
    tsCounter = 0
    return `${ts}-${safe}`
  }

  function decodeDataUrl(url: string): Buffer | null {
    const m = url.match(/^data:[^;,]*;base64,(.+)$/s)
    if (!m) return null
    try {
      return Buffer.from(m[1], "base64")
    } catch {
      return null
    }
  }

  function decodeFileUrl(url: string): string | null {
    if (!url.startsWith("file://")) return null
    const withoutScheme = url.slice("file://".length).split("?")[0]
    try {
      return decodeURIComponent(withoutScheme)
    } catch {
      return withoutScheme
    }
  }

  /** Path shown to the model: relative to the project when possible. */
  function displayPath(absPath: string): string {
    const rel = relative(saveDir, absPath)
    return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : absPath
  }

  function isBinaryDoc(ext: string, mime: string | undefined): boolean {
    if (IMAGE_EXTENSIONS.has(ext)) return false
    if (TEXT_EXTENSIONS.has(ext)) return false
    if (mime && mime.startsWith("text/")) return false
    return true
  }

  function escapeAttr(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/[\n\r]/g, " ")
  }

  function buildAttachmentsBlock(entries: AttachmentEntry[]): string {
    const lines = entries.map((e) => {
      const attrs = [`filename="${escapeAttr(e.filename)}"`, `path="${escapeAttr(e.refPath)}"`]
      if (e.error) attrs.push(`error="${escapeAttr(e.error)}"`)
      return `  <attachment ${attrs.join(" ")} />`
    })
    return [
      "<attachments>",
      ...lines,
      "</attachments>",
      "",
      "The user attached the file(s) above. The binary content was removed because most models cannot read it directly.",
      "When you need a file's contents, call the `markitdown` tool with its `path` to get the text (it converts PDF, Word, PowerPoint, Excel, EPub, and more to Markdown).",
      "If the `markitdown` tool is not available, run `uvx markitdown <path>` in the shell instead (requires `uv`).",
      "Plain-text files can be opened with the Read tool as usual.",
    ].join("\n")
  }

  // ---- the markitdown conversion tool -------------------------------------

  function pickExtra(ext: string): string {
    const override = process.env.BETTER_FILE_UPLOAD_MARKITDOWN_EXTRAS
    if (override) return override.trim()
    return EXT_TO_EXTRA[ext] ?? ""
  }

  function markitdownSpec(ext: string): string {
    const extra = pickExtra(ext)
    return extra ? `markitdown[${extra}]` : "markitdown"
  }

  async function convertWithUvx(
    absPath: string,
  ): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
    const ext = extname(absPath).toLowerCase()
    const spec = markitdownSpec(ext)
    const index = process.env.BETTER_FILE_UPLOAD_PYPI_INDEX
    const args: string[] = []
    if (index) args.push("--default-index", index)
    args.push(spec, absPath)

    await log("info", "uvx markitdown invoke", { spec, absPath, index: index ?? null })
    const t0 = Date.now()
    let proc: any
    try {
      proc = await $`uvx ${args}`.quiet().nothrow()
    } catch (e: any) {
      return { ok: false, error: `failed to run uvx (is 'uv' installed?): ${e?.message ?? e}` }
    }
    const durationMs = Date.now() - t0
    const stdout = proc.stdout?.toString() ?? ""
    const stderrTail = proc.stderr?.toString().slice(-800) ?? ""
    const ok = proc.exitCode === 0
    await log(ok ? "info" : "error", "uvx markitdown result", {
      ok, exitCode: proc.exitCode, durationMs, chars: stdout.length, stderrTail,
    })
    if (!ok) {
      return {
        ok: false,
        error: `markitdown exited ${proc.exitCode}. ${stderrTail.split("\n").filter(Boolean).slice(-1)[0] ?? ""}`.trim(),
      }
    }
    return { ok: true, text: stdout }
  }

  const markitdownTool = tool({
    description:
      "Convert a binary document to Markdown so you can read it. Supports PDF, Word (.docx/.doc), PowerPoint (.pptx/.ppt), Excel (.xlsx/.xls), HTML, CSV, JSON, XML, EPub, ZIP, images (OCR), Outlook .msg and more. Use this whenever you need the contents of an attached or on-disk document you cannot read directly. Requires `uv` to be installed.",
    args: {
      path: tool.schema
        .string()
        .describe("Path to the document, relative to the project root or absolute."),
    },
    async execute(args: { path: string }, ctx: ToolContext) {
      const base = ctx.directory || ctx.worktree || saveDir
      const absPath = isAbsolute(args.path) ? args.path : resolve(base, args.path)
      if (!existsSync(absPath)) {
        return `File not found: ${args.path} (resolved to ${absPath})`
      }
      const result = await convertWithUvx(absPath)
      if (!result.ok) {
        return `Failed to convert ${args.path}: ${result.error}`
      }
      const text = result.text
      if (text.length <= INLINE_MARKDOWN_LIMIT) {
        return text.length ? text : `(markitdown produced no text for ${args.path})`
      }
      // Too large to inline — save and point the model at it.
      let mdPath = absPath
      try {
        mkdirSync(UPLOADS_DIR, { recursive: true })
        mdPath = join(UPLOADS_DIR, `${basename(absPath)}.md`)
        writeFileSync(mdPath, text)
      } catch {}
      return {
        output: [
          `${args.path} converted to Markdown (${text.length} chars — too large to inline).`,
          `Full Markdown saved to: ${displayPath(mdPath)}`,
          `Use the Read tool on that file to view specific sections. Preview:`,
          "",
          text.slice(0, 4000),
        ].join("\n"),
        metadata: { chars: text.length, markdownPath: mdPath },
      }
    },
  })

  // ---- the chat.message interceptor ---------------------------------------

  return {
    tool: { markitdown: markitdownTool },

    "chat.message": async (input: any, output: { parts: any[]; message?: any }) => {
      const messageID = input?.messageID ?? output?.message?.id
      const sessionID = input?.sessionID ?? output?.message?.sessionID
      const parts = output.parts || []

      const toRemove: number[] = []
      const entries: AttachmentEntry[] = []

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]
        if (!part || part.type !== "file") continue

        const filename = part.filename ?? ""
        const ext = extname(filename || decodeFileUrl(part.url ?? "") || "").toLowerCase()
        const mime: string | undefined = part.mime

        if (!isBinaryDoc(ext, mime)) {
          await log("debug", "passthrough", { index: i, filename, ext, mime })
          continue
        }

        const url: string = typeof part.url === "string" ? part.url : ""

        // Case 1: base64 data URL — save a copy to uploads/.
        if (url.startsWith("data:")) {
          const buf = decodeDataUrl(url)
          if (!buf) {
            entries.push({
              filename: filename || `attachment-${i}`,
              refPath: "",
              saved: false,
              error: "Could not decode attachment data.",
            })
            toRemove.push(i)
            await toast("error", `Couldn't read ${filename || "attachment"}`)
            continue
          }
          try {
            mkdirSync(UPLOADS_DIR, { recursive: true })
            const savedAs = uniqueName(filename || "attachment")
            const fullPath = join(UPLOADS_DIR, savedAs)
            writeFileSync(fullPath, buf)
            const refPath = displayPath(fullPath)
            entries.push({ filename: filename || savedAs, refPath, saved: true })
            toRemove.push(i)
            await log("info", "saved upload", { filename, refPath, bytes: buf.length })
            await toast("success", `Saved ${filename || savedAs} → ${refPath}`)
          } catch (e: any) {
            entries.push({
              filename: filename || `attachment-${i}`,
              refPath: "",
              saved: false,
              error: `Could not save attachment: ${e?.message ?? e}`,
            })
            toRemove.push(i)
            await toast("error", `Couldn't save ${filename || "attachment"}`)
          }
          continue
        }

        // Case 2: on-disk file (file://) — reference it in place, no copy.
        const filePath = decodeFileUrl(url)
        if (filePath) {
          const refPath = displayPath(isAbsolute(filePath) ? filePath : resolve(saveDir, filePath))
          entries.push({ filename: filename || basename(filePath), refPath, saved: false })
          toRemove.push(i)
          await log("info", "referenced on-disk file", { filename, refPath })
          continue
        }

        // Case 3: unknown URL shape — drop it with a note.
        entries.push({
          filename: filename || `attachment-${i}`,
          refPath: "",
          saved: false,
          error: "Attachment data was not available in a usable form.",
        })
        toRemove.push(i)
        await log("warn", "unusable attachment removed", { index: i, filename })
      }

      if (toRemove.length === 0) return

      for (let i = toRemove.length - 1; i >= 0; i--) {
        parts.splice(toRemove[i], 1)
      }

      const text = buildAttachmentsBlock(entries)
      const newPartId = `prt_bfu_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
      parts.push({
        id: newPartId,
        sessionID: sessionID ?? "",
        messageID: messageID ?? "",
        type: "text",
        text,
        synthetic: true,
      } as any)

      await log("info", "chat.message processed", {
        messageID,
        removed: toRemove.length,
        entries: entries.map((e) => ({ filename: e.filename, refPath: e.refPath, error: e.error })),
      })
    },
  }
}

export default BetterFileUploadPlugin
