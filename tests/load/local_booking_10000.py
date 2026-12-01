"""10k simultaneous simulated sessions; stagger their requests, measure HTTP latency.
Only a loopback mock-backed Django process may be targeted. No external traffic."""
import asyncio
import json
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from collections import Counter

HOST = "127.0.0.1"
PORT = 8765
DAY = (datetime.now(ZoneInfo("Asia/Baghdad")).date() + timedelta(days=1)).isoformat()
PAYLOAD = json.dumps({"kind":"doctor","doctor_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","requested_date":DAY,"notes":"synthetic"}).encode()
REQUEST = (f"POST /v1/bookings HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer a.b.c\r\nContent-Type: application/json\r\nContent-Length: {len(PAYLOAD)}\r\nConnection: close\r\n\r\n").encode()+PAYLOAD

async def stage(users, window):
    statuses = Counter()
    latencies = []
    active = 0
    peak_inflight = 0
    peak_sessions = 0
    sessions = 0
    limit = asyncio.Semaphore(128)
    ready = asyncio.Event()

    async def virtual_user(index):
        nonlocal active,peak_inflight,sessions,peak_sessions
        sessions += 1
        peak_sessions = max(peak_sessions,sessions)
        if sessions == users:
            ready.set()
        await ready.wait()
        try:
            await asyncio.sleep(index * window / users)
            before = time.perf_counter()
            async with limit:
                active += 1
                peak_inflight = max(peak_inflight,active)
                writer = None
                try:
                    reader,writer = await asyncio.wait_for(asyncio.open_connection(HOST,PORT),3)
                    writer.write(REQUEST)
                    await asyncio.wait_for(writer.drain(),3)
                    raw = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"),8)
                    status = int(raw.split(b" ",2)[1])
                    body = await asyncio.wait_for(reader.read(),8)
                    if status == 200 and b'"success": true' in body:
                        statuses["success"] += 1
                    else:
                        statuses[str(status)] += 1
                except (OSError,ValueError,asyncio.TimeoutError,asyncio.IncompleteReadError) as exc:
                    statuses[type(exc).__name__] += 1
                finally:
                    if writer:
                        writer.close()
                        try:
                            await writer.wait_closed()
                        except OSError:
                            pass
                    active -= 1
                    latencies.append((time.perf_counter()-before)*1000)
        finally:
            sessions -= 1

    start=time.perf_counter()
    await asyncio.gather(*(virtual_user(i) for i in range(users)))
    latencies.sort()
    p95=latencies[min(len(latencies)-1,int(len(latencies)*0.95))]
    result={"virtual_sessions":users,"peak_sessions":peak_sessions,"peak_http_inflight":peak_inflight,"requests":sum(statuses.values()),"success":statuses["success"],"errors":users-statuses["success"],"p95_ms":round(p95,2),"elapsed_s":round(time.perf_counter()-start,2),"outcomes":dict(statuses),"scope":"loopback Django; authentication, rate-limit and database responses mocked"}
    print(json.dumps(result),flush=True)
    return result

async def main():
    results=[]
    for users,window in [(100,1),(1000,3),(3000,5),(10000,15)]:
        result=await stage(users,window)
        results.append(result)
        if result["errors"] / users > .01 or result["p95_ms"] > 1000:
            break
    with open("local-booking-load-results.json","w") as file:
        json.dump(results,file,indent=2)
    if results[-1]["virtual_sessions"]!=10000 or results[-1]["errors"] / 10000 > .01 or results[-1]["p95_ms"] > 1000:
        raise SystemExit(1)

if __name__=="__main__":
    asyncio.run(main())
