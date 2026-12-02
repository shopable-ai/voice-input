module github.com/shopable-ai/voice-input/apps/desktop-receiver

go 1.23

require github.com/mendsec/cpace v0.1.0

require (
	filippo.io/edwards25519 v1.1.1 // indirect
	github.com/gtank/ristretto255 v0.2.0 // indirect
)

replace github.com/mendsec/cpace => ./internal/pairingcode/cpace
