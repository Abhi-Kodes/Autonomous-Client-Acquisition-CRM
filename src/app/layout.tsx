import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Client Acquisition CRM | Independent Website Developer",
  description:
    "Autonomous AI client acquisition, website verification, personalized outreach, and reply tracking CRM for an Independent Website Developer.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
