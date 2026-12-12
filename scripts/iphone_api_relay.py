#!/usr/bin/env python3
"""Temporary, source-limited relay to the local Supabase API only."""
import argparse
import asyncio
import ipaddress

API_PORT = 54321
PRIVATE_NETWORKS = tuple(ipaddress.ip_network(cidr) for cidr in (
    '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16',
))


def private_ipv4(value):
    try:
        address = ipaddress.IPv4Address(value)
    except ipaddress.AddressValueError as error:
        raise argparse.ArgumentTypeError('Expected an RFC 1918 IPv4 address') from error
    if not any(address in network for network in PRIVATE_NETWORKS):
        raise argparse.ArgumentTypeError('Expected an RFC 1918 IPv4 address')
    return str(address)


async def relay(reader, writer, allowed_peer, upstream_port=API_PORT):
    peer = writer.get_extra_info('peername')
    if not peer or peer[0] != allowed_peer:
        writer.close()
        await writer.wait_closed()
        return
    upstream = None
    try:
        remote_reader, upstream = await asyncio.open_connection('127.0.0.1', upstream_port)

        async def copy(source, destination):
            while data := await source.read(65536):
                destination.write(data)
                await destination.drain()
            if destination.can_write_eof():
                destination.write_eof()

        await asyncio.gather(copy(reader, upstream), copy(remote_reader, writer))
    except (ConnectionError, OSError):
        pass
    finally:
        writer.close()
        if upstream is not None:
            upstream.close()
        await writer.wait_closed()
        if upstream is not None:
            await upstream.wait_closed()


async def main(bind, peer, port):
    server = await asyncio.start_server(
        lambda reader, writer: relay(reader, writer, peer), bind, port,
    )
    async with server:
        print(f'Relay: {bind}:{port} -> 127.0.0.1:{API_PORT}; peer {peer}; Ctrl-C to stop', flush=True)
        await server.serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bind', type=private_ipv4, required=True, help='Mac Wi-Fi IPv4')
    parser.add_argument('--peer', type=private_ipv4, required=True, help='iPhone Wi-Fi IPv4')
    parser.add_argument('--port', type=int, default=15432)
    args = parser.parse_args()
    if args.bind == args.peer or not 1024 <= args.port <= 65535 or args.port == API_PORT:
        parser.error('Use distinct addresses and an unprivileged relay port other than 54321')
    try:
        asyncio.run(main(args.bind, args.peer, args.port))
    except KeyboardInterrupt:
        pass
