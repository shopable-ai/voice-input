package receiver

import (
	"net/url"
	"testing"
)

func TestActionPlanFakeOnly(t *testing.T) {
	device, epoch := UUID(), UUID()
	i := ActionIntent{OperationID: UUID(), ActionID: "search", TypedQuery: "中文 & x=1", TargetDeviceID: device, PairingEpoch: epoch, ExplicitUserIntent: true}
	rules := []ActionRule{{ID: "search", Kind: "search", SearchURL: "https://example.com/search?lang=zh", QueryParam: "q"}, {ID: "dir", Kind: "open_directory", LocalTarget: "/tmp/approved"}}
	var fake []ActionPlan
	run := func(i ActionIntent, approved bool) error {
		p, e := PlanAction(i, rules, device, epoch, approved)
		if e == nil {
			fake = append(fake, p)
		}
		return e
	}
	if run(i, false) == nil || len(fake) != 0 {
		t.Fatal("unapproved execution")
	}
	if e := run(i, true); e != nil {
		t.Fatal(e)
	}
	u, e := url.Parse(fake[0].Target)
	if e != nil || u.Host != "example.com" || u.Query().Get("q") != i.TypedQuery || u.Query().Get("lang") != "zh" {
		t.Fatal("query injection or loss")
	}
	i.ActionID = "dir"
	i.TypedQuery = "/etc"
	if run(i, true) == nil {
		t.Fatal("remote path accepted")
	}
	i.TypedQuery = ""
	if e := run(i, true); e != nil || fake[1].Target != "/tmp/approved" {
		t.Fatal("fixed local rule failed", e)
	}
	i.ExplicitUserIntent = false
	if run(i, true) == nil {
		t.Fatal("ordinary text activated action")
	}
}
