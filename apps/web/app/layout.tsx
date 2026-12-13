import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Sift — answers grounded in your documents", description: "Private document Q&A with source citations." };
export default function Layout({children}:{children:React.ReactNode}) { return <html lang="en"><body className="grain antialiased"><a href="#main-content" className="fixed left-4 top-4 z-50 -translate-y-24 rounded-lg bg-black px-3 py-2 text-sm font-semibold text-white transition-transform focus:translate-y-0">Skip to content</a>{children}</body></html>; }
