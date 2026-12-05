#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

# Clear macOS Gatekeeper quarantine if unpacked from a downloaded ZIP
if command -v xattr >/dev/null 2>&1; then
  xattr -dr com.apple.quarantine "$ROOT_DIR" 2>/dev/null || true
fi

PORT=8842
NO_OPEN=0
STRICT_PORT=0
PREFER_GO=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port)
      PORT="${2:-8842}"
      shift 2
      ;;
    --no-open)
      NO_OPEN=1
      shift
      ;;
    --strict-port)
      STRICT_PORT=1
      shift
      ;;
    --prefer-go)
      PREFER_GO=1
      shift
      ;;
    *)
      shift
      ;;
  esac
done

ARGS=(--port "$PORT")
if [[ "$NO_OPEN" -eq 1 ]]; then
  ARGS+=(--no-open)
fi
if [[ "$STRICT_PORT" -eq 1 ]]; then
  ARGS+=(--strict-port)
fi

has_real_python3() {
  local py
  py="$(command -v python3 2>/dev/null || true)"
  [[ -n "$py" ]] || return 1
  # Avoid Apple's /usr/bin/python3 stub triggering Xcode CLT popup on clean classroom Macs
  if [[ "$py" == "/usr/bin/python3" ]] && ! xcode-select -p >/dev/null 2>&1; then
    return 1
  fi
  "$py" -c "import http.server" >/dev/null 2>&1
}

echo "============================================================"
echo "  Study Companion Web · Portable macOS Launcher"
echo "  Keep this Terminal window open while presenting (Ctrl+C to stop)."
echo "  提示：展示期间请保持此终端窗口开启，按 Ctrl+C 可停止服务。"
echo "============================================================"

if [[ "$PREFER_GO" -eq 1 && -x "$ROOT_DIR/bin/study-server-darwin" ]]; then
  echo "[Launcher] Using bundled universal Go static server..."
  exec "$ROOT_DIR/bin/study-server-darwin" --root "$ROOT_DIR" "${ARGS[@]}"
fi

if has_real_python3; then
  echo "[Launcher] Using Python 3 (launch.py)..."
  exec python3 "$ROOT_DIR/launch.py" "${ARGS[@]}"
fi

if command -v node >/dev/null 2>&1; then
  echo "[Launcher] Using Node.js fallback (scripts/serve.mjs)..."
  exec node "$ROOT_DIR/scripts/serve.mjs" "${ARGS[@]}"
fi

if [[ -x "$ROOT_DIR/bin/study-server-darwin" ]]; then
  echo "[Launcher] Using bundled universal Go static server..."
  exec "$ROOT_DIR/bin/study-server-darwin" --root "$ROOT_DIR" "${ARGS[@]}"
fi

echo "[ERROR] No Python 3, Node.js, or bundled Go server executable found."
echo "If macOS Gatekeeper blocked execution, run: xattr -dr com.apple.quarantine \"$ROOT_DIR\""
exit 1
