package main

import "testing"

// a PIN set in the Linux app's server (Python) has to work here too, and the other way round
func TestPinMatchesPython(t *testing.T) {
	rec := &pinRec{S: "00112233445566778899aabbccddeeff", N: 1000, H: "23ad2daa4e59be477bd7ef0eb0dc22c3e4f52a97976a7824b1a17a910ff6bc66"}
	if !pinOK(rec, "2468") || pinOK(rec, "2469") {
		t.Fatal("PBKDF2 doesn't match Python's hashlib.pbkdf2_hmac")
	}
	if p := pinHash("1357"); !pinOK(p, "1357") || p.N != 120000 {
		t.Fatal("a new PIN doesn't check out")
	}
}
