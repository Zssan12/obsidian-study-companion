#!/usr/bin/env python3
"""Local HTTP server for Study Companion Web (zero build dependencies)."""
import argparse
import functools
import http.server
import mimetypes
import os
import socketserver
import sys
import webbrowser

mimetypes.add_type('application/javascript', '.mjs')
mimetypes.add_type('application/json', '.json')
mimetypes.add_type('image/svg+xml', '.svg')
mimetypes.add_type('font/woff2', '.woff2')
mimetypes.add_type('font/woff', '.woff')


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.mjs': 'application/javascript; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.ico': 'image/x-icon',
        '.woff': 'font/woff',
        '.woff2': 'font/woff2',
        '.pdf': 'application/pdf',
        '.md': 'text/markdown; charset=utf-8',
        '.txt': 'text/plain; charset=utf-8',
    }

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, format, *args):
        if os.environ.get('STUDY_VERBOSE'):
            super().log_message(format, *args)


class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


def bind_server(host, preferred_port, handler, strict_port=False):
    # source: classroom portable launcher probes up to 20 sequential ports if default port is busy
    max_attempts = 1 if strict_port else 20
    last_err = None
    for offset in range(max_attempts):
        port = preferred_port + offset
        try:
            return ReusableTCPServer((host, port), handler), port
        except OSError as err:
            last_err = err
    raise last_err


def main():
    parser = argparse.ArgumentParser(description='Serve Study Companion Web locally.')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8842)
    parser.add_argument('--strict-port', action='store_true', help='Fail instead of picking next free port.')
    parser.add_argument('--no-open', action='store_true', help='Do not open browser automatically.')
    args = parser.parse_args()

    root = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(QuietHandler, directory=root)
    httpd, actual_port = bind_server(args.host, args.port, handler, args.strict_port)
    with httpd:
        url = f'http://{args.host}:{actual_port}/'
        print(f'Study Companion Web serving {root} at {url}', flush=True)
        if not args.no_open:
            try:
                webbrowser.open(url)
            except Exception:
                pass
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\nStopped.', file=sys.stderr)


if __name__ == '__main__':
    main()
