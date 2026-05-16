#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"

PLUGINS_DIR="${HOME}/.config/opencode/plugins"
DATA_DIR="${PLUGINS_DIR}/MarkitdownPlugin"
PYTHON_DIR="${DATA_DIR}/python"

echo "==> 安装 MarkitdownPlugin 到 ${PLUGINS_DIR}"

mkdir -p "${PYTHON_DIR}"

echo "    复制 MarkitdownPlugin.ts"
cp "${DIR}/MarkitdownPlugin.ts" "${PLUGINS_DIR}/MarkitdownPlugin.ts"

echo "    复制 python/convert.py"
cp "${DIR}/python/convert.py" "${PYTHON_DIR}/convert.py"

echo "    复制 python/pyproject.toml"
cp "${DIR}/python/pyproject.toml" "${PYTHON_DIR}/pyproject.toml"

echo "==> 安装 Python 依赖 (uv sync)"
cd "${PYTHON_DIR}" && uv sync

echo "==> 验证 markitdown 安装..."
VENV_PYTHON="${PYTHON_DIR}/.venv/bin/python"
if "${VENV_PYTHON}" -c "from markitdown import MarkItDown; print('markitdown OK')" 2>/dev/null; then
  echo "    验证通过！markitdown 可正常导入。"
else
  echo "    ⚠ 验证失败：markitdown 导入异常，首次使用时将自动重试初始化。"
fi

echo "==> 安装完成！MarkitdownPlugin 已就绪。"
