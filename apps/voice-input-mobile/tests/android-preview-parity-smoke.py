"""Capture loaded settings states from an installed, isolated Android candidate."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('serial')
    parser.add_argument('package')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if not re.fullmatch(r'com\.shopable\.voiceinput\.mobile\.[a-z0-9]+', args.package):
        parser.error('Use a dedicated, isolated candidate package.')
    args.output.mkdir(parents=True, exist_ok=True)
    command = ['adb', '-s', args.serial]
    xml_path = '/data/local/tmp/' + args.package + '.xml'
    report = {}

    def adb(*parts):
        return subprocess.check_output([*command, *parts], timeout=30)

    def assert_foreground():
        activities = adb('shell', 'dumpsys', 'activity', 'activities').decode()
        if not any(args.package + '/' in line for line in activities.splitlines() if 'topResumedActivity=' in line):
            raise RuntimeError('The isolated candidate must remain in the foreground.')

    def nodes():
        assert_foreground()
        adb('shell', 'uiautomator', 'dump', xml_path)
        root = ET.fromstring(adb('exec-out', 'cat', xml_path))
        return list(root.iter('node'))

    def find(elements, label):
        for node in elements:
            if label not in (node.get('text'), node.get('content-desc'), node.get('resource-id')):
                continue
            left, top, right, bottom = bounds(node)
            if right > left and bottom > top:
                return node
        return None

    def bounds(node):
        return [int(number) for number in re.findall(r'-?\d+', node.get('bounds', ''))]

    def tap(label):
        elements = nodes()
        node = find(elements, label)
        if node is None:
            raise AssertionError(label + ' not found. Inspect the last capture/UI tree.')
        left, top, right, bottom = bounds(node)
        adb('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))

    def capture(name, *labels):
        elements = nodes()
        report[name] = {label: ({'bounds': bounds(node), 'selected': node.get('selected'), 'focused': node.get('focused')}
                                if (node := find(elements, label)) is not None else None) for label in labels}
        (args.output / (name + '.png')).write_bytes(adb('exec-out', 'screencap', '-p'))
        (args.output / 'measurements.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
        print(name, report[name], flush=True)
        return elements

    def back():
        assert_foreground()
        adb('shell', 'input', 'keyevent', '4')
        time.sleep(.4)

    def dismiss_keyboard_and_cancel():
        back()
        cancel = find(nodes(), '取消')
        if cancel is not None:
            tap('取消')

    def scroll_to(label):
        for _ in range(9):
            elements = nodes()
            if find(elements, label) is not None:
                return
            drawer = find(elements, 'settings-drawer')
            if drawer is None:
                break
            left, top, right, bottom = bounds(drawer)
            x = str((left + right) // 2)
            adb('shell', 'input', 'swipe', x, str(bottom - 95), x, str(bottom - 560), '520')
        raise AssertionError(label + ' was not reachable in the drawer.')

    user = adb('shell', 'am', 'get-current-user').decode().strip()
    activity = args.package + '/com.shopable.voiceinput.mobile.MainActivity'
    adb('shell', 'am', 'force-stop', '--user', user, args.package)
    adb('shell', 'am', 'start', '-W', '--user', user, '-n', activity)

    try:
        capture('01-home', '打开设置', '文稿为空', '语音操作区')
        tap('打开设置')
        capture('02-voice', '语音服务', '语音识别服务', '去配置文字整理模型', '麦克风权限', '关闭')
        tap('更改地址')
        capture('03-voice-keyboard', '识别服务地址', '应用地址', '关闭')
        dismiss_keyboard_and_cancel()
        tap('去配置文字整理模型')
        capture('04-model-cross-link', '文字整理', '模型服务', '暂不配置模型服务', '关闭')
        tap('暂不配置模型服务')
        tap('Mac96 本地千问（示例）')
        capture('05-model-unverified', '模型接口地址', '模型 ID', '认证方式', '接口协议', '模型未核验，当前无法传输文字')
        tap('偏好设置')
        capture('06-preferences', '偏好设置', '反馈试听', '界面语言', '关闭')
        tap('电脑连接')
        elements = capture('07-computer-tab', '局域网发现', '尚未配置电脑', '关闭', 'settings-drawer', 'settings-drawer-surface')
        if (drawer := find(elements, 'settings-drawer')) is not None:
            left, top, right, bottom = bounds(drawer)
            adb('shell', 'input', 'tap', str(left + 12), str(bottom - 12))
            capture('08-computer-tab-left-hit', '关闭', 'settings-drawer')
            adb('shell', 'input', 'tap', str(right + 32), str(bottom - 12))
            capture('09-computer-tab-right-hit', '打开设置', '关闭')
        else:
            back()
        tap('打开设置')
        tap('文字整理')
        capture('10-refinement', '快速方案', '独立文本模型服务', '试运行与差异审阅', '关闭')
        scroll_to('选择示例或自行输入')
        tap('选择示例或自行输入')
        scroll_to('术语、口语和原样保留项')
        tap('术语、口语和原样保留项')
        scroll_to('本地试运行')
        tap('本地试运行')
        scroll_to('最终文字预览')
        capture('11-trial', '原文', '本地结果', '最终文字预览', '关闭')
        scroll_to('段落审阅')
        tap('段落审阅')
        capture('12-review-empty', '返回文字整理', '暂无可修复的语音文字', '关闭')
        tap('关闭')
        tap('更多操作')
        tap('电脑连接')
        capture('13-computer-sheet', '局域网发现', '尚未配置电脑', '关闭', 'floating-sheet')
        tap('手动添加')
        capture('14-computer-form', '取消', '关闭')
        dismiss_keyboard_and_cancel()
        capture('15-computer-cancel', '手动添加', '尚未配置电脑')
    finally:
        adb('shell', 'rm', '-f', xml_path)


if __name__ == '__main__':
    main()
