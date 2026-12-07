#!/usr/bin/env bash
set -Eeuo pipefail
test "$DEPLOY_HOST" = 51.255.163.121
test "$DEPLOY_USER" = liftorbit-ci
test "$GITHUB_REF" = refs/heads/main
[[ "$GITHUB_RUN_ID" =~ ^[0-9]{1,16}$ && "$GITHUB_RUN_ATTEMPT" =~ ^[0-9]{1,4}$ ]]
umask 077
dir=ops/ovh/priority-order-20261203
d=$(mktemp -d)
printf '%s\n' "$DEPLOY_KEY" > "$d/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$d/kh"
chmod 600 "$d/key" "$d/kh"
unset DEPLOY_KEY DEPLOY_KNOWN_HOSTS
ssh_call(){ ssh -i "$d/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$d/kh" -o ConnectTimeout=20 "$@"; }
scp_call(){ scp -q -i "$d/key" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$d/kh" -o ConnectTimeout=20 "$@"; }
target="$DEPLOY_USER@$DEPLOY_HOST"
root=/home/liftorbit-ci/liftorbit-migration
worker="$root/sources/current/ga/ga_workers"
app="$root/sources/ovh-app/current"
stage="$root/sources/ovh-app/priority-order-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
mkdir "$d/before" "$d/after"
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 case "$f" in *.py) from="$worker";; *) from="$app";; esac
 scp_call "$target:$from/$f" "$d/before/$f"
done
for f in constraints.py continuation.py joint_continuation.py;do scp_call "$target:$worker/$f" "$d/after/$f";done
python3 "$dir/patch.py" "$d/before" "$d/after"
python3 -m py_compile "$d/after/joint_minibatch.py" "$d/after/full_runtime_adapter.py"
node --check "$d/after/python-ga-upstream.mjs"
node --check "$d/after/restart-optimizer-ui.js"
node --check "$d/after/stop-ui.js"
node --check "$d/after/auth-runtime.js"
python3 "$dir/test.py" "$d/after"
node "$dir/test-ui.mjs" "$d/after"
# Before touching production, establish that the canonical seven-stage
# workload is executable on the accepted baseline in a disposable QA account.
python3 "$dir/integrity_live.py"
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 (cd "$d/before" && sha256sum "$f") >> "$d/old.sha"
 (cd "$d/after" && sha256sum "$f") >> "$d/new.sha"
done
ssh_call "$target" mkdir -m 700 "$stage"
scp_call "$d/old.sha" "$d/new.sha" "$d/after/joint_minibatch.py" "$d/after/full_runtime_adapter.py" "$d/after/python-ga-upstream.mjs" "$d/after/restart-optimizer-ui.js" "$d/after/stop-ui.js" "$d/after/auth-runtime.js" "$target:$stage/"
deployed=no
accepted=no
cleanup(){
 rc=$?
 trap - EXIT
 if test "$deployed" = yes && test "$accepted" != yes;then
  echo PP_PRIORITY_ACCEPTANCE_FAILED_ROLLBACK
  if ! ssh_call "$target" bash -s -- "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" <<'REMOTE'
set -Eeuo pipefail
[[ "$1" =~ ^[0-9]{1,16}$ && "$2" =~ ^[0-9]{1,4}$ ]]
root="$HOME/liftorbit-migration"
worker="$root/sources/current/ga/ga_workers"
app="$root/sources/ovh-app/current"
stage="$root/sources/ovh-app/priority-order-$1-$2"
backup="$root/patch-backups/priority-order/$1-$2"
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 case "$f" in *.py) dest="$worker";; *) dest="$app";; esac
 want=$(awk -v f="$f" '$2==f{print $1}' "$stage/new.sha")
 test "$(sha256sum "$dest/$f"|cut -d' ' -f1)" = "$want"
done
(cd "$backup" && sha256sum -c "$stage/old.sha")
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 case "$f" in *.py) dest="$worker";; *) dest="$app";; esac
 cp -p "$backup/$f" "$dest/$f"
done
sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/rollback-private.log" 2>&1
for n in $(seq 1 36);do
 if sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null 2>&1;then echo PP_PRIORITY_ROLLBACK_HEALTH_PASS;exit 0;fi
 sleep 5
done
exit 6
REMOTE
  then echo PP_PRIORITY_ROLLBACK_UNCONFIRMED;rc=6;fi
 fi
 rm -rf "$d"
 exit "$rc"
}
trap cleanup EXIT
ssh_call "$target" bash -s -- "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" <<'REMOTE'
set -Eeuo pipefail
umask 077
[[ "$1" =~ ^[0-9]{1,16}$ && "$2" =~ ^[0-9]{1,4}$ ]]
root="$HOME/liftorbit-migration"
worker="$root/sources/current/ga/ga_workers"
app="$root/sources/ovh-app/current"
stage="$root/sources/ovh-app/priority-order-$1-$2"
backup="$root/patch-backups/priority-order/$1-$2"
test ! -e "$backup"
(cd "$stage" && sha256sum -c new.sha)
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 case "$f" in *.py) dest="$worker";; *) dest="$app";; esac
 test -f "$dest/$f" && test ! -L "$dest/$f"
 want=$(awk -v f="$f" '$2==f{print $1}' "$stage/old.sha")
 test "$(sha256sum "$dest/$f"|cut -d' ' -f1)" = "$want"
done
sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null 2>&1
mkdir -m 700 -p "$backup"
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 case "$f" in *.py) dest="$worker";; *) dest="$app";; esac
 cp -p "$dest/$f" "$backup/$f"
done
(cd "$backup" && sha256sum -c "$stage/old.sha")
healthy(){ for n in $(seq 1 36);do if sudo -n /usr/local/sbin/liftorbit-ops smoke >/dev/null 2>&1;then return 0;fi;sleep 5;done;return 1; }
rollback(){
 rc=$?
 trap - ERR
 set +e
 for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
  case "$f" in *.py) dest="$worker";; *) dest="$app";; esac
  cp -p "$backup/$f" "$dest/$f"
 done
 sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/rollback-private.log" 2>&1
 if test $? -eq 0 && healthy;then echo PP_PRIORITY_REMOTE_ROLLBACK_PASS;else echo PP_PRIORITY_REMOTE_ROLLBACK_UNCONFIRMED;fi
 exit "$rc"
}
trap rollback ERR
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 case "$f" in *.py) dest="$worker";; *) dest="$app";; esac
 cp "$stage/$f" "$dest/$f"
done
sudo -n /usr/local/sbin/liftorbit-ops update > "$backup/update-private.log" 2>&1
healthy
for f in joint_minibatch.py full_runtime_adapter.py python-ga-upstream.mjs restart-optimizer-ui.js stop-ui.js auth-runtime.js;do
 case "$f" in *.py) dest="$worker";; *) dest="$app";; esac
 want=$(awk -v f="$f" '$2==f{print $1}' "$stage/new.sha")
 test "$(sha256sum "$dest/$f"|cut -d' ' -f1)" = "$want"
done
trap - ERR
echo PP_PRIORITY_ALL_LAYERS_INSTALLED
REMOTE
deployed=yes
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
node "$dir/browser_accept.mjs"
accepted=yes
echo PP_PRIORITY_PRODUCTION_VERIFIED
