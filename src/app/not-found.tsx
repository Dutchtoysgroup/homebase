import Link from "next/link";
import { HomebaseMark } from "@/components/Logo";

export const metadata = { title: "Niet gevonden" };

export default function NotFound() {
  return (
    <main className="center">
      <div className="auth-card">
        <HomebaseMark size={40} title="" />
        <h2>Deze pagina bestaat niet</h2>
        <p className="muted" style={{ margin: 0 }}>Misschien is hij verwijderd of verplaatst, of klopt de link niet.</p>
        <Link href="/" className="btn primary" style={{ width: "100%" }}>Naar je werkplek</Link>
      </div>
    </main>
  );
}
