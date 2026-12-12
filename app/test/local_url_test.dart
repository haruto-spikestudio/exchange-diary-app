import 'package:flutter_test/flutter_test.dart';
import 'package:exchange_diary/main.dart';

void main() {
  test('only permits local HTTP hosts', () {
    expect(isLocalUrl('http://127.0.0.1:54321'), isTrue);
    expect(isLocalUrl('http://localhost:54321'), isTrue);
    expect(isLocalUrl('https://example.com'), isFalse);
    expect(isLocalUrl('http://localhost.example.com'), isFalse);
    expect(isLocalUrl('http://example.com@localhost'), isFalse);
  });

  test('private IPv4 is opt-in and limited to a bare HTTP origin', () {
    for (final url in [
      'http://10.0.0.1:54321',
      'http://172.16.0.1:54321',
      'http://172.31.255.254:54321',
      'http://192.168.1.2:54321',
    ]) {
      expect(isLocalUrl(url), isFalse);
      expect(isLocalUrl(url, allowPrivateLan: true), isTrue);
    }
    for (final url in [
      'http://172.15.0.1:54321',
      'http://172.32.0.1:54321',
      'http://169.254.1.1:54321',
      'http://8.8.8.8:54321',
      'http://192.168.1.256:54321',
      'http://192.168.01.2:54321',
      'http://192.168.1.2',
      'http://192.168.1.2:0',
      'http://192.168.1.2:65536',
      'https://192.168.1.2:54321',
      'http://user@192.168.1.2:54321',
      'http://192.168.1.2:54321/path',
      'http://192.168.1.2:54321?q=1',
      'http://192.168.1.2:54321#fragment',
      'http://192.168.1.2.example.com:54321',
    ]) {
      expect(isLocalUrl(url, allowPrivateLan: true), isFalse, reason: url);
    }
  });
}
