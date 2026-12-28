# 语链云海 Android QA 0.1.20-cloudsea.10

此标签对应独立 QA 包 `com.shopable.voiceinput.mobile.cloudseaqa`，Android versionCode 为 29，设备架构为 arm64-v8a。正式版的包名和版本配置保持原样。

## 源码与构建

- `apps/voice-input-mobile` 的 Git 树为 `b5b58daec4ad1b0d1bf3a7f99b1df94943966ec2`，与装机包的构建记录一致。可用 `git rev-parse HEAD:apps/voice-input-mobile` 复核。
- 完整的 `apps` 树为 `1fd84d0495a6379881d587d589299bed2c51fd8f`，包含移动端原生桥调用的 Go 配对客户端。
- 在已配置的 Android QA 环境中，先加载 `apps/voice-input-mobile/scripts/iat-qa.gradle`，再加载本目录的 `init.gradle`。后者指定本次测试的包名、版本和启动器名称。环境配置、签名材料、安装包和实机记录均不随本次提交分发。
- 可选的离线预览比对脚本需要单独提供参考文件。下列组件和布局测试无需这些文件。

## 交互与验收

全屏识别字幕限制为两行，超出时滚动。右上角设备选项覆盖文稿，不挤压语音托盘。启动语音或应用退到后台时，设备选项收起。结束、取消和重新进入都保持收起，直到用户主动再次展开。收起操作保留已选目标和配对关系。

本版在 Android 真机上验证了更新后默认收起、手动展开、重选手机后收起和再次展开保留目标。组件测试覆盖已选电脑、按住、松开、取消和重新进入。可在安装项目依赖后从仓库根目录运行以下命令。

```sh
cd apps/voice-input-mobile
node --test tests/focused-voice-overlap.test.cjs tests/cloudsea-contract.test.cjs tests/cloudsea-labels.test.cjs tests/overlay-layout.test.cjs
```

真机开启麦克风后的长按、松开、取消以及选中在线电脑后的实际投递仍待验证。本标签仅供 QA 使用。
