//go:build !windows && !darwin

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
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

func openWindow(url string) { exec.Command("xdg-open", url).Start() }

func showError(msg string) { fmt.Fprintln(os.Stderr, msg) }

// start the updated AppImage once this copy has gone (the Desktop app's window closes itself), in its own session
func relaunchLater(path string) error {
	c := exec.Command("sh", "-c", `sleep 2; exec "$0"`, path)
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return c.Start()
}
