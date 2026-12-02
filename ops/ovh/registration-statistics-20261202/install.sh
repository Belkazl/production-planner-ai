#!/usr/bin/env bash
# Install an aggregate-only registration reporting timer on the existing OVH server.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" -eq 0 ]] || { echo 'Run with sudo'; exit 2; }
command -v docker >/dev/null
command -v python3 >/dev/null
command -v systemctl >/dev/null
test -f /opt/liftorbit/full.compose.yml
collector_ref=5c0a041ced53e270cb74c40c075dc0038daf5cb4
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --max-time 30 "https://raw.githubusercontent.com/Belkazl/production-planner-ai/$collector_ref/ops/ovh/registration-statistics-20261202/collect.py" -o "$tmp/collect.py"
python3 -m py_compile "$tmp/collect.py"
# First query the live database read-only. No application deployment or DB writes.
python3 "$tmp/collect.py"
install -d -o root -g root -m 0700 /usr/local/lib/liftorbit /var/lib/liftorbit-registration-stats
install -o root -g root -m 0700 "$tmp/collect.py" /usr/local/lib/liftorbit/registration-stats.py
cat > "$tmp/service" <<'UNIT'
[Unit]
Description=LiftOrbit private aggregate registration report
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=root
UMask=0077
ExecStart=/usr/bin/python3 /usr/local/lib/liftorbit/registration-stats.py --email
TimeoutStartSec=90
UNIT
cat > "$tmp/timer" <<'UNIT'
[Unit]
Description=Daily LiftOrbit registration statistics

[Timer]
OnCalendar=*-*-* 08:00:00 Europe/Ljubljana
Persistent=true
Unit=liftorbit-registration-stats.service

[Install]
WantedBy=timers.target
UNIT
install -o root -g root -m 0644 "$tmp/service" /etc/systemd/system/liftorbit-registration-stats.service
install -o root -g root -m 0644 "$tmp/timer" /etc/systemd/system/liftorbit-registration-stats.timer
systemctl daemon-reload
systemctl enable --now liftorbit-registration-stats.timer >/dev/null
systemctl is-active --quiet liftorbit-registration-stats.timer
if systemctl start liftorbit-registration-stats.service; then
  echo 'REGISTRATION_STATISTICS_READY'
else
  echo 'REGISTRATION_STATS_SAVED_ON_OVH_BUT_EMAIL_DELIVERY_UNCONFIRMED'
  exit 4
fi
