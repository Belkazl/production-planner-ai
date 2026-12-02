#!/usr/bin/env bash
# One-time grant for the exact root-owned landing release installer.
# Execute via the existing ubuntu administrator SSH session.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" -eq 0 ]] || { echo 'Run with sudo'; exit 2; }
id liftorbit-ci >/dev/null
command -v visudo >/dev/null
command -v curl >/dev/null
dir=/usr/local/lib/liftorbit
wrapper=/usr/local/sbin/liftorbit-landing-geo-index
permit=/etc/sudoers.d/94-liftorbit-ci-landing-geo-index
install -d -o root -g root -m 0700 "$dir"
[[ ! -L "$dir" && ! -L "$wrapper" && ! -L "$permit" ]]
tmp=$(mktemp -d "$dir/geo-index-grant.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --max-time 30 'https://raw.githubusercontent.com/Belkazl/production-planner-ai/fcda934a0113e2a0ed39412897f1618cd07a7547/ops/ovh/landing-geo-index-20261202/install.sh' -o "$tmp/install.sh"
bash -n "$tmp/install.sh"
install -o root -g root -m 0700 "$tmp/install.sh" "$dir/landing-geo-index-install.sh"
cat > "$tmp/wrapper" <<'WRAPPER'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$(id -u)" -eq 0 && "$#" -eq 0 && "${SUDO_USER:-}" == liftorbit-ci ]]
# Revoke the grant before execution, so it cannot be reused.
rm -f /etc/sudoers.d/94-liftorbit-ci-landing-geo-index
exec /bin/bash /usr/local/lib/liftorbit/landing-geo-index-install.sh
WRAPPER
bash -n "$tmp/wrapper"
install -o root -g root -m 0755 "$tmp/wrapper" "$wrapper"
printf '%s\n' 'liftorbit-ci ALL=(root) NOPASSWD: /usr/local/sbin/liftorbit-landing-geo-index ""' > "$tmp/sudoers"
chmod 0440 "$tmp/sudoers"
visudo -cf "$tmp/sudoers"
install -o root -g root -m 0440 "$tmp/sudoers" "$permit"
if ! visudo -c >/dev/null; then rm -f "$permit"; exit 3; fi
echo 'LANDING_ONE_TIME_SSH_PERMISSION_READY'
