#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/kalpit_news}"
SERVICE_NAME="${SERVICE_NAME:-kalpit-news}"
PORT="${PORT:-8089}"

cd "$APP_DIR"

if [ ! -f .env ]; then
  echo "ERROR: $APP_DIR/.env is missing. Copy .env.example to .env and configure production secrets first."
  exit 1
fi

if [ ! -d venv ]; then
  python3 -m venv venv
fi

source venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt

# Build frontend only if prebuilt dist wasn't synced from CI
if [ ! -f frontend/dist/index.html ] && command -v npm >/dev/null 2>&1; then
  (cd frontend && npm ci && npm run build)
fi

# Apply additive schema migrations before restarting workers
python -c "from app.database.session import init_models; init_models()"

if systemctl list-unit-files | grep -q "^${SERVICE_NAME}.service"; then
  sudo systemctl restart "$SERVICE_NAME"
  sleep 2
  curl -fsS "http://127.0.0.1:${PORT}/api/v1/health"
  echo ""
  echo "Deploy succeeded: ${SERVICE_NAME} restarted and healthy."
else
  echo "Service ${SERVICE_NAME}.service not installed yet. Run deploy/vps-setup.sh first."
fi
