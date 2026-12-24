/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: "#121214",
          panel: "#19191d",
          elevated: "#222228",
          border: "#2c2c34",
          accent: "#3b82f6",
          text: "#e4e4e7",
          muted: "#9ca3af",
        },
      },
    },
  },
  plugins: [],
};
