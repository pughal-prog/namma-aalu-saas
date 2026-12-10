import 'package:flutter_test/flutter_test.dart';
import 'package:namma_core/namma_core.dart';

void main() {
  test('rupees uses Indian grouping', () {
    expect(rupees(19900), '₹199');
    expect(rupees(4980), '₹49.80');
    expect(rupees(12500000), '₹1,25,000');
    expect(rupees(0), '₹0');
  });
}
