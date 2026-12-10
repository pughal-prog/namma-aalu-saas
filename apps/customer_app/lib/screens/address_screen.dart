import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';

/// Approximate area centres, used to find nearby partners when the
/// customer does not share their exact location. Extend per city.
const chennaiAreas = <String, List<double>>{
  'Velachery': [12.9815, 80.2180],
  'Adyar': [13.0012, 80.2565],
  'T. Nagar': [13.0418, 80.2341],
  'Anna Nagar': [13.0850, 80.2101],
  'Mylapore': [13.0368, 80.2676],
  'Guindy': [13.0067, 80.2206],
  'Porur': [13.0382, 80.1565],
  'Thoraipakkam (OMR)': [12.9416, 80.2362],
  'Tambaram': [12.9249, 80.1000],
  'Chromepet': [12.9516, 80.1462],
};

class AddressScreen extends StatefulWidget {
  const AddressScreen({super.key});

  @override
  State<AddressScreen> createState() => _AddressScreenState();
}

class _AddressScreenState extends State<AddressScreen> {
  final _form = GlobalKey<FormState>();
  final _label = TextEditingController(text: 'Home');
  final _line1 = TextEditingController();
  final _pincode = TextEditingController();
  String _area = chennaiAreas.keys.first;
  Position? _position;
  bool _busy = false;
  String? _error;

  Future<void> _useLocation() async {
    setState(() => _error = null);
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        setState(() => _error = 'Location permission is off. Pick your area instead.');
        return;
      }
      final pos = await Geolocator.getCurrentPosition();
      setState(() => _position = pos);
    } catch (_) {
      setState(() => _error = 'Could not get your location. Pick your area instead.');
    }
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final centre = chennaiAreas[_area]!;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await appState.api.post('/v1/me/addresses', {
        'label': _label.text.trim(),
        'line1': _line1.text.trim(),
        'area': _area,
        'city': 'Chennai',
        'pincode': _pincode.text.trim(),
        'lat': _position?.latitude ?? centre[0],
        'lng': _position?.longitude ?? centre[1],
      });
      if (mounted) Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(t('addAddress'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _label,
              decoration: InputDecoration(labelText: t('label')),
              validator: (v) => (v ?? '').trim().isEmpty ? '' : null,
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _line1,
              decoration: InputDecoration(labelText: t('line1')),
              validator: (v) => (v ?? '').trim().length < 3 ? '' : null,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: _area,
              decoration: InputDecoration(labelText: t('area')),
              items: [for (final a in chennaiAreas.keys) DropdownMenuItem(value: a, child: Text(a))],
              onChanged: (v) => setState(() => _area = v ?? _area),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _pincode,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
              decoration: InputDecoration(labelText: t('pincode')),
              validator: (v) => (v ?? '').length != 6 ? '' : null,
            ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              icon: Icon(_position == null ? Icons.my_location : Icons.check_circle, color: NammaColors.teal),
              label: Text(_position == null ? t('useLocation') : t('locationSet')),
              onPressed: _useLocation,
            ),
            if (_error != null) ...[const SizedBox(height: 12), ErrorBanner(_error!)],
            const SizedBox(height: 20),
            FilledButton(onPressed: _busy ? null : _save, child: Text(t('save'))),
          ],
        ),
      ),
    );
  }
}
