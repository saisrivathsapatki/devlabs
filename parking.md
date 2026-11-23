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

 