import 'package:flutter/material.dart';
import 'package:namma_core/namma_core.dart';

import 'app_state.dart';
import 'screens/earnings_screen.dart';
import 'screens/jobs_screen.dart';
import 'screens/login_screen.dart';
import 'screens/onboarding_screen.dart';
import 'screens/profile_screen.dart';
import 'strings.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await partnerState.init();
  runApp(const PartnerApp());
}

class PartnerApp extends StatelessWidget {
  const PartnerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: partnerState,
      builder: (context, _) {
        final Widget home;
        if (!partnerState.api.isLoggedIn) {
          home = const LoginScreen();
        } else if (!partnerState.approved) {
          home = const OnboardingScreen();
        } else {
          home = const PartnerTabs();
        }
        return MaterialApp(
          title: 'Namma Aalu Partner',
          debugShowCheckedModeBanner: false,
          theme: nammaTheme(),
          home: home,
        );
      },
    );
  }
}

class PartnerTabs extends StatefulWidget {
  const PartnerTabs({super.key});

  @override
  State<PartnerTabs> createState() => _PartnerTabsState();
}

class _PartnerTabsState extends State<PartnerTabs> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(
        index: _index,
        children: [
          const JobsScreen(),
          EarningsScreen(key: ValueKey('earn-$_index')),
          const ProfileScreen(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.work_outline), selectedIcon: const Icon(Icons.work), label: t('jobs')),
          NavigationDestination(icon: const Icon(Icons.account_balance_wallet_outlined), selectedIcon: const Icon(Icons.account_balance_wallet), label: t('earnings')),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: t('profile')),
        ],
      ),
    );
  }
}
