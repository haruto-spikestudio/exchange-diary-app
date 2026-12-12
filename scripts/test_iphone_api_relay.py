#!/usr/bin/env python3
"""Exercise relay source filtering and traffic over loopback, without Supabase."""
import asyncio
import argparse
import unittest
from iphone_api_relay import private_ipv4, relay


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
                server = await asyncio.start_server(
                    lambda r, w: relay(r, w, allowed, port), '127.0.0.1', 0,
                )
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

    def test_address_validation(self):
        self.assertEqual(private_ipv4('192.168.1.2'), '192.168.1.2')
        for invalid in ['0.0.0.0', '127.0.0.1', '8.8.8.8', '172.32.0.1', '::1']:
            with self.assertRaises(argparse.ArgumentTypeError, msg=invalid):
                private_ipv4(invalid)


if __name__ == '__main__':
    unittest.main()
