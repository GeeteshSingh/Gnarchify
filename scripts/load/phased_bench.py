#!/usr/bin/env python3
"""Track D bounded-resilience harness: feed synthetic events at a steady rate while
injecting ONE deliberate, time-boxed failure, and record how the pipeline behaves and
recovers. Never contacts a third party; the "upstream" is this local generator.

Scenarios:
  broker    -- stop the gnar70ls broker for N s mid-run, then restart it
  slow      -- SIGSTOP the consumer for N s (slow consumer), then SIGCONT
  outage    -- stop feeding for N s (upstream outage), then resume

Records per-second: produced, stored (from a light DB poll), produce errors, consumer
retriable-error counters, and broker/consumer liveness. Writes a JSON timeline.

  python scripts/load/phased_bench.py --scenario broker --rate 100 --duration 60 --fault-at 20 --fault-secs 12 --out r.json
"""
import argparse, json, os, signal, sqlite3, subprocess, sys, threading, time, uuid
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "src")); sys.path.insert(0, str(HERE))
from confluent_kafka import Producer
from confluent_kafka.admin import AdminClient, NewTopic
import synth_events

def iso(): return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")

def stored(db):
    try:
        c=sqlite3.connect(f"file:{db}?mode=ro",uri=True,timeout=1)
        n=c.execute("select count(*) from events").fetchone()[0]; c.close(); return n
    except sqlite3.Error: return None

def health(db):
    try:
        c=sqlite3.connect(f"file:{db}?mode=ro",uri=True,timeout=1)
        r=c.execute("select consecutive_retriable,total_retriable,last_heartbeat_at from consumer_health where id=1").fetchone(); c.close(); return r
    except sqlite3.Error: return None

def docker(*a):
    return subprocess.run(["docker",*a],capture_output=True,text=True)

def wait_broker(timeout=120):
    for _ in range(timeout//2):
        s=docker("inspect","--format","{{.State.Health.Status}}","gnar70ls-kafka").stdout.strip()
        if s=="healthy": return True
        time.sleep(2)
    return False

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--scenario",choices=("broker","slow","outage"),required=True)
    ap.add_argument("--bootstrap",default="127.0.0.1:19193")
    ap.add_argument("--rate",type=int,default=100)
    ap.add_argument("--duration",type=float,default=60)
    ap.add_argument("--fault-at",type=float,default=20)
    ap.add_argument("--fault-secs",type=float,default=12)
    ap.add_argument("--out",required=True)
    ap.add_argument("--python",default=sys.executable)
    a=ap.parse_args()
    tag=f"d-{a.scenario}-{uuid.uuid4().hex[:5]}"
    topic=f"livelens.bronze.res.{tag}"; group=f"gnar70-res-{tag}"
    work=Path(os.path.expanduser("~/.capy/work/GNAR-70"))
    db=str(work/f"res-{tag}.sqlite3")
    n=int(a.rate*a.duration)
    recs=synth_events.records(n,seed=tag)

    admin=AdminClient({"bootstrap.servers":a.bootstrap})
    try: admin.delete_topics([topic],operation_timeout=10)[topic].result(timeout=10)
    except Exception: pass
    admin.create_topics([NewTopic(topic,num_partitions=1,replication_factor=1)])[topic].result(timeout=15)

    env=dict(os.environ,PYTHONPATH=str(ROOT/"src"))
    log=open(work/f"res-consumer-{tag}.log","wb")
    cons=subprocess.Popen([a.python,"-m","livelens","consumer","--db",db,"--bootstrap",a.bootstrap,
                           "--topic",topic,"--group",group],env=env,stdout=log,stderr=subprocess.STDOUT)
    dl=time.time()+20
    while time.time()<dl and not os.path.exists(db): time.sleep(0.05)
    time.sleep(0.5)
    p=Producer({"bootstrap.servers":a.bootstrap,"acks":"all","enable.idempotence":True,"linger.ms":5,
                "queue.buffering.max.messages":200000,"message.timeout.ms":30000})
    sent={"ok":0,"err":0}
    def cb(err,msg):
        sent["ok" if err is None else "err"]+=1

    timeline=[]; events=[]; interval=1.0/a.rate
    t0=time.time(); next_t=t0; fault_done=False
    for i,(eid,val) in enumerate(recs):
        now=time.time()-t0
        if now>=a.fault_at and not fault_done:
            fault_done=True
            events.append({"t":round(now,1),"action":a.scenario+"-start"})
            if a.scenario=="broker":
                docker("stop","gnar70ls-kafka")
                def _restore():
                    time.sleep(a.fault_secs); events.append({"t":round(time.time()-t0,1),"action":"broker-restart"})
                    r0=time.time(); docker("start","gnar70ls-kafka"); wait_broker(120)
                    events.append({"t":round(time.time()-t0,1),"action":"broker-healthy","recovery_s":round(time.time()-r0,1)})
                threading.Thread(target=_restore,daemon=True).start()
            elif a.scenario=="slow":
                cons.send_signal(signal.SIGSTOP)
                def _resume():
                    time.sleep(a.fault_secs); cons.send_signal(signal.SIGCONT)
                    events.append({"t":round(time.time()-t0,1),"action":"slow-resume"})
                threading.Thread(target=_resume,daemon=True).start()
            # outage: stop feeding between fault_at and fault_at+fault_secs (handled below)
        if a.scenario=="outage" and a.fault_at<=now<a.fault_at+a.fault_secs:
            time.sleep(min(interval,0.05)); continue
        p.produce(topic,value=val,partition=0,on_delivery=cb)
        if i%200==0: p.poll(0)
        next_t+=interval
        d=next_t-time.time()
        if d>0: time.sleep(d)
        elif d<-0.5: next_t=time.time()
        if int(now)!=int(now-interval):
            timeline.append({"t":round(now,1),"produced_ok":sent["ok"],"produced_err":sent["err"],
                             "stored":stored(db),"health":health(db)})
    p.flush(60)
    if a.scenario=="outage":
        events.append({"t":round(time.time()-t0,1),"action":"outage-end"})
    # observe post-fault recovery for 15s
    wait_broker(60) if a.scenario=="broker" else None
    for _ in range(15):
        time.sleep(1)
        timeline.append({"t":round(time.time()-t0,1),"produced_ok":sent["ok"],"produced_err":sent["err"],
                         "stored":stored(db),"health":health(db)})
    final=stored(db)
    cons.send_signal(signal.SIGTERM)
    try: cons.wait(timeout=10)
    except subprocess.TimeoutExpired: cons.kill()
    log.close()
    out={"track":"D","scenario":a.scenario,"synthetic":True,"generated_at":iso(),
         "rate":a.rate,"duration":a.duration,"fault_at":a.fault_at,"fault_secs":a.fault_secs,
         "produced_ok":sent["ok"],"produced_err":sent["err"],"stored_final":final,
         "events":events,"timeline":timeline,"db":db,"consumer_log":str(work/f"res-consumer-{tag}.log")}
    Path(a.out).write_text(json.dumps(out,indent=2))
    print(json.dumps({"scenario":a.scenario,"produced_ok":sent["ok"],"produced_err":sent["err"],
                      "stored_final":final,"events":events}))

if __name__=="__main__": main()
