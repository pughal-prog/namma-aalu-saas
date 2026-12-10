import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';
import 'booking_screen.dart';

class BookingsScreen extends StatefulWidget {
  const BookingsScreen({super.key});

  @override
  State<BookingsScreen> createState() => BookingsScreenState();
}

class BookingsScreenState extends State<BookingsScreen> {
  List<Map<String, dynamic>>? _list;
  String? _error;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final data = (await appState.api.get('/v1/bookings') as List).cast<Map<String, dynamic>>();
      if (mounted) {
        setState(() {
          _list = data;
          _error = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = _list;
    return Scaffold(
      appBar: AppBar(title: Text(t('bookings'))),
      body: RefreshIndicator(
        onRefresh: load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_error != null) ErrorBanner(_error!, onRetry: load, retryLabel: t('retry')),
            if (list == null && _error == null) const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator())),
            if (list != null && list.isEmpty)
              Padding(
                padding: const EdgeInsets.all(32),
                child: Text(t('noBookings'), textAlign: TextAlign.center, style: const TextStyle(color: NammaColors.muted)),
              ),
            if (list != null)
              for (final b in list)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                      title: Text(localName(b['service'] as Map<String, dynamic>), style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text('${b['code']} · ${shortDateTime((b['slotStart'] ?? b['createdAt']) as String?)}'),
                      trailing: StatusChip(b['status'] as String),
                      onTap: () async {
                        await Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookingScreen(bookingId: b['id'] as String)));
                        load();
                      },
                    ),
                  ),
                ),
          ],
        ),
      ),
    );
  }
}
