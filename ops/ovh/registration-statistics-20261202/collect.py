#!/usr/bin/env python3
"""Read-only aggregate registration statistics. Runs on the OVH host, not in CI.
No account identifiers, emails, IP addresses, or company names in the output.
"""
import datetime as dt
import json
import os
import pathlib
import subprocess
import sys
import urllib.request
from zoneinfo import ZoneInfo

STATE = pathlib.Path("/var/lib/liftorbit-registration-stats")
LOCAL = ZoneInfo("Europe/Ljubljana")
OPENED = "2026-12-02T15:03:35Z"
COMPOSE = "/opt/liftorbit/full.compose.yml"
RECIPIENT = "manager@liftorbit.app"

SQL = r"""
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH base AS (
  SELECT created_at AS registered,
    CASE
      WHEN lower(trim(email)) ~ '@[^@]+[.](invalid|test|localhost)$'
        OR lower(trim(email)) ~ '@(example[.]com|example[.]org|example[.]net)$'
        OR lower(trim(email)) ~ '@localhost$'
        THEN 'known_test'
      WHEN lower(trim(email)) ~ '@liftorbit[.]app$' THEN 'internal'
      ELSE 'external'
    END AS kind
  FROM public.qa_accounts
),
periods AS (
  SELECT 'all_time' AS label, '-infinity'::timestamptz AS start_at, now() AS end_at
  UNION ALL SELECT 'since_open', '2026-12-02T15:03:35Z'::timestamptz, now()
  UNION ALL SELECT 'today', date_trunc('day',now() AT TIME ZONE 'Europe/Ljubljana') AT TIME ZONE 'Europe/Ljubljana', now()
  UNION ALL SELECT 'yesterday', (date_trunc('day',now() AT TIME ZONE 'Europe/Ljubljana') - interval '1 day') AT TIME ZONE 'Europe/Ljubljana', date_trunc('day',now() AT TIME ZONE 'Europe/Ljubljana') AT TIME ZONE 'Europe/Ljubljana'
  UNION ALL SELECT 'last_7_days', now()-interval '7 days',now()
  UNION ALL SELECT 'last_30_days', now()-interval '30 days',now()
),
counts AS (
  SELECT p.label,
    count(b.registered)::integer AS total,
    count(*) FILTER(WHERE b.kind='external')::integer AS external,
    count(*) FILTER(WHERE b.kind='known_test')::integer AS known_test,
    count(*) FILTER(WHERE b.kind='internal')::integer AS internal
  FROM periods p LEFT JOIN base b ON b.registered>=p.start_at AND b.registered<p.end_at
  GROUP BY p.label
)
SELECT json_build_object('periods',json_object_agg(label,json_build_object('total',total,'external',external,'known_test',known_test,'internal',internal))) FROM counts;
COMMIT;
"""

def collect():
    ps = subprocess.run(
        ["docker","compose","-f",COMPOSE,"exec","-T","-u","postgres","postgres-auth",
         "psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],
        input=SQL, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30
    )
    if ps.returncode:
        # Never publish database errors or account data.
        raise RuntimeError("Read-only registration query failed; check the auth schema locally.")
    rows = [s for s in ps.stdout.splitlines() if s.strip().startswith("{")]
    if len(rows) != 1:
        raise RuntimeError("Unexpected aggregate output.")
    data = json.loads(rows[0])
    expected = {"all_time","since_open","today","yesterday","last_7_days","last_30_days"}
    assert set(data["periods"]) == expected
    for p in data["periods"].values():
        assert set(p) == {"total","external","known_test","internal"}
        assert all(type(v) is int and v >= 0 for v in p.values())
        assert p["total"] == p["external"] + p["known_test"] + p["internal"]
    data["collected_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
    data["timezone"] = "Europe/Ljubljana"
    data["opened_at"] = OPENED
    data["classification"] = "External accounts excluding identified reserved test domains and internal LiftOrbit domain; unmarked QA accounts may remain."
    return data

def save(data):
    STATE.mkdir(mode=0o700,parents=True,exist_ok=True)
    date = dt.datetime.now(LOCAL).date().isoformat()
    # Immutable dated history in daily snapshots; latest can be refreshed.
    name = STATE / (date + ".json")
    tmp = STATE / (".snapshot-" + str(os.getpid()))
    tmp.write_text(json.dumps(data,ensure_ascii=True,indent=2)+"\n")
    tmp.chmod(0o600)
    tmp.replace(name)

def email_report(data):
    cfg = json.loads(pathlib.Path("/opt/liftorbit/secrets/auth.json").read_text())
    key = str(cfg.get("RESEND_API_KEY","")).strip()
    sender = str(cfg.get("PP_PASSWORD_RESET_FROM","")).strip()
    if not key or not sender:
        raise RuntimeError("Mail configuration unavailable; aggregate saved privately on OVH.")
    # Only the existing owner mailbox receives aggregate figures.
    body = json.dumps(data,ensure_ascii=True,indent=2)
    day = dt.datetime.now(LOCAL).date().isoformat()
    payload = json.dumps({"from":sender,"to":[RECIPIENT],"subject":"LiftOrbit registration statistics | "+day,"text":body}).encode()
    req = urllib.request.Request("https://api.resend.com/emails", data=payload,
        headers={"Authorization":"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"liftorbit-registration-stats-"+day},
        method="POST")
    try:
        with urllib.request.urlopen(req,timeout=20) as res:
            if res.status not in (200,201,202): raise RuntimeError("Mail delivery not accepted.")
    except Exception:
        raise RuntimeError("Mail delivery failed; aggregate saved privately on OVH.") from None

if __name__ == "__main__":
    os.umask(0o077)
    try:
        data = collect()
        save(data)
        if "--email" in sys.argv: email_report(data)
        print("REGISTRATION_STATS_SAVED" + ("_AND_EMAIL_ACCEPTED" if "--email" in sys.argv else ""))
    except Exception as exc:
        print(str(exc) if isinstance(exc,RuntimeError) else "REGISTRATION_STATS_FAILED",file=sys.stderr)
        sys.exit(1)
