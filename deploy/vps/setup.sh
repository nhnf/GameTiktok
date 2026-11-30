#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VPS that runs the game AND goes live to TikTok itself.
# Run as root from the project folder:  sudo bash deploy/vps/setup.sh
set -euo pipefail

APP_USER=tebak
APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"

echo "== Swap 2 GB (2 GB RAM is tight for Chrome + ffmpeg + Node) =="
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== Packages: virtual screen, virtual audio, ffmpeg, fonts (incl. emoji) =="
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y curl git ca-certificates xvfb pulseaudio ffmpeg \
  fonts-noto fonts-noto-color-emoji ufw

echo "== Google Chrome (renders the overlay) =="
if ! command -v google-chrome >/dev/null; then
  curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  DEBIAN_FRONTEND=noninteractive apt-get install -y /tmp/chrome.deb
fi

echo "== Node.js 22 + PM2 =="
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1)" != "v22" ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
npm i -g pm2

echo "== App user =="
id "$APP_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$APP_USER"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "== Install + build (as $APP_USER) =="
sudo -u "$APP_USER" bash -c "cd '$APP_DIR' && npm ci && npm run build:shared \
  && npm exec -w apps/server prisma generate && npm exec -w apps/server prisma migrate deploy \
  && NODE_OPTIONS=--max-old-space-size=1536 npm run build -w apps/web"

echo "== Firewall: SSH + dashboard (web 3000). The game server (4000) stays private. =="
ufw allow OpenSSH
ufw allow 3000/tcp
ufw --force enable

echo "== Start everything with PM2 and on boot =="
sudo -u "$APP_USER" bash -c "cd '$APP_DIR' && pm2 start deploy/vps/ecosystem.config.cjs && pm2 save"
env PATH="$PATH" pm2 startup systemd -u "$APP_USER" --hp "/home/$APP_USER"

echo
echo "Selesai. Dashboard: http://$(curl -s ifconfig.me):3000/host"
echo "Cek proses:  sudo -u $APP_USER pm2 status    Log:  sudo -u $APP_USER pm2 logs"
