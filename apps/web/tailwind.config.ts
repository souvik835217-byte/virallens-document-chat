import type { Config } from "tailwindcss";
export default { content: ["./app/**/*.{ts,tsx}"], theme: { extend: { colors: { ink: "#17201d", moss: "#1f6f55", cream: "#f4f1e9", lime: "#d8f57a" }, boxShadow: { soft: "0 16px 40px rgba(23,32,29,.08)" } } }, plugins: [] } satisfies Config;
