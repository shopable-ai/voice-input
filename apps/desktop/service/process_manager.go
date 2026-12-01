package service

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

// PythonServiceManager Python 服务管理器
type PythonServiceManager struct {
	cmd        *exec.Cmd
	port       int
	pythonPath string
	scriptPath string
	modelDir   string
}

// NewPythonServiceManager 创建 Python 服务管理器
func NewPythonServiceManager(port int, modelDir string) *PythonServiceManager {
	return &PythonServiceManager{
		port:     port,
		modelDir: modelDir,
	}
}

// Start 启动 Python 服务
func (m *PythonServiceManager) Start() error {
	// 检测 Python 路径
	pythonPath, err := m.detectPython()
	if err != nil {
		return fmt.Errorf("无法找到 Python: %v", err)
	}
	m.pythonPath = pythonPath

	// 获取脚本路径
	scriptPath, err := m.getScriptPath()
	if err != nil {
		return err
	}
	m.scriptPath = scriptPath

	// 将模型目录转换为绝对路径
	absModelDir, err := filepath.Abs(m.modelDir)
	if err != nil {
		log.Printf("警告: 无法获取模型目录绝对路径: %v，使用原始路径", err)
		absModelDir = m.modelDir
	}

	log.Printf("启动 FunASR 服务...")
	log.Printf("Python: %s", m.pythonPath)
	log.Printf("脚本: %s", m.scriptPath)
	log.Printf("端口: %d", m.port)
	log.Printf("模型目录: %s (绝对路径: %s)", m.modelDir, absModelDir)

	// 启动 Python 服务
	m.cmd = exec.Command(
		m.pythonPath,
		m.scriptPath,
		"--port", fmt.Sprintf("%d", m.port),
		"--model-dir", absModelDir,
		"--langs", "zh", "en",
	)

	// 重定向输出
	m.cmd.Stdout = os.Stdout
	m.cmd.Stderr = os.Stderr

	if err := m.cmd.Start(); err != nil {
		return fmt.Errorf("启动 Python 服务失败: %v", err)
	}

	// 等待服务就绪
	if err := m.waitForReady(); err != nil {
		m.Stop()
		return err
	}

	log.Printf("FunASR 服务启动成功")
	return nil
}

// Stop 停止 Python 服务
func (m *PythonServiceManager) Stop() error {
	if m.cmd == nil || m.cmd.Process == nil {
		return nil
	}

	log.Printf("停止 FunASR 服务...")

	// 发送终止信号
	if err := m.cmd.Process.Kill(); err != nil {
		return err
	}

	// 等待进程结束
	_ = m.cmd.Wait()

	log.Printf("FunASR 服务已停止")
	return nil
}

// detectPython 检测 Python 路径
func (m *PythonServiceManager) detectPython() (string, error) {
	// 可能的 Python 命令
	pythonCmds := []string{"python3", "python"}

	for _, cmd := range pythonCmds {
		path, err := exec.LookPath(cmd)
		if err == nil {
			return path, nil
		}
	}

	return "", fmt.Errorf("未找到 Python")
}

// getScriptPath 获取脚本路径
func (m *PythonServiceManager) getScriptPath() (string, error) {
	// 发布包继续使用 python-service，源码检出使用 services/funasr。
	packagedScript := filepath.Join("python-service", "server.py")
	sourceScript := filepath.Join("..", "..", "services", "funasr", "server.py")
	var candidates []string
	if exePath, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exePath)
		candidates = append(candidates, filepath.Join(exeDir, packagedScript), filepath.Join(exeDir, sourceScript))
	}
	candidates = append(candidates, packagedScript, sourceScript)

	for _, path := range candidates {
		if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() {
			return path, nil
		}
	}
	return "", fmt.Errorf("Python 脚本不存在，已检查: %v", candidates)
}

// waitForReady 等待服务就绪
func (m *PythonServiceManager) waitForReady() error {
	maxRetries := 60 // 增加重试次数，因为模型加载可能需要更长时间
	retryInterval := 1 * time.Second
	url := fmt.Sprintf("http://localhost:%d/health", m.port)

	log.Printf("等待 FunASR 服务就绪...")

	for i := 0; i < maxRetries; i++ {
		resp, err := http.Get(url)
		if err == nil {
			defer resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				// 检查响应体，确认模型已加载
				var healthResp struct {
					Status    string   `json:"status"`
					Models    []string `json:"models"`
					ModelCount int     `json:"model_count"`
				}
				if body, err := io.ReadAll(resp.Body); err == nil {
					if err := json.Unmarshal(body, &healthResp); err == nil {
						if healthResp.ModelCount > 0 {
							log.Printf("FunASR 服务就绪，已加载模型: %v", healthResp.Models)
							return nil
						} else {
							log.Printf("服务已启动但模型未加载，继续等待...")
						}
					}
				}
			}
		}

		time.Sleep(retryInterval)
		
		if i%5 == 0 {
			log.Printf("等待服务就绪... (%d/%d)", i, maxRetries)
		}
	}

	return fmt.Errorf("服务启动超时或模型加载失败")
}

// IsWindows 判断是否为 Windows 系统
func IsWindows() bool {
	return runtime.GOOS == "windows"
}

