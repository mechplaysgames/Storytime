//go:build !windows && !darwin

package main

import (
	"bufio"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

func userDataDir() string {
	// the Flatpak points this at ~/.local/share/storytime, so it shares a library with the AppImages
	if d := os.Getenv("STORYTIME_DATA_DIR"); d != "" {
		return d
	}
	base := os.Getenv("XDG_DATA_HOME")
	if base == "" {
		h, _ := os.UserHomeDir()
		base = filepath.Join(h, ".local", "share")
	}
	return filepath.Join(base, "storytime")
}

func legacyDataDir() string {
	base := os.Getenv("XDG_DATA_HOME")
	if base == "" {
		h, _ := os.UserHomeDir()
		base = filepath.Join(h, ".local", "share")
	}
	return filepath.Join(base, "home-library")
}

// ---- the browser window (the plain AppImage: no Electron around this server) ----
// The browser Storytime opens in can be chosen: ~/.config/storytime/browser holds a name such as "zen" or
// "firefox", or a full command; STORYTIME_BROWSER does the same for one run.
// `Storytime-x86_64.AppImage --browser zen` saves the choice; `--browser default` clears it.

func browserFile() string {
	base := os.Getenv("XDG_CONFIG_HOME")
	if base == "" {
		h, _ := os.UserHomeDir()
		base = filepath.Join(h, ".config")
	}
	return filepath.Join(base, "storytime", "browser")
}

type knownBrowser struct {
	progs   []string
	flatpak string
	app     bool // opens as an app window of its own (Chrome and its relatives)
}

var knownBrowsers = map[string]knownBrowser{
	"zen":       {[]string{"zen-browser", "zen"}, "app.zen_browser.zen", false},
	"firefox":   {[]string{"firefox"}, "org.mozilla.firefox", false},
	"librewolf": {[]string{"librewolf"}, "io.gitlab.librewolf-community", false},
	"floorp":    {[]string{"floorp"}, "one.ablaze.floorp", false},
	"waterfox":  {[]string{"waterfox"}, "net.waterfox.waterfox", false},
	"chrome":    {[]string{"google-chrome-stable", "google-chrome"}, "com.google.Chrome", true},
	"chromium":  {[]string{"chromium", "chromium-browser"}, "org.chromium.Chromium", true},
	"brave":     {[]string{"brave-browser", "brave"}, "com.brave.Browser", true},
	"edge":      {[]string{"microsoft-edge-stable", "microsoft-edge"}, "com.microsoft.Edge", true},
	"vivaldi":   {[]string{"vivaldi-stable", "vivaldi"}, "com.vivaldi.Vivaldi", true},
}

func chosenBrowser() string {
	if v := strings.TrimSpace(os.Getenv("STORYTIME_BROWSER")); v != "" {
		return v
	}
	f, err := os.Open(browserFile())
	if err != nil {
		return ""
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		if l := strings.TrimSpace(sc.Text()); l != "" && !strings.HasPrefix(l, "#") {
			return l
		}
	}
	return ""
}

func launch(name string, args ...string) bool {
	c := exec.Command(name, args...)
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return c.Start() == nil
}

func has(prog string) bool { _, err := exec.LookPath(prog); return err == nil }

func flatpakApps() []string {
	if !has("flatpak") {
		return nil
	}
	out, err := exec.Command("flatpak", "list", "--app", "--columns=application").Output()
	if err != nil {
		return nil
	}
	return strings.Fields(string(out))
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// a Chrome-like browser showing Storytime as an app. Without the last one, Chrome on Linux doesn't look for the
// computer's voices (Speech Dispatcher), and read aloud has none
func appArgs(url string) []string {
	return []string{"--app=" + url, "--class=Storytime", "--enable-speech-dispatcher"}
}

// open url in the browser the user picked; false if it can't be found
func openChosen(choice, url string) bool {
	if b, ok := knownBrowsers[strings.ToLower(choice)]; ok {
		extra := []string{"--new-window", url}
		if b.app {
			extra = appArgs(url)
		}
		for _, p := range b.progs {
			if has(p) && launch(p, extra...) {
				return true
			}
		}
		return contains(flatpakApps(), b.flatpak) && launch("flatpak", append([]string{"run", b.flatpak}, extra...)...)
	}
	cmd := strings.Fields(choice)
	if len(cmd) == 0 {
		return false
	}
	if _, err := os.Stat(cmd[0]); err != nil && !has(cmd[0]) {
		return false
	}
	return launch(cmd[0], append(cmd[1:], url)...)
}

// a window of its own in a Chrome-like browser if there is one (it looks like an app), otherwise the default browser
func openWindow(url string) {
	if c := chosenBrowser(); c != "" && strings.ToLower(c) != "default" && openChosen(c, url) {
		return
	}
	for _, c := range []string{"google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "brave-browser", "brave",
		"microsoft-edge", "microsoft-edge-stable", "vivaldi-stable", "vivaldi"} {
		if has(c) && launch(c, appArgs(url)...) {
			return
		}
	}
	apps := flatpakApps()
	for _, a := range []string{"com.google.Chrome", "org.chromium.Chromium", "com.brave.Browser", "com.microsoft.Edge",
		"io.github.ungoogled_software.ungoogled_chromium", "com.vivaldi.Vivaldi"} {
		if contains(apps, a) && launch("flatpak", append([]string{"run", a}, appArgs(url)...)...) {
			return
		}
	}
	launch("xdg-open", url)
}

// --browser NAME: remember which browser to open in (or "default" to forget it)
func saveBrowser(choice string) {
	if strings.ToLower(choice) == "default" {
		os.Remove(browserFile())
		fmt.Println("Storytime will open in your default browser.")
		return
	}
	os.MkdirAll(filepath.Dir(browserFile()), 0o700)
	if err := os.WriteFile(browserFile(), []byte(choice+"\n"), 0o600); err != nil {
		fmt.Println("Couldn't save that:", err)
		return
	}
	fmt.Println("Storytime will open in " + choice + ".")
}

// --install: add Storytime to the app menu (with its icon); --uninstall: take it out again
func installMenu(remove bool, icon []byte) {
	share := os.Getenv("XDG_DATA_HOME")
	if share == "" {
		h, _ := os.UserHomeDir()
		share = filepath.Join(h, ".local", "share")
	}
	desktop := filepath.Join(share, "applications", "storytime.desktop")
	iconPath := filepath.Join(share, "icons", "hicolor", "256x256", "apps", "storytime.png")
	if remove {
		os.Remove(desktop)
		os.Remove(iconPath)
		fmt.Println("Storytime is no longer in your app menu.")
		return
	}
	appimage := os.Getenv("APPIMAGE")
	if appimage == "" {
		fmt.Println("Run this from the Storytime AppImage: ./Storytime-x86_64.AppImage --install")
		return
	}
	os.MkdirAll(filepath.Dir(desktop), 0o755)
	os.MkdirAll(filepath.Dir(iconPath), 0o755)
	if len(icon) > 0 {
		os.WriteFile(iconPath, icon, 0o644)
	}
	os.WriteFile(desktop, []byte("[Desktop Entry]\nType=Application\nName=Storytime\nGenericName=Book catalog\n"+
		"Comment=Catalog, reading tracker and e-reader for every book you own, read, lend or want\n"+
		"Exec=\""+strings.ReplaceAll(appimage, `"`, `\"`)+"\" %U\nIcon=storytime\nTerminal=false\nCategories=Office;Education;\n"+
		"Keywords=books;library;reading;ebook;epub;\nStartupWMClass=Storytime\n"), 0o644)
	if has("update-desktop-database") {
		exec.Command("update-desktop-database", filepath.Dir(desktop)).Run()
	}
	if has("gtk-update-icon-cache") {
		exec.Command("gtk-update-icon-cache", "-q", filepath.Join(share, "icons", "hicolor")).Run()
	}
	fmt.Println("Added Storytime to your app menu. If you move the AppImage, run --install again.")
}

func showError(msg string) { fmt.Fprintln(os.Stderr, msg) }

// start the updated AppImage once this copy has gone (the Desktop app's window closes itself), in its own session;
// the plain AppImage's new copy starts without a window, takes over, and the open page reloads itself
func relaunchLater(path string) error {
	if plainAppImage() {
		c := exec.Command(path, "--no-window")
		c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
		return c.Start()
	}
	c := exec.Command("sh", "-c", `sleep 2; exec "$0"`, path)
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return c.Start()
}

// drives: /run/media/<you>/<name> (most desktops), /media/<you>/<name> or /media/<name>, and /mnt/<name>
func koboRoots() []string { return mountsUnder("/run/media", "/media", "/mnt") }

func diskFree(p string) (free, total int64) {
	var s syscall.Statfs_t
	if syscall.Statfs(p, &s) != nil {
		return 0, 0
	}
	return int64(s.Bavail) * int64(s.Bsize), int64(s.Blocks) * int64(s.Bsize)
}
