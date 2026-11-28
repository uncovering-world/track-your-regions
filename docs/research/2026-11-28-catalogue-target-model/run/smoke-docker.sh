#!/bin/sh
# smoke-docker.sh DIR NAME [BULK_N] [IMAGE] [MEM] [CPUS] [SHARED_BUFFERS] [STOP] [SQLDIR]: the suite on any machine with
# docker (CI's, or a measuring machine's through a remote wrapper that adds its slot's lock): a throwaway postgis container
# (--network none, no published port, DIR mounted as /w, since the smoke's fixtures are read by the server from there)
# loads model.sql twice with ON_ERROR_STOP and check_function_bodies on, runs plpgsql_check over a copy of the loaded
# database (SQLDIR/plpgsql-check.sql with its list of allowed findings, mounted as /c; skipped and said so when the image
# has no plpgsql_check), writes rowtypes.generated.ts from the loaded catalogue (gen-rowtypes.sql, as
# DIR/rowtypes-NAME.generated.ts), then runs smoke.sql (bulk_n BULK_N, default 300) as tyr_suite; the container is removed
# at the end. Defaults: IMAGE tyr-postgis-plpgsqlcheck:18-3.7, built from SQLDIR/Dockerfile when the machine has none (the
# build needs the network for apt); MEM 2g, CPUS 4, SHARED_BUFFERS 256MB; STOP 1 (psql stops at an ERROR; a failed check
# is a FAIL row and never stops the run); SQLDIR the sql-gate folder beside this file.
# Then the round trip: the smoke's database dumped and restored by a plain pg_restore (an empty search_path) into an
# empty database, every table's row count equal (DIR/restore-NAME.out).
# The verdict: SMOKE PASSED only when both loads and the generator exit 0, plpgsql_check is clean, the round trip holds (no finding the list
# does not allow, no row of the list without its finding), the smoke reaches its end (SMOKE END), no row is a FAIL, no
# ERROR is printed, and every case label of smoke.sql (and of the files it includes with \ir) printed a PASS (a check
# nested in another, "(SELECT expect_error(...", reports through the outer one and is not counted).
# Output: DIR/smoke-NAME.log (summary, verdict, the red cases) and DIR/smoke-NAME.out (all); exit 0 on SMOKE PASSED.
set -u
DIR=$(cd "$1" && pwd); NAME=$2; BULK=${3:-300}; IMG=${4:-tyr-postgis-plpgsqlcheck:18-3.7}; MEM=${5:-2g}; CPUS=${6:-4}; SB=${7:-256MB}
STOP=${8:-1}; SQLDIR=${9:-$(cd "$(dirname "$0")" && pwd)/sql-gate}; SLOT=${SLOT:-local}
if [ "$IMG" = tyr-postgis-plpgsqlcheck:18-3.7 ] && ! docker image inspect "$IMG" >/dev/null 2>&1; then
  echo "== building $IMG from $SQLDIR/Dockerfile" >&2
  docker build --memory "$MEM" --memory-swap "$MEM" -t "$IMG" -f "$SQLDIR/Dockerfile" "$SQLDIR" >&2 || exit 2
fi
  C="v16smoke-$NAME"; LOG="$DIR/smoke-$NAME.log"; OUT="$DIR/smoke-$NAME.out"
  # the caps of the slot, checked before the container starts
  case "$SLOT:$MEM:$CPUS" in probe:2g:4|heavy:5g:6|local:*) ;; *) echo "== refused: caps $MEM/$CPUS do not match slot $SLOT" > "$DIR/smoke-$NAME.log"; exit 2;; esac
  docker rm -f -v "$C" >/dev/null 2>&1
  docker run -d --name "$C" --memory $MEM --memory-swap $MEM --cpus $CPUS --shm-size 256m --network none \
    --security-opt label=disable -v "$DIR":/w -v "$SQLDIR":/c:ro -e POSTGRES_HOST_AUTH_METHOD=trust "$IMG" \
    postgres -c shared_buffers=$SB -c work_mem=16MB -c maintenance_work_mem=256MB -c jit=off -c fsync=off \
             -c synchronous_commit=off -c full_page_writes=off >/dev/null
  trap "docker rm -f -v $C >/dev/null 2>&1" EXIT
  until docker logs "$C" 2>&1 | grep -q "init process complete"; do sleep 1; done
  until docker exec "$C" pg_isready -U postgres -q; do sleep 1; done
  docker exec "$C" createdb -U postgres --template=template0 --locale-provider=builtin --builtin-locale=C.UTF-8 m
  {
    echo "== start $(date -u +%FT%TZ) image $IMG slot $SLOT ($MEM, $CPUS cpus)"
    docker exec "$C" psql -U postgres -d m -XAtc "SELECT version()" 2>&1
    docker exec "$C" psql -U postgres -d m -XAtc "CREATE EXTENSION IF NOT EXISTS postgis; SELECT postgis_full_version()" 2>&1 | tail -1 | cut -c1-160
    LOADS=0
    for i in 1 2; do
      docker exec -i "$C" env PGOPTIONS="-c check_function_bodies=on" psql -U postgres -d m -X -q -v ON_ERROR_STOP=1 -f /w/model.sql > "$DIR/load-$NAME-$i.tmp" 2>&1
      E=$?; echo "== model.sql load $i exit $E"; [ $E -eq 0 ] || LOADS=1
      grep -v "NOTICE" "$DIR/load-$NAME-$i.tmp" | grep -v "^$" | tail -5
    done
    # plpgsql_check over a copy of the loaded database, so the extension and the temp tables of the check stay out of the database the
    # smoke reads; PC 0 clean, 1 a finding the list does not allow (or a row of the list no finding matches), 2 the step failed
    PC=0; PCOUT="$DIR/plpgsql-check-$NAME.out"; rm -f "$PCOUT"
    if [ "$(docker exec "$C" psql -U postgres -d m -XAtc "SELECT count(*) FROM pg_available_extensions WHERE name = 'plpgsql_check'")" = 0 ]; then
      echo "== plpgsql_check: skipped, the image $IMG has no plpgsql_check (the derived image tyr-postgis-plpgsqlcheck:18-3.7 has it)"
    else
      docker exec "$C" createdb -U postgres --template=m chk
      docker exec -i "$C" psql -U postgres -d chk -X -f /c/plpgsql-check.sql > "$PCOUT" 2>&1
      E=$?; docker exec "$C" dropdb -U postgres chk
      if [ $E -ne 0 ]; then PC=2; elif grep -qx "PLPGSQL_CHECK CLEAN" "$PCOUT"; then PC=0; else PC=1; fi
      echo "== plpgsql_check: $(grep -x "PLPGSQL_CHECK [A-Z]*" "$PCOUT" || echo no verdict) (psql exit $E; $PCOUT)"
    fi
    # the reader shapes, from pg_proc of the loaded schema (ADR-0064): smoke.sh brings them back as rowtypes.generated.ts,
    # and FR11-03f of the smoke fails while the file it was sent differs
    docker exec -i -w /w "$C" psql -U postgres -d m -XAtq -v ON_ERROR_STOP=1 -f /w/gen-rowtypes.sql -c "SELECT pg_temp.rowtypes_ts()" > "$DIR/rowtypes-$NAME.generated.ts" 2>&1
    E=$?; echo "== rowtypes.generated.ts from the catalogue: exit $E"; GEN=$E
    if [ $E -ne 0 ]; then head -5 "$DIR/rowtypes-$NAME.generated.ts"
    elif cmp -s "$DIR/rowtypes.generated.ts" "$DIR/rowtypes-$NAME.generated.ts"; then echo "rowtypes.generated.ts: as the loaded schema gives it"
    else echo "rowtypes.generated.ts: differs from the loaded schema (FR11-03f says where); smoke.sh brings back what the schema gives"; fi
    # the suite logs in as tyr_suite (suite-login.sql): a login that may state its day, which no superuser may
    docker exec -i "$C" psql -U postgres -d m -X -q -v ON_ERROR_STOP=1 -f /w/suite-login.sql > "$DIR/suite-login-$NAME.tmp" 2>&1 || { echo "== suite-login.sql failed"; tail -3 "$DIR/suite-login-$NAME.tmp"; }
    echo "== smoke $(date -u +%FT%TZ)"
    docker exec -i -w /w "$C" psql -U tyr_suite -d m -X -v ON_ERROR_STOP="$STOP" -v bulk_n="$BULK" -f /w/smoke.sql > "$OUT" 2>&1
    echo "== smoke exit $? $(date -u +%FT%TZ)"
    # the round trip: the database the smoke left (the model and its fixture) dumped (pg_dump -Fc) and restored by a plain
    # pg_restore into an empty database, whose search_path is empty while it loads the rows and builds the indexes (it
    # goes on past an error, so one run names every object it could not restore); then every table's row count, both
    # sides. RT 0: no error and every count equal
    RT=0; RTOUT="$DIR/restore-$NAME.out"
    COUNTS="SELECT string_agg(format('%s %s', c.oid::regclass, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %s', c.oid::regclass), false, true, '')))[1]), E'\\n' ORDER BY c.oid::regclass::text) FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace"
    { docker exec "$C" pg_dump -U postgres -Fc -d m -f /tmp/rt.dump \
      && docker exec "$C" createdb -U postgres --template=template0 --locale-provider=builtin --builtin-locale=C.UTF-8 rt \
      && docker exec "$C" pg_restore -U postgres -d rt /tmp/rt.dump; } > "$RTOUT" 2>&1 || RT=1
    if [ $RT -eq 0 ]; then
      docker exec "$C" psql -U postgres -d m -XAtc "$COUNTS" > "$DIR/rt-m-$NAME.tmp" 2>&1
      docker exec "$C" psql -U postgres -d rt -XAtc "$COUNTS" > "$DIR/rt-rt-$NAME.tmp" 2>&1
      if cmp -s "$DIR/rt-m-$NAME.tmp" "$DIR/rt-rt-$NAME.tmp"; then echo "== round trip: restored with an empty search_path, $(wc -l < "$DIR/rt-m-$NAME.tmp") tables, every row count equal"
      else RT=1; echo "== round trip: row counts differ"; diff "$DIR/rt-m-$NAME.tmp" "$DIR/rt-rt-$NAME.tmp" | head -10; fi
    else echo "== round trip: the dump or the restore failed ($RTOUT): $(grep -c "^pg_restore: error" "$RTOUT") error(s)"; grep -A4 "^pg_restore: error" "$RTOUT" | grep -E "error|Command was" | head -30 | cut -c1-400; fi
    rm -f "$DIR/rt-m-$NAME.tmp" "$DIR/rt-rt-$NAME.tmp"
    # the case labels the files hold: the first word of expect(...) and expect_error(...)
    FILES="$DIR/smoke.sql $(grep -E "^\\\\ir " "$DIR/smoke.sql" | sed -E "s#^.ir +##" | sed "s#^#$DIR/#" | tr "\n" " ")"
    cat $FILES | tr "\n" " " | grep -oE "(\(SELECT )?expect(_error)?\(\s*E?'[^ ']+" | grep -v "^(SELECT " | sed -E "s/^expect(_error)?\(\s*E?'//" | sort -u > "$DIR/labels-$NAME.tmp"
    grep -E "^PASS " "$OUT" | cut -d" " -f2 | sed -E "s/'.*//" | sort -u > "$DIR/passed-$NAME.tmp"
    P=$(grep -cE "^PASS " "$OUT"); F=$(grep -cE "^FAIL " "$OUT"); ER=$(grep -c "ERROR:" "$OUT"); EN=$(grep -c "^SMOKE END$" "$OUT")
    N=$(wc -l < "$DIR/labels-$NAME.tmp"); M=$(comm -23 "$DIR/labels-$NAME.tmp" "$DIR/passed-$NAME.tmp" | wc -l)
    echo "PASS rows: $P; FAIL rows: $F; ERROR lines: $ER; reached the end: $EN; case labels in the file: $N; labels with no PASS: $M"
    if [ $LOADS -eq 0 ] && [ $GEN -eq 0 ] && [ $PC -eq 0 ] && [ $RT -eq 0 ] && [ $F -eq 0 ] && [ $ER -eq 0 ] && [ $EN -eq 1 ] && [ $M -eq 0 ] && [ $P -gt 0 ]; then
      echo "SMOKE PASSED ($P PASS rows, $N labels)"
    else
      echo "SMOKE FAILED"
      grep -nE "^FAIL |ERROR:" "$OUT" | head -40 | cut -c1-400
      [ $PC -eq 0 ] || sed -n "/^== unlisted findings/,\$p" "$PCOUT" | head -40 | cut -c1-300
      echo "-- labels with no PASS (first 40):"; comm -23 "$DIR/labels-$NAME.tmp" "$DIR/passed-$NAME.tmp" | head -40
    fi
    tail -3 "$OUT" | cut -c1-300
    echo "== end $(date -u +%FT%TZ)"
  } > "$LOG" 2>&1
  rm -f "$DIR/load-$NAME-1.tmp" "$DIR/load-$NAME-2.tmp" "$DIR/labels-$NAME.tmp" "$DIR/passed-$NAME.tmp"
grep -q "^SMOKE PASSED" "$LOG"
