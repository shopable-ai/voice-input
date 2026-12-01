# 许可证及第三方依赖预审（BLOCKED for incorporation）
仓库元数据不是单文件/模型/分发授权。未执行完整 SBOM、lockfile 传递依赖计数、漏洞扫描、许可证全文逐项审查或正式仓库商业许可决策。任何合并代码前必须补齐。无源码复制发生。
|候选|元数据许可|依赖/构建入口预审|允许下一步|
|---|---|---|---|
|VibeCast|MIT|mac/Package.swift Swift5.9、Sparkle；web/package.json Vite/TS；macOS+浏览器|独立试用；选定 AX helper 后审具体文件/依赖，保留版权/许可|
|Handy|MIT|src-tauri/Cargo.toml+package.json，Rust/Tauri/原生模型|独立试用；输入/ASR adapter 先审 transitive crates、模型条款|
|CapsWriter|MIT|pyproject.toml Python+pypinyin+推理模型|优先独立算法对照，词典/模型另审|
|OpenWhispr|MIT|Electron、移动端多子项目和独立 LICENSE，ASR 模型及 API|先审具体子目录，避免整仓移植|
|PhoneMic|Apache-2.0|pyproject.toml Python/Qt/网络/密码库；另 LICENSE.LGPL.txt|独立 Windows 对照；NOTICE、LGPL 动态/静态链接与分发义务待审|
|QAA|MIT|pyproject.toml Python Flask/Tk/WS/密码，Cloudflare 依赖|独立试用或架构参考，不默认生产 LAN|
|Voltip / OpenLess / Nextype|AGPL-3.0|Rust/Tauri+RN/原生、多个 crate/模型；Nextype Kotlin/Swift/Node relay|独立使用优先；未完成许可决策前不 fork 合并、不复制 AGPL 实现。AGPL 允许商业使用，但分发/修改网络交互可能触发相应源代码提供义务；单独进程并非自动免除全部义务|
|VoiceSync、voice-keyboard、VoiceInput、PhoneDeck|MIT/MIT/Apache-2.0/MIT|低热度，Gradle/Swift/Python 或 Rust/Go/Flutter 等|不引入；VoiceSync 隔离专项实测|
|豆包/Typeless|商业软件|账号/地区/订阅/模型数据条款|仅官方安装及受支持 API；不逆向私有接口、提取 token 或绕过授权|
BiBi Apache-2.0 metadata 及外部接口 Pro 限制参考既有研究；接口授权、免费/付费可用性、服务条款先验。
## 合并前硬门禁
1. 确定具体模块、固定 commit、各 LICENSE/NOTICE、原始版权、模型/词典/字体/二进制和服务条款；不凭 GitHub SPDX 一列批准。
2. 在隔离目录核验 release tag commit、平台、签名/哈希；只运行可信官方下载，拒绝绕过系统安全保护。记录依赖工具链版本、锁文件、直接/传递依赖、平台构建结果、SBOM、漏洞与许可扫描输出（cargo metadata --locked/cargo tree；npm ci/npm ls；pip/uv lock与依赖树；swift package resolve/show-dependencies；Gradle dependencies；按上游实际工具链选择）。
3. 输出逐模块许可证兼容性/NOTICE、分发方式、网络服务是否触发义务、更新策略、许可证变更报警。若依赖不可复现、未知许可证、关键安全漏洞或无法满足义务，拒绝引入。AGPL/GPL 由产品授权人确认分发策略，必要时专业法律审核。
4. 对比 12 个月总成本：首次集成、每次平台升级、上游修复/安全补丁、模型/服务费用、故障排查、迁移/回滚；用实际实验工时和依赖数，不用仓库体积代替。
