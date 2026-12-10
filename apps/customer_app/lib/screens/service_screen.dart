import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';
import 'address_screen.dart';
import 'booking_screen.dart';

class ServiceScreen extends StatefulWidget {
  const ServiceScreen({super.key, required this.service});
  final Map<String, dynamic> service;

  @override
  State<ServiceScreen> createState() => _ServiceScreenState();
}

class _ServiceScreenState extends State<ServiceScreen> {
  List<Map<String, dynamic>> _addresses = [];
  String? _addressId;
  bool _urgent = true;
  DateTime? _slot;
  final _notes = TextEditingController();
  bool _busy = false;
  String? _error;

  Map<String, dynamic> get s => widget.service;

  @override
  void initState() {
    super.initState();
    _loadAddresses();
  }

  Future<void> _loadAddresses() async {
    try {
      final data = (await appState.api.get('/v1/me/addresses') as List).cast<Map<String, dynamic>>();
      setState(() {
        _addresses = data;
        _addressId ??= data.isNotEmpty ? data.first['id'] as String : null;
      });
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    }
  }

  Future<void> _pickSlot() async {
    final now = DateTime.now();
    final day = await showDatePicker(context: context, firstDate: now, lastDate: now.add(const Duration(days: 14)), initialDate: now);
    if (day == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay(hour: (now.hour + 2) % 24, minute: 0));
    if (time == null) return;
    setState(() {
      _slot = DateTime(day.year, day.month, day.day, time.hour, time.minute);
      _urgent = false;
    });
  }

  Future<void> _book() async {
    if (_addressId == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final booking = await appState.api.post('/v1/bookings', {
        'serviceId': s['id'],
        'addressId': _addressId,
        'urgent': _urgent,
        if (!_urgent && _slot != null) 'slotStart': _slot!.toUtc().toIso8601String(),
        if (_notes.text.trim().isNotEmpty) 'notes': _notes.text.trim(),
      }) as Map<String, dynamic>;
      if (!mounted) return;
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookingScreen(bookingId: booking['id'] as String)));
      if (mounted) Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final price = s['basePrice'] as int;
    final visit = s['visitFee'] as int;
    return Scaffold(
      appBar: AppBar(title: Text(localName(s))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(s['description'] as String, style: const TextStyle(color: NammaColors.muted)),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  _line(t('price'), rupees(price)),
                  _line(t('visitFee'), rupees(visit)),
                  const Divider(height: 20),
                  _line(t('total'), rupees(price + visit), bold: true),
                  const SizedBox(height: 6),
                  Text(t('payAfter'), style: const TextStyle(color: NammaColors.muted, fontSize: 13)),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          RadioListTile<bool>(
            value: true,
            groupValue: _urgent,
            onChanged: (_) => setState(() => _urgent = true),
            title: Text(t('urgent')),
            contentPadding: EdgeInsets.zero,
          ),
          RadioListTile<bool>(
            value: false,
            groupValue: _urgent,
            onChanged: (_) => _pickSlot(),
            title: Text(t('schedule')),
            subtitle: _slot != null && !_urgent ? Text(shortDateTime(_slot!.toIso8601String())) : null,
            contentPadding: EdgeInsets.zero,
          ),
          const SizedBox(height: 12),
          Text(t('address'), style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          for (final a in _addresses)
            RadioListTile<String>(
              value: a['id'] as String,
              groupValue: _addressId,
              onChanged: (v) => setState(() => _addressId = v),
              title: Text(a['label'] as String),
              subtitle: Text('${a['line1']}, ${a['area']}'),
              contentPadding: EdgeInsets.zero,
            ),
          OutlinedButton.icon(
            icon: const Icon(Icons.add_location_alt_outlined),
            label: Text(t('addAddress')),
            onPressed: () async {
              final added = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const AddressScreen()));
              if (added == true) {
                _addressId = null;
                await _loadAddresses();
              }
            },
          ),
          const SizedBox(height: 16),
          TextField(controller: _notes, maxLines: 2, maxLength: 500, decoration: InputDecoration(labelText: t('notes'))),
          if (_error != null) ...[const SizedBox(height: 8), ErrorBanner(_error!)],
          const SizedBox(height: 12),
          FilledButton(
            onPressed: _busy || _addressId == null || (!_urgent && _slot == null) ? null : _book,
            child: Text(_addressId == null ? t('pickAddress') : t('book')),
          ),
        ],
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
