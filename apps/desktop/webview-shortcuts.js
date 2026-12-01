/**
 * WebView 键盘快捷键修复
 * 
 * 解决 webview/webview_go 在 macOS WKWebView 中键盘快捷键失效的问题
 * - Cmd/Ctrl+A: 全选
 * - Cmd/Ctrl+C: 复制
 * - Cmd/Ctrl+V: 粘贴
 * - Cmd/Ctrl+X: 剪切
 * - Cmd/Ctrl+Z: 撤销
 */

(function() {
    'use strict';
    
    // 检测操作系统
    const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
    
    /**
     * 处理全选操作
     */
    function handleSelectAll(e) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        
        const activeEl = document.activeElement;
        
        // 优先处理输入框和文本区域
        if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
            activeEl.select();
            activeEl.setSelectionRange(0, activeEl.value.length);
            return false;
        }
        
        // 处理 vditor 编辑器
        const vditorContainer = document.querySelector('#vditor');
        if (vditorContainer) {
            // 尝试多种方式找到可编辑区域
            const selectors = [
                '.vditor-ir__preview',
                '.vditor-ir',
                '.vditor-sv',
                '.vditor-wysiwyg',
                '[contenteditable="true"]',
                '.vditor-reset'
            ];
            
            let editArea = null;
            for (let selector of selectors) {
                editArea = vditorContainer.querySelector(selector);
                if (editArea) break;
            }
            
            if (editArea) {
                // 方法1: 使用 Selection API
                try {
                    const range = document.createRange();
                    range.selectNodeContents(editArea);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                } catch (err) {
                    console.warn('Selection API 失败，尝试其他方法:', err);
                }
                
                // 方法2: 如果 vditor 有 selectAll 方法，也调用它
                if (window.vditor) {
                    try {
                        // 尝试调用 vditor 的内部方法
                        if (window.vditor.vditor && window.vditor.vditor.ir) {
                            const irElement = window.vditor.vditor.ir.element;
                            if (irElement) {
                                const range = document.createRange();
                                range.selectNodeContents(irElement);
                                const selection = window.getSelection();
                                selection.removeAllRanges();
                                selection.addRange(range);
                            }
                        }
                    } catch (err) {
                        console.warn('vditor 方法调用失败:', err);
                    }
                }
                
                // 方法3: 使用 execCommand（降级方案）
                try {
                    document.execCommand('selectAll', false, null);
                } catch (err) {
                    console.warn('execCommand selectAll 失败:', err);
                }
            } else {
                // 如果找不到编辑区域，选择整个 vditor 容器
                try {
                    const range = document.createRange();
                    range.selectNodeContents(vditorContainer);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                } catch (err) {
                    console.warn('选择 vditor 容器失败:', err);
                }
            }
        } else {
            // 没有 vditor，尝试选择整个文档
            try {
                document.execCommand('selectAll', false, null);
            } catch (err) {
                console.warn('全选失败:', err);
            }
        }
        
        return false;
    }
    
    /**
     * 处理复制操作
     */
    function handleCopy(e) {
        const selection = window.getSelection();
        if (selection && selection.toString()) {
            try {
                // 使用 Clipboard API
                navigator.clipboard.writeText(selection.toString()).catch(function() {
                    // 降级到 execCommand
                    document.execCommand('copy');
                });
            } catch (err) {
                document.execCommand('copy');
            }
        }
    }
    
    /**
     * 设置焦点到 vditor 编辑区域的最末尾
     */
    function focusVditorToEnd() {
        const editArea = document.querySelector('.vditor-ir') || 
                        document.querySelector('.vditor-sv') ||
                        document.querySelector('.vditor-wysiwyg');
        if (editArea) {
            editArea.focus();
            
            // 设置光标到最末尾
            setTimeout(function() {
                try {
                    const range = document.createRange();
                    const selection = window.getSelection();
                    range.selectNodeContents(editArea);
                    range.collapse(false); // false 表示折叠到末尾
                    selection.removeAllRanges();
                    selection.addRange(range);
                } catch (err) {
                    console.warn('设置光标位置失败:', err);
                }
            }, 10);
            
            return true;
        }
        return false;
    }
    
    /**
     * 处理粘贴操作 - 使用系统默认粘贴功能
     */
    function handlePaste(e) {
        // 检查当前焦点元素是否可编辑
        const activeEl = document.activeElement;
        const isVditor = activeEl && activeEl.closest('.vditor');
        const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
        const isEditable = activeEl && activeEl.isContentEditable;
        
        // 如果不在可编辑区域，先设置焦点到 vditor 末尾
        if (!isVditor && !isInput && !isEditable) {
            if (focusVditorToEnd()) {
                // 焦点已设置，让系统默认粘贴功能处理
                // 不阻止默认行为
                return true;
            }
        }
        
        // 如果已经在 vditor 区域，确保有焦点
        if (isVditor) {
            const editArea = document.querySelector('.vditor-ir') || 
                            document.querySelector('.vditor-sv') ||
                            document.querySelector('.vditor-wysiwyg');
            if (editArea) {
                // 检查是否真的在编辑区域内有焦点
                const hasFocus = document.activeElement === editArea || 
                                editArea.contains(document.activeElement) ||
                                editArea.isSameNode(document.activeElement);
                
                if (!hasFocus) {
                    // 如果没有焦点，设置焦点到末尾
                    focusVditorToEnd();
                }
            }
        } else if (isInput) {
            // 对于输入框，确保有焦点并设置光标到末尾
            if (document.activeElement !== activeEl) {
                activeEl.focus();
                // 设置光标到末尾
                const value = activeEl.value || '';
                activeEl.setSelectionRange(value.length, value.length);
            }
        }
        
        // 不阻止默认行为，让系统默认粘贴功能处理
        // 这样可以使用系统原生的粘贴，避免重复插入等问题
        return true;
    }
    
    /**
     * 处理剪切操作
     */
    function handleCut(e) {
        const selection = window.getSelection();
        if (selection && selection.toString()) {
            try {
                navigator.clipboard.writeText(selection.toString()).then(function() {
                    document.execCommand('delete');
                }).catch(function() {
                    document.execCommand('cut');
                });
            } catch (err) {
                document.execCommand('cut');
            }
        }
    }
    
    /**
     * 初始化键盘快捷键支持
     */
    function initWebViewShortcuts() {
        // 监听 paste 事件，确保焦点正确（但不阻止默认行为）
        const handlePasteEvent = function(e) {
            // 不阻止默认行为，让系统处理粘贴
            // 只在粘贴后确保焦点和光标位置正确
            
            const activeEl = document.activeElement;
            const isVditor = activeEl && activeEl.closest('.vditor');
            const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
            const isEditable = activeEl && activeEl.isContentEditable;
            
            // 如果不在可编辑区域，在粘贴后设置焦点到 vditor 末尾
            if (!isVditor && !isInput && !isEditable) {
                // 延迟设置焦点，确保粘贴先完成
                setTimeout(function() {
                    focusVditorToEnd();
                }, 0);
            } else if (isVditor) {
                // 确保 vditor 有焦点（粘贴后）
                const editArea = document.querySelector('.vditor-ir') || 
                                document.querySelector('.vditor-sv') ||
                                document.querySelector('.vditor-wysiwyg');
                if (editArea) {
                    const hasFocus = document.activeElement === editArea || 
                                    editArea.contains(document.activeElement);
                    if (!hasFocus) {
                        setTimeout(function() {
                            focusVditorToEnd();
                        }, 0);
                    }
                }
            }
            // 不调用 preventDefault()，让粘贴正常进行
        };
        
        // 在冒泡阶段监听 paste 事件（不在捕获阶段，避免干扰）
        window.addEventListener('paste', handlePasteEvent, false);
        document.addEventListener('paste', handlePasteEvent, false);
        
        // 处理非粘贴键的快捷键（在捕获阶段）
        const handleKeyDownCapture = function(e) {
            const modKey = e.metaKey || e.ctrlKey;
            if (!modKey) return true;
            
            const key = e.key.toLowerCase();
            
            // 完全跳过粘贴键，不在捕获阶段处理
            if (key === 'v') {
                return true; // 不处理，让系统处理
            }
            
            switch (key) {
                case 'a':
                    // Cmd/Ctrl + A: 全选
                    handleSelectAll(e);
                    return false;
                    
                case 'c':
                    // Cmd/Ctrl + C: 复制
                    handleCopy(e);
                    return true;
                    
                case 'x':
                    // Cmd/Ctrl + X: 剪切
                    handleCut(e);
                    return false;
                    
                case 'z':
                    // Cmd/Ctrl + Z: 撤销（让默认行为处理）
                    return true;
                    
                default:
                    return true;
            }
        };
        
        // 在捕获阶段监听非粘贴键
        window.addEventListener('keydown', handleKeyDownCapture, true);
        document.addEventListener('keydown', handleKeyDownCapture, true);
        
        // 对于粘贴键，完全不在捕获阶段监听，只在冒泡阶段确保不阻止
        const handleKeyDownBubble = function(e) {
            const modKey = e.metaKey || e.ctrlKey;
            if (modKey && e.key.toLowerCase() === 'v') {
                // 在冒泡阶段也不阻止，确保粘贴能正常工作
                return true;
            }
        };
        window.addEventListener('keydown', handleKeyDownBubble, false);
        document.addEventListener('keydown', handleKeyDownBubble, false);
        
        // 也监听 keyup，以防某些情况下 keydown 被拦截
        const handleKeyUp = function(e) {
            const modKey = e.metaKey || e.ctrlKey;
            if (modKey && e.key.toLowerCase() === 'a') {
                // 如果 keydown 没生效，在 keyup 时再试一次
                const selection = window.getSelection();
                if (!selection || !selection.toString() || selection.toString().length === 0) {
                    handleSelectAll(e);
                }
            }
        };
        
        window.addEventListener('keyup', handleKeyUp, true);
        document.addEventListener('keyup', handleKeyUp, true);
    }
    
    // 页面加载完成后初始化
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initWebViewShortcuts);
    } else {
        // DOM 已经加载完成
        initWebViewShortcuts();
    }
    
})();

