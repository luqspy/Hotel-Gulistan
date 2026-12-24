import Link from "next/link";
import { Page } from "@/components/site";

export default function NotFound() {
  return (
    <Page>
      <div className="shell min-h-96 py-20">
        <h1 className="text-4xl md:text-5xl">We can&apos;t find that page</h1>
        <p className="mt-5 text-lg">If you were opening a booking, check that the whole link was copied from your email.</p>
        <Link href="/" className="btn mt-8">Go to the front page</Link>
      </div>
    </Page>
  );
}
