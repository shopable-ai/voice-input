// pair-sender is an ephemeral interoperability fixture for local tests.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/shopable-ai/voice-input/apps/desktop-receiver/internal/pairingcode"
)

func run(args []string) error {
	if len(args) != 5 {
		return errors.New("usage: pair-sender <https://endpoint> <target UUID or -> <six digit code or -> <sender UUID> <sender name>")
	}
	code := args[2]
	if code == "-" {
		input := bufio.NewScanner(os.Stdin)
		if !input.Scan() {
			return errors.New("expected a matching code on stdin")
		}
		code = input.Text()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var pending pairingcode.Pending
	active, err := pairingcode.Pair(ctx, args[0], args[1], code, args[3], args[4], func(p pairingcode.Pending) error {
		pending = p // This fixture never persists a token beyond the test process.
		return nil
	})
	if err != nil && pending.Token != "" {
		if recovered, recoveryErr := pairingcode.Recover(ctx, args[0], pending); recoveryErr == nil {
			active, err = recovered, nil
		}
	}
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(struct {
		pairingcode.Credentials
		ClientToken string `json:"clientToken"`
		Pin         string `json:"pin"`
	}{active, pending.Token, pending.Pin})
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
