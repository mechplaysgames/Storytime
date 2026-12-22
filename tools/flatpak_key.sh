#!/bin/sh
# Make the key that signs Storytime's Flatpak repository. Run it once, on your own computer.
#
#   tools/flatpak_key.sh
#
# It makes a key used for nothing else, puts the public half in flatpak/storytime.gpg (to commit) and the
# private half in ~/storytime-flatpak-key.asc. Add the private half to GitHub as a secret called
# FLATPAK_GPG_KEY, then keep that file somewhere safe and offline: it can't be made again, and people's
# computers refuse updates signed with a different one. Never commit it or paste it anywhere else.
set -e
cd "$(dirname "$0")/.."
priv="$HOME/storytime-flatpak-key.asc"
[ ! -e flatpak/storytime.gpg ] || { echo "flatpak/storytime.gpg is already here: Storytime has a key."; exit 1; }
[ ! -e "$priv" ] || { echo "$priv is already here: move it away first."; exit 1; }
umask 077
GNUPGHOME=$(mktemp -d); export GNUPGHOME
trap 'gpgconf --kill gpg-agent 2>/dev/null || true; rm -rf "$GNUPGHOME"' EXIT
gpg --batch --quiet --passphrase '' --quick-generate-key 'Storytime Flatpak repository' rsa4096 sign never
gpg --batch --armor --export-secret-keys > "$priv"
gpg --batch --export > flatpak/storytime.gpg
chmod 644 flatpak/storytime.gpg
echo "Public key:  flatpak/storytime.gpg (commit this)"
echo "Private key: $priv"
echo
echo "Next, add the private key to GitHub, either with"
echo "  gh secret set FLATPAK_GPG_KEY --repo mechplaysgames/Storytime < $priv"
echo "or under the repository's Settings > Secrets and variables > Actions."
echo "Do that before pushing flatpak/storytime.gpg."
