#!/usr/bin/env python3
"""Exercise relay source filtering and traffic over loopback, without Supabase."""
import asyncio
import argparse
import contextlib
import io
import unittest
from iphone_api_relay import parse_args, private_ipv4, start_relay


class RelayTest(unittest.IsolatedAsyncioTestCase):
    async def test_allow_and_reject(self):
        reached = []

        async def upstream(reader, writer):
            reached.append(True)
            writer.write(await reader.read(100))
            await writer.drain()
            writer.close()
            await writer.wait_closed()

        target = await asyncio.start_server(upstream, '127.0.0.1', 0)
        port = target.sockets[0].getsockname()[1]
        try:
            for allowed, expected in [('127.0.0.1', b'test'), ('127.0.0.2', b'')]:
                server = await start_relay('127.0.0.1', allowed, 0, port)
                try:
                    reader, writer = await asyncio.open_connection(*server.sockets[0].getsockname()[:2])
                    writer.write(b'test')
                    await writer.drain()
                    try:
                        self.assertEqual(await reader.read(100), expected)
                    except ConnectionResetError:
                        self.assertEqual(expected, b'')
                    writer.close()
                    try:
                        await writer.wait_closed()
                    except ConnectionResetError:
                        pass
                finally:
                    server.close()
                    await server.wait_closed()
            self.assertEqual(len(reached), 1)
        finally:
            target.close()
            await target.wait_closed()

    async def test_selected_upstream_only(self):
        reached = []

        async def target(reader, writer, name):
            reached.append(name)
            writer.write(name.encode())
            await writer.drain()
            writer.close()
            await writer.wait_closed()

        first = await asyncio.start_server(lambda r, w: target(r, w, 'first'), '127.0.0.1', 0)
        second = await asyncio.start_server(lambda r, w: target(r, w, 'second'), '127.0.0.1', 0)
        selected = second.sockets[0].getsockname()[1]
        server = await start_relay('127.0.0.1', '127.0.0.1', 0, selected)
        try:
            reader, writer = await asyncio.open_connection(*server.sockets[0].getsockname()[:2])
            self.assertEqual(await reader.read(100), b'second')
            writer.close()
            await writer.wait_closed()
            self.assertEqual(reached, ['second'])
        finally:
            for listener in (server, first, second):
                listener.close()
                await listener.wait_closed()

    def test_upstream_port_is_required_and_validated(self):
        base = ['--bind', '192.168.1.2', '--peer', '192.168.1.3']
        self.assertEqual(parse_args(base + ['--upstream-port', '25001']).upstream_port, 25001)
        for extra in ([], ['--upstream-port', '0'], ['--upstream-port', '65536'],
                      ['--upstream-port', 'bad'], ['--upstream-port', '15432']):
            with self.subTest(extra=extra), contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit):
                    parse_args(base + extra)

    def test_address_validation(self):
        self.assertEqual(private_ipv4('192.168.1.2'), '192.168.1.2')
        for invalid in ['0.0.0.0', '127.0.0.1', '8.8.8.8', '172.32.0.1', '::1']:
            with self.assertRaises(argparse.ArgumentTypeError, msg=invalid):
                private_ipv4(invalid)


if __name__ == '__main__':
    unittest.main()
