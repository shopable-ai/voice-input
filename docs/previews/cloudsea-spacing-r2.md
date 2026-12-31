# 云海交互预览 R2（已认可布局基线）

- 保存用户认可的 R2 HTML 差分；采用原始 QA6 HTML SHA-256 `79d596ade7a939d8bfd992e8827d4c18acd5c70b4f34517298119716400adbba`，R2 SHA-256 `22442d89f647d5e30c389c228698a1a485876702263adcf5f23965523ea82772`。
- 半屏390×844左、右标签近远中心间距约37→59px；托盘位置和尺寸不变，五种视口55/55手势、零碰撞/页面错误。见本目录R2两个JSON。
- R2当时的配套JS在原QA6副本中仅把 tier 计算从 Aurora 扩展至 Cloud：`const lake = e && (phone.classList.contains('aurora') || phone.classList.contains('cloud'));`。后续本地交互代码可能另有修改，勿盲覆盖或重复套补丁。
- 原预览目录有未审核/私有资产和本地专用文件，不强制公开提交；本差分仅用于有合法原件的环境。不是独立网站或正式 App 真机验收。
