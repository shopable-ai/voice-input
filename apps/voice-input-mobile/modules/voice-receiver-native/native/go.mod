module github.com/shopable-ai/voice-input/apps/desktop-receiver/androidbridge

go 1.23

require github.com/shopable-ai/voice-input/apps/desktop-receiver v0.0.0

require (
	filippo.io/edwards25519 v1.1.1 // indirect
	github.com/gtank/ristretto255 v0.2.0 // indirect
	github.com/mendsec/cpace v0.1.0 // indirect
)

replace github.com/shopable-ai/voice-input/apps/desktop-receiver => ../../../../desktop-receiver

replace github.com/mendsec/cpace => ../../../../desktop-receiver/internal/pairingcode/cpace
