#!/usr/bin/env bash
# Smart Greenhouse helper script.
#   ./run.sh install    install backend + frontend dependencies
#   ./run.sh backend    start the FastAPI backend on :8000
#   ./run.sh frontend   start the React dashboard on :3000
#   ./run.sh demo       backend in demo mode + dashboard, no hardware or keys needed
set -euo pipefail
cd "$(dirname "$0")"

install_backend() {
  python3 -m venv backend/.venv
  backend/.venv/bin/pip install -r backend/requirements.txt
}

install_frontend() {
  (cd frontend && npm install)
}

case "${1:-}" in
  install)
    install_backend
    install_frontend
    ;;
  backend)
    [ -d backend/.venv ] || install_backend
    cd backend && exec .venv/bin/python app.py
    ;;
  frontend)
    [ -d frontend/node_modules ] || install_frontend
    cd frontend && exec npm start
    ;;
  demo)
    [ -d backend/.venv ] || install_backend
    [ -d frontend/node_modules ] || install_frontend
    (cd backend && DEMO_MODE=1 .venv/bin/python app.py) &
    trap 'kill $!' EXIT
    cd frontend && npm start
    ;;
  *)
    echo "Usage: ./run.sh {install|backend|frontend|demo}"
    exit 1
    ;;
esac
