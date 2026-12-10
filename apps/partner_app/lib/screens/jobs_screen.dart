import 'dart:async';

import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';
import 'job_screen.dart';

/// Online switch, live offers (polled every 5 s) and the current job.
class JobsScreen extends StatefulWidget {
  const JobsScreen({super.key});

  @override
  State<JobsScreen> createState() => _JobsScreenState();
}

class _JobsScreenState extends State<JobsScreen> {
  List<Map<String, dynamic>> _offers = [];
  List<Map<String, dynamic>> _active = [];
  List<Map<String, dynamic>> _history = [];
  String? _error;
  bool _busy = false;
  Timer? _poll;
  Timer? _clock;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 5), (_) => _load());
    // repaints the offer countdowns
    _clock = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && _offers.isNotEmpty) setState(() {});
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    _clock?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final active = (await partnerState.api.get('/v1/partner/jobs') as List).cast<Map<String, dynamic>>();
      final offers = partnerState.online && active.isEmpty
          ? (await partnerState.api.get('/v1/partner/offers') as List).cast<Map<String, dynamic>>()
          : <Map<String, dynamic>>[];
      final history = (await partnerState.api.get('/v1/partner/jobs?scope=history') as List).cast<Map<String, dynamic>>();
      if (!mounted) return;
      setState(() {
        _active = active;
        _offers = offers;
        _history = history;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _toggle(bool value) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await partnerState.setOnline(value);
      await _load();
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = 'Could not change status. Check location and internet.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _respond(Map<String, dynamic> offer, bool accept) async {
    setState(() => _busy = true);
    try {
      await partnerState.api.post('/v1/partner/offers/${offer['id']}/${accept ? 'accept' : 'decline'}');
      await _load();
      if (accept && mounted) {
        await Navigator.of(context).push(MaterialPageRoute(builder: (_) => JobScreen(jobId: offer['bookingId'] as String)));
        await _load();
      }
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message);
      await _load();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final online = partnerState.online;
    final name = partnerState.me?['displayName'] as String? ?? '';
    return Scaffold(
      appBar: AppBar(title: Text(name)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Card(
              color: online ? NammaColors.tealSoft : Colors.white,
              child: SwitchListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                value: online,
                onChanged: _busy ? null : _toggle,
                title: Text(online ? t('online') : t('offline'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17)),
                subtitle: online ? null : Text(t('goOnline')),
              ),
            ),
            if (_error != null) ...[const SizedBox(height: 12), ErrorBanner(_error!, onRetry: _load, retryLabel: t('retry'))],

            if (_active.isNotEmpty) ...[
              const SizedBox(height: 20),
              Text(t('activeJob'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              const SizedBox(height: 8),
              for (final j in _active)
                Card(
                  child: ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    title: Text(_svc(j), style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('${j['area']} · ${j['code']}'),
                    trailing: StatusChip(j['status'] as String),
                    onTap: () async {
                      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => JobScreen(jobId: j['id'] as String)));
                      _load();
                    },
                  ),
                ),
            ],

            if (online && _active.isEmpty) ...[
              const SizedBox(height: 20),
              Text(t('newJobs'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              const SizedBox(height: 8),
              if (_offers.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 24),
                  child: Text(t('noOffers'), textAlign: TextAlign.center, style: const TextStyle(color: NammaColors.muted)),
                ),
              for (final o in _offers) _offerCard(o),
            ],

            if (_history.isNotEmpty) ...[
              const SizedBox(height: 24),
              Text(t('history'), style: const TextStyle(fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              for (final j in _history.take(10))
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(_svc(j)),
                  subtitle: Text('${j['area']} · ${shortDateTime(j['createdAt'] as String?)}'),
                  trailing: StatusChip(j['status'] as String),
                ),
            ],
          ],
        ),
      ),
    );
  }

  String _svc(Map<String, dynamic> j) =>
      partnerState.lang == 'ta' && j['serviceTa'] != null ? j['serviceTa'] as String : j['service'] as String;

  Widget _offerCard(Map<String, dynamic> o) {
    final expires = DateTime.tryParse(o['expiresAt'] as String)?.toLocal();
    final left = expires == null ? 0 : expires.difference(DateTime.now()).inSeconds.clamp(0, 999);
    final title = partnerState.lang == 'ta' && o['serviceTa'] != null ? o['serviceTa'] as String : o['service'] as String;
    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: NammaColors.marigold, width: 2)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17))),
                if (o['urgent'] == true)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(color: NammaColors.marigold.withValues(alpha: 0.25), borderRadius: BorderRadius.circular(8)),
                    child: Text(t('urgent'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Text('${o['area']} · ${o['distanceKm']} ${t('away')}${o['slotStart'] != null ? ' · ${shortDateTime(o['slotStart'] as String)}' : ''}'),
            const SizedBox(height: 10),
            Row(
              children: [
                Text('${t('youEarn')}  ', style: const TextStyle(color: NammaColors.muted)),
                Text(rupees(o['estimatedEarning'] as int), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 22, color: NammaColors.tealDark)),
                const Spacer(),
                Text('${t('expiresIn')} ${left}s', style: const TextStyle(color: NammaColors.muted)),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(child: OutlinedButton(onPressed: _busy ? null : () => _respond(o, false), child: Text(t('decline')))),
                const SizedBox(width: 10),
                Expanded(
                  flex: 2,
                  child: FilledButton(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                    onPressed: _busy || left == 0 ? null : () => _respond(o, true),
                    child: Text(t('accept')),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
