"""Forward the paired ESP32's BeatBlocks room traffic through this Mac."""
import http.client
import json
import os
import plistlib
import re
import select
import subprocess
import sys
import termios
import time
import tty

API_HOST = 'beatblocks-playground.homerclare.chatgpt.site'
FRAME = re.compile(rb'BBUSB ([1-9][0-9]{0,9}) ([0-9a-f]{64}) (\{.*\})')


def paired_port(serial):
    roots = plistlib.loads(subprocess.check_output(['/usr/sbin/ioreg', '-a', '-l', '-r', '-c', 'IOUSBHostDevice']))
    def port(node, paired=False):
        if 'idVendor' in node and 'USB Serial Number' in node:
            paired = (node['idVendor'], node.get('idProduct'), node['USB Serial Number']) == (0x303a, 0x1001, serial)
        path = node.get('IOCalloutDevice', '')
        if paired and path.startswith('/dev/cu.usbmodem'):
            return path
        for child in node.get('IORegistryEntryChildren', ()):
            result = port(child, paired)
            if result:
                return result
    for root in roots:
        result = port(root)
        if result:
            return result
    return None


class RoomConnection:
    def __init__(self):
        self.connection = http.client.HTTPSConnection(API_HOST, timeout=3)

    def post(self, room, payload):
        try:
            self.connection.request('POST', '/api/sessions/' + room, payload, {'Content-Type': 'application/json'})
            response = self.connection.getresponse()
            body = response.read(768)
            if len(body) >= 768:
                self.connection.close()
            return response.status, body
        except (OSError, http.client.HTTPException):
            self.connection.close()
            return 0, b''


def forward(line, post):
    match = FRAME.fullmatch(line) if len(line) < 5200 else None
    if not match:
        return None
    sequence, room, payload = match.groups()
    try:
        packet = json.loads(payload)
        if not isinstance(packet, dict) or packet.get('type') != 'board':
            return None
    except (ValueError, UnicodeError):
        return None
    code, data = post(room.decode('ascii'), payload)
    reply = b'{}'
    if code == 200:
        try:
            obj = json.loads(data) if len(data) < 768 else None
            if not isinstance(obj, dict):
                raise ValueError()
            reply = json.dumps(obj, separators=(',', ':'), allow_nan=False).encode('ascii')
            if len(reply) >= 768:
                raise ValueError()
        except (ValueError, UnicodeError):
            code, reply = 0, b'{}'
    return b'USBREPLY %s %d %s\n' % (sequence, code, reply)


def send(fd, data):
    while data:
        if not select.select([], [fd], [], 1)[1]:
            raise OSError('Serial write timeout')
        try:
            data = data[os.write(fd, data):]
        except BlockingIOError:
            continue


def serve(fd):
    tty.setraw(fd)
    config = termios.tcgetattr(fd)
    config[2] = (config[2] | termios.CLOCAL | termios.CREAD) & ~termios.HUPCL
    config[4] = config[5] = termios.B115200
    termios.tcsetattr(fd, termios.TCSANOW, config)
    room = RoomConnection()
    pending = b''
    next_hello = 0
    while True:
        now = time.monotonic()
        if now >= next_hello:
            send(fd, b'USBNET %d\nNET?\n' % int(time.time() * 1000))
            next_hello = now + 1.5
        ready = select.select([fd, sys.stdin.fileno()], [], [], max(0, next_hello - now))[0]
        if sys.stdin.fileno() in ready:
            return
        if fd not in ready:
            continue
        chunk = os.read(fd, 8192)
        if not chunk:
            return
        lines = (pending + chunk).split(b'\n')
        pending = lines.pop()
        if len(pending) > 8192:
            pending = b''
        for line in lines:
            if line.startswith(b'NET room online via USB HTTP=200 '):
                print('confirmed', flush=True)
                continue
            reply = forward(line.rstrip(b'\r'), room.post)
            if reply:
                send(fd, reply)
                print('ok' if reply.split(b' ', 3)[2] == b'200' else 'offline', flush=True)


if __name__ == '__main__':
    path = paired_port(sys.argv[1])
    if path:
        handle = os.open(path, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        try:
            serve(handle)
        finally:
            os.close(handle)
