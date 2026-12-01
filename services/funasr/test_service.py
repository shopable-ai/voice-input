#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
测试 FunASR 服务
"""

import sys
import requests
import time

def test_health(base_url):
    """测试健康检查"""
    print("测试健康检查...")
    try:
        resp = requests.get(f"{base_url}/health")
        print(f"状态码: {resp.status_code}")
        print(f"响应: {resp.json()}")
        return resp.status_code == 200
    except Exception as e:
        print(f"错误: {e}")
        return False

def main():
    base_url = "http://localhost:8765"
    
    if len(sys.argv) > 1:
        base_url = sys.argv[1]
    
    print("=" * 60)
    print("FunASR 服务测试")
    print("=" * 60)
    print(f"服务地址: {base_url}")
    print("")
    
    # 测试健康检查
    if test_health(base_url):
        print("✓ 服务正常运行")
    else:
        print("✗ 服务未运行或异常")
        sys.exit(1)

if __name__ == "__main__":
    main()





