#!/bin/bash
set -uo pipefail
out=target/bb5-flake20
mkdir -p "$out"
bin=$(cargo test -p ardia-app --lib --no-run --message-format=json 2>/dev/null | python3 -I -c "import json,sys
for l in sys.stdin:
  try: m=json.loads(l)
  except Exception: continue
  if m.get('reason')=='compiler-artifact' and m.get('executable') and m['target']['name']=='ardia_app' and m['profile']['test']: print(m['executable'])" | tail -1)
echo "binary: $bin"
[[ -x $bin ]] || { echo "no test binary"; exit 1; }
for round in 1 2 3 4; do
  for i in 1 2 3 4 5; do ( "$bin" --skip shared_folders::round_tests --skip folder_watch::tests --skip plugins::hosted_tests > "$out/r$round-$i.log" 2>&1 ) & done
  wait
done
fails() { grep -l -E "^    auto_clean_up::tests::$1\$" "$out"/r*.log 2>/dev/null | wc -l | tr -d ' '; }
a=$(fails tabs_of_a_profile_the_window_is_not_showing_are_swept_and_counted_apart)
b=$(fails the_timer_closes_tabs_left_alone_past_the_setting_into_recently_cleaned)
echo "runs: $(ls "$out"/r*.log | wc -l | tr -d ' ')"
echo "hidden-profile count test failed in: $a / 20; recently-cleaned count test failed in: $b / 20"
grep -h -E '^    auto_clean_up::tests::' "$out"/r*.log | sort | uniq -c
echo "all failing tests across runs:"
grep -h -E '^    [a-z_]+::[a-z_:]+$' "$out"/r*.log | sort | uniq -c | sort -rn | head -10
grep -h 'test result' "$out"/r*.log | head -3
