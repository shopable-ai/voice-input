# 语音服务的应用信息与密钥

**换机时先保留服务主机上的私有文件。** 百度沿用 `~/.config/voice-input-baidu/credentials.json`。其他服务按用途分别放到 `~/.config/voice-input-speech/`。使用下列网关时，手机只需[受信的网关地址和对应授权](speech-routes.zh-CN.md)，不要把云密钥写入安装包、`EXPO_PUBLIC_*`、网页、仓库、命令参数或日志。

[Android 讯飞直连](ANDROID-XFYUN-DIRECT-PRD.zh-CN.md)由本人在手机上单独配置和授权。直连凭据由当前安装加密保存，换机时须重新录入。下文的服务主机工具不管理手机凭据。

在仓库根目录用 Python 3.11 或以上执行[配置工具](../../services/speech-config/speech_config.py)。以下命令离线运行，既不换取令牌，也不启动网关。

~~~sh
python3 -B services/speech-config/speech_config.py status
python3 -B services/speech-config/speech_config.py status baidu-asr
~~~

“文件就绪”表示文件归属、访问权限和字段格式通过检查。未保存的可选服务不会阻断其他服务。指定单项时，缺少该服务的所有配置会返回非零状态。原有服务进程可能单独注入环境变量，文件检查不验证这些变量、云端权益或识别效果。

## 保留哪些字段

一份文件只放同一应用、同一用途和同一地域的完整一组。下表除百度外均使用上述 `voice-input-speech` 目录。`<地域>` 选 `cn-beijing` 或 `ap-southeast-1`，须与业务空间和密钥一致。

| 服务 | 服务主机上的文件 | 需要保存的字段 |
| --- | --- | --- |
| [百度实时语音识别大模型](../../services/baidu-asr/README.zh-CN.md) | `~/.config/voice-input-baidu/credentials.json` | 语音应用的 API Key → `BAIDU_ASR_API_KEY`，Secret Key → `BAIDU_ASR_SECRET_KEY` |
| [讯飞中英听写 V2.0，04](../../services/xfyun-iat-v2/README.zh-CN.md) | `xfyun-iat-v2.credentials.json` | 同一应用的 AppID、APIKey、APISecret 依次对应 `XFYUN_IAT_APP_ID`、`XFYUN_IAT_API_KEY`、`XFYUN_IAT_API_SECRET` |
| [讯飞 Spark-Audio](XFYUN-SPARK-AUDIO.zh-CN.md) | `xfyun-spark-audio.credentials.json` | 经确认适用于这一服务的 `XFYUN_SPARK_AUDIO_BEARER`，仅填值，省略 `Bearer ` 前缀 |
| [百炼语音识别，05/06](../../services/bailian-asr/README.zh-CN.md) | `bailian-asr.<地域>.credentials.json` | `BAILIAN_WORKSPACE_ID` 和 `DASHSCOPE_API_KEY` |
| [豆包语音识别，07](../../services/doubao-asr/README.zh-CN.md) | `doubao-asr.credentials.json` | `DOUBAO_ASR_API_KEY`。资源 ID `volc.seedasr.sauc.duration` 已由网关指定 |
| [通义 Omni 整段成文，14/15](../../services/omni-composition/README.zh-CN.md) | `omni-composition.<地域>.credentials.json` | `DASHSCOPE_WORKSPACE_ID` 和 `DASHSCOPE_API_KEY`，与 05/06 独立配置 |

- 百度当前模型为 `qianfan-asr-v1`。网关用应用密钥对换取 Access Token，令牌仅在进程内缓存。此流程无需 AppID、云账号 IAM 密钥或手工保存的令牌。见[百度实时识别文档](https://cloud.baidu.com/doc/SPEECH/s/rmwdj6ina)和[本项目的换取逻辑](../../services/baidu-asr/auth.py)。
- [讯飞听写](https://www.xfyun.cn/doc/spark/spark_zh_iat_new.html)使用签名。[Spark-Audio 文档](https://www.xfyun.cn/doc/spark/spark_audio.html)的鉴权章节把 Bearer 所需值称为 APIKEY。核对应用后，从该应用的 [Spark-Audio 服务页](https://console.xfyun.cn/services/spark-audio)取完整的 APIPassword 作为候选令牌，只保存裸值。不要填掩码、拼接听写密钥或复用其他产品的凭据。程序添加 `Bearer ` 前缀，离线检查只确认可读和格式，云端是否接受该令牌须单独验证。
- [通义实时对照，13](../../services/qwen-realtime/README.zh-CN.md)继续在获准调用时隐藏输入对应地域的 DashScope API Key，地域参数为 `beijing` 或 `singapore`，不生成文件。本地 FunASR 无需云密钥。[局域网文字整理网关](../../services/voice-input-text-gateway/README.zh-CN.md)沿用独立钥匙串、令牌摘要和 TLS 配置。

## 安全录入与使用

仅运行需要的那一行。`configure` 在交互终端逐项隐藏输入，校验整组后创建文件。已存在的文件会保留，录入中止或校验失败不会生成半套凭据。百炼的命令以北京为例。

~~~sh
python3 -B services/speech-config/speech_config.py configure baidu-asr
python3 -B services/speech-config/speech_config.py configure xfyun-iat-v2
python3 -B services/speech-config/speech_config.py configure xfyun-spark-audio
python3 -B services/speech-config/speech_config.py configure bailian-asr --region cn-beijing
python3 -B services/speech-config/speech_config.py configure doubao-asr
python3 -B services/speech-config/speech_config.py configure omni-composition --region cn-beijing
~~~

使用已安装对应服务依赖的 Python。`run` 只运行上表列出的固定服务入口，将当前文件的字段传入对应进程。百度网关仍直接读取原文件。若终端已设置所选服务的任一凭据变量，直接用原服务入口，避免把两套来源混在一起。`.env.example` 只列字段，工具不会自动读入项目里的 `.env`。

以下两项使用本地文件做离线预检，分别要求已录入对应凭据。讯飞听写需要该服务的 WebSocket 依赖及指定样音。

~~~sh
python3 -B services/speech-config/speech_config.py run xfyun-iat-probe apps/voice-input-mobile/evidence/xfyun-live-2026-12-24/samples --preflight
python3 -B services/speech-config/speech_config.py run xfyun-spark-audio --check-config
~~~

启动服务时，在 `run` 后写服务目录名，再接其原有参数。例如 `run xfyun-iat-v2 --port 18769`。网关收到录音后可能产生云端用量，须先核对应用权益、访问控制与用户外发授权。百炼按 `--region` 选择文件，Omni 只在显式传入 `--allow-upload <地域>` 时读取密钥。工具不会添加上传、计费或确认参数。

## 应用登记、备份与换钥

- 本机的 `~/.config/voice-input-speech/speech-applications.md` 可记录应用别名、产品、地域、资源类型、核对日期、有效期、验证结果及文件位置。只记可用于辨认应用的信息，避免写入密钥、签名链接、临时令牌和账号登录信息。登记表不参与鉴权。历史余量与授权不能作为新调用的依据。
- 两个私有目录均由服务账户持有，目录权限 `0700`，文件 `0600`。JSON 是受文件权限保护的明文。备份或迁移时使用受信的加密存储，恢复后复查属主与权限，再运行 `status`。仓库只保存说明、工具和无真实值的示例。
- 旧密钥若出现在聊天、截图或日志中，先核对所有调用方并在对应平台安排轮换。轮换时保留受保护的回退副本，移走原文件后再录入新组，复核服务后按计划停用旧密钥。工具不会改动云端应用、重置密钥或开通套餐。
