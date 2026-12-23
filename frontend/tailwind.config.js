/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: { extend: { fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },
    colors: { brand: { 50:"#eef6ff",100:"#d9eaff",500:"#1877f2",600:"#1463cc",700:"#0f4fa5" } } } },
  plugins: [],
};
