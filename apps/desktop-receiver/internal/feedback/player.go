package feedback

import (
	"context"
	"errors"
	"hash/crc32"
	"os/exec"
	"runtime"
	"strings"
	"unicode"
)

// A player can only see a system sound or a fixed phrase built locally. It
// never receives a delivery, anchor, transcript or LAN-supplied display name.
type Cue struct {
	Sound  string
	Speech string
}
type Player func(context.Context, Cue) error

func makeCue(r Request, name, device string) (Cue, bool) {
	switch r.Mode {
	case "tone":
		index := r.Tone - 1
		if r.Tone == 0 {
			index = int(crc32.ChecksumIEEE([]byte(device)) % 3)
		}
		sounds := [3]string{"Tink", "Glass", "Ping"}
		if r.Kind == "identify" {
			sounds = [3]string{"Pop", "Bottle", "Frog"}
		}
		if index < 0 || index >= len(sounds) {
			return Cue{}, false
		}
		return Cue{Sound: sounds[index]}, true
	case "name":
		// Strip speech markup and controls, including embedded say commands.
		name = strings.TrimSpace(strings.Map(func(c rune) rune {
			if unicode.IsLetter(c) || unicode.IsDigit(c) || c == '-' || c == ' ' {
				return c
			}
			return -1
		}, name))
		if name == "" {
			return Cue{}, false
		}
		if r.Kind == "identify" {
			return Cue{Speech: "这是" + name}, true
		}
		return Cue{Speech: name + "，已写入"}, true
	default:
		return Cue{}, false
	}
}

// SystemPlayer follows the current output device and volume. No shell, user
// audio files, volume changes, or background processes are involved.
func SystemPlayer(ctx context.Context, cue Cue) error {
	if runtime.GOOS != "darwin" {
		return errors.New("audio unavailable")
	}
	return playbackCommand(ctx, cue).Run()
}

func playbackCommand(ctx context.Context, cue Cue) *exec.Cmd {
	if cue.Speech != "" {
		cmd := exec.CommandContext(ctx, "/usr/bin/say", "-v", "Tingting", "-r", "220")
		cmd.Stdin = strings.NewReader(cue.Speech)
		return cmd
	}
	// Some system effects have tails over 1.5 s. Bound the actual playback
	// independently of the process timeout and leave system volume untouched.
	return exec.CommandContext(ctx, "/usr/bin/afplay", "-t", "0.35", "/System/Library/Sounds/"+cue.Sound+".aiff")
}
