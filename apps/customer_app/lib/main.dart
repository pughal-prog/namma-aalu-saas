import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import 'app_state.dart';
import 'screens/bookings_screen.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';
import 'screens/profile_screen.dart';
import 'strings.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await appState.init();
  runApp(const NammaAaluApp());
}

class NammaAaluApp extends StatelessWidget {
  const NammaAaluApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: appState,
      builder: (context, _) => MaterialApp(
        title: 'Namma Aalu',
        debugShowCheckedModeBanner: false,
        theme: nammaTheme(),
        home: appState.api.isLoggedIn ? const RootTabs() : const LoginScreen(),
      ),
    );
  }
}

class RootTabs extends StatefulWidget {
  const RootTabs({super.key});

  @override
  State<RootTabs> createState() => _RootTabsState();
}

class _RootTabsState extends State<RootTabs> {
  int _index = 0;
  final _bookingsKey = GlobalKey<BookingsScreenState>();

  @override
  Widget build(BuildContext context) {
    final pages = [
      HomeScreen(onBooked: () => setState(() => _index = 1)),
      BookingsScreen(key: _bookingsKey),
      const ProfileScreen(),
    ];
    return Scaffold(
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) {
          setState(() => _index = i);
          if (i == 1) _bookingsKey.currentState?.load();
        },
        destinations: [
          NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: t('home')),
          NavigationDestination(icon: const Icon(Icons.receipt_long_outlined), selectedIcon: const Icon(Icons.receipt_long), label: t('bookings')),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: t('profile')),
        ],
      ),
    );
  }
}
