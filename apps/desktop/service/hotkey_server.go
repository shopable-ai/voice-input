package service

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"
)

// HotkeyServer 快捷键服务器
// 监听来自系统快捷键助手的请求
type HotkeyServer struct {
	port   int
	server *http.Server
	mu     sync.Mutex

	// 回调函数
	onToggleVoicePopup func()
	onStartRecording   func()
	onStopRecording    func()
}

// NewHotkeyServer 创建快捷键服务器
func NewHotkeyServer(port int) *HotkeyServer {
	return &HotkeyServer{
		port: port,
	}
}

// SetOnToggleVoicePopup 设置切换语音弹窗回调
func (s *HotkeyServer) SetOnToggleVoicePopup(callback func()) {
	s.onToggleVoicePopup = callback
}

// SetOnStartRecording 设置开始录音回调
func (s *HotkeyServer) SetOnStartRecording(callback func()) {
	s.onStartRecording = callback
}

// SetOnStopRecording 设置停止录音回调
func (s *HotkeyServer) SetOnStopRecording(callback func()) {
	s.onStopRecording = callback
}

// Start 启动服务器
func (s *HotkeyServer) Start() error {
	mux := http.NewServeMux()

	// 切换语音弹窗
	mux.HandleFunc("/toggle-voice-popup", s.handleToggleVoicePopup)

	// 开始录音
	mux.HandleFunc("/start-recording", s.handleStartRecording)

	// 停止录音
	mux.HandleFunc("/stop-recording", s.handleStopRecording)

	// 健康检查
	mux.HandleFunc("/health", s.handleHealth)

	// 状态查询
	mux.HandleFunc("/status", s.handleStatus)

	addr := "127.0.0.1:19527" // 使用固定端口，方便快捷键助手连接
	s.server = &http.Server{
		Addr:    addr,
		Handler: mux,
	}

	go func() {
		log.Printf("✓ 快捷键服务器已启动: http://%s", addr)
		if err := s.server.ListenAndServe(); err != http.ErrServerClosed {
			log.Printf("快捷键服务器错误: %v", err)
		}
	}()

	return nil
}

// Stop 停止服务器
func (s *HotkeyServer) Stop() {
	if s.server != nil {
		s.server.Close()
	}
}

// handleToggleVoicePopup 处理切换语音弹窗请求
func (s *HotkeyServer) handleToggleVoicePopup(w http.ResponseWriter, r *http.Request) {
	// 允许跨域（方便调试）
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	if r.Method == "OPTIONS" {
		w.WriteHeader(http.StatusOK)
		return
	}

	if s.onToggleVoicePopup != nil {
		s.onToggleVoicePopup()
	}

	response := map[string]interface{}{
		"success": true,
		"message": "voice popup toggled",
	}
	json.NewEncoder(w).Encode(response)
}

// handleStartRecording 处理开始录音请求
func (s *HotkeyServer) handleStartRecording(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	if r.Method == "OPTIONS" {
		w.WriteHeader(http.StatusOK)
		return
	}

	if s.onStartRecording != nil {
		s.onStartRecording()
	}

	response := map[string]interface{}{
		"success": true,
		"message": "recording started",
	}
	json.NewEncoder(w).Encode(response)
}

// handleStopRecording 处理停止录音请求
func (s *HotkeyServer) handleStopRecording(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	if r.Method == "OPTIONS" {
		w.WriteHeader(http.StatusOK)
		return
	}

	if s.onStopRecording != nil {
		s.onStopRecording()
	}

	response := map[string]interface{}{
		"success": true,
		"message": "recording stopped",
	}
	json.NewEncoder(w).Encode(response)
}

// handleHealth 健康检查
func (s *HotkeyServer) handleHealth(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	response := map[string]interface{}{
		"status": "ok",
	}
	json.NewEncoder(w).Encode(response)
}

// handleStatus 状态查询
func (s *HotkeyServer) handleStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	response := map[string]interface{}{
		"status":  "running",
		"version": "1.0.0",
	}
	json.NewEncoder(w).Encode(response)
}




