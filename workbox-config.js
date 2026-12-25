module.exports = {
  globDirectory: 'public/',
  globPatterns: ['**/*.{png,webp,css,ico,js,json,txt}'],
  // Only shown by the browser's install dialog
  globIgnores: ['assets/screenshots/**'],
  swDest: 'public/sw.js',
  swSrc: 'views/assets/src-sw.js',
};
