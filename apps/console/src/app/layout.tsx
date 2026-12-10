import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Namma Aalu Operations',
  description: 'Operations console for the Namma Aalu home services platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
