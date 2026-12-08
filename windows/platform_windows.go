//go:build windows

package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func userDataDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base, _ = os.UserConfigDir()
	}
	return filepath.Join(base, "Storytime")
}

func legacyDataDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base, _ = os.UserConfigDir()
	}
	return filepath.Join(base, "HomeLibrary")
}

// open the library in an app window of Edge (always on Windows 10/11), Chrome or Brave
func openWindow(url string) {
	roots := []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA")}
	rel := []string{
		`Microsoft\Edge\Application\msedge.exe`,
		`Google\Chrome\Application\chrome.exe`,
		`BraveSoftware\Brave-Browser\Application\brave.exe`,
	}
	for _, r := range rel {
		for _, root := range roots {
			if root == "" {
				continue
			}
			p := filepath.Join(root, r)
			if _, err := os.Stat(p); err == nil {
				cmd := exec.Command(p, "--app="+url)
				if cmd.Start() == nil {
					return
				}
			}
		}
	}
	exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

func showError(msg string) {
	user32 := syscall.NewLazyDLL("user32.dll")
	box := user32.NewProc("MessageBoxW")
	t, _ := syscall.UTF16PtrFromString(msg)
	c, _ := syscall.UTF16PtrFromString("Storytime")
	box.Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x10)
}

// only the Linux AppImages update themselves
func relaunchLater(path string) error { return errors.New("not an AppImage") }

// --browser and --install are for the Linux AppImage
func saveBrowser(string)       {}
func installMenu(bool, []byte) {}

// drives: removable ones (a Kobo plugged in by USB), from D:\ to Z:\. Network drives, CD drives and the
// like are never looked at: one that's disconnected can take many seconds to answer.
func koboRoots() []string {
	k32 := syscall.NewLazyDLL("kernel32.dll")
	mask, _, _ := k32.NewProc("GetLogicalDrives").Call()
	getType := k32.NewProc("GetDriveTypeW")
	var out []string
	for c := 'D'; c <= 'Z'; c++ {
		if mask&(1<<uint(c-'A')) == 0 {
			continue
		}
		p := string(c) + `:\`
		ptr, err := syscall.UTF16PtrFromString(p)
		if err != nil {
			continue
		}
		if t, _, _ := getType.Call(uintptr(unsafe.Pointer(ptr))); t == 2 || t == 3 { // removable, or a fixed disk
			out = append(out, p)
		}
	}
	return out
}

func diskFree(p string) (free, total int64) {
	ptr, err := syscall.UTF16PtrFromString(p)
	if err != nil {
		return 0, 0
	}
	var avail, tot, all uint64
	r, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetDiskFreeSpaceExW").Call(uintptr(unsafe.Pointer(ptr)), uintptr(unsafe.Pointer(&avail)), uintptr(unsafe.Pointer(&tot)), uintptr(unsafe.Pointer(&all)))
	if r == 0 {
		return 0, 0
	}
	return int64(avail), int64(tot)
}
