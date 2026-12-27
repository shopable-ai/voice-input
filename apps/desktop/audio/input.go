package audio

import (
	"encoding/json"
	"errors"
	"io"
	"slices"

	"github.com/gordonklaus/portaudio"
)

var (
	errInputMissing   = errors.New("未找到指定的音频输入设备。请检查 audio_input_device。")
	errInputAmbiguous = errors.New("多个音频输入设备同名。请为 audio_input_device 选择唯一名称。")
	errInputList      = errors.New("无法列出音频输入设备。请检查 PortAudio 和设备连接。")
)

// StartErrorMessage 保留可操作的选择错误，不向界面传递驱动返回的文本。
func StartErrorMessage(err error) string {
	switch err {
	case errInputMissing, errInputAmbiguous, errInputList:
		return err.Error()
	default:
		return "无法开始录音。请检查麦克风输入和权限后重试。"
	}
}

// PortAudio 的宿主错误可能附带设备名。只保留标准错误码对应的消息。
func safePortAudioError(err error) error {
	if err == nil {
		return nil
	}
	if code, ok := err.(portaudio.Error); ok {
		return code
	}
	return errors.New("PortAudio 音频设备操作失败")
}

// 只在可输入的设备之间判断重名，列举和录音使用相同规则。
func indexInputs(devices []*portaudio.DeviceInfo) map[string][]*portaudio.DeviceInfo {
	inputs := make(map[string][]*portaudio.DeviceInfo)
	for _, d := range devices {
		if d != nil && d.MaxInputChannels > 0 && d.Name != "" {
			inputs[d.Name] = append(inputs[d.Name], d)
		}
	}
	return inputs
}

func resolveInput(
	name string,
	defaultInput func() (*portaudio.DeviceInfo, error),
	devices func() ([]*portaudio.DeviceInfo, error),
) (*portaudio.DeviceInfo, error) {
	if name == "" {
		d, err := defaultInput()
		return d, safePortAudioError(err)
	}
	all, err := devices()
	if err != nil {
		return nil, errInputList
	}
	matches := indexInputs(all)[name]
	switch len(matches) {
	case 0:
		return nil, errInputMissing
	case 1:
		return matches[0], nil
	default:
		return nil, errInputAmbiguous
	}
}

func wantsInputList(args []string) bool {
	return slices.Contains(args, "-list-audio-inputs") || slices.Contains(args, "--list-audio-inputs")
}

// ListInputsIfRequested 在启动应用前处理本机查询，不打开音频流。
func ListInputsIfRequested(args []string, w io.Writer) (bool, error) {
	if !wantsInputList(args) {
		return false, nil
	}
	if err := portaudio.Initialize(); err != nil {
		return true, safePortAudioError(err)
	}
	defer portaudio.Terminate()
	devices, err := portaudio.Devices()
	if err != nil {
		return true, errInputList
	}
	return true, writeInputs(w, devices)
}

func writeInputs(w io.Writer, devices []*portaudio.DeviceInfo) error {
	names := make([]string, 0)
	for name, matches := range indexInputs(devices) {
		if len(matches) == 1 {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(names)
}
