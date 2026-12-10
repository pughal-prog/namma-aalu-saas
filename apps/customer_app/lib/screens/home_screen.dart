import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import '../app_state.dart';
import '../strings.dart';
import 'service_screen.dart';

const _icons = <String, IconData>{
  'plumbing': Icons.plumbing,
  'bolt': Icons.bolt,
  'carpenter': Icons.carpenter,
  'ac_unit': Icons.ac_unit,
  'kitchen': Icons.kitchen,
  'handyman': Icons.handyman,
};

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.onBooked});
  final VoidCallback onBooked;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  List<Map<String, dynamic>>? _categories;
  String? _error;
  int? _open;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final data = await appState.api.get('/v1/catalog/categories') as List;
      setState(() => _categories = data.cast<Map<String, dynamic>>());
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cats = _categories;
    return Scaffold(
      appBar: AppBar(title: const Wordmark(fontSize: 20)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            Text(t('whatNeed'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            Row(
              children: [
                const Icon(Icons.verified_user, color: NammaColors.teal, size: 18),
                const SizedBox(width: 6),
                Expanded(child: Text(t('warranty'), style: const TextStyle(color: NammaColors.muted))),
              ],
            ),
            const SizedBox(height: 16),
            if (_error != null) ErrorBanner(_error!, onRetry: _load, retryLabel: t('retry')),
            if (cats == null && _error == null) const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator())),
            if (cats != null)
              GridView.count(
                crossAxisCount: 3,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 12,
                crossAxisSpacing: 12,
                childAspectRatio: 0.95,
                children: [
                  for (var i = 0; i < cats.length; i++)
                    _CategoryTile(
                      name: localName(cats[i]),
                      icon: _icons[cats[i]['icon']] ?? Icons.home_repair_service,
                      selected: _open == i,
                      onTap: () => setState(() => _open = _open == i ? null : i),
                    ),
                ],
              ),
            if (cats != null && _open != null) ...[
              const SizedBox(height: 20),
              Text(localName(cats[_open!]), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              for (final s in (cats[_open!]['services'] as List).cast<Map<String, dynamic>>())
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                      title: Text(localName(s), style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text('${s['durationMins']} min'),
                      trailing: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(t('from'), style: const TextStyle(fontSize: 12, color: NammaColors.muted)),
                          Text(rupees(s['basePrice'] as int), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                        ],
                      ),
                      onTap: () async {
                        final booked = await Navigator.of(context).push<bool>(
                          MaterialPageRoute(builder: (_) => ServiceScreen(service: s)),
                        );
                        if (booked == true) widget.onBooked();
                      },
                    ),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _CategoryTile extends StatelessWidget {
  const _CategoryTile({required this.name, required this.icon, required this.selected, required this.onTap});
  final String name;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? NammaColors.tealSoft : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: selected ? NammaColors.teal : NammaColors.line, width: selected ? 2 : 1),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              CircleAvatar(
                radius: 24,
                backgroundColor: NammaColors.marigold.withValues(alpha: 0.18),
                child: Icon(icon, color: NammaColors.tealDark, size: 26),
              ),
              const SizedBox(height: 8),
              Text(name, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            ],
          ),
        ),
      ),
    );
  }
}
