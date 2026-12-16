/** Charte graphique INDUNI (modèle PowerPoint officiel) : bleu #0039A6, bleus clairs #8AB1DD / #CBDAEC / #E7ECF4,
 * gris #C6C6C5 / #656565, fond blanc, angles peu arrondis, sans ombres. Les classes `indigo-*` de l'app sont
 * remappées sur cette palette : tout l'existant prend la charte sans toucher aux composants. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { from: '#0039A6', to: '#0039A6' },
        indigo: {
          50: '#F3F6FB',
          100: '#E7ECF4',
          200: '#CBDAEC',
          300: '#A9C4E4',
          400: '#8AB1DD',
          500: '#2A5FBF',
          600: '#0039A6',
          700: '#002C80',
          800: '#002262',
          900: '#001A4A',
        },
      },
      fontFamily: {
        sans: ['"Avenir Next LT Pro"', '"Avenir Next"', 'Avenir', '"Nunito Sans"', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
      },
      borderRadius: { md: '0.1875rem', lg: '0.25rem', xl: '0.25rem', '2xl': '0.375rem' },
      boxShadow: { sm: 'none', DEFAULT: 'none', md: 'none', lg: 'none', xl: 'none' },
    },
  },
  plugins: [],
}
