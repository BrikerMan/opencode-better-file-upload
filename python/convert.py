import sys
import json
import os
from pathlib import Path

from markitdown import MarkItDown

CONVERTIBLE_EXTENSIONS = {
    ".pdf", ".docx", ".xlsx", ".xls", ".pptx", ".ppt", ".doc",
    ".html", ".htm", ".csv", ".json", ".xml", ".epub",
}


def convert(input_path: str, output_path: str | None = None) -> dict:
    ext = Path(input_path).suffix.lower()
    if ext not in CONVERTIBLE_EXTENSIONS:
        return {"ok": False, "error": f"unsupported extension: {ext}"}

    md = MarkItDown()
    result = md.convert(input_path)
    text = result.text_content

    if output_path:
        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(text)

    return {"ok": True, "markdown": text, "output_path": output_path}


def main():
    if len(sys.argv) < 2:
        print("Usage: convert.py <input> [output]", file=sys.stderr)
        sys.exit(1)

    input_path = sys.argv[1]
    output_path = sys.argv[2] if len(sys.argv) > 2 else None

    result = convert(input_path, output_path)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
