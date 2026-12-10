import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:namma_core/namma_core.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app_state.dart';
import '../strings.dart';

/// One job, from travelling to done: arrive, start with OTP, add extras, finish with OTP.
class JobScreen extends StatefulWidget {
  const JobScreen({super.key, required this.jobId});
  final String jobId;

  @override
  State<JobScreen> createState() => _JobScreenState();
}

class _JobScreenState extends State<JobScreen> {
  Map<String, dynamic>? _job;
  String? _error;
  bool _busy = false;
  Timer? _poll;
  final Set<int> _done = {};

  @override
  void initState() {
    super.initState();
    _load();
    // picks up the customer's approvals and payment
    _poll = Timer.periodic(const Duration(seconds: 5), (_) => _load());
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final j = await partnerState.api.get('/v1/partner/jobs/${widget.jobId}') as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _job = j;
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

  Future<String?> _askOtp(String prompt) {
    final c = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(prompt),
        content: TextField(
          controller: c,
          autofocus: true,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(4)],
          style: const TextStyle(fontSize: 28, letterSpacing: 10),
          decoration: InputDecoration(hintText: t('otp4')),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, c.text), child: const Text('OK')),
        ],
      ),
    );
  }

  Future<void> _start() async {
    final otp = await _askOtp(t('askStartOtp'));
    if (otp == null || otp.length != 4) return;
    await _run(() => partnerState.api.post('/v1/partner/jobs/${widget.jobId}/start', {'otp': otp}));
  }

  Future<void> _complete() async {
    final otp = await _askOtp(t('askEndOtp'));
    if (otp == null || otp.length != 4) return;
    await _run(() => partnerState.api.post('/v1/partner/jobs/${widget.jobId}/complete', {'otp': otp}));
  }

  Future<void> _addExtra() async {
    final title = TextEditingController();
    final amount = TextEditingController();
    var isPart = false;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(t('addExtra')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: title, decoration: InputDecoration(labelText: t('extraTitle'))),
              const SizedBox(height: 10),
              TextField(
                controller: amount,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(5)],
                decoration: InputDecoration(labelText: t('extraAmount'), prefixText: '₹ '),
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: isPart,
                onChanged: (v) => setLocal(() => isPart = v ?? false),
                title: Text(t('isPart')),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(t('send'))),
          ],
        ),
      ),
    );
    final rs = int.tryParse(amount.text) ?? 0;
    if (ok != true || title.text.trim().length < 2 || rs < 1) return;
    await _run(() => partnerState.api.post('/v1/partner/jobs/${widget.jobId}/addons', {
          'title': title.text.trim(),
          'amount': rs * 100,
          'isPart': isPart,
        }));
  }

  Future<void> _navigate(Map<String, dynamic> a) async {
    final uri = Uri.parse('https://www.google.com/maps/dir/?api=1&destination=${a['lat']},${a['lng']}');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      showSnack(context, 'Could not open maps');
    }
  }

  @override
  Widget build(BuildContext context) {
    final j = _job;
    return Scaffold(
      appBar: AppBar(title: Text(j?['code'] as String? ?? '')),
      body: j == null
          ? Center(child: _error != null ? Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)) : const CircularProgressIndicator())
          : RefreshIndicator(onRefresh: _load, child: _body(j)),
    );
  }

  Widget _body(Map<String, dynamic> j) {
    final status = j['status'] as String;
    final service = j['service'] as Map<String, dynamic>;
    final address = j['address'] as Map<String, dynamic>;
    final customer = j['customer'] as Map<String, dynamic>;
    final addons = (j['addons'] as List).cast<Map<String, dynamic>>();
    final checklist = (service['checklist'] as List).cast<String>();
    final title = partnerState.lang == 'ta' ? service['nameTa'] as String : service['name'] as String;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            Expanded(child: Text(title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700))),
            StatusChip(status),
          ],
        ),
        const SizedBox(height: 4),
        Text(j['urgent'] == true ? t('urgent') : shortDateTime(j['slotStart'] as String?), style: const TextStyle(color: NammaColors.muted)),
        if (_error != null) ...[const SizedBox(height: 12), ErrorBanner(_error!)],
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${customer['name']} · ${customer['maskedPhone']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                const SizedBox(height: 4),
                Text('${address['line1']}${address['line2'] != null ? ', ${address['line2']}' : ''}, ${address['area']}, ${address['city']} ${address['pincode']}'),
                if (j['notes'] != null) ...[const SizedBox(height: 8), Text('"${j['notes']}"', style: const TextStyle(fontStyle: FontStyle.italic))],
                const SizedBox(height: 10),
                OutlinedButton.icon(onPressed: () => _navigate(address), icon: const Icon(Icons.directions), label: Text(t('navigate'))),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: ListTile(
            title: Text(t('youEarn')),
            trailing: Text(rupees(j['earning'] as int), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 20, color: NammaColors.tealDark)),
          ),
        ),
        if (checklist.isNotEmpty && (status == 'IN_PROGRESS' || status == 'ARRIVED')) ...[
          const SizedBox(height: 16),
          Text(t('checklist'), style: const TextStyle(fontWeight: FontWeight.w700)),
          for (var i = 0; i < checklist.length; i++)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _done.contains(i),
              onChanged: (v) => setState(() => v == true ? _done.add(i) : _done.remove(i)),
              title: Text(checklist[i]),
            ),
        ],
        if (addons.isNotEmpty) ...[
          const SizedBox(height: 16),
          for (final a in addons)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text('${a['title']}${a['isPart'] == true ? ' (part)' : ''}'),
              subtitle: a['status'] == 'PROPOSED' ? Text(t('waitingApproval')) : null,
              trailing: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [Text(rupees(a['amount'] as int)), StatusChip(a['status'] as String)],
              ),
            ),
        ],
        const SizedBox(height: 20),
        if (status == 'ASSIGNED') FilledButton(onPressed: _busy ? null : () => _run(() => partnerState.api.post('/v1/partner/jobs/${widget.jobId}/arrived')), child: Text(t('arrived'))),
        if (status == 'ASSIGNED' || status == 'ARRIVED') ...[
          const SizedBox(height: 10),
          if (status == 'ARRIVED')
            FilledButton(onPressed: _busy ? null : _start, child: Text(t('start')))
          else
            OutlinedButton(onPressed: _busy ? null : _start, child: Text(t('start'))),
        ],
        if (status == 'IN_PROGRESS') ...[
          OutlinedButton.icon(onPressed: _busy ? null : _addExtra, icon: const Icon(Icons.add), label: Text(t('addExtra'))),
          const SizedBox(height: 10),
          FilledButton(onPressed: _busy ? null : _complete, child: Text(t('complete'))),
        ],
        if (status == 'COMPLETED')
          Padding(padding: const EdgeInsets.all(8), child: Text(t('awaitingPay'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 16))),
      ],
    );
  }
}
