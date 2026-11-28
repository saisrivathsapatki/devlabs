#!/bin/bash
# BUILDING SETUP (Phase 5.5): the cables + internet for ALL rooms. Run once after every the host VM boot:
#   sudo bash setup.sh
# Needs admin (sudo): only the admin may make cables. server.js stays a normal user (least privilege).
# Safe to run again (idempotent): each line first checks if the thing already exists.

set -e
MAX_ROOMS=4
OUT=eth0   # the host VM's main card (to the internet)

for i in $(seq 0 $((MAX_ROOMS - 1))); do
  TAP=tap$i
  HOST_IP=172.16.0.$((4 * i + 1))   # tap0 .1, tap1 .5, tap2 .9, tap3 .13

  ip link show $TAP >/dev/null 2>&1 || ip tuntap add dev $TAP mode tap
  ip addr replace $HOST_IP/30 dev $TAP
  ip link set dev $TAP up

  # forwarding rules for this cable: room -> internet, and only replies back in
  iptables -C FORWARD -i $TAP -o $OUT -j ACCEPT 2>/dev/null \
    || iptables -A FORWARD -i $TAP -o $OUT -j ACCEPT
  iptables -C FORWARD -i $OUT -o $TAP -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT 2>/dev/null \
    || iptables -A FORWARD -i $OUT -o $TAP -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
done

sysctl -w net.ipv4.ip_forward=1 >/dev/null

# NAT: /28 = 172.16.0.0 to .15 = all 4 rooms (the old rule was /30 = r1 only)
iptables -t nat -C POSTROUTING -s 172.16.0.0/28 -o $OUT -j MASQUERADE 2>/dev/null \
  || iptables -t nat -A POSTROUTING -s 172.16.0.0/28 -o $OUT -j MASQUERADE

echo "Building setup done:"
ip -br addr show | grep tap
