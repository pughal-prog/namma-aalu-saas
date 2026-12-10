import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final me = partnerState.me ?? const {};
    final skills = ((me['skills'] as List?) ?? const []).cast<Map<String, dynamic>>();
    return Scaffold(
      appBar: AppBar(title: Text(t('profile'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(me['displayName'] as String? ?? '', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text('${partnerState.api.user?['phone'] ?? ''} · ${me['city'] ?? ''}', style: const TextStyle(color: NammaColors.muted)),
          const SizedBox(height: 12),
          Text('★ ${me['rating'] ?? '-'} (${me['ratingCount'] ?? 0}) · ${me['jobsDone'] ?? 0} ${t('jobsDone')}', style: const TextStyle(fontSize: 16)),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final s in skills) Chip(label: Text(partnerState.lang == 'ta' ? s['nameTa'] as String? ?? s['name'] as String : s['name'] as String)),
            ],
          ),
          const SizedBox(height: 12),
          Text('UPI: ${me['upiId'] ?? '-'}'),
          const SizedBox(height: 24),
          Text(t('language'), style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          SegmentedButton<String>(
            segments: const [ButtonSegment(value: 'ta', label: Text('தமிழ்')), ButtonSegment(value: 'en', label: Text('English'))],
            selected: {partnerState.lang},
            onSelectionChanged: (s) => partnerState.setLang(s.first),
          ),
          const SizedBox(height: 32),
          OutlinedButton.icon(icon: const Icon(Icons.logout), label: Text(t('logout')), onPressed: partnerState.logout),
        ],
      ),
    );
  }
}
