import 'dart:async';

import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import '../app_state.dart';
import '../strings.dart';

const _steps = ['SEARCHING', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'PAID'];

/// Live view of one booking. Polls every 5 seconds while the job is active.
class BookingScreen extends StatefulWidget {
  const BookingScreen({super.key, required this.bookingId});
  final String bookingId;

  @override
  State<BookingScreen> createState() => _BookingScreenState();
}

class _BookingScreenState extends State<BookingScreen> {
  Map<String, dynamic>? _b;
  String? _error;
  bool _busy = false;
  Timer? _timer;
  final _razorpay = Razorpay();
  String? _pendingOrderId;
  int _stars = 0;
  final _comment = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 5), (_) {
      final s = _b?['status'] as String?;
      if (s != 'PAID' && s != 'CANCELLED') _load();
    });
    _razorpay.on(Razorpay.EVENT_PAYMENT_SUCCESS, _onPaid);
    _razorpay.on(Razorpay.EVENT_PAYMENT_ERROR, _onPayFailed);
  }

  @override
  void dispose() {
    _timer?.cancel();
    _razorpay.clear();
    _comment.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final b = await appState.api.get('/v1/bookings/${widget.bookingId}') as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _b = b;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
      await _load();
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pay() => _run(() async {
        final order = await appState.api.post('/v1/payments/order', {'bookingId': widget.bookingId}) as Map<String, dynamic>;
        final orderId = order['orderId'] as String;
        if (order['provider'] == 'mock') {
          // test mode: the API stands in for the checkout sheet
          final sim = await appState.api.post('/v1/payments/mock-checkout', {'orderId': orderId}) as Map<String, dynamic>;
          await appState.api.post('/v1/payments/verify', {
            'orderId': orderId,
            'paymentId': sim['paymentId'],
            'signature': sim['signature'],
          });
          return;
        }
        _pendingOrderId = orderId;
        final prefill = order['prefill'] as Map<String, dynamic>;
        _razorpay.open({
          'key': order['keyId'],
          'amount': order['amount'],
          'currency': 'INR',
          'order_id': orderId,
          'name': 'Namma Aalu',
          'description': 'Booking ${order['bookingCode']}',
          'prefill': {'contact': prefill['contact'], 'name': prefill['name']},
          'theme': {'color': '#0E6E6B'},
        });
      });

  void _onPaid(PaymentSuccessResponse r) {
    _run(() async {
      await appState.api.post('/v1/payments/verify', {
        'orderId': r.orderId ?? _pendingOrderId,
        'paymentId': r.paymentId,
        'signature': r.signature,
      });
    });
  }

  void _onPayFailed(PaymentFailureResponse r) {
    if (mounted) setState(() => _error = r.message ?? 'Payment did not go through. Please try again.');
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(t('cancel')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('No')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Yes')),
        ],
      ),
    );
    if (ok == true) await _run(() => appState.api.post('/v1/bookings/${widget.bookingId}/cancel', {'reason': 'Cancelled by customer'}));
  }

  @override
  Widget build(BuildContext context) {
    final b = _b;
    return Scaffold(
      appBar: AppBar(title: Text(b == null ? '' : b['code'] as String)),
      body: b == null
          ? Center(child: _error != null ? Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)) : const CircularProgressIndicator())
          : RefreshIndicator(onRefresh: _load, child: _body(b)),
    );
  }

  Widget _body(Map<String, dynamic> b) {
    final status = b['status'] as String;
    final service = b['service'] as Map<String, dynamic>;
    final partner = b['partner'] as Map<String, dynamic>?;
    final price = b['price'] as Map<String, dynamic>;
    final addons = (b['addons'] as List).cast<Map<String, dynamic>>();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(localName(service), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text(b['urgent'] == true ? t('urgent') : shortDateTime(b['slotStart'] as String?), style: const TextStyle(color: NammaColors.muted)),
        const SizedBox(height: 16),
        _StatusCard(status: status),
        if (_error != null) ...[const SizedBox(height: 12), ErrorBanner(_error!)],

        if (partner != null) ...[
          const SizedBox(height: 12),
          Card(
            child: ListTile(
              leading: const CircleAvatar(backgroundColor: NammaColors.tealSoft, child: Icon(Icons.engineering, color: NammaColors.tealDark)),
              title: Text(partner['name'] as String, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text('★ ${partner['rating']} · ${partner['jobsDone']} jobs · ${partner['maskedPhone']}'),
            ),
          ),
        ],

        if (b['startOtp'] != null) ...[
          const SizedBox(height: 12),
          OtpDisplay(label: t('startOtp'), code: b['startOtp'] as String, hint: t('shareOtp')),
        ],
        if (b['endOtp'] != null) ...[
          const SizedBox(height: 12),
          OtpDisplay(label: t('endOtp'), code: b['endOtp'] as String, hint: t('shareOtp')),
        ],

        if (addons.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(t('extras'), style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          for (final a in addons)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text('${a['title']}${a['isPart'] == true ? ' (${t('part')})' : ''}', style: const TextStyle(fontWeight: FontWeight.w600))),
                        Text(rupees(a['amount'] as int), style: const TextStyle(fontWeight: FontWeight.w700)),
                      ],
                    ),
                    if (a['status'] == 'PROPOSED' && status == 'IN_PROGRESS')
                      Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Row(
                          children: [
                            Expanded(
                              child: OutlinedButton(
                                onPressed: _busy ? null : () => _run(() => appState.api.post('/v1/bookings/${b['id']}/addons/${a['id']}/reject')),
                                child: Text(t('reject')),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: FilledButton(
                                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                                onPressed: _busy ? null : () => _run(() => appState.api.post('/v1/bookings/${b['id']}/addons/${a['id']}/approve')),
                                child: Text(t('approve')),
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      Padding(padding: const EdgeInsets.only(top: 6), child: StatusChip(a['status'] as String)),
                  ],
                ),
              ),
            ),
        ],

        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                _line(t('price'), rupees((price['labour'] as int) + (price['parts'] as int))),
                _line(t('visitFee'), rupees(price['visitFee'] as int)),
                if ((price['tax'] as int) > 0) _line('GST', rupees(price['tax'] as int)),
                const Divider(height: 20),
                _line(t('total'), rupees(price['total'] as int), bold: true),
              ],
            ),
          ),
        ),

        if (b['warrantyUntil'] != null) ...[
          const SizedBox(height: 10),
          Row(children: [
            const Icon(Icons.verified_user, size: 18, color: NammaColors.teal),
            const SizedBox(width: 6),
            Text('${t('warrantyUntil')} ${shortDateTime(b['warrantyUntil'] as String)}'),
          ]),
        ],

        const SizedBox(height: 20),
        if (status == 'COMPLETED')
          FilledButton(onPressed: _busy ? null : _pay, child: Text('${t('pay')} ${rupees(price['total'] as int)}')),
        if (status == 'PAID' && b['rating'] == null) _rating(b['id'] as String),
        if (status == 'PAID' && b['rating'] != null) Center(child: Text(t('thanks'))),
        if (const ['SEARCHING', 'ASSIGNED', 'ARRIVED', 'UNFULFILLED'].contains(status))
          OutlinedButton(onPressed: _busy ? null : _cancel, child: Text(t('cancel'))),
      ],
    );
  }

  Widget _rating(String id) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Text(t('rate'), style: const TextStyle(fontWeight: FontWeight.w700)),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var i = 1; i <= 5; i++)
                  IconButton(
                    tooltip: '$i',
                    iconSize: 36,
                    onPressed: () => setState(() => _stars = i),
                    icon: Icon(i <= _stars ? Icons.star : Icons.star_border, color: NammaColors.marigold),
                  ),
              ],
            ),
            TextField(controller: _comment, maxLength: 500, decoration: const InputDecoration(hintText: '...')),
            const SizedBox(height: 8),
            FilledButton(
              onPressed: _stars == 0 || _busy
                  ? null
                  : () => _run(() => appState.api.post('/v1/bookings/$id/rating', {
                        'stars': _stars,
                        if (_comment.text.trim().isNotEmpty) 'comment': _comment.text.trim(),
                      })),
              child: Text(t('submit')),
            ),
          ],
        ),
      ),
    );
  }

  Widget _line(String k, String v, {bool bold = false}) {
    final style = TextStyle(fontWeight: bold ? FontWeight.w700 : FontWeight.w400, fontSize: bold ? 17 : 15);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(children: [Expanded(child: Text(k, style: style)), Text(v, style: style)]),
    );
  }
}

class _StatusCard extends StatelessWidget {
  const _StatusCard({required this.status});
  final String status;

  @override
  Widget build(BuildContext context) {
    final idx = _steps.indexOf(status);
    final bad = status == 'CANCELLED' || status == 'UNFULFILLED';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (status == 'SEARCHING') const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.5)),
                if (status == 'SEARCHING') const SizedBox(width: 10),
                Expanded(child: Text(t(status), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700))),
              ],
            ),
            if (!bad) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  for (var i = 0; i < _steps.length; i++)
                    Expanded(
                      child: Container(
                        height: 6,
                        margin: EdgeInsets.only(right: i == _steps.length - 1 ? 0 : 4),
                        decoration: BoxDecoration(
                          color: i <= idx ? NammaColors.teal : NammaColors.line,
                          borderRadius: BorderRadius.circular(3),
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
