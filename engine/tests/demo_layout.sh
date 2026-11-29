#!/bin/bash
# Build a ROM with the alternative layout tests/demo_screens.txt (view on the
# right, an 11x11 minimap, a rearranged text panel) in a scratch copy, then run
# the HUD tests (every screen tile-for-tile, minimap model, scenery) and two
# pixel-exact view checks against it.  No C code changes between layouts.
set -e
cd "$(dirname "$0")/.."
D=/tmp/sms_demo_layout
rm -rf $D && mkdir -p $D
cp -r Makefile src tools tests $D/
cd $D && rm -rf gen *.rel shots && mkdir -p shots
SMS_SCREENS=$D/tests/demo_screens.txt make >/tmp/demo_layout_build.txt 2>&1 || { tail -20 /tmp/demo_layout_build.txt; exit 1; }
grep -E "screens:" /tmp/demo_layout_build.txt
make -C tools/smstest >/dev/null 2>&1
python3 tests/mkhud.py >/dev/null
fails=0
for t in hud hud_title; do
  r=$(tools/smstest/smstest dungeon.sms tests/$t.txt | grep RESULT); echo "$t: $r"
  echo "$r" | grep -q "ALL PASSED" || fails=1
done
# the 3D view where the layout put it, pixel for pixel
cat > /tmp/demo_layout_view.txt <<SCRIPT
symbols dungeon.noi
poke 0xDAF0 23
poke 0xDAF1 90
waituntil game_ready == 1 3000 w1
waituntil frames_rendered >= 1 600
poke ai_off 1 w1
poke px 9 w1
poke py 11 w1
poke pf 3 w1
hold right
run 4
hold none
waituntil turns >= 1 4000
run 120
screenshot shots/demo_layout.ppm
print shown_cx w1
print shown_cy w1
print shown_f w1
print shown_pose w1
print level w1
SCRIPT
out=$(tools/smstest/smstest dungeon.sms /tmp/demo_layout_view.txt)
vals=$(echo "$out" | grep -E "print: (shown|level)" | sed 's/.*= \([0-9]*\).*/\1/' | tr '\n' ' ')
if python3 tools/cmpview.py shots/demo_layout.ppm $vals; then echo "ok   demo_layout view ($vals)"; else fails=1; fi
cp shots/demo_layout.ppm shots/hud_*.ppm /home/claude/dungeon/shots/ 2>/dev/null || true
[ $fails = 0 ] && echo "RESULT: ALL PASSED" || { echo "RESULT: FAILED"; exit 1; }
