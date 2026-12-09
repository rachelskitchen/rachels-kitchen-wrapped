import Image from "next/image";

export default function Home() {
  return (
    <main className="flex min-h-full flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <Image src="/rk-logo.png" alt="Rachel's Kitchen" width={160} height={160} priority />
      <h1 className="font-display text-2xl font-black text-brand">Rachel&rsquo;s Kitchen Wrapped</h1>
      <p className="max-w-sm text-brand/70">
        This page is personal to each member. Look for your link in an email or text from Rachel&rsquo;s Kitchen.
      </p>
    </main>
  );
}
