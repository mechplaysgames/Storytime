# Security

## Reporting a problem

If you find a security problem in Storytime, please report it privately rather than in a public issue:
**[Report a vulnerability](https://github.com/mechplaysgames/Storytime/security/advisories/new)** (on GitHub, under Security → Advisories).

Please include what you found, how to reproduce it, and which version and system you used. You'll get a reply within a week. Once a fix is released, you'll be credited in the release notes unless you'd rather not be.

## Supported versions

Fixes go into the latest release. Storytime's update notice and the Linux AppImage's update file make it easy to stay current, so older versions aren't patched separately.

## What's worth reporting

Storytime runs a small web server on your own computer, reachable only from that computer (and, if you turn on **Use on your phone**, from paired devices on your home network; with **Use away from home**, through Tailscale or over HTTPS at your own address, to paired or signed-in devices). Things we'd want to hear about include:

- Another program, website or device reaching your library without your pairing or the app's own key.
- A kids' profile seeing books that weren't chosen for it, changing the catalog, or reaching settings; or a profile with a PIN opened without it.
- Signing in at the away-from-home address without the library password, or getting around the pause after wrong passwords.
- A book title, note, imported file or ebook that runs code or changes the page when shown.
- Storytime reading or writing files outside its data folder, a library folder you chose, or files you picked.
- Storytime sending data somewhere not listed in [PRIVACY.md](PRIVACY.md).

## Downloads

Every release lists SHA-256 checksums in `SHA256SUMS.txt`. Download from the [releases page](https://github.com/mechplaysgames/Storytime/releases) only.
