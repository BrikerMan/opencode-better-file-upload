# opencode-better-file-upload — details

Background, internals, and the full reference for [`opencode-better-file-upload`](../README.md).

## The problem

You tell a friend how great [OpenCode](https://opencode.ai) is. They open it, drag a **PDF** (or `.pptx`, `.docx`, `.xlsx`) into the chat box, hit enter… and get:

> ❌ `this model does not support pdf input`

OpenCode forwards binary attachments to the model as-is, but **most LLMs can't read binary documents**. So the very first thing a new user tries — *"summarize this file"* — fails. Bad first impression, for the exact feature that should have felt magical.

## The fix

`opencode-better-file-upload` sits in the `chat.message` hook and quietly does the right thing:

1. **Intercept** binary file parts *before* they reach the model.
2. **Save** new (pasted/dragged) files to `./uploads/`; reference on-disk files in place.
3. **Replace** the raw binary with a short, safe **path reference** the model can act on.
4. **Convert on demand** — a `markitdown` tool is registered. When the model actually needs the contents, it calls the tool, which turns the document into Markdown via [Microsoft MarkItDown](https://github.com/microsoft/markitdown), run through [`uvx`](https://docs.astral.sh/uv/) so there's **no Python environment for you to manage**.

Images and plain-text/code files pass straight through — the model and OpenCode already handle those natively.

> [!TIP]
> **Lazy by design.** Nothing is converted until the model asks for it. Sending a 15 MB PDF no longer blocks your message, and you never pay to convert a file the model never reads.

## How it works

```mermaid
flowchart TD
    A[User drags a file into chat] --> B{File type?}
    B -->|Image or plain text/code| C[Pass through untouched]
    B -->|Binary doc: PDF/DOCX/PPTX/XLSX/…| D[Save to ./uploads/ or reference path]
    D --> E[Replace binary part with a path reference + instructions]
    E --> F[Message sent to model — no binary, no error]
    F --> G{Model needs the contents?}
    G -->|Yes| H[Model calls the markitdown tool]
    H --> I[uvx markitdown → Markdown text]
    I --> F
    G -->|No| J[Done — zero conversion cost]
```

New files land in `./uploads/`:

```
uploads/
└── 2026-06-14T18-30-00-report.pdf
```

The model receives a compact reference instead of the raw binary:

```xml
<attachments>
  <attachment filename="report.pdf" path="uploads/2026-06-14T18-30-00-report.pdf" />
</attachments>
```

…and reads the content by calling the `markitdown` tool when it needs to. In the TUI you'll see a toast: `Saved report.pdf → uploads/…`.

## Works with OpenChamber (and every OpenCode frontend)

This plugin runs inside the **OpenCode server** (in the `chat.message` hook), so it works no matter how you talk to OpenCode — the terminal TUI, the CLI, the web UI, or a GUI like **[OpenChamber](https://github.com/btriapitsyn/openchamber)**.

[OpenChamber](https://openchamber.dev/) is a visual control room for OpenCode — a desktop app (macOS), a mobile-friendly web/PWA, and a VS Code extension — built around an **attachment-friendly, drag-and-drop UI**. That's exactly where people happily drop a PDF or `.pptx` from their phone or browser… and exactly where the "model can't read PDFs" failure used to bite.

Install `opencode-better-file-upload` on your OpenCode server and **every one of those frontends gets the fix for free** — drag a document into OpenChamber on your tablet, and the model reads it. No per-client setup; the plugin lives server-side and applies to them all.

## Supported files

MarkItDown — and therefore this plugin's `markitdown` tool — handles the common ones:

| Category | Extensions |
|---|---|
| PDF | `.pdf` |
| Word | `.docx`, `.doc` |
| PowerPoint | `.pptx`, `.ppt` |
| Excel | `.xlsx`, `.xls` |
| Web / data | `.html`, `.htm`, `.csv`, `.json`, `.xml` |
| Books | `.epub` |
| Archives | `.zip` |
| Email | Outlook `.msg` |
| Images | OCR for `.png` / `.jpg` (passed to the model directly by default) |
| Audio | transcription for `.wav` / `.mp3` |
| Web video | YouTube URLs |

## Configuration

All optional, via environment variables:

| Variable | Default | What it does |
|---|---|---|
| `BETTER_FILE_UPLOAD_PYPI_INDEX` | _(unset)_ | Custom PyPI index passed to `uvx --default-index` (see [China / slow PyPI](#china--slow-pypi)). |
| `BETTER_FILE_UPLOAD_MARKITDOWN_EXTRAS` | per-format (e.g. `pdf`, `docx`) | Force the MarkItDown extras to install, e.g. `all`. |
| `BETTER_FILE_UPLOAD_DEBUG` | `0` | Set to `1` to write a debug log to `uploads/.better-file-upload.log`. |

By default the plugin installs only the lightweight extra needed for each file type (`markitdown[pdf]`, `markitdown[docx]`, …) instead of the heavy `markitdown[all]`, so first-run downloads stay small.

### China / slow PyPI

`markitdown` wheels can time out on the default PyPI from mainland China. Point the plugin at a mirror with one env var (it becomes `uvx --default-index <mirror> markitdown …` under the hood):

```bash
export BETTER_FILE_UPLOAD_PYPI_INDEX="https://mirrors.aliyun.com/pypi/simple/"
```

If downloading the Python runtime itself is slow, also set `UV_PYTHON_INSTALL_MIRROR` (see the [uv docs](https://docs.astral.sh/uv/configuration/environment/)).

## Troubleshooting

| Symptom | Fix |
|---|---|
| `failed to run uvx (is 'uv' installed?)` | Install `uv` (see the README) and restart OpenCode. |
| First conversion is slow | `uvx` is downloading MarkItDown into its cache; subsequent runs are fast. |
| A format fails to convert | Try `BETTER_FILE_UPLOAD_MARKITDOWN_EXTRAS=all` to install every optional dependency. |
| Need details | Set `BETTER_FILE_UPLOAD_DEBUG=1` and check `uploads/.better-file-upload.log`, or OpenCode's structured log (service `better-file-upload`). |

## Development

```bash
bun install
bun run typecheck
bun run build      # emits dist/
```

To test locally, point a project's `.opencode/plugins/` at the built file, or publish a beta to npm.

## Publishing

This package publishes to npm; OpenCode pulls it from there. See [`PUBLISHING.md`](../PUBLISHING.md) for the full release flow (manual + automated GitHub Actions).

Quick version:

```bash
npm login
npm version patch        # bump version + git tag
npm run build            # compile to dist/
npm publish              # add --access public for a scoped name
```
