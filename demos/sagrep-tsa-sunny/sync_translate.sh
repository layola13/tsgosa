#!/bin/bash
# sync translate.mjs chunks to box, rebuild sagrep
set -u
cd ~/workspace/v_extends/print-inspect/work
split -b 60000 translate.mjs /tmp/tr-
sha256sum /tmp/tr-* | sed 's|/tmp/|./|' > /tmp/tr.sha
changed=$(cat /tmp/tr.sha | ssh -i /home/hatch/.ssh/id_ed25519 -o UserKnownHostsFile=/home/hatch/.ssh/known_hosts -p 25027 root@46.8.78.81 'cd /media/vdb/sunny/sagrep/io && sha256sum -c - 2>/dev/null | grep FAILED | cut -d: -f1')
echo "changed: $changed"
for c in $changed; do
  cat "/tmp/$(basename $c)" | ssh -i /home/hatch/.ssh/id_ed25519 -o UserKnownHostsFile=/home/hatch/.ssh/known_hosts -p 25027 root@46.8.78.81 "cat > /media/vdb/sunny/sagrep/io/$(basename $c)"
done
ssh -i /home/hatch/.ssh/id_ed25519 -o UserKnownHostsFile=/home/hatch/.ssh/known_hosts -p 25027 root@46.8.78.81 'cd /media/vdb/sunny/sagrep/io && cat tr-* > translate.mjs && sha256sum translate.mjs && HOME=/media/vdb/sunny TSSLA_DATE_TZ=UTC timeout 120 node translate.mjs sagrep.ts sagrep.sa && HOME=/media/vdb/sunny SA_STD_DIR=/media/vdb/sci PATH=/tools/zig:$PATH env -u SA_PLUGIN_DEV timeout 300 /media/vdb/sci/zig-out/bin/sa build sagrep.sa -o sagrep > build.log 2>&1; echo build_rc=$?; grep -o "\"message\":\"[^\"]*\"" build.log | head -2; grep -o "register.:.[a-z0-9_]*" build.log | head -2; grep "source_text" build.log | head -c 300; echo; ls -la sagrep 2>/dev/null | tail -1'
