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
