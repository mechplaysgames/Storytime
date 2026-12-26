dnf install -y -q speech-dispatcher speech-dispatcher-espeak-ng speech-dispatcher-utils xorg-x11-server-Xvfb xorg-x11-xauth nss atk at-spi2-atk gtk3 mesa-libgbm alsa-lib cups-libs procps-ng libatomic python3-pip >/dev/null 2>&1
cat /etc/fedora-release; rpm -q speech-dispatcher
pip install -q playwright 2>&1 | grep -iv warn
export XDG_RUNTIME_DIR=/tmp/rt; mkdir -m 700 /tmp/rt; export STORYTIME_TEST_SERVER=/w2/st
echo "=== nothing running"; timeout 60 xvfb-run -a python3 voices.py /w/linux/desktop/node_modules/electron/dist/electron 2>&1 | tail -25 | cut -c1-200
pkill speech-disp; sleep 1; spd-say -L | wc -l
echo "=== healthy one running"; timeout 60 xvfb-run -a python3 voices.py /w/linux/desktop/node_modules/electron/dist/electron 2>&1 | tail -25 | cut -c1-200
