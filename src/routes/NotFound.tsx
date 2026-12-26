import { Link } from "react-router";
import "@/styles/routes.css";

export function NotFound() {
  return (
    <main className="lost">
      <h1 className="lost__title">This page fell out of the binding.</h1>
      <Link to="/" className="mono-label lost__home">
        Back to the cover
      </Link>
    </main>
  );
}
