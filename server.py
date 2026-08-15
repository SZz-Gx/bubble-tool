#!/usr/bin/env python3
"""工程气泡图 & PDF 标注工具 —— 本地 HTTP 服务器
用法：python server.py [端口]
说明：python 内置 http.server 对 .mjs 返回 text/plain，浏览器会拒绝 ES module，
因此这里显式把 .mjs / .js 映射为 application/javascript。
"""
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.mjs': 'application/javascript',
        '.js': 'application/javascript',
        '.json': 'application/json',
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css',
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        pass  # 保持控制台干净


if __name__ == '__main__':
    print('工程气泡图工具本地服务：http://127.0.0.1:%d/bubble-tool.html' % PORT)
    print('按 Ctrl+C 停止服务。')
    http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
