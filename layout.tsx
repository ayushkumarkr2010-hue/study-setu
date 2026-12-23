import "./globals.css";
import "./admin.css";
export const metadata = { title: "Study Setu", description: "Study resources for Bihar Board 12th and CUET" };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
