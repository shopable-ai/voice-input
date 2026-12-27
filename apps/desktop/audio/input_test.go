package audio

import (
	"bytes"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/gordonklaus/portaudio"
)

func TestResolveInput(t *testing.T) {
	system := &portaudio.DeviceInfo{Name: "System", MaxInputChannels: 1}
	chosen := &portaudio.DeviceInfo{Name: "Test Input", MaxInputChannels: 2}
	devices := []*portaudio.DeviceInfo{
		nil, system, chosen,
		{Name: chosen.Name, MaxOutputChannels: 2},
		{Name: "Output", MaxOutputChannels: 2},
		{Name: "Twins", MaxInputChannels: 1},
		{Name: "Twins", MaxInputChannels: 2},
	}
	for _, tc := range []struct {
		name    string
		want    *portaudio.DeviceInfo
		wantErr error
	}{
		{"", system, nil},
		{chosen.Name, chosen, nil},
		{"Output", nil, errInputMissing},
		{"Missing", nil, errInputMissing},
		{"test input", nil, errInputMissing},
		{"Test", nil, errInputMissing},
		{" ", nil, errInputMissing},
		{"Twins", nil, errInputAmbiguous},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := resolveInput(tc.name, func() (*portaudio.DeviceInfo, error) {
				if tc.name != "" {
					t.Fatal("named selection consulted the default")
				}
				return system, nil
			}, func() ([]*portaudio.DeviceInfo, error) {
				if tc.name == "" {
					t.Fatal("default path requested a device list")
				}
				return devices, nil
			})
			if got != tc.want || err != tc.wantErr {
				t.Fatalf("got (%p, %v), want (%p, %v)", got, err, tc.want, tc.wantErr)
			}
			if err != nil && StartErrorMessage(err) != err.Error() {
				t.Fatal("selection failure hidden behind generic microphone error")
			}
			if err != nil && strings.TrimSpace(tc.name) != "" && strings.Contains(err.Error(), tc.name) {
				t.Fatal("selection failure disclosed the device name")
			}
		})
	}
}

func TestInputErrorsKeepNamesPrivate(t *testing.T) {
	const name = "Private Device"
	hostErr := portaudio.UnanticipatedHostError{Text: "cannot open " + name}
	got, err := resolveInput(name, nil, func() ([]*portaudio.DeviceInfo, error) { return nil, hostErr })
	if got != nil || err != errInputList {
		t.Fatalf("unexpected list failure: %p, %v", got, err)
	}
	for _, failure := range []error{err, safePortAudioError(hostErr)} {
		if failure == nil || strings.Contains(failure.Error(), name) || strings.Contains(StartErrorMessage(failure), name) {
			t.Fatal("lost the error or disclosed a device name")
		}
	}
}

func TestInputListRequiresExplicitFlag(t *testing.T) {
	for _, tc := range []struct {
		args []string
		want bool
	}{
		{nil, false},
		{[]string{"--hotkey"}, false},
		{[]string{"-list-audio-inputs=false"}, false},
		{[]string{"-list-audio-inputs"}, true},
		{[]string{"--hotkey", "--list-audio-inputs"}, true},
	} {
		if got := wantsInputList(tc.args); got != tc.want {
			t.Errorf("wantsInputList(%q) = %v, want %v", tc.args, got, tc.want)
		}
	}
}

func TestWriteInputsListsOnlySelectableNames(t *testing.T) {
	devices := []*portaudio.DeviceInfo{
		{Name: "输出", MaxOutputChannels: 1},
		{Name: "重名", MaxInputChannels: 1},
		{Name: "重名", MaxInputChannels: 1},
		{Name: "", MaxInputChannels: 1},
		{Name: "输入 \"A\"", MaxInputChannels: 2},
		{Name: " Test ", MaxInputChannels: 1},
	}
	var buf bytes.Buffer
	if err := writeInputs(&buf, devices); err != nil {
		t.Fatal(err)
	}
	var names []string
	if err := json.Unmarshal(buf.Bytes(), &names); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(names, []string{" Test ", "输入 \"A\""}) {
		t.Fatalf("unexpected names: %q", names)
	}
}
