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
