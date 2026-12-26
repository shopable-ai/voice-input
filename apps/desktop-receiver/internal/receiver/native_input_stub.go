//go:build !darwin || !cgo

package receiver

func (s *Server) EnableNativeInput()  {}
func (s *Server) EnableFocusedInput() {}
