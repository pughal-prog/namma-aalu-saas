import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _name = TextEditingController(text: appState.api.user?['name'] as String? ?? '');
  bool _busy = false;

  Future<void> _saveName() async {
    setState(() => _busy = true);
    try {
      await appState.api.patch('/v1/me', {'name': _name.text.trim()});
      if (mounted) showSnack(context, t('save'));
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(t('profile'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(appState.api.user?['phone'] as String? ?? '', style: const TextStyle(color: NammaColors.muted)),
          const SizedBox(height: 12),
          TextField(controller: _name, decoration: InputDecoration(labelText: t('name'))),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: _busy ? null : _saveName, child: Text(t('save'))),
          const SizedBox(height: 24),
          Text(t('language'), style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          SegmentedButton<String>(
            segments: const [ButtonSegment(value: 'en', label: Text('English')), ButtonSegment(value: 'ta', label: Text('தமிழ்'))],
            selected: {appState.lang},
            onSelectionChanged: (s) => appState.setLang(s.first),
          ),
          const SizedBox(height: 32),
          OutlinedButton.icon(icon: const Icon(Icons.logout), label: Text(t('logout')), onPressed: appState.logout),
        ],
      ),
    );
  }
}
