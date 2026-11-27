# Notes

## Phase 4b: room -> internet (NAT) — 2026-11-23

#problem 1
so the main problem is our microVM could communicate internally but does'nt have internet access and it is needed when our microVM has to install something from internet...

#soln 1
for that we used NAT where the request to an unknown address is first sent to the host VM and it changes the from IP to its IP address and sends it to the dest IP....

reason: because if the IP is of the microVM the dest server does'nt know this IP as it is in a private network...

so the host VM recieves the response and sends it to the microVM that requested it...(reason: the guards let in only the responses to what the microVM requested)

The 4 fixes, in the order a packet needs them:
1. Default route (in the room): "send every unknown address to 172.16.0.1 (the host VM)". Without it: `Network is unreachable`.
2. IP forwarding (on the host VM): "pass on packets that are not for me". Without it: the host VM drops them, 100% loss.
3. NAT + guard rules (on the host VM): rewrite FROM to the host VM's address; let out room traffic, let in only replies. Without it: replies are lost, 100% loss.
4. DNS (on the room's disk): `nameserver 8.8.8.8` in `/etc/resolv.conf`, so names like google.com become numbers. Without it: `Temporary failure in name resolution`.

#why this way
- Other option: no internet in the room, the host VM downloads things for it. Safer, but the learner's own `pip install` / `apt install` inside the room would fail, and real tasks need that.
- So NAT now. Later: a firewall allow-list on the host VM (rooms may reach only package servers / GitHub), rules by destination, not by command.
- Lost on restart: tap0, forwarding, NAT rules (the host VM restart) and the default route (room stop). Only files on disk survive (DNS setting too). The sandbox service (Phase 5) must redo the lost parts automatically.

## Phase 5.1: runCommand (sandbox service, first piece) — 2026-11-24

#problem 5.1:

this is the step where the sandbox service(node program) run the learner cmd in a firecracker microVM and recieves the output irrespective of the status and gives it back as data. Until now a person typed the ssh line by hand and read the answer with his eyes; later no person is there, a program must do it.

#soln 5.1
- `sandbox/run.js` (runs on the host VM): `runCommand(command)` uses Node's `execFile` to start the same `ssh -i KEY root@172.16.0.2 <command>` line (as a list of words, not through the host VM's shell) and returns `{ output, exitCode }`.
- Safety words: `BatchMode=yes` (never ask for a password), `ConnectTimeout=5` (give up after 5 s if the room does not answer).
- Fail fast: an empty command (`undefined`, `""`, only spaces) throws `command is required` before any ssh trip (same idea as "topic is required").
- Tested: `whoami` -> root / 0, `lss` -> command not found / 127, cable down -> thrown "Sandbox not reachable" after ~5 s.

#why this way
- runCommand first: a room was already running by hand, so it could be built and tested alone; later it is the test tool for startSandbox ("is the new room alive?").
- runCommand only reports, it does not judge: pass/fail is the checker's job (Phase 7).
- Two exits: the room answered (learner's result, even a failed command) -> `return`, shown to the learner. ssh exit code 255 (room not reachable = our fault) -> `throw`, later the backend sends a 502 "try again". Otherwise a learner with correct work would be marked as failed.
- Master copy of the code is in the devlabs repo on the laptop (Git); the host VM only runs a copy, because the host VM has no backups.

## Phase 5.2: the HTTP door (DONE 2026-11-25)

#problem 5.2
Only a person typing on the host VM (`node run.js "whoami"`) can use runCommand. The backend (index.js) is another program (later on another machine) and cannot type on the host VM's keyboard.

#soln 5.2
- Split into 3 files, one job each: `runCommand.js` = the cook (only the function + `module.exports`), `server.js` = the HTTP door (Express, `POST /run` body `{ "command": "..." }`), `run.js` = my test tool (only for me on the host VM). server.js requires ONLY runCommand.js, because `require` runs the whole file (the test tool would start inside the server).
- Status codes: empty command -> 400 (the cook throws with the label `err.code = 'BAD_COMMAND'`, same trick as `NOT_A_TOPIC`); room not reachable -> 502 (throw without a label; full reason only in the server terminal); any command that RAN, even `lss` with exitCode 127 -> 200 with `{ output, exitCode }`.
- Listens on `127.0.0.1:4000` = only programs on the host VM can knock. Tested with curl on the host VM: whoami 200, empty 400, lss 200/127, cable down (`tap0` down) 502.

#why this way
- One cook, many doors: the cook knows no door, so a new door (health check, later /start, /stop) or a change in the cook (key per room) touches only one file. Same idea as generator.js (service) and index.js (route).
- A label, not the message text: the message is for humans and can change; the label is a fixed name that programs check.
- The test tool helps to isolate a problem: if `node run.js "whoami"` works but POST /run fails, the bug is in server.js; if both fail, it is the cook or the room.
- Not done yet: index.js -> server.js over the network (Phase 6). Next step: 5.3 startSandbox.

## Phase 5.3a: startMVM makes one room automatically (DONE 2026-11-27, commit `43ab1a0`)

#problem 5.3a
Until now I made every room by hand in tmux (Firecracker in window 0, 4 curl orders in window 1, watch the boot, type the route). When a learner clicks "Start workshop" nobody is on the host VM to type this, and the learner cannot wait minutes.

#soln 5.3a
- `sandbox/startMVM.js` (a cook, no main) does the hand steps in order: 0 check the door file (is a room already running?), 1 start Firecracker (detached, keeps running after node exits; the room's screen goes to `~/fc/room.log`), 2 the 4 orders through the door file (brain, disk, cable tap0, START; Firecracker answers 204), 3 knock with `runCommand("echo ok")` every 1 s until the room answers, max 30 s, 4 route with `ip route replace` (safe to run twice).
- Bad day (any step fails): `cleanUp` stops Firecracker + deletes the door file (frees the RAM), the real reason goes to the terminal for me, then `throw` a short message for the caller (same as generator.js).
- `sandbox/start.js` = my test tool (same idea as run.js). Tested: tap0 missing -> order 3 failed (400) -> cleaned up; good day -> READY in ~2 s (1 knock); run again -> "A room is already running"; `run.js "whoami"` -> root, `ping google.com` 2/2.

#why this way
- Building setup (tap0, forwarding, NAT) stays OUTSIDE startMVM: it is shared by all rooms and needed once per the host VM boot; `iptables -A` is not idempotent, so running it per room would pile up copies of the same rule.
- Readiness check = ask the thing itself: Firecracker can only say "running", but our commands go over SSH, so we knock on SSH. Limit in TIME (30 s), not in tries, because one knock can take up to 5 s.
- Check before taking a shared place (one door file, one tap0, one IP): without it a second start deletes the running room's door file -> an orphan room eating RAM. In 5.5 this becomes "find a free room number" (own door, cable, IP, disk copy per room). No second room try yet: today the room uses the master disk itself, so a retry would fail the same way.
- Next step: 5.3b, `POST /start` in server.js calls startMVM.

## Phase 5.4: POST /stop removes a room by its label (DONE 2026-11-28, commit `40d50ef`)

#problem 5.4
A finished room was never removed by itself: it kept ~256 MB of RAM (the host VM has ~1.5 GB, no swap) and the one door file, so every next `/start` got 503. Stopping by a pid sent by the caller is dangerous: a wrong pid could kill the SSH tunnel (my only way in) or server.js.

#soln 5.4
- The caller gets and sends only a LABEL (`/start` -> `{ room: "r1" }`); the pid never leaves the host VM. The label lives in the door file name `/tmp/fc-r1.socket`.
- `sandbox/stopMVM.js` (cook): label must look like `r1` (else BAD_ROOM -> 400) -> `pgrep -a firecracker`, find the line with exactly `--api-sock /tmp/fc-r1.socket` -> polite kill (SIGTERM), re-check every 100 ms, after 3 s force (SIGKILL) -> always delete the door file. Already gone -> kill nothing, delete the leftover, still 200 (idempotent). `POST /stop` in server.js: 200 / 400 / 502. `stop.js` = my test tool.
- Tested: stop.js (wasRunning true, then false); curl: /start 200, second /start 503, /stop {} 400, /stop r1 200, pgrep empty after stop.

#why this way
- Option B (label in the door file name, pid read live) over Option A (`rooms.json` on disk): a saved copy can go stale (room crashed, Linux reuses the pid for another program -> /stop kills the wrong one). Reading the running system = single source of truth, nothing to keep in sync, and it survives a server.js restart.
- MongoDB keeps only `learner -> "r1"` (who owns it), not what is running; a stale DB note is harmless because the host VM finds no room and kills nothing.
- pid = only for kill/check; IP = for running commands (SSH). Next step: 5.5 many rooms (room numbers r1, r2 ...: own door file, tap, IP, disk copy) + limits.
