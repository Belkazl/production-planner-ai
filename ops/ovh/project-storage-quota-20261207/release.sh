#!/usr/bin/env bash
set -Eeuo pipefail
test "$DEPLOY_HOST" = 51.255.163.121
test "$DEPLOY_USER" = liftorbit-ci
test "$GITHUB_REF" = refs/heads/main
[[ "$GITHUB_RUN_ID" =~ ^[0-9]{1,16}$ && "$GITHUB_RUN_ATTEMPT" =~ ^[0-9]{1,4}$ ]]
umask 077
dir=ops/ovh/project-storage-quota-20261207
d=$(mktemp -d)
printf '%s\n' "$DEPLOY_KEY" > "$d/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$d/kh"
chmod 600 "$d/key" "$d/kh"
unset DEPLOY_KEY DEPLOY_KNOWN_HOSTS
ssh_call(){ ssh -i "$d/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$d/kh" -o ConnectTimeout=20 "$@"; }
scp_call(){ scp -q -i "$d/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$d/kh" -o ConnectTimeout=20 "$@"; }
target="$DEPLOY_USER@$DEPLOY_HOST"
root=/home/liftorbit-ci/liftorbit-migration
app="$root/sources/ovh-app/current"
stage="$root/sources/ovh-app/project-storage-quota-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
deployed=no
accepted=no
cleanup(){
 local rc=$?
 trap - EXIT
 if test "$deployed" = yes && test "$accepted" != yes;then
  if ! ssh_call "$target" bash -s -- "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$old" "$new" <<'REMOTE'
set -Eeuo pipefail
[[ "$1" =~ ^[0-9]{1,16}$ && "$2" =~ ^[0-9]{1,4}$ && "$3" =~ ^[a-f0-9]{64}$ && "$4" =~ ^[a-f0-9]{64}$ ]]
root="$HOME/liftorbit-migration"
current="$root/sources/ovh-app/current/auth-runtime.js"
backup="$root/patch-backups/project-storage-quota/$1-$2"
sha(){ sha256sum "$1" | cut -d' ' -f1; }
test "$(sha "$backup/auth-runtime.js")" = "$3"
test "$(sha "$current")" = "$4"
cp -p "$backup/auth-runtime.js" "$current"
sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/rollback-private.log" 2>&1
for n in $(seq 1 36);do
 if sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null 2>&1;then echo PROJECT_QUOTA_ROLLBACK_HEALTH_PASS;exit 0;fi
 sleep 5
done
exit 6
REMOTE
  then echo PROJECT_QUOTA_ROLLBACK_NOT_CONFIRMED;rc=6;fi
 fi
 rm -rf "$d"
 exit "$rc"
}
trap cleanup EXIT
scp_call "$target:$app/auth-runtime.js" "$d/before.js"
node "$dir/patch.mjs" "$d/before.js" "$d/after.js"
node --check "$d/after.js"
old=$(sha256sum "$d/before.js"|cut -d' ' -f1)
new=$(sha256sum "$d/after.js"|cut -d' ' -f1)
test "$old" != "$new"
ssh_call "$target" bash -s -- "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" <<'REMOTE'
set -Eeuo pipefail
[[ "$1" =~ ^[0-9]{1,16}$ && "$2" =~ ^[0-9]{1,4}$ ]]
stage="$HOME/liftorbit-migration/sources/ovh-app/project-storage-quota-$1-$2"
test ! -e "$stage" && test ! -L "$stage"
mkdir -m 700 "$stage"
REMOTE
scp_call "$d/after.js" "$target:$stage/auth-runtime.js"
ssh_call "$target" bash -s -- "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$old" "$new" <<'REMOTE'
set -Eeuo pipefail
[[ "$1" =~ ^[0-9]{1,16}$ && "$2" =~ ^[0-9]{1,4}$ && "$3" =~ ^[a-f0-9]{64}$ && "$4" =~ ^[a-f0-9]{64}$ ]]
umask 077
root="$HOME/liftorbit-migration"
current="$root/sources/ovh-app/current/auth-runtime.js"
stage="$root/sources/ovh-app/project-storage-quota-$1-$2/auth-runtime.js"
backup="$root/patch-backups/project-storage-quota/$1-$2"
sha(){ sha256sum "$1" | cut -d' ' -f1; }
test -f "$current" && test ! -L "$current" && test -f "$stage" && test ! -L "$stage"
test "$(sha "$current")" = "$3" && test "$(sha "$stage")" = "$4"
sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null
test ! -e "$backup" && test ! -L "$backup"
mkdir -m 700 -p "$backup"
cp -p "$current" "$backup/auth-runtime.js"
smoke(){ for n in $(seq 1 36);do if sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null 2>&1;then return 0;fi; sleep 5;done;return 1; }
rollback(){
 rc=$?
 trap - ERR
 set +e
 cp -p "$backup/auth-runtime.js" "$current"
 sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/rollback-private.log" 2>&1
 if test $? -eq 0 && smoke;then echo PROJECT_QUOTA_ROLLBACK_HEALTH_PASS;else echo PROJECT_QUOTA_ROLLBACK_NOT_CONFIRMED;rc=6;fi
 exit "$rc"
}
trap rollback ERR
cp -p "$current" "$stage.next"
cat "$stage" > "$stage.next"
mv "$stage.next" "$current"
test "$(sha "$current")" = "$4"
sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/update-private.log" 2>&1
smoke
trap - ERR
echo PROJECT_QUOTA_OVH_HEALTH_PASS
REMOTE
deployed=yes
node "$dir/browser.mjs"
accepted=yes
echo PROJECT_QUOTA_PRODUCTION_VERIFIED
