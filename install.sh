#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"

PLUGINS_DIR="${HOME}/.config/opencode/plugins"
DATA_DIR="${PLUGINS_DIR}/MarkitdownPlugin"
PYTHON_DIR="${DATA_DIR}/python"
LOGS_DIR="${DATA_DIR}/logs"

echo "==> Installing MarkitdownPlugin to ${PLUGINS_DIR}"

mkdir -p "${PYTHON_DIR}"
mkdir -p "${LOGS_DIR}"

echo "    Copying MarkitdownPlugin.ts"
cp "${DIR}/MarkitdownPlugin.ts" "${PLUGINS_DIR}/MarkitdownPlugin.ts"

echo "    Copying python/convert.py"
cp "${DIR}/python/convert.py" "${PYTHON_DIR}/convert.py"

echo "    Copying python/pyproject.toml"
cp "${DIR}/python/pyproject.toml" "${PYTHON_DIR}/pyproject.toml"

echo "==> Installing Python dependencies (uv sync)"
cd "${PYTHON_DIR}" && uv sync

echo "==> Verifying dependencies..."
VENV_PYTHON="${PYTHON_DIR}/.venv/bin/python"

echo "    markitdown..."
"${VENV_PYTHON}" -c "from markitdown import MarkItDown; print('    ✅ markitdown OK')"

echo "    PDF support..."
"${VENV_PYTHON}" -c "import pdfminer; print('    ✅ pdfminer OK')" 2>/dev/null || echo "    ⚠️  pdfminer not found"
"${VENV_PYTHON}" -c "import pdfplumber; print('    ✅ pdfplumber OK')" 2>/dev/null || echo "    ⚠️  pdfplumber not found"

echo "    DOCX support..."
"${VENV_PYTHON}" -c "import mammoth; print('    ✅ mammoth OK')" 2>/dev/null || echo "    ⚠️  mammoth not found"

echo "    XLSX support..."
"${VENV_PYTHON}" -c "import openpyxl; print('    ✅ openpyxl OK')" 2>/dev/null || echo "    ⚠️  openpyxl not found"
"${VENV_PYTHON}" -c "import xlrd; print('    ✅ xlrd OK')" 2>/dev/null || echo "    ⚠️  xlrd not found"

echo "    PPTX support..."
"${VENV_PYTHON}" -c "import pptx; print('    ✅ python-pptx OK')" 2>/dev/null || echo "    ⚠️  python-pptx not found"

echo ""
echo "==> ✅ MarkitdownPlugin installed successfully"
echo "    Plugin:  ${PLUGINS_DIR}/MarkitdownPlugin.ts"
echo "    Python:  ${PYTHON_DIR}"
echo "    Logs:    ${LOGS_DIR}"
