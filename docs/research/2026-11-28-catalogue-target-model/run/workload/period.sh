#!/bin/sh
# period.sh [-v name=value ...] (in the lane's container, cwd /w, its output directory /o): the workload lane's period,
# on the database perf.sql -v scale=1 -v work=1 left. setup.sql draws the pools; the server is told to log every lock
# wait past 10 ms (log_lock_waits, deadlock_timeout) with each session's application_name, and every connection; then
# four pgbench processes, one a class (work_read, work_write, work_visitor, work_curator: their application_name), send their
# weighted scripts at their rates (-R) throughout, in segments of work_seg seconds until the period ends (900 s: a
# class keeps its connections as the backend's pool does, so a write plans in a fresh session once a segment, not on
# nearly every tick at the write class's rate), each transaction logged (--log). The rare events run beside them, each in its own session: after work_quiet seconds the
# catalogue run (run.sql, application_name work_run) and its background re-derive (rederive.sql, work_rederive), then
# after work_gap seconds the release (release.sql, work_release) and its re-derive, the traveller's tables then read
# before and after a VACUUM (vacuum.sql), and traffic until work_period seconds from the start (work_tail at least). Beside them all, the onboard process
# (application_name work_onboard) runs new travellers' first sessions, each work_ob_session seconds of ticks at
# work_ob_rate a second over work_ob_clients travellers at a time (mix/onboard.sql), the admin's session (admin.sql,
# application_name work_admin: a round of opens and saves after another, all in one session, with an import, a rule
# re-applied and a publish once) with the worker beside it (work_admin_worker(), work_admin_bg), and a sampler (work_sampler,
# setup.sql work_sample_locks()) records every lock wait with the class of its holder. Each write client writes its own
# travellers (-D nwc, the class's clients). report.sql reads it all back; then
# the two-session reproductions under repro/ run on the quiet database, work_repro_tries times each.
# Values (-v): n, batch, work_held (the run's places: the plan's last), work_batch (the run's batch, batch unless given),
# work_quiet, work_gap, work_tail, work_period, work_seg, work_read_clients, work_read_rate,
# work_write_clients, work_write_rate, work_visitor_clients, work_visitor_rate, work_curator_rate (transactions a second),
# work_ob_clients, work_ob_rate, work_ob_session, work_repro_tries.
set -u
O=/o
n=25000; batch=1000; work_profile=0; work_held=0; work_batch=
# the defaults are targets.md § 2's spike hour, twenty sessions: eight travellers onboarding, a tick every 5 s each with
# the map read after it; nine visitors (their tiles' cache misses, cards and public maps); two travellers on their usual
# round and one writing, an action every ~20 s; a curator at a few edits an hour; the admin with the worker
work_quiet=300; work_gap=240; work_tail=30; work_period=900; work_seg=900
work_read_clients=2; work_read_rate=0.1; work_write_clients=1; work_write_rate=0.05; work_curator_rate=0.02
work_visitor_clients=9; work_visitor_rate=0.9
work_ob_clients=8; work_ob_rate=1.6; work_ob_session=900; work_repro_tries=5
while [ $# -gt 0 ]; do
  if [ "$1" = -v ]; then
    shift; k=${1%%=*}; v=${1#*=}
    case "$k" in
      n|batch|work_profile|work_held|work_batch|work_quiet|work_gap|work_tail|work_period|work_seg|work_read_clients|work_read_rate|work_write_clients|work_write_rate|work_visitor_clients|work_visitor_rate|work_curator_rate|work_ob_clients|work_ob_rate|work_ob_session|work_repro_tries)
        case "$v" in *[!0-9.]*) echo "period: $k=$v is not a number" >&2; exit 2;; esac
        eval "$k=\$v";;
    esac
  fi
  shift
done
[ -n "$work_batch" ] || work_batch=$batch
q() { app=$1; shift; PGAPPNAME=$app psql -X -q -U postgres -d perf -v ON_ERROR_STOP=1 "$@"; }
mkdir -p $O/log; rm -f $O/stop $O/log/*
echo "== period: n=$n held=$work_held run batch=$work_batch quiet=${work_quiet}s gap=${work_gap}s tail=${work_tail}s period=${work_period}s; read $work_read_clients clients at $work_read_rate/s, write $work_write_clients at $work_write_rate/s, visitor $work_visitor_clients at $work_visitor_rate/s, curator 1 at $work_curator_rate/s, onboarding $work_ob_clients at $work_ob_rate/s; re-derive a traveller a transaction"
q work_setup -f run/workload/setup.sql || exit 3
q work_setup -f run/workload/admin-setup.sql || exit 3
# -v work_profile=1: where the admin's saves spend their commit (admin-profile.sql), and nothing else
if [ "$work_profile" = 1 ]; then q work_setup -f run/workload/admin-profile.sql; exit $?; fi
# -v work_profile=2: where a traveller's write spends its time (write-profile.sql), and nothing else
if [ "$work_profile" = 2 ]; then q work_setup -f run/workload/write-profile.sql; exit $?; fi
for s in "log_lock_waits = on" "deadlock_timeout = '10ms'" "log_line_prefix = '%m [%p] %a '" "log_connections = on"; do
  q work_setup -c "ALTER SYSTEM SET $s" || exit 3
done
q work_setup -tAc "SELECT pg_reload_conf()" >/dev/null
sleep 1
CTX=$(cat $O/ctx.args)
bench() {
  cls=$1; clients=$2; rate=$3; k=0
  args=$(cat $O/args.$cls)
  [ -n "$args" ] || { echo "== $cls: no operation" >> $O/pgbench-$cls.out; return; }
  while [ ! -f $O/stop ]; do
    k=$((k + 1))
    PGAPPNAME=work_$cls pgbench -n -U postgres -c $clients -j $clients -R $rate -T $work_seg --log --log-prefix=$O/log/$cls.s$k $CTX -D nwc=$clients $args perf >> $O/pgbench-$cls.out 2>&1
    echo "== $cls segment $k exit $?" >> $O/pgbench-$cls.out
  done
}
# onboarding: a session a pgbench process, each client a new traveller (ob_base: the slots the sessions before took)
onboard() {
  k=0
  while [ ! -f $O/stop ]; do
    PGAPPNAME=work_onboard pgbench -n -U postgres -c $work_ob_clients -j $work_ob_clients -R $work_ob_rate -T $work_ob_session $CTX -D ob_base=$((k * work_ob_clients)) -f run/workload/mix/onboard.sql perf >> $O/pgbench-onboard.out 2>&1
    rc=$?; k=$((k + 1))
    echo "== onboard session $k exit $rc" >> $O/pgbench-onboard.out
  done
}
# the admin: every round in one session, as the backend's pool keeps its connections (a new session each round would
# create settle's temporary work tables again and replan every statement): psql reads the rounds from a pipe, and each
# round marks its end with a file the loop waits for
admin() {
  k=0
  rm -f $O/admin.fifo $O/admin-round-*; mkfifo $O/admin.fifo
  q work_admin < $O/admin.fifo >> $O/admin.out 2>&1 & AP=$!
  exec 3> $O/admin.fifo
  while [ ! -f $O/stop ] && kill -0 $AP 2>/dev/null; do
    k=$((k + 1))
    printf '\\set round %s\n\\ir run/workload/admin.sql\n\\! touch %s/admin-round-%s\n' $k $O $k >&3
    while [ ! -f $O/admin-round-$k ] && kill -0 $AP 2>/dev/null; do sleep 1; done
  done
  exec 3>&-
  wait $AP
}
q work_setup -c "INSERT INTO work_events (name, t0) VALUES ('period', clock_timestamp())" -c "SELECT work_snap('period start')" >/dev/null
bench read $work_read_clients $work_read_rate & P1=$!
bench write $work_write_clients $work_write_rate & P2=$!
bench curator 1 $work_curator_rate & P3=$!
P6=
if [ "$work_visitor_clients" != 0 ]; then bench visitor $work_visitor_clients $work_visitor_rate & P6=$!; fi
T0=$(date +%s)
onboard & P4=$!
admin & P7=$!
q work_admin_bg -c "CALL work_admin_worker()" > $O/admin-worker.out 2>&1 & P8=$!
q work_sampler -c "CALL work_sample_locks()" & P5=$!
sleep $work_quiet
echo "== $(date -u +%T) the catalogue run: places $((n - work_held + 1))-$n in batches of $work_batch"
q work_run -v n=$n -v from=$((n - work_held + 1)) -v batch=$work_batch -f run/workload/run.sql
q work_rederive -v event=run -f run/workload/rederive.sql
sleep $work_gap
echo "== $(date -u +%T) the release"
q work_release -f run/workload/release.sql
q work_rederive -v event=release -f run/workload/rederive.sql
q work_vacuum -f run/workload/vacuum.sql
left=$(( work_period - ($(date +%s) - T0) ))
[ "$left" -gt "$work_tail" ] || left=$work_tail
echo "== $(date -u +%T) traffic for $left s more"
sleep $left
touch $O/stop
wait $P1 $P2 $P3 $P4 $P6 $P7
q work_setup -c "INSERT INTO work_events (name, t0) VALUES ('admin stop', clock_timestamp())" >/dev/null
wait $P8
q work_setup -c "INSERT INTO work_events (name, t0) VALUES ('sampler stop', clock_timestamp())" >/dev/null
wait $P5
q work_setup -c "UPDATE work_events SET t1 = clock_timestamp() WHERE name = 'period'" >/dev/null
aborted=$(cat $O/pgbench-*.out | grep -c 'aborted in command')
echo "== $(date -u +%T) the period ended; pgbench clients aborted: $aborted"
grep -h -E 'aborted|ERROR' $O/pgbench-*.out | sort | uniq -c | head -20
q work_report -v aborted=$aborted -f run/workload/report.sql
for f in run/workload/repro/*.sql; do
  echo "== $(date -u +%T) $f"
  q work_repro -v tries=$work_repro_tries -f $f
done
