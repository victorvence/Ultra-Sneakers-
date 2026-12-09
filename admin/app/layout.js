import './style.css';

export const metadata = {
  title: 'ULTRA SNEAKERS | Admin',
  description: 'Official Management Dashboard'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
