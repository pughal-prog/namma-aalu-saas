import 'package:flutter/material.dart';

import 'brand.dart';

class StatusChip extends StatelessWidget {
  const StatusChip(this.status, {super.key, this.label});
  final String status;
  final String? label;

  static const _colors = <String, Color>{
    'SEARCHING': Color(0xFFB45309),
    'ASSIGNED': Color(0xFF0369A1),
    'ARRIVED': Color(0xFF0369A1),
    'IN_PROGRESS': Color(0xFF4338CA),
    'COMPLETED': Color(0xFF6D28D9),
    'PAID': Color(0xFF047857),
    'CANCELLED': Color(0xFF57534E),
    'UNFULFILLED': Color(0xFFB91C1C),
  };

  @override
  Widget build(BuildContext context) {
    final c = _colors[status] ?? NammaColors.muted;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: c.withValues(alpha: 0.3)),
      ),
      child: Text(
        label ?? status.replaceAll('_', ' ').toLowerCase(),
        style: TextStyle(color: c, fontWeight: FontWeight.w600, fontSize: 12),
      ),
    );
  }
}

class ErrorBanner extends StatelessWidget {
  const ErrorBanner(this.message, {super.key, this.onRetry, this.retryLabel = 'Try again'});
  final String message;
  final VoidCallback? onRetry;
  final String retryLabel;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF2F2),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFFECACA)),
      ),
      child: Row(
        children: [
          Expanded(child: Text(message, style: const TextStyle(color: Color(0xFF991B1B)))),
          if (onRetry != null) TextButton(onPressed: onRetry, child: Text(retryLabel)),
        ],
      ),
    );
  }
}

/// Large, readable OTP box for reading out to the other person.
class OtpDisplay extends StatelessWidget {
  const OtpDisplay({super.key, required this.label, required this.code, required this.hint});
  final String label;
  final String code;
  final String hint;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: NammaColors.tealSoft,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: NammaColors.teal.withValues(alpha: 0.4)),
      ),
      child: Column(
        children: [
          Text(label, style: const TextStyle(fontWeight: FontWeight.w600, color: NammaColors.tealDark)),
          const SizedBox(height: 6),
          Semantics(
            label: '$label ${code.split('').join(' ')}',
            child: ExcludeSemantics(
              child: Text(code, style: const TextStyle(fontSize: 40, fontWeight: FontWeight.w800, letterSpacing: 12, color: NammaColors.ink)),
            ),
          ),
          const SizedBox(height: 4),
          Text(hint, textAlign: TextAlign.center, style: const TextStyle(color: NammaColors.muted)),
        ],
      ),
    );
  }
}

void showSnack(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message)));
}
