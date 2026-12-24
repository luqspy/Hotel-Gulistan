import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CookieSettings } from "@/components/cookies";
import { Page } from "@/components/site";
import { policies, UPDATED } from "@/lib/policies";

export const generateStaticParams = () => Object.keys(policies).map((slug) => ({ slug }));

export async function generateMetadata({ params }: PageProps<"/policies/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  if (!Object.hasOwn(policies, slug)) return {};
  return { title: policies[slug].title, description: policies[slug].summary };
}

export default async function PolicyPage({ params }: PageProps<"/policies/[slug]">) {
  const { slug } = await params;
  if (!Object.hasOwn(policies, slug)) notFound();
  const { title, summary, sections } = policies[slug];
  return (
    <Page>
      <div className="shell grid gap-x-20 gap-y-14 py-14 md:py-20 lg:grid-cols-[1fr_15rem]">
        <article className="max-w-2xl">
          <h1 className="text-4xl md:text-5xl">{title}</h1>
          <p className="mt-4 text-xl">{summary}</p>
          <p className="mt-2 text-muted">Last updated {UPDATED}</p>
          {sections.map(([heading, ...parts]) => (
            <section key={heading} className="mt-9">
              <h2 className="text-2xl">{heading}</h2>
              {parts.map((part, i) => typeof part === "string" ? <p key={i} className="mt-2">{part}</p>
                : <ul key={i} className="mt-2 grid list-disc gap-1 pl-5 wrap-anywhere">{part.map((item) => <li key={item}>{item}</li>)}</ul>)}
            </section>
          ))}
          {slug === "cookies" && <CookieSettings className="btn mt-8" />}
        </article>
        <nav aria-label="Policies" className="self-start border-t border-line pt-5 lg:sticky lg:top-28">
          <ul>
            {Object.entries(policies).map(([key, policy]) => (
              <li key={key}><Link href={`/policies/${key}`} aria-current={key === slug ? "page" : undefined} className="tap aria-[current]:font-semibold">{policy.title}</Link></li>
            ))}
          </ul>
        </nav>
      </div>
    </Page>
  );
}
