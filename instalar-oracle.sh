#!/bin/bash
# Instalador para Ubuntu (Oracle Cloud). Uso: sudo bash instalar-oracle.sh [dominio]
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Ejecuta con sudo"; exit 1; }
command -v apt-get >/dev/null || { echo "Este script es para Ubuntu/Debian"; exit 1; }
SRC="$(cd "$(dirname "$0")" && pwd)"; WEB=/var/www/fnfcs

apt-get update -y
apt-get install -y nginx curl certbot python3-certbot-nginx

IP="$(curl -4 -fsS https://api.ipify.org)"
HOST="${1:-${IP//./-}.sslip.io}"

rm -rf "$WEB"; mkdir -p "$WEB"
cp -r "$SRC"/{index.html,manifest.webmanifest,sw.js,css,js,vendor,icons,voz} "$WEB"/
chmod -R a+rX "$WEB"

cat > /etc/nginx/sites-available/fnfcs <<CONF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name $HOST;
    root $WEB;
    index index.html;
    location = /sw.js { add_header Cache-Control "no-cache"; }
    location = /manifest.webmanifest { default_type application/manifest+json; }
    location / { try_files \$uri \$uri/ =404; }
}
CONF
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/fnfcs /etc/nginx/sites-enabled/fnfcs
nginx -t
systemctl enable nginx
systemctl restart nginx

# Las imágenes de Oracle bloquean 80/443 con iptables
for p in 80 443; do
  iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT
  if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow $p/tcp; fi
done
if command -v netfilter-persistent >/dev/null; then netfilter-persistent save; fi

if certbot --nginx -d "$HOST" --non-interactive --agree-tos --register-unsafely-without-email --redirect --keep-until-expiring; then
  echo; echo "LISTO: https://$HOST"
else
  echo; echo "Sin HTTPS (revisa los puertos 80/443 en la consola de Oracle y vuelve a ejecutar)."
  echo "Mientras tanto: http://$IP  (sin instalación PWA ni modo offline)"
fi
