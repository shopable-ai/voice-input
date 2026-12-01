package receiver

// Local-only contract prototype. No HTTP route, native launcher, or automatic
// action matching is registered. A future UI must supply explicit local approval.
import (
	"errors"
	"net/url"
	"path/filepath"
	"strings"
)

type ActionIntent struct {
	OperationID, ActionID, TypedQuery, TargetDeviceID, PairingEpoch string
	ExplicitUserIntent                                              bool
}
type ActionRule struct{ ID, Kind, SearchURL, QueryParam, LocalTarget string }
type ActionPlan struct{ OperationID, Kind, Target string }

func PlanAction(i ActionIntent, rules []ActionRule, device, epoch string, locallyApproved bool) (ActionPlan, error) {
	deny := errors.New("action not locally authorized or invalid")
	if !locallyApproved || !i.ExplicitUserIntent || !uuidRE.MatchString(i.OperationID) || !uuidRE.MatchString(device) || !uuidRE.MatchString(epoch) || i.TargetDeviceID != device || i.PairingEpoch != epoch || len(i.TypedQuery) > 2048 || strings.ContainsRune(i.TypedQuery, 0) {
		return ActionPlan{}, deny
	}
	var rule *ActionRule
	for j := range rules {
		if rules[j].ID == i.ActionID {
			if rule != nil {
				return ActionPlan{}, deny
			}
			rule = &rules[j]
		}
	}
	if rule == nil || rule.ID == "" {
		return ActionPlan{}, deny
	}
	p := ActionPlan{OperationID: i.OperationID, Kind: rule.Kind}
	switch rule.Kind {
	case "search":
		u, e := url.Parse(rule.SearchURL)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || rule.QueryParam == "" || i.TypedQuery == "" {
			return ActionPlan{}, deny
		}
		q := u.Query()
		q.Set(rule.QueryParam, i.TypedQuery)
		u.RawQuery = q.Encode()
		p.Target = u.String()
	case "open_application", "open_directory":
		if i.TypedQuery != "" || !filepath.IsAbs(rule.LocalTarget) {
			return ActionPlan{}, deny
		}
		p.Target = rule.LocalTarget
	default:
		return ActionPlan{}, deny
	}
	return p, nil
}
