"""Case identities and visual checks taken from the settings and focused input contracts."""

PLATFORMS = {"expo-web": "formal-web", "android": "android-device", "ios": "ios-device"}
CONTRACT_FILES = (
    "docs/mobile-settings-overlay-acceptance.zh-CN.md",
    "docs/voice-input-ui-acceptance.md",
    "docs/android-usb-update-acceptance.zh-CN.md",
    "docs/mac4g-voice-input-test.zh-CN.md",
    "packages/voice-input-core/gesture.js",
)

# Individual observations are confirmed by the independent reviewer from the raw evidence.
# Numeric and text comparisons run separately in verify.py.
CASES = {
    "settings-entry": ("E01/E02", "visible", "语音服务默认|唯一选中页签|切页回首|退出回实际入口|首页无历史入口或新增录音控件"),
    "settings-speech": ("MIC-N1/N2、VS01/VS02", "visible", "麦克风与 ASR 独立授权|拒绝与恢复|地址保存后重新授权|设置内恢复或放弃原音"),
    "settings-preferences": ("PF01", "visible", "界面语言与识别语言独立|方向文字、声音、震动分别保存|冷启读回"),
    "settings-computers": ("PC10/PC11", "visible", "两入口查找、手填与配对|六位码和前导零|退出回焦|状态、刷新与设备身份对应|取消保留原配对"),
    "settings-original": ("VT01/TX01", "visible", "默认原样且免模型|有语境的已确认词条命中|数字、否定与路径保留|关闭或删除后重新试验"),
    "settings-review": ("VT06/TX02", "visible", "取消与保留原文|仅采用授权原段|成对引文与跨行 LF 保留|编辑冲突拒绝并可复制原文|对照与旧回执对账"),
    "sidebar-authorized": ("S01 已授权语音", "short", "末项白面收口|左下底色不透底|边界与触点原图"),
    "sidebar-paired": ("S01 单台已配对", "short", "末项白面收口|左下底色不透底|边界与触点原图"),
    "sidebar-unpaired": ("S01 未配对", "short", "末项白面收口|左下底色不透底|边界与触点原图"),
    "sidebar-long": ("S02", "long", "首末项和操作可达|切页复位|滚到底白面收口"),
    "settings-keyboard": ("S03", "visible", "横屏与窄屏|长地址和设备名|键盘内提交与取消可达|触区、退出与回焦"),
    "computer-sheet": ("S04", "sheet", "更多操作与故障入口|未配对、在线和离线短态|长列表内滚|键盘上缘及末项|上方遮罩关闭|取消回焦与零文字投递"),
    "settings-reading-order": ("S05/C06", "review", "默认与紧凑大字档|实际朗读与正反向焦点|错误与状态朗读一次|关闭回实际入口"),
    "settings-keyboard-order": ("TX08/S03", "visible", "正反向 Tab 留在当前模态|关闭和 Escape 回入口|错误及状态可达"),
    "shared-overlay": ("S06", "visible", "关闭菜单与取消放弃|原音保留和回焦|冷启保留基线且零补发"),
    "ar01": ("AR01/VT02–04", "grant", "核验、配置保存与授权分别可见|确认写明发送范围与撤回|打开、取消、冷启及部署切换逐次对账"),
    "ar02-hold": ("AR02 手柄松手", "positive", "全程录屏核对字幕、锁定手势格式与零额外动作|唯一原字段|ASR、千问和接收器各自身份"),
    "ar02-accessible": ("AR02 键盘或读屏启停", "positive", "全程录屏核对无障碍启停、锁定格式与零额外动作|唯一原字段|真实 ASR 与千问"),
    "ar03": ("AR03", "fidelity", "保真、错词、口误、混语及歧义的逐段用例|保护字段的源与结果位置|保留原始 ASR"),
    "ar04": ("AR04", "fallback", "故障分支可核实且电脑仍可达|超时观察覆盖迟到回包|冷、热量测及模型是否驻留"),
    "ar05-interrupt": ("AR05 取消/后台", "interrupt", "上滑取消|实际前后台和恢复提示|下一段不被旧结果覆盖"),
    "ar05-order": ("AR05 去重/顺序", "sequence", "并行连录|重复的实际内容有独立段 ID|终帧及模型回包重放的次序"),
    "ar05-native-limit": ("AR05 Android 到限", "limit", "实体按住达到采集上限|设置内存在对应可恢复原音"),
    "ar06-target": ("AR06/C11", "invalid", "失焦、移光标和只读|断线恢复和接收器重启|失证只查询原电脑的原 ID"),
    "ar06-lf-undo": ("AR06/C08/C09", "undo", "独立 LF|可验证的原范围撤销|拒绝失焦和范围已改的撤销"),
    "c12-notes": ("C12.3 备忘录正文", "notes", "原配对及正常松手/点停两轮|独立测试笔记正文|对照笔记、手机文稿、OpenDesk 面板零变化"),
    "mac4g-dispatch-race": ("M4G05–07", "race", "Mac4g 真实编辑器的最后派发边界|语音、LF 与撤销的改稿、移光标和切焦反例|无注入正例另有同笔证明"),
    "mic-silence": ("实体麦静默", "silence", "实际麦克风且无主动口述|同次音轨及停录后的轨道状态|首次试跑及各故障的真实状态"),
}

# A grouped case still needs a separately identified trace and outcome for every scenario.
SCENARIOS = {
    "settings-entry": "gear|speech-error|more-menu|switch-tabs|exit-focus|no-extra-home-controls",
    "settings-speech": "mic-deny|mic-recover|mic-revoke|save-asr-address|asr-consent|retry-audio|discard-audio",
    "settings-preferences": "languages|directions|sound|haptics|cold-start",
    "settings-computers": "sidebar-entry|sheet-entry|discover|manual-code|wrong-code|refresh|edit|cancel|delete-confirmation",
    "settings-original": "default-original|match|wrong-context|disable|delete",
    "settings-review": "cancel|keep|adopt-one-segment|adjacent-quotes|across-lf|edited-draft-conflict",
    "sidebar-authorized": "default|compact",
    "sidebar-paired": "default|compact",
    "sidebar-unpaired": "default|compact",
    "sidebar-long": "default|compact|switch-page",
    "settings-keyboard": "landscape|compact-large-text|keyboard-open|keyboard-dismiss|exit-focus",
    "computer-sheet": "unpaired|online|offline|long-list|real-keyboard|fault-entry|cancel|exit-focus",
    "settings-reading-order": "default|compact-large-text|sidebar|bottom-sheet|error-recovery",
    "settings-keyboard-order": "tab|reverse-tab|escape|error-focus",
    "shared-overlay": "more-menu|discard-cancel|return-foreground|cold-start",
    "ar01": "save|verify|cancel-enable|enable|cold-start|disable|switch-in-flight|try-once",
    "ar02-hold": "hold-release|locked-format",
    "ar02-accessible": "accessible-start-stop|locked-format",
    "ar03": "keep|term|self-correction|mixed-language|ambiguous|number|negation|code|path|format",
    "ar04": "disabled|model-down|model-network|gateway-error|invalid-reply|timeout|late|revoked|switch-deployment|cold|warm",
    "ar05-interrupt": "swipe|background|new-take",
    "ar05-order": "overlap|replay-final|replay-model|same-words-new-take",
    "ar05-native-limit": "physical-duration|mic-release|recover-audio",
    "ar06-target": "focus|caret|read-only|disconnected|restart|lost-proof",
    "ar06-lf-undo": "independent-lf|restore-original-selection|keep-lf|refuse-focus|refuse-changed-range",
    "c12-notes": "folded-caret-hold|selected-range-stop|independent-note|phone-and-panel-unchanged",
    "mac4g-dispatch-race": "voice|newline|undo|unmodified-positive",
    "mic-silence": "real-microphone|silence|release",
}


def required_cases(platform):
    if platform == "mac4g":
        return {case: CASES[case] for case in ("c12-notes", "mac4g-dispatch-race")}
    omitted = {"mac4g-dispatch-race", "c12-notes"}
    if platform != "android":
        omitted.add("ar05-native-limit")
    if platform == "expo-web":
        omitted.add("settings-reading-order")
    return {case: spec for case, spec in CASES.items() if case not in omitted}


def evidence_roles(kind):
    if kind in {"positive", "notes", "undo", "invalid", "fidelity", "fallback", "sequence", "race"}:
        return ("phone_before", "phone_after", "target_before", "target_after", "trace", "recording")
    if kind in {"review", "interrupt", "limit", "silence", "sheet", "visible", "supplement"}:
        return ("phone_before", "phone_after", "trace", "recording")
    return ("phone_before", "phone_after", "trace")


def supplemental_cases(root, platform):
    """Retain the applicable contract rows outside the specialized recomputations."""
    import re

    output = {}
    settings, focused = (root / file for file in CONTRACT_FILES[:2])
    for prefix, source in (('settings', settings), ('ui', focused)):
        section = ''
        for line in source.read_text(encoding='utf-8').splitlines():
            if line.startswith('#'):
                section = line.strip('# ')
            if not line.startswith('| '):
                continue
            cells = re.split(r'(?<!\\)\|', line)[1:-1]
            if len(cells) < 3:
                continue
            title = cells[0].strip()
            match = re.match(r'([A-Z]+\d+(?:\.\d+)?)(?=\s)', title)
            if not match:
                continue
            key = match[1]
            if prefix == 'settings':
                if section in {'实测记录与当前签核', '现有归档与待交付取证'} or not settings_row(platform, key, section):
                    continue
                if key in {'S01', 'S02', 'S03', 'S04', 'S05', 'S06'}:
                    continue
            elif not ui_row(platform, key, section, title):
                continue
            id = f'{prefix}/{key}'
            if id in output:
                id += f'/{len(output) + 1}'
            output[id] = (title, 'supplement', ' ｜ '.join(cell.strip() for cell in cells[1:] if cell.strip()))
    if platform != 'mac4g':
        for id, title in (
            ('settings/pc10', 'PC10 已配置电脑原位编辑、刷新、取消与确认删除'),
            ('settings/pc11', 'PC11 两入口的发现抽屉、候选预填、故障恢复与回焦'),
            ('ui/pairing', '真实六位码、认证设备去重、改址、撤权与复配'),
            ('ui/p0-review', 'P0 独立需求和实现评分及 BF-15 真机取证'),
        ):
            output[id] = (title, 'supplement', title + '。逐项用对应合同的原前置、通过线及证据口径签核。')
    return output


def settings_row(platform, key, section):
    if platform == 'mac4g' or key.startswith(('RP', 'PW', 'TM')) or '单文件原型' in section:
        return False
    if key in {'TX03', 'TX04', 'TX05', 'TX06', 'TX09', 'TX10'}:
        return False
    if key in {'PC03', 'TX08'}:
        return platform == 'expo-web'
    if key in {'TX02', 'ASR01'}:
        return platform == 'android'
    return key.startswith(('E', 'MIC', 'VS', 'PF', 'TX', 'VT', 'PC', 'ASR', 'S'))


def ui_row(platform, key, section, title):
    if platform == 'mac4g':
        return key.startswith(('M4G', 'CX', 'CP', 'C12.'))
    if key.startswith(('M4G', 'CX', 'CP', 'AR')) or key in {'C12.3', 'G05'}:
        return False
    if key in {'C06', 'SF04', 'G12'}:
        return platform in {'android', 'ios'}
    if key.startswith('C12.'):
        return platform == 'android'
    if section == '连接状态原生回归':
        return platform in {'android', 'ios'}
    return key.startswith(('CS', 'C', 'NL', 'SF', 'G', 'ASR')) or 'P0' in title
