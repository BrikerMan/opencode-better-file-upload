# opencode-markitdown

OpenCode plugin that automatically converts PDF, Word, Excel, PowerPoint and other document attachments to Markdown — so the LLM can actually read them.

## The Problem

Most LLMs can't process binary file attachments (PDF, DOCX, XLSX, etc.). When you attach a PDF in OpenCode, you get:

> Cannot read file.pdf (this model does not support pdf input)

This plugin intercepts file attachments before they reach the LLM, converts them to plain-text Markdown, and tells the model where to find the converted file.

## How It Works

Two hooks work together:

1. **`chat.message`** — When a message comes in with a file attachment, extract the binary data, save the original file to `.files/`, and call Python's [markitdown](https://github.com/microsoft/markitdown) to convert it to Markdown.

2. **`experimental.chat.messages.transform`** — Before messages are sent to the LLM, remove the binary `file` part and replace it with a text notification pointing to the converted Markdown file. The LLM then uses the `Read` tool to access the content.

If conversion fails, the original file part is kept untouched so the LLM can attempt to handle it.

## Supported Formats

| Format | Extensions |
|--------|-----------|
| PDF | `.pdf` |
| Word | `.docx`, `.doc` |
| Excel | `.xlsx`, `.xls` |
| PowerPoint | `.pptx`, `.ppt` |
| Web | `.html`, `.htm` |
| Data | `.csv` |
| E-book | `.epub` |

## Prerequisites

- [OpenCode](https://opencode.ai) >= 1.14
- [uv](https://docs.astral.sh/uv/) (Python package manager)
- Python >= 3.10

> The Python venv and markitdown dependency are auto-installed on first use via `uv sync`. No manual Python setup needed.

## Installation

### Global (all projects)

Copy the plugin files to `~/.config/opencode/plugins/`:

```bash
# Clone or copy the repo
cp -r opencode-markitdown/MarkitdownPlugin.ts ~/.config/opencode/plugins/MarkitdownPlugin.js
cp -r opencode-markitdown/python ~/.config/opencode/plugins/python
```

The plugin auto-loads from the plugins directory — no config changes needed.

### Project-level

Place the files in your project's `.opencode/plugins/` directory:

```bash
cp -r opencode-markitdown/MarkitdownPlugin.ts .opencode/plugins/MarkitdownPlugin.js
cp -r opencode-markitdown/python .opencode/plugins/python
```

### Via config

Or declare it in `opencode.json`:

```json
{
  "plugin": ["file:///path/to/opencode-markitdown/MarkitdownPlugin.js"]
}
```

## Usage

Just attach files as you normally would — the plugin handles everything transparently.

```
opencode run "summarize this document" --file report.pdf
```

Converted files are saved to `.files/` in your project directory with timestamps:

```
.files/
├── 2026-05-12T14-30-00-report.pdf      # original
└── 2026-05-12T14-30-00-report.md       # converted markdown
```

## Configuration

No configuration needed. The plugin:

- Auto-detects the plugin directory via `import.meta.dir`
- Auto-initializes the Python venv on first use
- Uses relative paths so the LLM can read files with the `Read` tool

## Debugging

Logs are written to `/tmp/opencode-markitdown.log`.

## Project Structure

```
opencode-markitdown/
├── MarkitdownPlugin.ts   # OpenCode plugin (TypeScript source)
├── package.json          # Node dependencies (@opencode-ai/plugin types)
└── python/
    ├── convert.py        # Document → Markdown converter
    ├── pyproject.toml    # Python dependencies (markitdown)
    └── .venv/            # Auto-created on first use
```

## License

MIT
