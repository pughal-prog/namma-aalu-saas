import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';

/// Shown until ops approves the partner: the sign-up form, then a waiting note.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _city = TextEditingController(text: 'Chennai');
  final _upi = TextEditingController();
  final Set<String> _skills = {};
  List<Map<String, dynamic>> _categories = [];
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadCategories();
  }

  Future<void> _loadCategories() async {
    try {
      final data = (await partnerState.api.get('/v1/catalog/categories') as List).cast<Map<String, dynamic>>();
      if (mounted) setState(() => _categories = data);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate() || _skills.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await partnerState.api.post('/v1/partner/onboarding', {
        'displayName': _name.text.trim(),
        'city': _city.text.trim(),
        'categorySlugs': _skills.toList(),
        'upiId': _upi.text.trim(),
      });
      await partnerState.refreshMe();
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _check() async {
    setState(() => _busy = true);
    try {
      await partnerState.refreshMe();
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = partnerState.me?['status'] as String?;
    return Scaffold(
      appBar: AppBar(
        title: const Wordmark(fontSize: 18),
        actions: [IconButton(tooltip: t('logout'), icon: const Icon(Icons.logout), onPressed: partnerState.logout)],
      ),
      body: switch (status) {
        'PENDING_REVIEW' => _message(Icons.hourglass_top, t('pendingReview')),
        'SUSPENDED' => _message(Icons.block, t('suspended')),
        'ONBOARDING' => _formView(),
        _ => _message(Icons.wifi_off, _error ?? t('retry')),
      },
    );
  }

  Widget _message(IconData icon, String text) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 56, color: NammaColors.teal),
            const SizedBox(height: 16),
            Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 17)),
            const SizedBox(height: 24),
            OutlinedButton(onPressed: _busy ? null : _check, child: Text(t('refresh'))),
          ],
        ),
      ),
    );
  }

  Widget _formView() {
    return Form(
      key: _form,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(t('onboarding'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 16),
          TextFormField(controller: _name, decoration: InputDecoration(labelText: t('name')), validator: (v) => (v ?? '').trim().length < 2 ? '' : null),
          const SizedBox(height: 12),
          TextFormField(controller: _city, decoration: InputDecoration(labelText: t('city')), validator: (v) => (v ?? '').trim().length < 2 ? '' : null),
          const SizedBox(height: 16),
          Text(t('skills'), style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final c in _categories)
                FilterChip(
                  label: Text(partnerState.lang == 'ta' ? c['nameTa'] as String : c['name'] as String),
                  selected: _skills.contains(c['slug']),
                  onSelected: (on) => setState(() => on ? _skills.add(c['slug'] as String) : _skills.remove(c['slug'])),
                ),
            ],
          ),
          const SizedBox(height: 16),
          TextFormField(
            controller: _upi,
            decoration: InputDecoration(labelText: t('upi')),
            keyboardType: TextInputType.emailAddress,
            validator: (v) => RegExp(r'^[\w.-]{2,}@[a-zA-Z]{2,}$').hasMatch((v ?? '').trim()) ? null : '',
          ),
          if (_error != null) ...[const SizedBox(height: 12), ErrorBanner(_error!)],
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy || _skills.isEmpty ? null : _submit, child: Text(t('submit'))),
        ],
      ),
    );
  }
}
