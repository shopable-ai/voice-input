package receiver

// Local-only action planning. No LAN execution route or native launcher is registered.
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
	target, err := actionTarget(*rule, i.TypedQuery)
	if err != nil {
		return ActionPlan{}, deny
	}
	return ActionPlan{OperationID: i.OperationID, Kind: rule.Kind, Target: target}, nil
}

// actionTarget is pure: local dry-run can preview a target without fabricating
// approval or pairing. Only PlanAction may authorize a plan.
func actionTarget(rule ActionRule, query string) (string, error) {
	deny := errors.New("invalid action target")
	switch rule.Kind {
	case "search":
		u, e := url.Parse(rule.SearchURL)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || rule.QueryParam == "" || query == "" {
			return "", deny
		}
		q := u.Query()
		q.Set(rule.QueryParam, query)
		u.RawQuery = q.Encode()
		return u.String(), nil
	case "open_application", "open_directory":
		if query != "" || !filepath.IsAbs(rule.LocalTarget) {
			return "", deny
		}
		return rule.LocalTarget, nil
	default:
		return "", deny
	}
}
