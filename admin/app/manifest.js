export default function manifest() {
  return {
    id: '/',
    name: 'Ultra Sneakers Admin',
    short_name: 'Ultra Admin',
    description: 'Ultra Sneakers Admin Control Center',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#101b2d',
    theme_color: '#101b2d',
    icons: [{src:'/admin-icon-192.png',sizes:'192x192',type:'image/png'},{src:'/admin-icon-512.png',sizes:'512x512',type:'image/png'}],
  };
}
