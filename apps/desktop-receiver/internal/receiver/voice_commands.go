package receiver

import (
	"errors"
	"net/http"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// CommandConfig is part of the existing private receiver state snapshot.
// It is local management only: no LAN route or automatic dispatch is registered.
type CommandConfig struct {
	Revision uint64        `json:"revision"`
	Rules    []CommandRule `json:"rules"`
}

type CommandRule struct {
	ID          string `json:"id"`
	Phrase      string `json:"phrase"`
	Kind        string `json:"kind"`
	SearchURL   string `json:"searchURL"`
	QueryParam  string `json:"queryParam"`
	LocalTarget string `json:"localTarget"`
	Enabled     bool   `json:"enabled"`
	GrantEpoch  string `json:"grantEpoch"`
	Revision    uint64 `json:"revision"`
}

const commandPrefix = "电脑指令，"

var commandIDRE = regexp.MustCompile("^[a-z0-9][a-z0-9-]{0,63}$")
var errCommand = errors.New("invalid or unauthorized command")

func defaultCommandConfig() CommandConfig {
	return CommandConfig{Rules: []CommandRule{
		{ID: "legacy-baidu", Phrase: "百度搜索", Kind: "search", SearchURL: "https://www.baidu.com/s?ie=UTF-8", QueryParam: "wd"},
		{ID: "legacy-google", Phrase: "谷歌搜索", Kind: "search", SearchURL: "https://www.google.com/search?ie=UTF-8", QueryParam: "q"},
		{ID: "legacy-bilibili", Phrase: "哔哩哔哩搜索", Kind: "search", SearchURL: "https://search.bilibili.com/all", QueryParam: "keyword"},
		{ID: "legacy-taobao", Phrase: "淘宝搜索", Kind: "search", SearchURL: "https://s.taobao.com/search", QueryParam: "q"},
		{ID: "legacy-voicenote", Phrase: "打开讯飞语记", Kind: "open_application"},
		{ID: "legacy-qq", Phrase: "打开QQ", Kind: "open_application"},
		{ID: "legacy-typora", Phrase: "打开语音文档", Kind: "open_application"},
		{ID: "legacy-mobile", Phrase: "打开麦克风手机版", Kind: "open_directory"},
		{ID: "legacy-desktop", Phrase: "打开麦克风电脑版", Kind: "open_directory"},
		{ID: "legacy-app", Phrase: "打开麦克风APP", Kind: "open_directory"},
		{ID: "codex-open", Phrase: "打开 Codex", Kind: "open_application"},
		{ID: "codex-new", Phrase: "Codex 新对话", Kind: "open_new_conversation"},
	}}
}

func cleanCommandString(s string, limit int) bool {
	return utf8.ValidString(s) && len(s) <= limit && strings.IndexFunc(s, unicode.IsControl) < 0
}

func commandTargetValid(r CommandRule) bool {
	switch r.Kind {
	case "search":
		u, err := url.Parse(r.SearchURL)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil ||
			u.Fragment != "" || u.Opaque != "" || (u.Port() != "" && u.Port() != "443") ||
			strings.Contains(r.SearchURL, "\\") || strings.IndexFunc(r.SearchURL, unicode.IsSpace) >= 0 ||
			!cleanCommandString(r.SearchURL, 2048) || r.LocalTarget != "" ||
			!cleanCommandString(r.QueryParam, 64) || r.QueryParam == "" ||
			strings.ContainsAny(r.QueryParam, "&=+#?%") || strings.IndexFunc(r.QueryParam, unicode.IsSpace) >= 0 {
			return false
		}
		_, err = url.ParseQuery(u.RawQuery)
		return err == nil
	case "open_application", "open_directory":
		return r.SearchURL == "" && r.QueryParam == "" && cleanCommandString(r.LocalTarget, 4096) &&
			filepath.IsAbs(r.LocalTarget) && filepath.Clean(r.LocalTarget) == r.LocalTarget
	default:
		// No verified Codex adapter. Cannot enable or authorize this action.
		return false
	}
}

func validCommandConfig(c CommandConfig) bool {
	if len(c.Rules) > 64 || c.Revision > 9007199254740991 {
		return false
	}
	for i, r := range c.Rules {
		if !commandIDRE.MatchString(r.ID) || r.Phrase == "" || r.Phrase != strings.TrimSpace(r.Phrase) ||
			!cleanCommandString(r.Phrase, 160) || strings.HasPrefix(r.Phrase, commandPrefix) ||
			strings.HasSuffix(r.Phrase, "。") || r.Revision > c.Revision ||
			!cleanCommandString(r.SearchURL, 2048) || !cleanCommandString(r.QueryParam, 64) ||
			!cleanCommandString(r.LocalTarget, 4096) {
			return false
		}
		switch r.Kind {
		case "search", "open_application", "open_directory":
			// Incomplete disabled templates may be edited but cannot be enabled.
		case "open_new_conversation":
			if r.Enabled || r.GrantEpoch != "" || r.SearchURL != "" || r.QueryParam != "" || r.LocalTarget != "" {
				return false
			}
		default:
			return false
		}
		if r.Enabled && !commandTargetValid(r) {
			return false
		}
		if r.GrantEpoch != "" && (!r.Enabled || !uuidRE.MatchString(r.GrantEpoch)) {
			return false
		}
		for _, previous := range c.Rules[:i] {
			if previous.ID == r.ID || strings.HasPrefix(previous.Phrase, r.Phrase) ||
				strings.HasPrefix(r.Phrase, previous.Phrase) {
				return false
			}
		}
	}
	return true
}

// matchVoiceCommand only classifies a raw, final transcript; it never dispatches.
// The caller must not pass model-repaired text or interpret a match as consent.
func matchVoiceCommand(raw string, c CommandConfig) (CommandRule, string, bool) {
	if !validCommandConfig(c) || !cleanCommandString(raw, 8192) || !strings.HasPrefix(raw, commandPrefix) {
		return CommandRule{}, "", false
	}
	body := strings.TrimSpace(strings.TrimPrefix(raw, commandPrefix))
	for _, r := range c.Rules {
		if r.Kind == "search" {
			if strings.HasPrefix(body, r.Phrase) {
				query := strings.TrimSpace(strings.TrimPrefix(body, r.Phrase))
				if query != "" && cleanCommandString(query, 2048) {
					return r, query, true
				}
			}
		} else if body == r.Phrase || body == r.Phrase+"。" {
			return r, "", true
		}
	}
	return CommandRule{}, "", false
}

func (s *Server) commandConfig() CommandConfig {
	if s.st.Commands == nil {
		return defaultCommandConfig()
	}
	c := *s.st.Commands
	c.Rules = append([]CommandRule{}, c.Rules...)
	return c
}

// planVoiceCommand is an unregistered candidate contract for the later shared
// outbox lane. Independent confirmation is required in addition to pairing and
// the rule grant. Recheck the exact configuration revision and raw transcript.
func (s *Server) planVoiceCommand(i ActionIntent, raw string, revision uint64, confirmed bool) (ActionPlan, error) {
	c := s.commandConfig()
	r, query, matched := matchVoiceCommand(raw, c)
	p, paired := s.st.Peers[i.PairingEpoch]
	if s.paused || s.failed || !confirmed || !matched || !paired || p.Revoked || p.Epoch != i.PairingEpoch ||
		c.Revision != revision || !r.Enabled || r.GrantEpoch != p.Epoch ||
		r.ID != i.ActionID || query != i.TypedQuery || !commandTargetValid(r) {
		return ActionPlan{}, errCommand
	}
	return PlanAction(i, []ActionRule{{ID: r.ID, Kind: r.Kind, SearchURL: r.SearchURL, QueryParam: r.QueryParam, LocalTarget: r.LocalTarget}}, s.st.Device, p.Epoch, true)
}

// Called only by Local() after existing Host/Origin, admin bearer and mutex checks.
func (s *Server) manageCommands(w http.ResponseWriter, req *http.Request) {
	c := s.commandConfig()
	if !validCommandConfig(c) {
		fail(w, 503, "NOT_READY")
		return
	}
	if req.Method == "GET" {
		// Revoked pairing epochs never remain effective in the local view.
		for i, r := range c.Rules {
			if p, ok := s.st.Peers[r.GrantEpoch]; !ok || p.Revoked {
				c.Rules[i].GrantEpoch = ""
			}
		}
		send(w, 200, c)
		return
	}
	if req.Method != "POST" {
		fail(w, 404, "NOT_FOUND")
		return
	}
	var a struct {
		Op       string       `json:"op"`
		Revision *uint64      `json:"revision"`
		Rule     *CommandRule `json:"rule"`
		ID       string       `json:"id"`
		Epoch    string       `json:"epoch"`
		Text     string       `json:"text"`
	}
	if !read(w, req, &a, "op", "revision", "rule", "id", "epoch", "text") {
		return
	}
	if a.Revision == nil || *a.Revision != c.Revision {
		fail(w, 409, "ID_CONFLICT")
		return
	}
	if a.Op == "test" {
		r, query, ok := matchVoiceCommand(a.Text, c)
		if !ok {
			send(w, 200, map[string]any{"matched": false, "executed": false})
			return
		}
		target := ""
		if commandTargetValid(r) {
			target, _ = actionTarget(ActionRule{ID: r.ID, Kind: r.Kind, SearchURL: r.SearchURL, QueryParam: r.QueryParam, LocalTarget: r.LocalTarget}, query)
		}
		send(w, 200, map[string]any{"matched": true, "phrase": r.Phrase, "kind": r.Kind, "target": target, "executed": false})
		return
	}
	if c.Revision >= 9007199254740991 {
		fail(w, 507, "STORE_FULL")
		return
	}
	index := -1
	for j, r := range c.Rules {
		if r.ID == a.ID {
			index = j
			break
		}
	}
	c.Revision++
	switch a.Op {
	case "save":
		if a.Rule == nil || a.Rule.ID != a.ID || a.Rule.GrantEpoch != "" {
			fail(w, 400, "INVALID_REQUEST")
			return
		}
		r := *a.Rule
		r.Revision = c.Revision
		if index < 0 {
			c.Rules = append(c.Rules, r)
		} else {
			c.Rules[index] = r
		}
	case "delete":
		if index < 0 {
			fail(w, 404, "NOT_FOUND")
			return
		}
		c.Rules = append(c.Rules[:index], c.Rules[index+1:]...)
	case "grant", "revoke":
		if index < 0 {
			fail(w, 404, "NOT_FOUND")
			return
		}
		r := &c.Rules[index]
		if a.Op == "grant" {
			p, ok := s.st.Peers[a.Epoch]
			if !ok || p.Revoked || !r.Enabled || !commandTargetValid(*r) {
				fail(w, 409, "ID_CONFLICT")
				return
			}
			r.GrantEpoch = p.Epoch
		} else {
			r.GrantEpoch = ""
		}
		r.Revision = c.Revision
	default:
		fail(w, 400, "INVALID_REQUEST")
		return
	}
	if !validCommandConfig(c) {
		fail(w, 400, "INVALID_REQUEST")
		return
	}
	n := s.st
	n.Commands = &c
	err := s.saveSnapshot(n, maxSnapshotBytes)
	if err == errSnapshotCapacity {
		fail(w, 507, "STORE_FULL")
		return
	}
	if err != nil {
		fail(w, 503, "NOT_READY")
		return
	}
	send(w, 200, map[string]bool{"ok": true})
}
