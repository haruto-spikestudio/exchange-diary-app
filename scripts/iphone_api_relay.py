#!/usr/bin/env python3
"""Temporary source-limited TCP relay to a selected loopback port."""
import argparse
import asyncio
import ipaddress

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


def unprivileged_port(value):
    try:
        port = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError('Expected a port from 1024 to 65535') from error
    if not 1024 <= port <= 65535:
        raise argparse.ArgumentTypeError('Expected a port from 1024 to 65535')
    return port


async def relay(reader, writer, allowed_peer, upstream_port):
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


async def start_relay(bind, peer, port, upstream_port):
    return await asyncio.start_server(
        lambda reader, writer: relay(reader, writer, peer, upstream_port), bind, port,
    )


async def main(bind, peer, port, upstream_port):
    server = await start_relay(bind, peer, port, upstream_port)
    async with server:
        print(f'Relay: {bind}:{port} -> 127.0.0.1:{upstream_port}; peer {peer}; Ctrl-C to stop', flush=True)
        await server.serve_forever()


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bind', type=private_ipv4, required=True, help='Mac Wi-Fi IPv4')
    parser.add_argument('--peer', type=private_ipv4, required=True, help='iPhone Wi-Fi IPv4')
    parser.add_argument('--port', type=unprivileged_port, default=15432)
    parser.add_argument('--upstream-port', type=unprivileged_port, required=True,
                        help='Confirmed dedicated Supabase API port on 127.0.0.1')
    args = parser.parse_args(argv)
    if args.bind == args.peer or args.port == args.upstream_port:
        parser.error('Use distinct peer addresses and distinct relay and upstream ports')
    return args


if __name__ == '__main__':
    args = parse_args()
    try:
        asyncio.run(main(args.bind, args.peer, args.port, args.upstream_port))
    except KeyboardInterrupt:
        pass
