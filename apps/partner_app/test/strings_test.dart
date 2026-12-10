import 'package:flutter_test/flutter_test.dart';
import 'package:namma_aalu_partner/app_state.dart';
import 'package:namma_aalu_partner/strings.dart';

void main() {
  test('falls back to English when a Tamil string is missing', () {
    partnerState.lang = 'en';
    expect(t('accept'), 'Accept');
    partnerState.lang = 'ta';
    expect(t('accept'), 'ஏற்றுக்கொள்');
    expect(t('no-such-key'), 'no-such-key');
  });
}
