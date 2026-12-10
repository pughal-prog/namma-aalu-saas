import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';

class EarningsScreen extends StatefulWidget {
  const EarningsScreen({super.key});

  @override
  State<EarningsScreen> createState() => _EarningsScreenState();
}

class _EarningsScreenState extends State<EarningsScreen> {
  Map<String, dynamic>? _data;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final d = await partnerState.api.get('/v1/partner/earnings') as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _data = d;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    return Scaffold(
      appBar: AppBar(title: Text(t('earnings'))),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_error != null) ErrorBanner(_error!, onRetry: _load, retryLabel: t('retry')),
            if (d == null && _error == null) const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator())),
            if (d != null) ...[
              _bigCard(t('pending'), rupees(d['pendingPayout'] as int), highlight: true),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(child: _bigCard(t('today'), rupees((d['today'] as Map)['amount'] as int), sub: '${(d['today'] as Map)['jobs']} ${t('jobsDone')}')),
                  const SizedBox(width: 12),
                  Expanded(child: _bigCard(t('last7'), rupees((d['last7Days'] as Map)['amount'] as int), sub: '${(d['last7Days'] as Map)['jobs']} ${t('jobsDone')}')),
                ],
              ),
              const SizedBox(height: 24),
              Text(t('payouts'), style: const TextStyle(fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              for (final p in (d['payouts'] as List).cast<Map<String, dynamic>>())
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.account_balance, color: NammaColors.teal),
                  title: Text(rupees(p['amount'] as int), style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text(shortDateTime(p['createdAt'] as String?)),
                  trailing: Text((p['status'] as String).toLowerCase()),
                ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _bigCard(String label, String value, {String? sub, bool highlight = false}) {
    return Card(
      color: highlight ? NammaColors.tealSoft : Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: const TextStyle(color: NammaColors.muted)),
            const SizedBox(height: 4),
            Text(value, style: TextStyle(fontSize: highlight ? 30 : 22, fontWeight: FontWeight.w800, color: NammaColors.ink)),
            if (sub != null) Text(sub, style: const TextStyle(color: NammaColors.muted)),
          ],
        ),
      ),
    );
  }
}
