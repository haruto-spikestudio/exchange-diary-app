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
}
