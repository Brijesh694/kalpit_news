# Kalpit News — CI/CD & VPS Deployment Guide

This repository uses **GitHub Actions** ([ci-cd.yml](../.github/workflows/ci-cd.yml)) to automatically:
1. **Build & Test (`ci` job)** on every push or pull request to `main`:
   - Builds the React/Vite frontend (`frontend/dist`)
   - Compiles all Python modules and runs offline smoke checks (`python -m scripts.ci_checks`)
2. **Deploy to VPS (`deploy` job)** on pushes to `main` (and manual runs):
   - Syncs the repository + prebuilt `frontend/dist` over SSH (`rsync`) without overwriting `.env` or `venv/`
   - Installs/updates Python dependencies, runs `init_models()`, restarts `kalpit-news.service`, and verifies `/api/v1/health`

---

## 1. One-Time VPS Setup (Ubuntu / Debian)

SSH into your VPS and clone or copy the project into `/opt/kalpit_news`:

```bash
sudo mkdir -p /opt/kalpit_news
sudo chown -R "$USER:$USER" /opt/kalpit_news
git clone https://github.com/Brijesh694/kalpit_news.git /opt/kalpit_news
cd /opt/kalpit_news
sudo APP_DIR=/opt/kalpit_news DOMAIN=news.kalpitevolution.com bash deploy/vps-setup.sh
```

Create your PostgreSQL database and user (if not already created):

```bash
sudo -u postgres psql -c "CREATE USER kalpit WITH PASSWORD 'STRONG_DB_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE kalpit_news OWNER kalpit;"
```

Edit `/opt/kalpit_news/.env`:
- Set `APP_ENV=production`
- Set `DATABASE_URL=postgresql+psycopg2://kalpit:STRONG_DB_PASSWORD@127.0.0.1:5432/kalpit_news`
- Generate `JWT_SECRET_KEY`: `python3 -c "import secrets; print(secrets.token_hex(32))"`
- Set a strong `ADMIN_PASSWORD` (16+ characters)
- Set `SITE_URL` and `CORS_ORIGINS` to your domain
- Add your API keys (`NVIDIA_API_KEY`, `TAVILY_API_KEY`, `PEXELS_API_KEY`, etc.)

Run your first deploy and enable HTTPS:

```bash
cd /opt/kalpit_news
npm ci --prefix frontend && npm run build --prefix frontend
APP_DIR=/opt/kalpit_news bash deploy/deploy.sh
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d news.kalpitevolution.com
```

---

## 2. Configure GitHub Repository Secrets

Generate a dedicated SSH deploy key on your VPS (or locally) and add the **public** key (`~/.ssh/id_ed25519.pub`) to `~/.ssh/authorized_keys` for your VPS deploy user.

Then in GitHub → **Settings → Secrets and variables → Actions → New repository secret**, add:

| Secret Name | Required | Example / Notes |
| --- | --- | --- |
| `VPS_HOST` | Yes | Your VPS IP or domain (e.g. `203.0.113.10`) |
| `VPS_USER` | Yes | SSH user on VPS (e.g. `ubuntu` or `deploy`) |
| `VPS_SSH_KEY` | Yes | Full private key (`-----BEGIN OPENSSH PRIVATE KEY-----...`) |
| `VPS_PORT` | No | SSH port (defaults to `22`) |
| `VPS_APP_DIR` | No | App path on VPS (defaults to `/opt/kalpit_news`) |

Once these secrets are saved, every `git push origin main` will automatically build, test, upload to your VPS, and restart the service.
