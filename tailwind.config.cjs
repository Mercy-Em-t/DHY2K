/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.js', './apiClient.js'],
  safelist: [
    'bg-pink-100',
    'bg-sky-100',
    'bg-purple-100',
    'bg-cyan-100',
    'bg-yellow-100',
    'bg-pink-200',
    'bg-hotpink',
    'bg-babyblue',
    'bg-bubblegum',
    'text-hotpink',
    'text-pinkink',
    'bg-pinkink',
    'text-white',
    'text-ink',
    'text-red-700',
    'hidden',
    'flex',
    'win-minimized',
    'win-closed',
    'eq-playing',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['Fredoka', 'sans-serif'],
        mono: ['VT323', 'monospace'],
        sans: ['Space Grotesk', 'sans-serif'],
      },
      colors: {
        bubblegum: '#ff7ec6',
        hotpink: '#ff4fb3',
        pinkink: '#b8106e',
        babypink: '#ffe4f2',
        periwinkle: '#9fb4ff',
        babyblue: '#bce3ff',
        cyany2k: '#8ee8f8',
        lavender: '#cbb4ff',
        sticky: '#fff7a8',
        ink: '#222222',
      },
      borderWidth: {
        1.5: '1.5px',
      },
      backdropBlur: {
        xs: '2px',
      },
    },
  },
  plugins: [],
};
