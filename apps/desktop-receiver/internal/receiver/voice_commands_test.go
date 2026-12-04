package receiver

import (
	"bytes"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestVoiceCommandSnapshotCapacityPreservesDelivery(t *testing.T) {
	x := newRig(t)
	x.pair()
	x.bind()

	before, err := os.ReadFile(x.s.path)
	if err != nil {
		t.Fatal(err)
	}
	x.s.mu.Lock()
	c := x.s.commandConfig()
	revision := c.Revision
	c.Revision++
	next := x.s.st
	next.Commands = &c
	saveErr := x.s.saveSnapshot(next, len(before))
	currentRevision := x.s.commandConfig().Revision
	x.s.mu.Unlock()
	if saveErr != errSnapshotCapacity {
		t.Fatalf("save with no remaining snapshot space: %v", saveErr)
	}
	after, err := os.ReadFile(x.s.path)
	if err != nil || !bytes.Equal(before, after) || currentRevision != revision {
		t.Fatalf("rejected snapshot changed settings: %v", err)
	}
	d := x.delivery(1, "普通输入 🕊\n")
	if got := receipt(t, x.remote("POST", segmentPath, d, 202)); got.State != "APPLIED" {
		t.Fatal("delivery was blocked after the capacity error", got.State)
	}
}

func TestVoiceCommandHistoricalTemplates(t *testing.T) {
	c := defaultCommandConfig()
	if !validCommandConfig(c) || len(c.Rules) != 12 {
		t.Fatal("invalid defaults")
	}
	kinds := map[string]int{}
	for i, r := range c.Rules {
		if r.Enabled || r.GrantEpoch != "" {
			t.Fatal("default enabled", r.ID)
		}
		if i >= 10 {
			continue
		}
		kinds[r.Kind]++
		raw := commandPrefix + r.Phrase
		query := ""
		if r.Kind == "search" {
			query = "中文 & x=1 🕊"
			raw += query
		} else {
			raw += "。"
		}
		got, q, ok := matchVoiceCommand(raw, c)
		if !ok || got.ID != r.ID || q != query {
			t.Fatal(raw, got, q)
		}
		a := ActionRule{ID: r.ID, Kind: r.Kind, SearchURL: r.SearchURL, QueryParam: r.QueryParam}
		if r.Kind != "search" {
			a.LocalTarget = filepath.Join(t.TempDir(), "fixed target")
		}
		target, e := actionTarget(a, q)
		if e != nil {
			t.Fatal(e)
		}
		if r.Kind == "search" {
			u, e := url.Parse(target)
			if e != nil || u.Query().Get(r.QueryParam) != q {
				t.Fatal("query loss or injection")
			}
		} else if target != a.LocalTarget {
			t.Fatal("target changed")
		}
	}
	if kinds["search"] != 4 || kinds["open_application"] != 3 || kinds["open_directory"] != 3 {
		t.Fatal(kinds)
	}
	for _, raw := range []string{"打开 Codex", "普通正文电脑指令，打开 Codex", "电脑指令，打开 Codex 和其他软件", "电脑指令，谷歌搜索", "电脑指令，打开 Codex\n", "电脑指令,打开 Codex", "提交任务"} {
		if _, _, ok := matchVoiceCommand(raw, c); ok {
			t.Fatal("unexpected candidate", raw)
		}
	}
	c.Rules = append(c.Rules, CommandRule{ID: "conflict", Phrase: "谷歌", Kind: "search"})
	if validCommandConfig(c) {
		t.Fatal("prefix conflict")
	}
}

func TestVoiceCommandLocalManagementAndOrdinaryDelivery(t *testing.T) {
	x := newRig(t)
	x.pair()
	const path = "/manage/commands"
	load := func() CommandConfig {
		var c CommandConfig
		if e := json.Unmarshal(x.adminCall("GET", path, nil, 200), &c); e != nil {
			t.Fatal(e)
		}
		return c
	}
	mutate := func(op string, rev uint64, id string, extra map[string]any, status int) {
		b := map[string]any{"op": op, "revision": rev, "id": id}
		for k, v := range extra {
			b[k] = v
		}
		x.adminCall("POST", path, b, status)
	}
	c := load()
	r := c.Rules[1]
	r.Enabled = true
	mutate("save", c.Revision, r.ID, map[string]any{"rule": r}, 200)
	mutate("save", c.Revision, r.ID, map[string]any{"rule": r}, 409)
	c = load()
	mutate("grant", c.Revision, r.ID, map[string]any{"epoch": UUID()}, 409)
	mutate("grant", c.Revision, r.ID, map[string]any{"epoch": x.epoch}, 200)
	c = load()
	if c.Rules[1].GrantEpoch != x.epoch {
		t.Fatal("grant not saved")
	}
	raw := commandPrefix + "谷歌搜索中文 & x=1"
	i := ActionIntent{OperationID: UUID(), ActionID: r.ID, TypedQuery: "中文 & x=1", TargetDeviceID: x.device, PairingEpoch: x.epoch, ExplicitUserIntent: true}
	plan := func(raw string, rev uint64, confirmed bool) error {
		x.s.mu.Lock()
		defer x.s.mu.Unlock()
		_, err := x.s.planVoiceCommand(i, raw, rev, confirmed)
		return err
	}
	if plan(raw, c.Revision, false) == nil || plan(raw, c.Revision-1, true) == nil || plan("普通文字", c.Revision, true) == nil || plan(raw, c.Revision, true) != nil {
		t.Fatal("planning authorization")
	}
	dry := object(t, x.adminCall("POST", path, map[string]any{"op": "test", "revision": c.Revision, "text": raw}, 200))
	if dry["matched"] != true || dry["executed"] != false {
		t.Fatal(dry)
	}
	n, _, e := call(x.local.Client(), "GET", x.local.URL+path, "", "", nil)
	if e != nil || n != 401 {
		t.Fatal("admin boundary", n, e)
	}
	x.remote("GET", path, nil, 404)
	x.remote("POST", "/v1/voice-input/actions", map[string]any{}, 404)
	x.bind()
	parts := []string{"# 标题\n", "打开 Codex", raw, "提交任务\n", "中文 English 🕊", "- [ ] 一\n", "电脑指令，Codex 新对话", "七", "八", "末段"}
	for j, p := range parts {
		d := x.delivery(uint64(j+1), p)
		a := receipt(t, x.remote("POST", segmentPath, d, 202))
		b := receipt(t, x.remote("POST", segmentPath, d, 200))
		if a.State != "APPLIED" || b.ReceiptID != a.ReceiptID {
			t.Fatal(a, b)
		}
	}
	if x.document().Text != strings.Join(parts, "") {
		t.Fatal("ordinary text changed")
	}
	x.restart()
	if load().Rules[1].GrantEpoch != x.epoch {
		t.Fatal("grant not durable")
	}
	if plan(raw, c.Revision, true) == nil {
		t.Fatal("restart must be paused")
	}
	x.adminCall("POST", "/resume", map[string]any{}, 200)
	if plan(raw, c.Revision, true) != nil {
		t.Fatal("saved plan unavailable")
	}
	r = load().Rules[1]
	r.GrantEpoch = ""
	r.Phrase = "搜索谷歌"
	mutate("save", c.Revision, r.ID, map[string]any{"rule": r}, 200)
	c = load()
	if c.Rules[1].GrantEpoch != "" || plan(raw, c.Revision, true) == nil {
		t.Fatal("edit retained authorization")
	}
	mutate("grant", c.Revision, r.ID, map[string]any{"epoch": x.epoch}, 200)
	c = load()
	x.adminCall("POST", "/revoke", map[string]any{"epoch": x.epoch}, 200)
	if load().Rules[1].GrantEpoch != "" || plan(commandPrefix+"搜索谷歌"+i.TypedQuery, c.Revision, true) == nil {
		t.Fatal("revoked peer retained authorization")
	}
}

func TestVoiceCommandConfigInvalidAndCRUD(t *testing.T) {
	x := newRig(t)
	const path = "/manage/commands"
	post := func(op string, rev uint64, id string, rule *CommandRule, want int) {
		b := map[string]any{"op": op, "revision": rev, "id": id}
		if rule != nil {
			b["rule"] = rule
		}
		x.adminCall("POST", path, b, want)
	}
	r := CommandRule{ID: "custom", Phrase: "打开项目", Kind: "open_directory", LocalTarget: "relative", Enabled: true}
	post("save", 0, r.ID, &r, 400)
	r.LocalTarget = filepath.Join(t.TempDir(), "project")
	post("save", 0, r.ID, &r, 200)
	r.Enabled = false
	post("save", 1, r.ID, &r, 200)
	post("delete", 2, r.ID, nil, 200)
	r = CommandRule{ID: "codex-new", Phrase: "Codex 新对话", Kind: "open_new_conversation", Enabled: true}
	post("save", 3, r.ID, &r, 400)
	r = CommandRule{ID: "bad-url", Phrase: "测试搜索", Kind: "search", SearchURL: "https://user@example.com/search", QueryParam: "q", Enabled: true}
	post("save", 3, r.ID, &r, 400)
	r.SearchURL = "https://example.com:444/search"
	post("save", 3, r.ID, &r, 400)
	r.SearchURL = "https://example.com/search"
	r.GrantEpoch = UUID()
	post("save", 3, r.ID, &r, 400)
	r.GrantEpoch = ""
	r.Phrase = "谷歌"
	post("save", 3, r.ID, &r, 400)
}
