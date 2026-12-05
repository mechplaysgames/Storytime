//go:build darwin

package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func userDataDir() string {
	h, _ := os.UserHomeDir()
	return filepath.Join(h, "Library", "Application Support", "Storytime")
}

// there were no Mac builds under the app's original name
func legacyDataDir() string { return "" }

// open the library in an app window of Chrome, Edge, Brave, Vivaldi or Chromium,
// or in the default browser (usually Safari) when none of them is installed
func openWindow(url string) {
	h, _ := os.UserHomeDir()
	apps := []string{
		"Google Chrome.app/Contents/MacOS/Google Chrome",
		"Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
		"Brave Browser.app/Contents/MacOS/Brave Browser",
		"Vivaldi.app/Contents/MacOS/Vivaldi",
		"Chromium.app/Contents/MacOS/Chromium",
	}
	for _, a := range apps {
		for _, root := range []string{"/Applications", filepath.Join(h, "Applications")} {
			p := filepath.Join(root, a)
			if _, err := os.Stat(p); err == nil {
				if exec.Command(p, "--app="+url).Start() == nil {
					return
				}
			}
		}
	}
	exec.Command("open", url).Start()
}

func showError(msg string) {
	esc := strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(msg)
	exec.Command("osascript", "-e",
		`display dialog "`+esc+`" with title "Storytime" buttons {"OK"} default button "OK" with icon stop`).Run()
}

// only the Linux AppImages update themselves
func relaunchLater(path string) error { return errors.New("not an AppImage") }

// --browser and --install are for the Linux AppImage
func saveBrowser(string)       {}
func installMenu(bool, []byte) {}
