#!/usr/bin/env python3
"""Read-only aggregate registration statistics. Runs on the OVH host, not in CI.
No account identifiers, emails, IP addresses, or company names in the output.
"""
import datetime as dt
import json
import os
import pathlib
import re
import subprocess
import sys
import urllib.request
import urllib.error
from urllib.parse import urlsplit, unquote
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

def auth_database():
    # Resolve the current OVH database name without exposing the connection URI.
    try:
        cfg = json.loads(pathlib.Path("/opt/liftorbit/secrets/auth.json").read_text())
        uri = urlsplit(cfg["DATABASE_URL"])
        env = dict(line.split("=", 1) for line in pathlib.Path("/opt/liftorbit/secrets/postgres-auth.env").read_text().splitlines() if "=" in line)
        db = unquote(uri.path.lstrip("/"))
        if uri.scheme not in ("postgres", "postgresql") or uri.hostname != "postgres-auth":
            raise ValueError("unexpected auth database host")
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,62}",db) or env.get("POSTGRES_DB") != db or env.get("POSTGRES_USER") != "postgres":
            raise ValueError("auth database configuration mismatch")
        return db
    except Exception:
        raise RuntimeError("AUTH_DATABASE_CONFIG_UNVERIFIED: check the private OVH configuration.") from None

def query(db, sql, phase):
    try:
        ps = subprocess.run(
            ["docker","compose","-f",COMPOSE,"exec","-T","-u","postgres","postgres-auth",
             "psql","-X","-qAt","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose","-U","postgres","-d",db],
            input=sql, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError("REGISTRATION_QUERY_TIMEOUT: "+phase) from None
    if ps.returncode:
        # Only a SQLSTATE or a fixed diagnostic category can leave this process.
        state = re.search(r"\b(?:ERROR|FATAL):\s+([0-9A-Z]{5}):",ps.stderr)
        code = state.group(1) if state else "CONNECTION_OR_COMPOSE_ERROR"
        raise RuntimeError("REGISTRATION_QUERY_FAILED: "+phase+" "+code)
    rows = [line for line in ps.stdout.splitlines() if line.strip().startswith(("{","["))]
    if len(rows) != 1:
        raise RuntimeError("REGISTRATION_QUERY_UNEXPECTED_OUTPUT: "+phase)
    return json.loads(rows[0])

SCHEMA_SQL = """
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
SELECT coalesce(json_agg(table_schema ORDER BY table_schema),'[]'::json)
FROM (
  SELECT c.table_schema
  FROM information_schema.columns c
  JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name
  WHERE c.table_name='qa_accounts' AND t.table_type='BASE TABLE'
  AND c.table_schema NOT IN ('pg_catalog','information_schema')
  GROUP BY c.table_schema
  HAVING bool_or(c.column_name='email' AND c.data_type IN ('text','character varying','character'))
     AND bool_or(c.column_name='created_at' AND c.data_type='timestamp with time zone')
) s;
COMMIT;
"""

def sql_for(schema):
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,62}",schema):
        raise RuntimeError("REGISTRATION_SCHEMA_UNSUPPORTED")
    return SQL.replace("FROM public.qa_accounts", 'FROM "'+schema+'"."qa_accounts"', 1)

def collect():
    db = auth_database()
    schemas = query(db, SCHEMA_SQL, "schema")
    if len(schemas) != 1:
        raise RuntimeError("REGISTRATION_TABLE_NOT_UNIQUE_OR_MISSING: qa_accounts with email and created_at")
    data = query(db,sql_for(schemas[0]),"aggregate")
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

def report_day():
    return dt.datetime.now(LOCAL).date().isoformat()

def atomic_private(path, value):
    tmp = path.with_name("." + path.name + "-" + str(os.getpid()))
    tmp.write_text(value)
    tmp.chmod(0o600)
    tmp.replace(path)

def email_report(data):
    day = report_day()
    sent = STATE / ("mail-accepted-" + day)
    frozen = STATE / ("mail-pending-" + day + ".json")
    if sent.exists():
        print("REGISTRATION_EMAIL_ALREADY_ACCEPTED")
        return
    if frozen.exists():
        body = frozen.read_text()
    else:
        body = json.dumps(data,ensure_ascii=True,indent=2)
        atomic_private(frozen,body)
    cfg = json.loads(pathlib.Path("/opt/liftorbit/secrets/auth.json").read_text())
    key = str(cfg.get("RESEND_API_KEY","")).strip()
    sender = str(cfg.get("PP_PASSWORD_RESET_FROM","")).strip()
    if not key or not sender:
        raise RuntimeError("REGISTRATION_EMAIL_CONFIG_MISSING: " + ("RESEND_API_KEY " if not key else "") + ("PP_PASSWORD_RESET_FROM" if not sender else ""))
    payload = json.dumps({"from":sender,"to":[RECIPIENT],"subject":"LiftOrbit registration statistics | "+day,"text":body}).encode()
    req = urllib.request.Request("https://api.resend.com/emails", data=payload,
        headers={"Authorization":"Bearer "+key,"Content-Type":"application/json","Accept":"application/json","User-Agent":"LiftOrbit-Registration-Report/1.1","Idempotency-Key":"liftorbit-registration-stats-"+day},
        method="POST")
    try:
        with urllib.request.urlopen(req,timeout=20) as res:
            if res.status not in (200,201,202): raise RuntimeError("REGISTRATION_EMAIL_UNEXPECTED_HTTP_"+str(res.status))
    except urllib.error.HTTPError as exc:
        # Never log provider response content or credentials. Only the HTTP status
        # and a simple allowlisted diagnostic name are exposed.
        try:
            response = json.loads(exc.read(4096))
            code = str(response.get("name",""))
            if not re.fullmatch(r"[a-z][a-z0-9_]{0,63}",code):
                code = "unknown"
        except Exception:
            code = "unknown"
        raise RuntimeError("REGISTRATION_EMAIL_HTTP_"+str(exc.code)+" "+code) from None
    except urllib.error.URLError as exc:
        reason = type(exc.reason).__name__
        raise RuntimeError("REGISTRATION_EMAIL_NETWORK_ERROR "+reason) from None
    except TimeoutError:
        raise RuntimeError("REGISTRATION_EMAIL_TIMEOUT") from None
    atomic_private(sent,dt.datetime.now(dt.timezone.utc).isoformat()+"\n")

if __name__ == "__main__":
    os.umask(0o077)
    try:
        if "--retry-email" in sys.argv:
            data = json.loads((STATE / (report_day()+".json")).read_text())
            email_report(data)
            print("REGISTRATION_STATS_SAVED_AND_EMAIL_ACCEPTED")
        else:
            data = collect()
            save(data)
            print("REGISTRATION_STATS_SAVED",flush=True)
            if "--email" in sys.argv:
                email_report(data)
                print("REGISTRATION_EMAIL_ACCEPTED")
    except Exception as exc:
        print(str(exc) if isinstance(exc,RuntimeError) else "REGISTRATION_STATS_FAILED "+type(exc).__name__,file=sys.stderr)
        sys.exit(1)
