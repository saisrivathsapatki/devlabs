# Parking list

Side questions and ideas that do not block the current step. Deep dive on parking-list day.

## Decisions to build later
- **Phase 5: one key per room.** Made at `startSandbox`, the lock goes into that room's disk copy, the key stays only in the sandbox service's RAM, and both are deleted at `stopSandbox`. Never stored in MongoDB (rooms are short-lived, MongoDB is permanent -> junk keys, and an old key could be matched to a new learner). Until then (Phases 3-4, by hand): the shared key `~/fc/ubuntu-24.04.id_rsa`. (Decided 2026-11-22.)

## Parked topics
- **Room per run vs room per session** (Stage 3, many users). Idea: start a fresh microVM for every run, check, delete -> less RAM in use. Cost: the learner's files from task 1 are gone before task 2, and every run waits for a boot + a 1 GB disk copy.
- **Protect the host VM itself.** A thief inside the host VM can open any room's disk file (ext4) directly, with no key. The room key only protects the door.
1. Pre-install tools in the master disk vs install them from the internet in each room
2. A firewall on the host VM, so rooms can reach only safe places like package servers and GitHub (an allow-list)

 add one line: "ssh exit code 255 = room unreachable, but a learner's command can also exit 255 → wrongly blamed on us. Later: a separate 'is the room alive?' check."

 1. Redo the setup automatically after a restart. Yes. That is the job of startSandbox (5.3) together with a "setup on start" step in the service (task #1 and #17 in our list). One more piece you will need: someone must start the Node program itself after the host VM reboots. Linux has a "service manager" for that, called systemd. PARK IT.
2. A health check. Yes. Usually the backend asks the sandbox service every few seconds, "are you alive?" (GET /health), and the service checks its rooms (for example with runCommand("echo ok")). It also answers the parked problem about exit code 255. PARK IT.claude

3. **Monitoring: room dead or cable broken? (2026-11-26, Sai's idea, Stage 7)**
   - Problem: when the health check fails, we only know "no answer". The room may be dead, or the cable (tap0) may be broken. The fix is different for each.
   - Rule: do not use a path to check the same path ("out-of-band" monitoring). Logs that travel over the cable cannot tell us the cable is broken.
   - Design (3 steps):
     1. **Loki** (on the host VM, not in each room: too heavy for a 256 MB room) only STORES the logs. A tiny sender in each room (Fluent Bit / Promtail) pushes log lines over the cable.
     2. **A watcher** (a small part of the sandbox service, or Loki/Grafana alert rules) raises the ALARM when the logs stop ("no new lines for 30 s"). It says *that* something is wrong, not *what*.
     3. **The sandbox service** checks on the host VM, no cable needed: Firecracker process alive? (no -> room dead -> new room) tap0 up? (no -> put it up) both yes -> room stuck -> restart it.
   - Alternatives: ELK (heavier Loki), Prometheus (numbers, not logs) + Grafana, Firecracker's own log/metrics files on the host VM, **vsock** (a second channel host <-> room that does not use the network).
"One room per practical or per workshop session?"

1. New room IPs → "Host key verification failed" → fixed (no known_hosts for rooms)
2. Ctrl+C during a start → orphan room → PARK IT (write it in parking.md if you haven't yet)