#!/usr/bin/env bash
set -Eeuo pipefail
test "$DEPLOY_HOST" = 51.255.163.121
test "$DEPLOY_USER" = liftorbit-ci
test "$GITHUB_REF" = refs/heads/main
[[ "$GITHUB_RUN_ID" =~ ^[0-9]{1,16}$ ]]
[[ "$GITHUB_RUN_ATTEMPT" =~ ^[0-9]{1,4}$ ]]
umask 077
dir=ops/ovh/batch-quantity-precision-20261202
d=$(mktemp -d)
printf '%s\n' "$DEPLOY_KEY" > "$d/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$d/kh"
chmod 600 "$d/key" "$d/kh"
unset DEPLOY_KEY DEPLOY_KNOWN_HOSTS
ssh_call(){ ssh -i "$d/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$d/kh" -o ConnectTimeout=20 "$@"; }
scp_call(){ scp -q -i "$d/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$d/kh" -o ConnectTimeout=20 "$@"; }
sha(){ sha256sum "$1"|cut -d' ' -f1; }
target="$DEPLOY_USER@$DEPLOY_HOST"
root=/home/liftorbit-ci/liftorbit-migration
live="$root/sources/current/ga/ga_workers/joint_minibatch.py"
stage="$root/sources/ovh-app/batch-precision-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.next"
deployed=no
accepted=no
cleanup(){
 rc=$?
 trap - EXIT
 if [ "$deployed" = yes ] && [ "$accepted" != yes ];then
  echo BATCH_PRECISION_ACCEPTANCE_FAILED_ROLLBACK
  if ! ssh_call "$target" bash -s -- "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$old_sha" "$new_sha" <<'REMOTE'
set -Eeuo pipefail
[[ "$1" =~ ^[0-9]{1,16}$ && "$2" =~ ^[0-9]{1,4}$ && "$3" =~ ^[a-f0-9]{64}$ && "$4" =~ ^[a-f0-9]{64}$ ]]
root="$HOME/liftorbit-migration"
live="$root/sources/current/ga/ga_workers/joint_minibatch.py"
backup="$root/patch-backups/batch-precision-20261202/$1-$2"
sha(){ sha256sum "$1"|cut -d' ' -f1; }
test "$(sha "$backup/joint_minibatch.py")" = "$3"
test "$(sha "$live")" = "$4"
cp -p "$backup/joint_minibatch.py" "$live"
sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/rollback-private.log" 2>&1
for n in $(seq 1 36);do
 if sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null 2>&1;then echo BATCH_PRECISION_ROLLBACK_HEALTH_PASS;exit 0;fi
 sleep 5
done
exit 6
REMOTE
  then echo BATCH_PRECISION_ROLLBACK_UNCONFIRMED;rc=6;fi
 fi
 rm -rf -- "$d"
 exit "$rc"
}
trap cleanup EXIT
scp_call "$target:$live" "$d/old.py"
old_sha=$(sha "$d/old.py")
# The previous guarded release may either have installed V1 or rolled back.
# Apply the new integer generator to either verified starting point.
if grep -q 'PP_BATCH_QUANTITY_PRECISION_V1' "$d/old.py"; then
 cp "$d/old.py" "$d/precision.py"
else
 python3 "$dir/patch.py" "$d/old.py" "$d/precision.py"
fi
python3 "$dir/patch_lattice.py" "$d/precision.py" "$d/new.py"
python3 -m py_compile "$d/new.py"
# Run the real patched module with synthetic data before replacing server code.
for dep in constraints.py continuation.py joint_continuation.py;do
 scp_call "$target:$root/sources/current/ga/ga_workers/$dep" "$d/$dep"
done
python3 "$dir/test_native.py" "$d/new.py"
new_sha=$(sha "$d/new.py")
test "$old_sha" != "$new_sha"
scp_call "$d/new.py" "$target:$stage"
ssh_call "$target" bash -s -- "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$old_sha" "$new_sha" <<'REMOTE'
set -Eeuo pipefail
umask 077
[[ "$1" =~ ^[0-9]{1,16}$ && "$2" =~ ^[0-9]{1,4}$ && "$3" =~ ^[a-f0-9]{64}$ && "$4" =~ ^[a-f0-9]{64}$ ]]
root="$HOME/liftorbit-migration"
live="$root/sources/current/ga/ga_workers/joint_minibatch.py"
stage="$root/sources/ovh-app/batch-precision-$1-$2.next"
backup="$root/patch-backups/batch-precision-20261202/$1-$2"
sha(){ sha256sum "$1"|cut -d' ' -f1; }
test "$(sha "$live")" = "$3"
test "$(sha "$stage")" = "$4"
sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null
test ! -e "$backup"
mkdir -m 700 -p "$backup"
cp -p "$live" "$backup/joint_minibatch.py"
test "$(sha "$backup/joint_minibatch.py")" = "$3"
healthy(){
 for n in $(seq 1 36);do
  if sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null 2>&1;then return 0;fi
  sleep 5
 done
 return 1
}
rollback(){
 rc=$?
 trap - ERR
 set +e
 cp -p "$backup/joint_minibatch.py" "$live"
 sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/rollback-private.log" 2>&1
 if test $? -eq 0 && healthy;then echo BATCH_PRECISION_ROLLBACK_HEALTH_PASS;else echo BATCH_PRECISION_ROLLBACK_UNCONFIRMED;fi
 exit "$rc"
}
trap rollback ERR
mv "$stage" "$live"
python3 -m py_compile "$live"
sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/update-private.log" 2>&1
healthy
test "$(sha "$live")" = "$4"
trap - ERR
echo BATCH_PRECISION_WORKER_INSTALLED_AND_HEALTHY
REMOTE
deployed=yes
scp_call "$target:$live" "$d/verified.py"
test "$(sha "$d/verified.py")" = "$new_sha"
python3 -m py_compile "$d/verified.py"
stable=0
for n in $(seq 1 30);do
 h=$(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' https://app.liftorbit.app/__bridge_health 2>/dev/null || true)
 a=$(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' https://app.liftorbit.app/api/auth/me 2>/dev/null || true)
 if test "$h" = 200 && test "$a" = 401;then stable=$((stable+1));else stable=0;fi
 if test "$stable" -ge 3;then break;fi
 sleep 5
done
test "$stable" -ge 3
python3 "$dir/live.py"
accepted=yes
echo BATCH_PRECISION_PRODUCTION_DEPLOYED_AND_VERIFIED
