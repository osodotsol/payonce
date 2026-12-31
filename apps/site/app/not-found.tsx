import { Footer } from "@/components/footer";

export default function NotFound() {
  return (
    <>
      <main id="main" className="wrap lost">
        <h1>This page does not exist</h1>
        <p className="lead">The link may be old, or cut off.</p>
        <p><a href="/">Back to the start</a></p>
      </main>
      <Footer />
    </>
  );
}
