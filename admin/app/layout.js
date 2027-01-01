
import './style.css';
import AdminMenu from './AdminMenu';

export const metadata = {
  title: 'ULTRA SNEAKERS | Admin',
  description: 'Official Management Dashboard',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Ultra Admin', statusBarStyle: 'default' },
  icons: { icon: '/ultra-mark.png?v=crystal', apple: '/ultra-mark.png?v=crystal' }
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <AdminMenu>{children}</AdminMenu>
      </body>
    </html>
  );
}
