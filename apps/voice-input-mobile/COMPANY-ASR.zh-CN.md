# 在 SO 公司局域网使用「话就绪」

## 员工操作

1. 连接 SO 公司局域网，在「话就绪」左上角打开 **设置 → 语音服务**。
2. 点击 **自动查找**。找到一个服务时会填入地址草稿。找到多个时，按公司 IT 提供的名称和地址核对。找不到或查找不可用时，向公司 IT 索取完整的 WSS 或 HTTPS /recognize 地址，填进 **识别服务地址**。如果页面已有保存的地址，先点击 **更改地址**。
3. 核对服务地址，点击 **应用地址**，再开启 **授权此识别服务**。更换地址后需要重新开启服务授权。首次使用需要授权麦克风。流式 WSS 服务使用中文识别。
4. 回到主界面，按住说一小段非敏感文字，松手后在本地文稿检查识别结果。

## 公司 IT 发布服务

先准备可从员工终端访问的识别网关，使用终端信任的 TLS 证书和与证书匹配的内网域名。网关应提供与「话就绪」兼容的 WSS 流式识别，或兼容的 HTTPS /recognize 接口。网页使用跨域 HTTPS /recognize 时，网关需要允许「话就绪」网页的实际来源。

自动查找还需要在识别网关同个 TLS 源（WSS 使用对应的 HTTPS 源）提供无需凭据的 GET `/voice-input/asr-health.json`。应实时核对识别后端已就绪，返回 application/json 和 Cache-Control: no-store。下例的 endpoint 必须是网关实际开放的识别地址，并与目录或公告地址一致。网页跨源查询时，请在健康响应中允许实际网页来源。

    { "version": 1, "service": "voice-input-asr", "ready": true, "name": "SO 语音识别", "endpoint": "wss://voice.so.example/asr" }

开麦前，流式服务复用完成握手的连接。整段服务使用上述健康接口检查就绪。整段旧服务未发布健康接口时，应用会向原 /recognize 地址发送无音频的 HEAD 请求检查可达性。允许该请求返回成功，或为仅支持 POST 的端点返回 405。网页需要健康接口或旧端点的 HEAD 响应允许网页来源。健康接口应以明确失败报告后端不可用。

### macOS 上运行 React 网页

在连入该网络的 Mac 上，从本目录运行 npm run web。网页通过本机 Web 服务查找已经发布的 Bonjour 服务。IT 可以在接入同一网络的 Mac 上用以下命令验证发布，将示例名称、端口与地址换成真实配置。命令运行期间保留公告，长期部署应由服务的部署流程管理公告。

    dns-sd -R 'SO 语音识别' _voice-asr._tcp local. 443 'endpoint=wss://voice.so.example/asr'

服务类型为 `_voice-asr._tcp.local.`。TXT 记录的 endpoint 值填写完整的识别网关地址。公告名称用于员工选择，应用核对健康接口后按 endpoint 填入网关地址。开发 Web 使用桥接服务所在 Mac 的 Bonjour。Android 12 及以上的安装包通过当前 Wi-Fi 使用原生服务发现。

### 公司托管网页或 React Native 安装包

公司托管网页可在网页同源部署 `/voice-input/asr-discovery.json`，适用于局域网分段或 Bonjour 不可用的场景。React Native 安装包可以在构建时通过 `EXPO_PUBLIC_VOICE_ASR_DISCOVERY_URL` 指定 HTTPS 服务目录地址。响应使用 application/json，建议设置 Cache-Control: no-store。目录最多含 16 个服务，示例域名需替换为实际地址。可发布空的 services 数组表示当前没有候选服务。

    {
      "version": 1,
      "services": [
        { "name": "SO 语音识别", "endpoint": "wss://voice.so.example/asr" },
        { "name": "SO 语音识别备用", "endpoint": "https://backup.so.example/recognize" }
      ]
    }

### 已知固定端口的开发部署

在授权的开发网络构建应用或启动 Expo Web 时，设置 `EXPO_PUBLIC_VOICE_ASR_LAN_PORT` 为识别网关对客户端实际开放的固定 TLS 端口。设置 `EXPO_PUBLIC_VOICE_ASR_LAN_HOSTS` 为逗号分隔的证书匹配域名或私网 IPv4，最多 8 个。应用只向这些地址查询同一个健康接口，并与目录及 Bonjour 结果合并去重。Android 仅在当前连接类型为 Wi-Fi 时探测。现有 FunASR 的 18767 是 Mac 回环上游，需由独立 TLS 网关转发。隔离验收网关可用 `tests/android-recovery/wss_origin.py --help` 查看固定端口、客户端 IP 白名单和测试来源参数。此处的配置只包含服务器地址，凭据单独管理。

[设置自动查找 UI 验收](../../docs/mobile-settings-overlay-acceptance.zh-CN.md#语音服务自动查找产品目标)

## 可转发给公司 IT 的提示词

> 我想在 SO 公司局域网使用「话就绪」。请提供我们获准使用的语音识别服务名称、完整的 WSS 或 HTTPS /recognize 地址、支持的识别语言和接入条件。请确认员工终端可以解析该域名并信任其 TLS 证书，并告知录音处理和保留规则。若要启用「自动查找」，请在同一网络发布兼容的 Bonjour 公告，或在公司版网页部署识别服务目录。配置完成后，请用一段非敏感录音验证识别结果能写入「话就绪」的本地文稿。
