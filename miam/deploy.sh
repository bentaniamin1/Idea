#!/usr/bin/env bash
# Installe Miam sur un serveur Ubuntu et le sert en HTTPS sur un domaine.
# Usage : curl -fsSL <url de ce script> | sudo bash -s -- restaurants.projects.amin-bentani.com
set -euo pipefail

DOMAIN="${1:-restaurants.projects.amin-bentani.com}"
SRC="https://raw.githubusercontent.com/bentaniamin1/Idea/claude/festive-fermi-iknnss/miam/index.html"
ROOT="/var/www/miam"

[ "$(id -u)" -eq 0 ] || { echo "Lance-moi avec sudo."; exit 1; }

echo "==> 1/4 Fichiers du site dans $ROOT"
mkdir -p "$ROOT"
curl -fsSL "$SRC" -o "$ROOT/index.html"
chmod -R a+rX "$ROOT"

echo "==> 2/4 Vérification du DNS de $DOMAIN"
IP_PUB="$(curl -fsS4 https://api.ipify.org || true)"
IP_DNS="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)"
echo "    IP du serveur : ${IP_PUB:-?}   IP du domaine : ${IP_DNS:-aucune}"
if [ -z "$IP_DNS" ] || [ "$IP_DNS" != "$IP_PUB" ]; then
  echo "    ATTENTION : $DOMAIN ne pointe pas encore sur ce serveur."
  echo "    Ajoute chez ton registraire un enregistrement A : ${DOMAIN%.amin-bentani.com} -> ${IP_PUB:-<IP du serveur>}"
  echo "    Le certificat HTTPS sera obtenu automatiquement dès que le DNS sera bon."
fi

echo "==> 3/4 Serveur web"
if systemctl is-active --quiet nginx; then
  echo "    Nginx déjà en place : ajout d'un site + certificat Let's Encrypt"
  cat > /etc/nginx/sites-available/miam <<EOF
server {
    listen 80;
    server_name $DOMAIN;
    root $ROOT;
    index index.html;
    add_header Permissions-Policy "geolocation=(self)" always;
    location / { try_files \$uri \$uri/ /index.html; }
}
EOF
  ln -sf /etc/nginx/sites-available/miam /etc/nginx/sites-enabled/miam
  nginx -t && systemctl reload nginx
  apt-get update -qq && apt-get install -y -qq certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
    || echo "    Certificat pas encore obtenu (DNS ?). Relance : sudo certbot --nginx -d $DOMAIN"
elif systemctl is-active --quiet apache2; then
  echo "    Apache est déjà en place : ce script ne le modifie pas. Dis-le à Claude."; exit 1
else
  echo "    Installation de Caddy (HTTPS automatique)"
  if ! command -v caddy >/dev/null; then
    apt-get update -qq
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy
  fi
  mkdir -p /etc/caddy/sites
  grep -q 'import sites/\*' /etc/caddy/Caddyfile 2>/dev/null || {
    # Remplace la page d'accueil par défaut de Caddy, garde le reste
    if grep -q '^:80' /etc/caddy/Caddyfile 2>/dev/null; then cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak; echo "" > /etc/caddy/Caddyfile; fi
    echo 'import sites/*' >> /etc/caddy/Caddyfile
  }
  cat > /etc/caddy/sites/miam <<EOF
$DOMAIN {
    root * $ROOT
    file_server
    encode gzip
    header Permissions-Policy "geolocation=(self)"
}
EOF
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  systemctl enable --now caddy && systemctl reload caddy
fi

echo "==> 4/4 Pare-feu"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; echo "    Ports 80 et 443 ouverts"
fi

echo ""
echo "Terminé. Ouvre https://$DOMAIN"
echo "Mettre à jour le site plus tard : sudo curl -fsSL $SRC -o $ROOT/index.html"
