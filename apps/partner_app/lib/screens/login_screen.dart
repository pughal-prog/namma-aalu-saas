import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  bool _codeStep = false;
  bool _busy = false;
  String? _error;
  String? _devOtp;

  String get _e164 => '+91${_phone.text.trim()}';

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (!_codeStep) {
        _devOtp = await partnerState.api.requestOtp(_e164);
        setState(() => _codeStep = true);
      } else {
        await partnerState.api.verifyOtp(_e164, _code.text.trim());
        await partnerState.loggedIn();
      }
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const SizedBox(height: 40),
            Wordmark(fontSize: 30, subtitle: t('partnerApp')),
            const SizedBox(height: 16),
            Text(t('tagline'), style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            SegmentedButton<String>(
              segments: const [ButtonSegment(value: 'en', label: Text('English')), ButtonSegment(value: 'ta', label: Text('தமிழ்'))],
              selected: {partnerState.lang},
              onSelectionChanged: (s) => partnerState.setLang(s.first),
            ),
            const SizedBox(height: 32),
            if (!_codeStep)
              TextField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)],
                decoration: InputDecoration(labelText: t('phone'), prefixText: '+91 '),
                autofocus: true,
              )
            else ...[
              Text(_e164, style: const TextStyle(color: NammaColors.muted)),
              const SizedBox(height: 8),
              TextField(
                controller: _code,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
                decoration: InputDecoration(labelText: t('otp')),
                style: const TextStyle(letterSpacing: 8, fontSize: 22),
                autofocus: true,
              ),
              if (_devOtp != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text('${t('devOtp')}: $_devOtp', style: const TextStyle(color: NammaColors.muted)),
                ),
            ],
            if (_error != null) ...[const SizedBox(height: 16), ErrorBanner(_error!)],
            const SizedBox(height: 24),
            FilledButton(onPressed: _busy ? null : _submit, child: Text(_codeStep ? t('login') : t('sendOtp'))),
            if (_codeStep)
              TextButton(onPressed: () => setState(() => _codeStep = false), child: Text(t('changeNumber'))),
          ],
        ),
      ),
    );
  }
}
