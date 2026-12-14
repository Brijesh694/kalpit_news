#!/usr/bin/env bash
# One-time Ubuntu/Debian VPS bootstrap for Kalpit News.
# Run as root or with sudo: sudo APP_DIR=/opt/kalpit_news DOMAIN=news.example.com bash deploy/vps-setup.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/kalpit_news}"
APP_USER="${APP_USER:-${SUDO_USER:-$USER}}"
DOMAIN="${DOMAIN:-_}"
SERVICE_NAME="kalpit-news"

apt-get update
apt-get install -y python3 python3-venv python3-pip postgresql postgresql-contrib nginx curl rsync

mkdir -p "$APP_DIR"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

if [ ! -f "$APP_DIR/.env" ] && [ -f "$APP_DIR/.env.example" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
  echo "Created $APP_DIR/.env from .env.example — edit it with production secrets and DATABASE_URL."
fi

# Install systemd unit
sed -e "s|__APP_DIR__|${APP_DIR}|g" -e "s|__APP_USER__|${APP_USER}|g" \
  "$APP_DIR/deploy/kalpit-news.service" > "/etc/systemd/system/${SERVICE_NAME}.service"

# Allow deploy user to restart the service without password prompt
echo "${APP_USER} ALL=(ALL) NOPASSWD: /bin/systemctl restart ${SERVICE_NAME}, /bin/systemctl status ${SERVICE_NAME}" \
  > "/etc/sudoers.d/${SERVICE_NAME}"
chmod 440 "/etc/sudoers.d/${SERVICE_NAME}"

# Install Nginx site
sed -e "s|__DOMAIN__|${DOMAIN}|g" "$APP_DIR/deploy/nginx.conf" > "/etc/nginx/sites-available/${SERVICE_NAME}"
ln -sf "/etc/nginx/sites-available/${SERVICE_NAME}" "/etc/nginx/sites-enabled/${SERVICE_NAME}"
rm -f /etc/nginx/sites-enabled/default

nginx -t
systemctl daemon-reload
systemctl enable "${SERVICE_NAME}"
systemctl restart nginx

echo "VPS bootstrap complete."
echo "Next steps:"
echo "  1. Edit ${APP_DIR}/.env (set APP_ENV=production, DATABASE_URL, JWT_SECRET_KEY, ADMIN_PASSWORD, SITE_URL, CORS_ORIGINS)."
echo "  2. Run: sudo -u ${APP_USER} APP_DIR=${APP_DIR} bash ${APP_DIR}/deploy/deploy.sh"
echo "  3. Enable HTTPS: sudo apt-get install -y certbot python3-certbot-nginx && sudo certbot --nginx -d ${DOMAIN}"
