#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
FunASR HTTP 服务
提供语音识别 REST API 接口
"""

import argparse
import json
import os
import sys
import tempfile
import time
import warnings
from pathlib import Path
from flask import Flask, request, jsonify
from flask_cors import CORS

# 抑制 urllib3 的 OpenSSL 警告（不影响功能）
warnings.filterwarnings("ignore", category=UserWarning, module="urllib3")

# 抑制 ffmpeg 相关提示
os.environ.setdefault("TORCHAUDIO_USE_FFMPEG", "0")

try:
    from funasr import AutoModel
    FUNASR_AVAILABLE = True
except ImportError:
    FUNASR_AVAILABLE = False
    print("警告: FunASR 未安装，请运行: pip install funasr")

app = Flask(__name__)
CORS(app)

# 全局模型实例
models = {}
model_dir = "./models"


def load_model(lang, base_dir):
    """加载指定语言的模型"""
    # 转换为绝对路径
    base_dir = os.path.abspath(base_dir)
    print(f"查找模型，基础目录: {base_dir}")
    
    if lang == "zh":
        # 尝试多个可能的路径
        possible_paths = [
            os.path.join(base_dir, "zh-cn", "damo", "speech_paraformer-large_asr_nat-zh-cn-16k-common-vocab8404-pytorch"),
            os.path.join(base_dir, "zh-cn"),
            os.path.join(base_dir, "zh-cn", "damo", "speech_paraformer-large_asr_nat-zh-cn-16k-common-vocab8404-pytorch", "model.pt"),
        ]
    elif lang == "en":
        possible_paths = [
            os.path.join(base_dir, "en-us", "damo", "speech_paraformer-large_asr_nat-en-16k-common-vocab10020-pytorch"),
            os.path.join(base_dir, "en-us"),
        ]
    else:
        raise ValueError(f"不支持的语言: {lang}")

    # 查找第一个存在的路径
    model_path = None
    for path in possible_paths:
        abs_path = os.path.abspath(path)
        print(f"  检查路径: {abs_path}")
        if os.path.exists(abs_path):
            # 如果是文件，使用父目录
            if os.path.isfile(abs_path):
                model_path = os.path.dirname(abs_path)
            else:
                model_path = abs_path
            
            # 验证模型目录是否包含必要的文件
            if model_path and os.path.isdir(model_path):
                # 检查是否有 model.pt 或 config.yaml
                has_model_file = (
                    os.path.exists(os.path.join(model_path, "model.pt")) or
                    os.path.exists(os.path.join(model_path, "config.yaml")) or
                    os.path.exists(os.path.join(model_path, "configuration.json"))
                )
                if not has_model_file:
                    # 列出目录内容以便调试
                    files = os.listdir(model_path)
                    print(f"  警告: 路径存在但可能不是有效的模型目录 (缺少 model.pt/config.yaml)")
                    print(f"  目录内容: {files}")
                    print(f"  提示: 英文模型可能未完整下载，请检查模型文件或重新下载")
                    # 继续尝试其他路径
                    continue
            
            print(f"  找到模型路径: {model_path}")
            break
    
    if model_path is None:
        error_msg = f"模型路径不存在或模型文件不完整 (语言: {lang})，尝试过的路径:\n"
        for path in possible_paths:
            abs_path = os.path.abspath(path)
            exists = os.path.exists(abs_path)
            error_msg += f"  - {abs_path}"
            if exists:
                if os.path.isdir(abs_path):
                    files = os.listdir(abs_path)
                    error_msg += f" (存在，但缺少必要文件，目录内容: {files[:5]})"
                else:
                    error_msg += f" (存在，但是文件)"
            else:
                error_msg += f" (不存在)"
            error_msg += "\n"
        print(f"错误: {error_msg}")
        print(f"提示: 如果模型目录存在但文件不完整，请:")
        print(f"  1. 检查模型文件是否完整下载")
        print(f"  2. 重新下载模型: python download_models.py")
        print(f"  3. 或从 ModelScope 手动下载模型文件")
        return None

    print(f"正在加载模型: {model_path}...")
    try:
        if FUNASR_AVAILABLE:
            # 使用 FunASR AutoModel
            print(f"  调用 AutoModel(model='{model_path}')...")
            # 抑制 FunASR 的更新检查警告
            with warnings.catch_warnings():
                warnings.filterwarnings("ignore", category=UserWarning)
                # 禁用更新检查
                model = AutoModel(model=model_path, disable_update=True)
            models[lang] = model
            print(f"✓ 模型加载成功: {lang} (路径: {model_path})")
            return model
        else:
            error_msg = f"FunASR 不可用，无法加载模型: {lang}"
            print(f"错误: {error_msg}")
            return None
    except Exception as e:
        import traceback
        error_msg = f"模型加载失败: {lang}, 错误: {e}\n{traceback.format_exc()}"
        print(f"错误: {error_msg}")
        return None


@app.route("/health", methods=["GET"])
def health_check():
    """健康检查接口"""
    status = "ok" if models else "no_models"
    return jsonify({
        "status": status,
        "funasr_available": FUNASR_AVAILABLE,
        "models": list(models.keys()),
        "model_count": len(models),
        "timestamp": time.time()
    })


@app.route("/recognize", methods=["POST"])
def recognize():
    """语音识别接口（文件上传）"""
    temp_path = None
    try:
        # 获取参数
        lang = request.form.get("lang", "zh")
        audio_file = request.files.get("audio")

        if not audio_file:
            return jsonify({"error": "未提供音频文件"}), 400

        # 获取模型
        model = models.get(lang)
        if not model:
            loaded_models = list(models.keys())
            error_msg = f"模型未加载: {lang}"
            if loaded_models:
                error_msg += f" (已加载的模型: {', '.join(loaded_models)})"
            else:
                error_msg += " (没有模型已加载，请检查模型目录和启动日志)"
            return jsonify({"error": error_msg}), 400

        # 保存临时文件
        try:
            temp_file = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
            temp_path = temp_file.name
            temp_file.close()
            
            # 保存音频文件
            audio_file.save(temp_path)
            
            # 检查文件大小（至少要有一些数据）
            file_size = os.path.getsize(temp_path)
            if file_size < 100:  # 至少 100 字节
                return jsonify({"error": "音频文件太小或无效"}), 400
            
        except Exception as e:
            if temp_path and os.path.exists(temp_path):
                try:
                    os.unlink(temp_path)
                except:
                    pass
            return jsonify({"error": f"保存音频文件失败: {str(e)}"}), 500

        try:
            # 识别
            result = model.generate(input=temp_path)

            # 提取文本结果
            if result and len(result) > 0:
                text = result[0].get("text", "")
            else:
                text = ""

            # 返回结果
            return jsonify({
                "text": text,
                "is_final": True,
                "lang": lang
            })
        except Exception as e:
            import traceback
            error_msg = str(e)
            print(f"识别错误: {error_msg}")
            print(traceback.format_exc())
            # 对于 Broken pipe 等网络错误，返回更友好的错误信息
            if "Broken pipe" in error_msg or "Connection" in error_msg:
                return jsonify({"error": "连接中断，请重试"}), 500
            return jsonify({"error": f"识别失败: {error_msg}"}), 500
        finally:
            # 清理临时文件
            if temp_path and os.path.exists(temp_path):
                try:
                    os.unlink(temp_path)
                except Exception as e:
                    print(f"清理临时文件失败: {e}")

    except Exception as e:
        import traceback
        error_msg = str(e)
        print(f"请求处理错误: {error_msg}")
        print(traceback.format_exc())
        # 确保清理临时文件
        if temp_path and os.path.exists(temp_path):
            try:
                os.unlink(temp_path)
            except:
                pass
        return jsonify({"error": f"服务器错误: {error_msg}"}), 500


@app.route("/recognize_stream", methods=["POST"])
def recognize_stream():
    """流式识别接口（分段上传）"""
    temp_path = None
    try:
        lang = request.form.get("lang", "zh")
        is_first = request.form.get("is_first", "false").lower() == "true"
        is_last = request.form.get("is_last", "false").lower() == "true"
        audio_file = request.files.get("audio")

        if not audio_file:
            return jsonify({"error": "未提供音频数据"}), 400

        # 获取模型
        model = models.get(lang)
        if not model:
            loaded_models = list(models.keys())
            error_msg = f"模型未加载: {lang}"
            if loaded_models:
                error_msg += f" (已加载的模型: {', '.join(loaded_models)})"
            else:
                error_msg += " (没有模型已加载，请检查模型目录和启动日志)"
            return jsonify({"error": error_msg}), 400

        # 保存临时文件
        try:
            temp_file = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
            temp_path = temp_file.name
            temp_file.close()
            
            audio_file.save(temp_path)
            
            # 检查文件大小
            file_size = os.path.getsize(temp_path)
            if file_size < 100:
                return jsonify({"error": "音频数据太小或无效"}), 400
            
        except Exception as e:
            if temp_path and os.path.exists(temp_path):
                try:
                    os.unlink(temp_path)
                except:
                    pass
            return jsonify({"error": f"保存音频文件失败: {str(e)}"}), 500

        try:
            # 识别
            result = model.generate(input=temp_path)

            # 提取文本结果
            if result and len(result) > 0:
                text = result[0].get("text", "")
            else:
                text = ""

            # 返回部分结果和最终结果
            return jsonify({
                "partial": text if not is_last else "",
                "text": text if is_last else "",
                "is_final": is_last,
                "lang": lang
            })
        except Exception as e:
            import traceback
            error_msg = str(e)
            print(f"流式识别错误: {error_msg}")
            print(traceback.format_exc())
            if "Broken pipe" in error_msg or "Connection" in error_msg:
                return jsonify({"error": "连接中断，请重试"}), 500
            return jsonify({"error": f"识别失败: {error_msg}"}), 500
        finally:
            # 清理临时文件
            if temp_path and os.path.exists(temp_path):
                try:
                    os.unlink(temp_path)
                except Exception as e:
                    print(f"清理临时文件失败: {e}")

    except Exception as e:
        import traceback
        error_msg = str(e)
        print(f"流式请求处理错误: {error_msg}")
        print(traceback.format_exc())
        if temp_path and os.path.exists(temp_path):
            try:
                os.unlink(temp_path)
            except:
                pass
        return jsonify({"error": f"服务器错误: {error_msg}"}), 500


def main():
    parser = argparse.ArgumentParser(description="FunASR HTTP 服务")
    parser.add_argument("--port", type=int, default=8765, help="服务端口")
    parser.add_argument("--model-dir", default="./models", help="模型目录")
    parser.add_argument("--langs", nargs="+", default=["zh"], help="要加载的语言")
    parser.add_argument("--host", default="0.0.0.0", help="服务地址")
    args = parser.parse_args()

    global model_dir
    # 转换为绝对路径
    model_dir = os.path.abspath(args.model_dir)
    
    # 检查模型目录是否存在
    if not os.path.exists(model_dir):
        print(f"⚠️  警告: 模型目录不存在: {model_dir}")
        print(f"请确保模型目录存在并包含相应的模型文件")
    else:
        print(f"✓ 模型目录存在: {model_dir}")

    print("=" * 60)
    print("FunASR HTTP 服务启动中...")
    print("=" * 60)
    print(f"服务地址: http://{args.host}:{args.port}")
    print(f"模型目录: {model_dir}")
    print(f"FunASR 可用: {FUNASR_AVAILABLE}")
    print("=" * 60)

    # 预加载模型（必须在启动服务前完成）
    if FUNASR_AVAILABLE:
        print("\n开始加载模型...")
        failed_langs = []
        for lang in args.langs:
            try:
                # 使用绝对路径的 model_dir，而不是 args.model_dir
                result = load_model(lang, model_dir)
                if result is None:
                    failed_langs.append(lang)
            except Exception as e:
                import traceback
                print(f"加载模型异常 {lang}: {e}")
                print(traceback.format_exc())
                failed_langs.append(lang)
        
        if failed_langs:
            print(f"\n⚠️  警告: 以下语言模型加载失败: {', '.join(failed_langs)}")
            print(f"已成功加载的模型: {list(models.keys())}")
            if not models:
                print("\n❌ 错误: 没有模型成功加载，服务将无法正常工作")
                print("请检查:")
                print(f"  1. 模型目录是否存在: {model_dir}")
                print(f"  2. 模型文件是否完整")
                print(f"  3. FunASR 是否正确安装")
                sys.exit(1)
        else:
            print(f"\n✓ 所有模型加载成功: {list(models.keys())}")
    else:
        print("跳过模型加载（FunASR 不可用）")
        if not models:
            print("❌ 错误: FunASR 不可用且没有模型已加载")
            sys.exit(1)

    print("=" * 60)
    print("服务已启动，等待请求...")
    if models:
        print(f"✓ 可用模型: {list(models.keys())}")
    else:
        print("⚠️  警告: 没有模型已加载，识别功能将不可用")
    print("=" * 60)

    # 启动服务（模型已加载完成）
    app.run(host=args.host, port=args.port, debug=False, threaded=True)


if __name__ == "__main__":
    main()

