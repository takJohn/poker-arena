/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      boxShadow: {
        felt: 'inset 0 0 80px rgba(0, 0, 0, 0.7), 0 25px 60px rgba(0, 0, 0, 0.65)',
        card: '0 6px 18px rgba(0, 0, 0, 0.45)',
      },
    },
  },
  plugins: [],
};
