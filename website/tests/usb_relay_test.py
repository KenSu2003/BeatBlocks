import importlib.util
import pathlib
import unittest

source = pathlib.Path(__file__).resolve().parents[1] / 'mac-usb' / 'relay.py'
spec = importlib.util.spec_from_file_location('relay', source)
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)


class UsbRelayTest(unittest.TestCase):
    room = b'a' * 64
    frame = b'BBUSB 17 ' + room + b' {"type":"board","events":[]}'

    def test_round_trip_routes_only_real_board_frames_and_preserves_server_ack(self):
        calls = []
        def post(room, payload):
            calls.append((room, payload))
            return 200, b'{"ack":13, "rec":1}'
        self.assertEqual(relay.forward(self.frame, post), b'USBREPLY 17 200 {"ack":13,"rec":1}\n')
        self.assertEqual(calls, [(self.room.decode(), b'{"type":"board","events":[]}')])
        for invalid in (b'Q', self.frame.replace(self.room, b'https://example.com'), self.frame.replace(b'"board"', b'"delete"'), b'BBUSB 17 ' + self.room + b' {'):
            self.assertIsNone(relay.forward(invalid, post))
        self.assertEqual(len(calls), 1)

    def test_failures_and_oversized_replies_cannot_acknowledge_a_board_batch(self):
        for post in (lambda *_: (200, b'not json'), lambda *_: (200, b'{' + b'x' * 900 + b'}'), lambda *_: (302, b'')):
            reply = relay.forward(self.frame, post)
            self.assertIn(reply, (b'USBREPLY 17 0 {}\n', b'USBREPLY 17 302 {}\n'))

if __name__ == '__main__':
    unittest.main()
