<div align="center">

# opencode-better-file-upload

### Drop any file into OpenCode chat — it just works.<br/>Even on models that can't read PDFs, Word, or PowerPoint.

[![npm version](https://img.shields.io/npm/v/opencode-better-file-upload?color=cb3837&logo=npm)](https://www.npmjs.com/package/opencode-better-file-upload)
[![npm downloads](https://img.shields.io/npm/dm/opencode-better-file-upload?color=cb3837&logo=npm)](https://www.npmjs.com/package/opencode-better-file-upload)
[![license](https://img.shields.io/npm/l/opencode-better-file-upload?color=blue)](./LICENSE)
[![OpenCode](https://img.shields.io/badge/OpenCode-plugin-000000)](https://opencode.ai/docs/plugins/)

<img src="./assets/hero.png" alt="Before and after: dragging a PDF into OpenCode chat fails on most models; this plugin makes it work" width="480" />

</div>

OpenCode forwards binary attachments (PDF, Word, PowerPoint, Excel…) to the model as-is, but most LLMs can't read them — so dragging a PDF into chat fails with `this model does not support pdf input`. This plugin intercepts those files, drops them on disk, and converts them to Markdown **on demand** when the model actually needs the contents. Images and plain text pass straight through.

## Highlights

- **It just works** — drag any document into chat instead of getting `this model does not support pdf input`.
- **Lazy by design** — nothing is converted until the model asks for it. A 15 MB PDF never blocks your message, and you never pay to convert a file the model doesn't read.
- **Works everywhere** — runs inside OpenCode itself (the `chat.message` hook), so every frontend you use — TUI, CLI, web, [OpenChamber](https://openchamber.dev/) — gets the fix with no per-client setup.
- **Non-intrusive** — images and plain-text/code files pass straight through untouched.

## Supported files

| Category | Extensions |
|---|---|
| PDF | `.pdf` |
| Word | `.docx`, `.doc` |
| PowerPoint | `.pptx`, `.ppt` |
| Excel | `.xlsx`, `.xls` |
| Web / data | `.html`, `.htm`, `.csv`, `.json`, `.xml` |
| Books / archives | `.epub`, `.zip` |
| Email | Outlook `.msg` |
| Images / audio | OCR for `.png` / `.jpg`, transcription for `.wav` / `.mp3` |
| Web video | YouTube URLs |

→ Background, diagrams, and full reference: [`docs/details.md`](./docs/details.md).

## Install

### 1. Prerequisite — `uv`

Install [`uv`](https://docs.astral.sh/uv/) (provides `uvx`, used to run MarkItDown on demand):

```bash
# macOS / Linux
curl -LsSf https://astral.sh/uv/install.sh | sh
# or: brew install uv
```

That's the only system dependency — there is **no Python environment to set up**. `uvx` downloads and caches MarkItDown automatically on first use.

### 2. Add the plugin

Add it to your OpenCode config — `~/.config/opencode/opencode.json` (global) or `./opencode.json` (per project):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["opencode-better-file-upload"]
}
```

> [!NOTE]
> The key is `plugin` (singular). OpenCode installs the npm package automatically at startup and caches it in `~/.cache/opencode/node_modules/`.

## Usage

Just attach files the way you already do:

```bash
opencode run "summarize this document" --file report.pdf
```

…or drag the file into the TUI / web / [OpenChamber](https://openchamber.dev/) chat. New files land in `./uploads/`, and the model receives a compact path reference instead of the raw binary — then calls the `markitdown` tool when it needs the contents.

## Configuration

All optional, via environment variables:

| Variable | Default | What it does |
|---|---|---|
| `BETTER_FILE_UPLOAD_PYPI_INDEX` | _(unset)_ | Custom PyPI index for `uvx` (handy on [slow PyPI / in China](./docs/details.md#china--slow-pypi)). |
| `BETTER_FILE_UPLOAD_MARKITDOWN_EXTRAS` | per-format | Force the MarkItDown extras to install, e.g. `all`. |
| `BETTER_FILE_UPLOAD_DEBUG` | `0` | Set to `1` to write a debug log to `uploads/.better-file-upload.log`. |

**China / slow PyPI** — if `markitdown` downloads time out, point it at a mirror (runs as `uvx --default-index <mirror> markitdown …`):

```bash
export BETTER_FILE_UPLOAD_PYPI_INDEX="https://mirrors.aliyun.com/pypi/simple/"
```

See [`docs/details.md`](./docs/details.md) for supported file types, how it works, OpenChamber notes, and troubleshooting.

## Roadmap

- [ ] Content-hash file naming to de-duplicate repeat uploads
- [ ] Configurable uploads location (project-local vs. global cache)
- [ ] Conversion result caching (skip re-converting unchanged files)
- [ ] Pass-through for OCR / Azure Document Intelligence options
- [ ] Size/page limits with graceful summarization fallback

## License

[MIT](./LICENSE) © brikerman
