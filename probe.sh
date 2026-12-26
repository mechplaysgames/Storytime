set -x
. /etc/os-release; echo $PRETTY_NAME; dpkg -l | grep -i "speech-disp\|libspeechd\|espeak" | awk '{print $2,$3}'
echo "RUNTIME=$XDG_RUNTIME_DIR"; ls -la $XDG_RUNTIME_DIR /run/user 2>&1 | head -20
systemctl --user list-unit-files 2>&1 | grep -i speech; dpkg -L speech-dispatcher | grep systemd
grep -v "^#\|^$" /etc/speech-dispatcher/speechd.conf | head -40
ps aux | grep -i speech | grep -v grep
time timeout 40 spd-say -L 2>&1 | head -5
ps aux | grep -i speech | grep -v grep; ls -laR $XDG_RUNTIME_DIR/speech-dispatcher 2>&1 | head -20
H=$(mktemp -d); time HOME=$H timeout 40 spd-say -L 2>&1 | head -5
pkill speech-dispatch; sleep 1
time HOME=$H timeout 40 spd-say -L 2>&1 | head -5
ps aux | grep -i speech | grep -v grep
tail -30 $XDG_RUNTIME_DIR/speech-dispatcher/log/*.log $H/.cache/speech-dispatcher/log/*.log 2>&1 | head -80
systemctl --user start speech-dispatcher.socket; echo sock=$?; timeout 40 spd-say -L 2>&1 | head -3
true
